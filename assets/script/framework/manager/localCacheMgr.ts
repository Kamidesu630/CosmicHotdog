import { sys } from 'cc';

/** 玩法清档批次，仅在需要全体玩家重新开始时递增；缺失批次的历史存档视为零 */
export const GAME_SAVE_EPOCH = 1;

/** 本地缓存模块键 */
export const LocalCacheModule = {
    /** 用户数据模块 */
    USER: 'user',
    /** 局内战斗存档模块 */
    BATTLE: 'battle',
} as const;

/** 全局本地缓存管理器 */
export class LocalCacheMgr {
    /** 存储键前缀 */
    private _storagePrefix: string = 'cosmic_hotdog';

    /** 模块索引键前缀 */
    private _moduleIndexPrefix: string = '__module__';

    /** 当前会话禁止读写的缓存模块 */
    private _disabledModuleKeySet: Set<string> = new Set();

    /** 启动清理和默认值写入前的空设备证据，只在本轮初始化有效。 */
    private _emptyAtStartup = false;

    public get emptyAtStartup() {
        return this._emptyAtStartup && !this._disabledModuleKeySet.size
            && this.getNumber('saveControl', 'epoch', 0) === GAME_SAVE_EPOCH;
    }

    /** 既查索引也查两个实际存档键，避免索引写入中断后漏判。 */
    public hasBattleRecords() {
        return this.has(LocalCacheModule.BATTLE, this.buildModuleIndexKey(LocalCacheModule.BATTLE))
            || this.has(LocalCacheModule.BATTLE, 'battle_save') || this.has(LocalCacheModule.BATTLE, 'endless_battle_save');
    }

    /** 初始化缓存前缀 */
    public init(storagePrefix: string) {
        /** 安全前缀 */
        const safeStoragePrefix = String(storagePrefix).trim();
        if (safeStoragePrefix.length <= 0) {
            throw new Error('[LocalCacheMgr] storagePrefix 不能为空');
        }
        this._storagePrefix = safeStoragePrefix;
    }

    /** 读取业务数据前核对存档批次，仅空设备允许初始化 */
    public prepareGameSave() {
        this._emptyAtStartup = false;
        /** 写入 epoch 前核对，不能把旧档迁移、清理或未决事务当成首次安装。 */
        const empty = !this._disabledModuleKeySet.size && !this.has('saveControl', 'epoch')
            && !this.has(LocalCacheModule.USER, this.buildModuleIndexKey(LocalCacheModule.USER))
            && !this.has(LocalCacheModule.USER, 'snapshot') && !this.has(LocalCacheModule.USER, 'trainingPending')
            && !this.hasBattleRecords();
        this.resolveTrainingWrite();
        /** 已完成清理的本地批次 */
        const epoch = this.getNumber('saveControl', 'epoch', 0);
        /** 当前用户快照，仅检查批次，防止旧客户端重新写回历史进度 */
        const snapshot = JSON.parse(this.getString(LocalCacheModule.USER, 'snapshot', 'null'));
        /** 删除最后一份对局后可能留下空索引。首次云恢复仍使用更严格的 empty 判据。 */
        const battleIndex = this.getString(LocalCacheModule.BATTLE, this.buildModuleIndexKey(LocalCacheModule.BATTLE), '[]');
        /** 缺失索引时也不能忽略实际记录。 */
        const hasBattle = battleIndex !== '[]' || this.has(LocalCacheModule.BATTLE, 'battle_save')
            || this.has(LocalCacheModule.BATTLE, 'endless_battle_save');
        if (epoch !== GAME_SAVE_EPOCH && (snapshot && snapshot.saveEpoch === GAME_SAVE_EPOCH
            || !snapshot && (hasBattle || this.has(LocalCacheModule.USER, this.buildModuleIndexKey(LocalCacheModule.USER))))) {
            throw new Error('[训练] 批次缺失且仍有账号或战斗记录，保留原档');
        }
        if (snapshot && snapshot.progress && snapshot.progress.training !== undefined
            && (snapshot.saveEpoch !== GAME_SAVE_EPOCH || epoch !== GAME_SAVE_EPOCH)) {
            throw new Error('[训练] 批次不匹配，保留原档');
        }
        if (!Number.isSafeInteger(epoch) || epoch < 0 || epoch > GAME_SAVE_EPOCH) {
            throw new Error(`[LocalCacheMgr] 本地清档批次不兼容: epoch=${epoch}`);
        }
        if (snapshot !== null && snapshot.saveEpoch !== undefined
            && (!Number.isSafeInteger(snapshot.saveEpoch) || snapshot.saveEpoch < 0 || snapshot.saveEpoch > GAME_SAVE_EPOCH)) {
            throw new Error(`[LocalCacheMgr] 用户存档批次不兼容: epoch=${snapshot.saveEpoch}`);
        }
        if (epoch === GAME_SAVE_EPOCH && (snapshot === null || snapshot.saveEpoch === GAME_SAVE_EPOCH)) return;
        // 不迁移旧批次，保留用户资料和原对局，等待核对。
        if (hasBattle || this.has(LocalCacheModule.USER, 'snapshot')) {
            throw new Error('[战斗] 存档批次不符，保留原档');
        }
        this.setNumber('saveControl', 'epoch', GAME_SAVE_EPOCH);
        this._emptyAtStartup = empty;
    }

    /** 恢复只核对主键，绝不重放扣费。先于旧缓存解析和清理执行。 */
    public resolveTrainingWrite() {
        /** 独立临时凭据，仅在写入窗口保留两份完整序列化结果。 */
        const raw = this.getString(LocalCacheModule.USER, 'trainingPending', null);
        if (raw === null) return;
        /** 仅接受两端完整快照，拒绝部分写入。 */
        const pending = JSON.parse(raw);
        const current = this.getString(LocalCacheModule.USER, 'snapshot');
        if (!current || (current !== pending.before && current !== pending.after)) {
            throw new Error('[训练] 写入结果不确定，保留凭据并冻结');
        }
        try {
            this.remove(LocalCacheModule.USER, 'trainingPending');
        } catch (error) {
            // 删除主键后，索引更新仍可能失败。
            if (this.has(LocalCacheModule.USER, 'trainingPending')) throw error;
            console.warn('[训练] 凭据已删除，索引更新失败', error);
        }
        if (this.has(LocalCacheModule.USER, 'trainingPending')) throw new Error('[训练] 凭据未能清除');
        return current;
    }

    /** 同步写入一次账号主键，主键或索引抛错都以实际读回为准。 */
    public commitTraining(before: string, after: string) {
        /** 凭据也必须读回成功，避免中断时无法判断。 */
        const pending = JSON.stringify({ before, after });
        if (this.has(LocalCacheModule.USER, 'trainingPending')) throw new Error('[训练] 上次写入待核对');
        if (this.getString(LocalCacheModule.USER, 'snapshot') !== before) throw new Error('[训练] 提交前账号已改变');
        try {
            this.setString(LocalCacheModule.USER, 'trainingPending', pending);
            if (this.getString(LocalCacheModule.USER, 'trainingPending') !== pending
                || this.getString(LocalCacheModule.USER, 'snapshot') !== before) {
                throw new Error('[训练] 凭据或账号发生变化');
            }
            this.setString(LocalCacheModule.USER, 'snapshot', after);
        } catch (error) {
            console.warn('[训练] 写入异常，核对实际结果', error);
        }
        /** 无凭据时仅允许确认未开始写入。 */
        const current = this.resolveTrainingWrite();
        if (current === after) return true;
        if (current === before || (!current && this.getString(LocalCacheModule.USER, 'snapshot') === before)) return false;
        throw new Error('[训练] 主键状态不确定');
    }

    /** 禁止当前会话读写指定缓存模块，已有持久化数据保持不变 */
    public disableModule(moduleKey: string) {
        /** 安全模块键 */
        const safeModuleKey = this.normalizeKeySegment(moduleKey, 'moduleKey');
        this._disabledModuleKeySet.add(safeModuleKey);
    }

    /** 恢复当前会话读写指定缓存模块 */
    public enableModule(moduleKey: string) {
        /** 安全模块键 */
        const safeModuleKey = this.normalizeKeySegment(moduleKey, 'moduleKey');
        this._disabledModuleKeySet.delete(safeModuleKey);
    }

    /** 判断缓存是否存在 */
    public has(moduleKey: string, cacheKey: string) {
        if (this._disabledModuleKeySet.has(moduleKey)) {
            return false;
        }
        /** 完整缓存键 */
        const fullCacheKey = this.buildStorageKey(moduleKey, cacheKey);
        return sys.localStorage.getItem(fullCacheKey) !== null;
    }

    /** 读取字符串缓存 */
    public getString(moduleKey: string, cacheKey: string, defaultValue: string = '') {
        if (this._disabledModuleKeySet.has(moduleKey)) {
            return defaultValue;
        }
        /** 完整缓存键 */
        const fullCacheKey = this.buildStorageKey(moduleKey, cacheKey);
        /** 原始结果 */
        const rawValue = sys.localStorage.getItem(fullCacheKey);
        if (rawValue === null) {
            return defaultValue;
        }
        return rawValue;
    }

    /** 写入字符串缓存 */
    public setString(moduleKey: string, cacheKey: string, value: string) {
        if (this._disabledModuleKeySet.has(moduleKey)) {
            return;
        }
        /** 完整缓存键 */
        const fullCacheKey = this.buildStorageKey(moduleKey, cacheKey);
        sys.localStorage.setItem(fullCacheKey, value);
        this.recordModuleCacheKey(moduleKey, fullCacheKey);
    }

    /** 批量写入同一模块的字符串，只读取和保存一次模块索引 */
    public setStrings(moduleKey: string, entries: readonly { cacheKey: string; value: string }[]) {
        if (this._disabledModuleKeySet.has(moduleKey)) {
            return;
        }
        /** 模块索引键 */
        const moduleIndexKey = this.buildModuleIndexKey(moduleKey);
        /** 已记录缓存键集合，避免逐条解析和遍历模块索引 */
        const cacheKeySet = new Set(this.getObject<string[]>(moduleKey, moduleIndexKey, []));
        for (const entry of entries) {
            /** 当前条目的完整缓存键 */
            const fullCacheKey = this.buildStorageKey(moduleKey, entry.cacheKey);
            sys.localStorage.setItem(fullCacheKey, entry.value);
            cacheKeySet.add(fullCacheKey);
        }
        sys.localStorage.setItem(this.buildStorageKey(moduleKey, moduleIndexKey), JSON.stringify(Array.from(cacheKeySet)));
    }

    /** 读取数字缓存 */
    public getNumber(moduleKey: string, cacheKey: string, defaultValue: number = 0) {
        /** 字符串结果 */
        const rawValue = this.getString(moduleKey, cacheKey, '');
        if (rawValue.length <= 0) {
            return defaultValue;
        }
        /** 数值结果 */
        const numValue = Number(rawValue);
        if (!Number.isFinite(numValue)) {
            console.warn(`[LocalCacheMgr] 数字缓存非法，已返回默认值: key=${this.buildStorageKey(moduleKey, cacheKey)}, value=${rawValue}`);
            return defaultValue;
        }
        return numValue;
    }

    /** 写入数字缓存 */
    public setNumber(moduleKey: string, cacheKey: string, value: number) {
        this.setString(moduleKey, cacheKey, `${value}`);
    }

    /** 读取布尔缓存 */
    public getBoolean(moduleKey: string, cacheKey: string, defaultValue: boolean = false) {
        /** 字符串结果 */
        const rawValue = this.getString(moduleKey, cacheKey, '');
        if (rawValue.length <= 0) {
            return defaultValue;
        }
        if (rawValue === '1') {
            return true;
        }
        if (rawValue === '0') {
            return false;
        }
        console.warn(`[LocalCacheMgr] 布尔缓存非法，已返回默认值: key=${this.buildStorageKey(moduleKey, cacheKey)}, value=${rawValue}`);
        return defaultValue;
    }

    /** 写入布尔缓存 */
    public setBoolean(moduleKey: string, cacheKey: string, value: boolean) {
        this.setString(moduleKey, cacheKey, value ? '1' : '0');
    }

    /** 读取对象缓存 */
    public getObject<T>(moduleKey: string, cacheKey: string, defaultValue: T) {
        if (moduleKey === LocalCacheModule.USER && cacheKey === 'snapshot') {
            if (this.has(moduleKey, 'trainingPending')) throw new Error('[训练] 需先核对未完成写入');
            /** 账号解析异常必须保留原文。 */
            const raw = this.getString(moduleKey, cacheKey, null);
            return raw === null ? defaultValue : JSON.parse(raw) as T;
        }
        /** 字符串结果 */
        const rawValue = this.getString(moduleKey, cacheKey, '');
        if (rawValue.length <= 0) {
            return defaultValue;
        }
        try {
            return JSON.parse(rawValue) as T;
        } catch (error) {
            console.warn(`[LocalCacheMgr] JSON 缓存解析失败，已清理损坏缓存: key=${this.buildStorageKey(moduleKey, cacheKey)}`, error);
            this.remove(moduleKey, cacheKey);
            return defaultValue;
        }
    }

    /** 写入对象缓存 */
    public setObject(moduleKey: string, cacheKey: string, value: unknown) {
        if (moduleKey === LocalCacheModule.USER && cacheKey === 'snapshot') {
            if (this.has(moduleKey, 'trainingPending')) throw new Error('[训练] 禁止覆盖待核对账号');
            /** 旧实例不能通过普通保存撤销已提交的训练记录。 */
            const previous = JSON.parse(this.getString(moduleKey, cacheKey, 'null'));
            if (previous && previous.progress && previous.progress.training !== undefined) {
                const next = value as { progress: { training?: unknown } };
                if (JSON.stringify(previous.progress.training) !== JSON.stringify(next.progress.training)) {
                    throw new Error('[训练] 旧快照不能覆盖训练记录');
                }
            }
        }
        /** 序列化结果 */
        const jsonValue = JSON.stringify(value);
        this.setString(moduleKey, cacheKey, jsonValue);
    }

    /** 删除指定缓存 */
    public remove(moduleKey: string, cacheKey: string) {
        if (this._disabledModuleKeySet.has(moduleKey)) {
            return;
        }
        /** 完整缓存键 */
        const fullCacheKey = this.buildStorageKey(moduleKey, cacheKey);
        sys.localStorage.removeItem(fullCacheKey);
        this.removeModuleCacheKey(moduleKey, fullCacheKey);
    }

    /** 清空指定模块缓存 */
    public clearModule(moduleKey: string) {
        if (this._disabledModuleKeySet.has(moduleKey)) {
            return;
        }
        /** 模块索引键 */
        const moduleIndexKey = this.buildModuleIndexKey(moduleKey);
        /** 模块缓存键列表 */
        const cacheKeyList = this.getObject<string[]>(moduleKey, moduleIndexKey, []);
        for (let i = 0; i < cacheKeyList.length; i++) {
            sys.localStorage.removeItem(cacheKeyList[i]);
        }
        sys.localStorage.removeItem(this.buildStorageKey(moduleKey, moduleIndexKey));
    }

    /** 生成完整缓存键 */
    public buildStorageKey(moduleKey: string, cacheKey: string) {
        /** 安全模块键 */
        const safeModuleKey = this.normalizeKeySegment(moduleKey, 'moduleKey');
        /** 安全缓存键 */
        const safeCacheKey = this.normalizeKeySegment(cacheKey, 'cacheKey');
        return `${this._storagePrefix}:${safeModuleKey}:${safeCacheKey}`;
    }

    /** 记录模块下的缓存键 */
    private recordModuleCacheKey(moduleKey: string, fullCacheKey: string) {
        /** 模块索引键 */
        const moduleIndexKey = this.buildModuleIndexKey(moduleKey);
        /** 已记录缓存键列表 */
        const cacheKeyList = this.getObject<string[]>(moduleKey, moduleIndexKey, []);
        for (let i = 0; i < cacheKeyList.length; i++) {
            if (cacheKeyList[i] !== fullCacheKey) {
                continue;
            }
            return;
        }
        cacheKeyList.push(fullCacheKey);
        sys.localStorage.setItem(this.buildStorageKey(moduleKey, moduleIndexKey), JSON.stringify(cacheKeyList));
    }

    /** 删除模块下的缓存键记录 */
    private removeModuleCacheKey(moduleKey: string, fullCacheKey: string) {
        /** 模块索引键 */
        const moduleIndexKey = this.buildModuleIndexKey(moduleKey);
        /** 已记录缓存键列表 */
        const cacheKeyList = this.getObject<string[]>(moduleKey, moduleIndexKey, []);
        /** 新缓存键列表 */
        const nextCacheKeyList: string[] = [];
        for (let i = 0; i < cacheKeyList.length; i++) {
            if (cacheKeyList[i] === fullCacheKey) {
                continue;
            }
            nextCacheKeyList.push(cacheKeyList[i]);
        }
        sys.localStorage.setItem(this.buildStorageKey(moduleKey, moduleIndexKey), JSON.stringify(nextCacheKeyList));
    }

    /** 生成模块索引键 */
    private buildModuleIndexKey(moduleKey: string) {
        /** 安全模块键 */
        const safeModuleKey = this.normalizeKeySegment(moduleKey, 'moduleKey');
        return `${this._moduleIndexPrefix}:${safeModuleKey}`;
    }

    /** 规范化键片段 */
    private normalizeKeySegment(keySegment: string, fieldName: string) {
        /** 安全键 */
        const safeKeySegment = String(keySegment).trim();
        if (safeKeySegment.length <= 0) {
            throw new Error(`[LocalCacheMgr] ${fieldName} 不能为空`);
        }
        return safeKeySegment;
    }
}
