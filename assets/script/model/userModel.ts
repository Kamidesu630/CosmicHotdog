import { TalentData, TalentRow } from "./talentData";
import { TrainingCatalog, TrainingModel, TrainingProgress, TrainingQuote, TrainingResult, TrainingSource } from './trainingModel';
import app from "../app";
import { AppEventType } from "../appEventType";
import { DataConfig } from "../cfg/dataConfig";
import { buildShopUpgradeConfigList } from "../cfg/shopUpgradeConfig";
import { GAME_SAVE_EPOCH, LocalCacheMgr, LocalCacheModule } from "../framework/manager/localCacheMgr";
import { GameRulesConfig, BATTLE_ENTRY_SLOT_CAPACITY, BATTLE_WEAPON_SLOT_CAPACITY } from '../game/battle/config/gameRulesConfig';
import { EquipmentData, EquipmentRow, EquipmentSnapshot, EquipmentReward } from './equipmentData';
import { DailyShopData, DailyShopSnapshot } from './dailyShopData';
import { DailySignData, DailySignRow, DailySignSnapshot } from './dailySignData';

export interface PlayerHeroAttributeUpgradeData {
    /**属性键*/
    entryKey: string;
    /**已购买等级*/
    level: number;
}

export interface PlayerHeroData {
    /**英雄编号*/
    heroId: number;
    /**是否已解锁*/
    unlocked: boolean;
    /**局外进阶星级，零至五星*/
    outGameLevel: number;
    /** 当前持有的角色碎片数量 */
    fragmentCount: number;
    /**局外属性购买数据列表*/
    attributeUpgradeList: PlayerHeroAttributeUpgradeData[];
}

export interface PlayerTaskProgressData {
    /**任务编号*/
    taskId: number;
    /**当前阶段编号，0 表示整条任务线已完成*/
    currentStageId: number;
    /**当前累计进度*/
    progressValue: number;
    /**当前阶段是否可领取*/
    isClaimable: boolean;
    /**已领取阶段编号列表*/
    claimedStageIdList: number[];
    /**是否已经整条完成*/
    isFinished: boolean;
}

/** 单个任务周期的持久化状态 */
export interface TaskCycleProgressData {
    /** 统一时间调度器提供的本地刷新周期编号 */
    period: number;
    /** 已领取任务累计的活跃值 */
    point: number;
    /** 已领取的活跃奖励阶段 */
    claimedTierList: number[];
}

/** 每日及每周任务周期存档 */
export interface TaskCycleData {
    /** 本周已记录登录的自然日编号，与TimeMgr每日周期一致 */
    weeklyLoginDayList: number[];
    /** 每日周期 */
    daily: TaskCycleProgressData;
    /** 每周周期 */
    weekly: TaskCycleProgressData;
}

/** 用户本地设置缓存 */
interface UserSettingCacheData {
    /**背景音乐开关*/
    isMusic: boolean;
    /**音效开关*/
    isSound: boolean;
    /**震动开关*/
    isVibration: boolean;
    /**是否启用自动摇杆*/
    isJoystickAuto: boolean;
    /** 是否启用主动技能自动施法 */
    isCastModeAuto?: boolean;
    /** 技能栏是否显示在右侧 */
    isSkillLayoutOpen?: boolean;
}

/** 用户本地进度缓存 */
interface UserProgressCacheData {
    /** 无尽历史最高完成波次，旧存档缺失时为零 */
    highestEndlessWave?: number;
    /** 最近一次免费进入无尽的本地自然日，旧存档缺失时尚未使用。 */
    endlessFreeEntryDate?: number;
    /** v2签到补发和装备解锁赠品迁移标识，不能依赖当前是否持有装备判断。 */
    balanceV2Migrated?: boolean;
    /** 下一场新开对局生效的增益道具编号，旧存档没有。 */
    pendingBattleBuffs?: number[];
    /** 下一场新开对局待生效的寻龙宝图批次，旧存档没有 */
    pendingTreasureMapToken?: string;
    /** 新版周期任务存档，旧存档缺失时首次初始化 */
    taskCycleData?: TaskCycleData;
    /** 普通消耗品库存，角色碎片沿用角色数据，旧存档允许缺失 */
    consumableCounts?: Record<string, number>;
    /** 账号共享天赋进度，旧版本存档允许缺失 */
    talentLevel?: number;
    /** 首关城市新局偏好，不代表持有仓库物品。 */
    cityLoadout?: 'rifle' | 'shotgun' | 'smg' | 'hmg';
    /** 独立训练记录，缺省表示从未购买。 */
    training?: TrainingProgress;
    /** 累计签到进度，旧版本存档允许缺失 */
    dailySign?: DailySignSnapshot;
    /** 每日商城商品及购买状态，旧存档允许缺失 */
    dailyShop?: DailyShopSnapshot | null;
    /** 装备仓库与各角色装备，旧存档迁移时允许缺失 */
    equipment?: EquipmentSnapshot;
    /**玩家金币*/
    gold: number;
    /**玩家体力*/
    physical: { physical: number; time: number };
    /**当前使用英雄编号*/
    useHeroId: number;
    /**启动页展示英雄编号*/
    displayHeroId?: number;
    /**旧存档记录的属性总槽位数*/
    unlockedAttributeSlot?: number;
    /**旧存档记录的武器总槽位数*/
    unlockedWeaponSlot?: number;
    /**当前玩家额外解锁的属性槽位数*/
    unlockedExtraAttributeSlotCount?: number;
    /**当前玩家额外解锁的武器槽位数*/
    unlockedExtraWeaponSlotCount?: number;
    /**玩家英雄局外养成数据*/
    heroList: PlayerHeroData[];
    /**当前玩家额外解锁属性词条池*/
    unlockedExtraEntryIdList: number[];
    /**当前玩家额外解锁武器词条池*/
    unlockedExtraWeaponEntryIdList: number[];
    /**当前玩家已解锁彩词条池*/
    unlockedColorAffixIdList?: number[];
    /**当前玩家额外解锁局外属性列表*/
    unlockedExtraShopUpgradeEntryKeyList: string[];
    /**当前玩家任务进度结果*/
    taskProgressMap: { [taskId: number]: PlayerTaskProgressData };
    /**地图最高已解锁关卡记录*/
    mapHighestUnlockedLevelRecord?: { [mapKey: string]: number };
    /**已通关关卡编号列表*/
    clearedMapIdList?: number[];
    /**玩家关卡*/
    level: number;
}

/** 用户本地缓存快照 */
export interface UserCacheSnapshot {
    /** 旧版在教程弹出时立即写入的展示位，仅供兼容迁移 */
    homeTutorialShownMask?: number;
    /** 启动界面天赋、角色、装备教程主动关闭后的独立完成位 */
    homeTutorialCompletedMask?: number;
    /** 玩法清档批次，历史存档缺失时视为零 */
    saveEpoch?: number;
    /**缓存版本*/
    version: number;
    /**是否已成功进入过游戏*/
    hasCompletedFirstGameEntry?: boolean;
    /**是否已完成新手教程*/
    hasCompletedTutorial?: boolean;
    /**首局教程弹窗是否已经关闭*/
    hasClosedTutorialHelp?: boolean;
    /**是否已上报新手教程开始*/
    hasReportedTutorialStart?: boolean;
    /** 是否已上报第一关引导结束，独立于跳过第0关的流程状态 */
    hasReportedTutorialFinish?: boolean;
    /**用户设置*/
    setting: UserSettingCacheData;
    /**用户进度*/
    progress: UserProgressCacheData;
    /** IAA 日志统计数据 */
    iaaStatistics?: IaaStatisticsCacheData;
}

/** IAA 日志统计缓存 */
export interface IaaStatisticsCacheData {
    /** 注册时间戳（秒） */
    registerTime: number;
    /** 最近登录日期（北京时间，YYYY-MM-DD） */
    lastLoginDate: string;
    /** 连续登录天数 */
    continuousLoginDays: number;
    /** 累计完整观看广告次数 */
    totalAd: number;
    /** 当日广告统计日期（北京时间，YYYY-MM-DD） */
    dayAdDate: string;
    /** 当日完整观看广告次数 */
    dayAd: number;
}

/** 复活币消耗品编号，与物品表保持一致 */
export const REVIVE_COIN_ITEM_ID = 20005;
/** 寻龙宝图消耗品编号 */
export const TREASURE_MAP_ITEM_ID = 20006;

export class UserModel{
    /** 原始记录在配置加载后由正式模型校验。 */
    private _training?: TrainingProgress;
    /** 账号唯一入口，避免启动阶段提前加载配置。 */
    private _trainingSource: TrainingSource;
    /** 同步事务期间禁止重入，结果不明时仅允许重载。 */
    private _trainingBusy = false;
    /** 发布时允许查询新进度，禁止监听器递归购买。 */
    private _trainingPublishing = false;
    /** 未能确定落盘结果时持续阻止覆盖。 */
    private _trainingFrozen = false;
    /** 保留当前版本未识别的账号字段。 */
    private _loadedSnapshot: UserCacheSnapshot;
    /** 首次规则初始化的账号快照，只供启动登录取用一次。 */
    private _initialAccount: UserCacheSnapshot;

    public get trainingSource(): TrainingSource {
        if (!this._trainingSource) {
            /** 复用已经核对原表的目录。 */
            const catalog = new TrainingCatalog(app.dataConfig.getTable<Record<string, TalentRow>>('talentData'));
            this._trainingSource = Object.freeze({
                catalog,
                read: () => new TrainingModel(catalog, this.trainingBase().base.progress.training, this._gold).read(),
                buy: async (quote: TrainingQuote) => this.buyTraining(quote),
            });
        }
        return this._trainingSource;
    }

    /** 读取真实主键，拒绝禁用缓存、外部覆盖和未完成的交易。 */
    private trainingBase() {
        if (this._trainingFrozen || this._trainingBusy || !this._localCacheMgr) throw new Error('[训练] 账号不可写');
        /** 正式账号原始快照。 */
        const raw = this._localCacheMgr.getString(LocalCacheModule.USER, UserModel.CACHE_KEY);
        if (!raw || this._localCacheMgr.has(LocalCacheModule.USER, 'trainingPending')) throw new Error('[训练] 缓存不可用或待恢复');
        const base: UserCacheSnapshot = JSON.parse(raw);
        if (base.version !== UserModel.CACHE_VERSION || base.saveEpoch !== GAME_SAVE_EPOCH || !this.isSnapshotStructValid(base)
            || base.progress.gold !== this._gold || JSON.stringify(base.progress.training) !== JSON.stringify(this._training)) {
            this._trainingFrozen = true;
            throw new Error('[训练] 账号不一致，请重载');
        }
        return { base, raw };
    }

    /** 无等待点，同一事件循环内完成校验、持久化和发布。 */
    private buyTraining(quote: TrainingQuote): TrainingResult {
        /** 本次交易以同一份账号快照为准。 */
        if (this._trainingPublishing) throw new Error('[训练] 禁止通知重入');
        const { base, raw } = this.trainingBase();
        this._trainingBusy = true;
        try {
            /** 不使用金币 setter，避免分两次写入。 */
            const model = new TrainingModel(this.trainingSource.catalog, base.progress.training, base.progress.gold);
            const result = model.candidate(quote);
            if (result.status !== 'candidate') {
                return { status: result.status === 'invalid' ? 'failed' : result.status === 'owned' ? 'stale' : result.status,
                    snapshot: result.snapshot };
            }
            // 开发试用只免除关卡条件，仍按实际购买顺序、路线门槛及本次报价结算。
            if (app.developmentAccess !== true && (this.highestClearedMapId < 2 || !base.progress.clearedMapIdList
                || !base.progress.clearedMapIdList.some(id => id >= 2))) return { status: 'locked', snapshot: model.read() };
            /** 原档只更新训练与金币。 */
            const snapshot = result.snapshot;
            const next = { ...base, progress: { ...base.progress, training: snapshot.training, gold: snapshot.gold } };
            this._trainingFrozen = true;
            const persisted = this._localCacheMgr.commitTraining(raw, JSON.stringify(next));
            this._trainingFrozen = false;
            if (!persisted) return { status: 'failed', snapshot: model.read() };
            this._training = snapshot.training;
            this._gold = snapshot.gold;
            this._trainingPublishing = true;
            this._trainingBusy = false;
            this.requestItemCloudSave();
            try {
                this.reportIaaItemChange(2, '金币', '战术训练', snapshot.gold);
            } catch (error) { console.warn('[训练] 统计失败', error); }
            try {
                app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
            } catch (error) { console.warn('[训练] 金币通知失败', error); }
            return { status: 'success', snapshot };
        } finally {
            this._trainingPublishing = false;
            this._trainingBusy = false;
        }
    }
    /** 无尽历史最高完成波次 */
    private _highestEndlessWave = 0;

    public get highestEndlessWave() {
        return this._highestEndlessWave;
    }

    /** 只记录已完成波次，打破纪录时写入账号存档 */
    public recordEndlessWave(wave: number) {
        if (!Number.isSafeInteger(wave) || wave <= 0) {
            throw new Error(`[UserModel] 无尽完成波次非法: wave=${wave}`);
        }
        if (wave <= this._highestEndlessWave) return;
        /** 写入失败时恢复原纪录，让后续波次可以重新保存 */
        const previous = this._highestEndlessWave;
        this._highestEndlessWave = wave;
        try { this.saveToLocalCache(); }
        catch (error) { this._highestEndlessWave = previous; throw error; }
    }

    /** 最近一次成功免费进入无尽的本地零点时间戳。 */
    private _endlessFreeEntryDate = 0;

    /** 每个本地自然日一次免费新局，时间回拨不会重复赠送。 */
    public get endlessFreeRemainCount() {
        return this.dailySign.today > this._endlessFreeEntryDate ? 1 : 0;
    }

    /** 战斗加载成功后才提交免费次数，跨午夜加载仍记入申请当天。 */
    public consumeEndlessFreeEntry(date: number) {
        if (!Number.isSafeInteger(date) || date <= this._endlessFreeEntryDate || date > this.dailySign.today) {
            throw new Error(`[UserModel] 无尽免费入场日期非法或已使用: date=${date}`);
        }
        /** 写入失败时恢复原次数，不能出现扣次但没有存档的状态。 */
        const previous = this._endlessFreeEntryDate;
        this._endlessFreeEntryDate = date;
        try { this.saveToLocalCache(); }
        catch (error) { this._endlessFreeEntryDate = previous; throw error; }
    }
    /** 补发状态与奖励进入同一份账号快照。 */
    private _balanceV2Migrated = false;

    /** 原签到已领天数不清零，只补新版本指定奖励一次。 */
    public migrateBalanceV2Rewards() {
        if (this._balanceV2Migrated) return;
        /** 迁移前库存及签到历史。 */
        const previousRevives = this._consumableCounts[20005];
        /** 旧存档已领取的签到天数。 */
        const claimed = this.dailySign.snapshot().claimedDays;
        /** 本次兼容迁移应补发的专属装备编号。 */
        const equipmentIds: number[] = [];
        for (let day = 4; day <= Math.min(6, claimed); day++) equipmentIds.push(39997 + day);
        if (this.highestClearedMapId >= 5) equipmentIds.push(601);
        /** 只为已经领取旧版第二/三天奖励的用户补足新复活币。 */
        const revives = (claimed >= 2 ? 1 : 0) + (claimed >= 3 ? 2 : 0);
        if (revives > 0) this._consumableCounts[20005] = (previousRevives === undefined ? 0 : previousRevives) + revives;
        this._balanceV2Migrated = true;
        try {
            if (equipmentIds.length > 0) this.equipment.addItems(equipmentIds);
            else this.saveToLocalCache();
        } catch (error) {
            this._balanceV2Migrated = false;
            if (previousRevives === undefined) delete this._consumableCounts[20005];
            else this._consumableCounts[20005] = previousRevives;
            throw error;
        }
    }
    /** 局内传送符消耗，未持有时返回正常业务失败态。 */
    public consumeTeleport() {
        /** 局外已有库存；新拾取道具由临时背包负责。 */
        const count = this._consumableCounts[20012];
        if (count === undefined) return false;
        if (count === 1) delete this._consumableCounts[20012];
        else this._consumableCounts[20012] = count - 1;
        try { this.saveToLocalCache(); }
        catch (error) { this._consumableCounts[20012] = count; throw error; }
        return true;
    }
    /** 仅迁移旧存档已经扣除的下场增益，新版本不再预使用。 */
    private _pendingBattleBuffs: number[] = [];

    /** 只返回隔离快照，不允许界面直接修改待生效状态。 */
    public get pendingBattleBuffs() { return this._pendingBattleBuffs.slice(); }

    /** 仅在当前对局使用增益，局外不再预存下场效果。 */
    public useBattleBuff(itemId: number) {
        if (!app.combatData.isBattleFlowActive) return false;
        return app.combatData.useBattleItem(itemId) === 'success';
    }

    /** 成功创建新对局后消耗本次快照，续局不调用。 */
    public consumePendingBattleBuffs(items: readonly number[]) {
        /** 本局开始前的待生效列表。 */
        const previous = this._pendingBattleBuffs;
        this._pendingBattleBuffs = previous.filter(id => !items.includes(id));
        try { this.saveToLocalCache(); }
        catch (error) { this._pendingBattleBuffs = previous; throw error; }
    }
    /** 旧版本已预使用的宝图批次，仅保留迁移兼容 */
    private _pendingTreasureMapToken = '';

    /** 只供新开对局读取，续局使用自己的快照 */
    public get pendingTreasureMapToken() { return this._pendingTreasureMapToken; }

    /** 宝图仅能在当前对局使用，立即开启寻宝定位 */
    public useTreasureMap() {
        if (!app.combatData.isBattleFlowActive) return false;
        return app.combatData.useBattleItem(TREASURE_MAP_ITEM_ID) === 'success';
    }

    /** 本局快照成功保存后确认绑定，旧存档不会消费后来使用的新宝图 */
    public acknowledgeTreasureMap(token: string) {
        if (token === '' || token !== this._pendingTreasureMapToken) return;
        this._pendingTreasureMapToken = '';
        try { this.saveToLocalCache(); }
        catch (error) {
            this._pendingTreasureMapToken = token;
            throw error;
        }
    }
    /** 普通消耗品按物品编号叠加的实际库存 */
    private _consumableCounts: Record<string, number> = Object.create(null);

    /** 当前持有的复活币数量，未持有时库存没有对应记录 */
    public get reviveCoinCount() {
        /** 当前复活币库存记录 */
        const count = this._consumableCounts[REVIVE_COIN_ITEM_ID];
        return (count === undefined ? 0 : count) + (app.combatData.isBattleFlowActive ? app.combatData.getBattlePickupItemCount(REVIVE_COIN_ITEM_ID) : 0);
    }

    /** 扣除一枚复活币并持久化，保存失败恢复库存并抛出错误 */
    public consumeReviveCoin() {
        return app.combatData.isBattleFlowActive
            ? app.combatData.consumeBattleItem(REVIVE_COIN_ITEM_ID)
            : this.consumeConsumableItem(REVIVE_COIN_ITEM_ID);
    }

    /** 扣除账号已有消耗品，局内新增道具由战斗库存优先处理 */
    public consumeConsumableItem(itemId: number) {
        /** 保存失败时需要恢复的原有数量 */
        const count = this._consumableCounts[itemId];
        if (count === undefined) return false;
        if (count === 1) delete this._consumableCounts[itemId];
        else this._consumableCounts[itemId] = count - 1;
        try { this.saveToLocalCache(); }
        catch (error) { this._consumableCounts[itemId] = count; throw error; }
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        return true;
    }

    /** 汇总消耗品配置中的实际库存，碎片读取角色现有数量 */
    public getConsumableItems() {
        /** 各角色实际持有的碎片数量 */
        const counts = { ...this._consumableCounts };
        for (const hero of this.heroList) {
            /** 角色对应的碎片物品编号 */
            const itemId = app.heroRuntimeData.getHeroRuntime(hero.heroId).fragmentItemId;
            counts[itemId] = hero.fragmentCount;
        }
        /** 当前消耗品配置表，库存仅展示有效配置中的物品 */
        const table = app.dataConfig.getTable<Record<string, { itemType: string }>>('consumableData');
        /** 已持有的可叠加物品列表 */
        const items: { itemId: number; count: number }[] = [];
        for (const key of Object.keys(table)) {
            /** 对应配置物品的实际数量 */
            const count = counts[key];
            if (count > 0) items.push({ itemId: Number(key), count });
        }
        return items;
    }

    /** 发放消耗品，碎片沿用角色入口，其他物品叠加并持久化 */
    public addConsumableItem(itemId: number, count: number) {
        /** 本次发放物品的消耗品配置 */
        const row = app.dataConfig.getTable<Record<string, { itemType: string }>>('consumableData')[String(itemId)];
        if (row === undefined || !Number.isSafeInteger(count) || count <= 0) {
            throw new Error(`[UserModel] 消耗品发放数据非法: itemId=${itemId}, count=${count}`);
        }
        if (row.itemType === 'fragment') {
            app.heroDataSystem.addHeroFragments(itemId, count);
        } else if (row.itemType === 'randomFragment') {
            /** 实际角色碎片池；随机片不等同指定角色片。 */
            const fragments = Object.entries(app.dataConfig.getTable<Record<string, { itemType: string }>>('consumableData'))
                .filter(([, item]) => item.itemType === 'fragment').map(([id]) => Number(id));
            if (fragments.length === 0) throw new Error('[UserModel] 随机角色碎片池为空');
            for (let index = 0; index < count; index++) {
                app.heroDataSystem.addHeroFragments(fragments[Math.floor(Math.random() * fragments.length)], 1);
            }
        } else {
            /** 发放前的库存记录，未持有的物品没有记录 */
            const previous = this._consumableCounts[itemId];
            /** 本次发放后的叠加数量 */
            const total = (previous === undefined ? 0 : previous) + count;
            if (!Number.isSafeInteger(total)) throw new Error(`[UserModel] 消耗品数量超出安全整数范围: itemId=${itemId}`);
            this._consumableCounts[itemId] = total;
            try {
                this.saveToLocalCache();
            } catch (error) {
                if (previous === undefined) delete this._consumableCounts[itemId];
                else this._consumableCounts[itemId] = previous;
                throw error;
            }
            app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        }
        this.requestItemCloudSave();
    }

    /** 校验并复制外部消耗品存档，旧版本缺少该字段时初始化空库存 */
    private cloneConsumableCounts(data: Record<string, number> | undefined) {
        /** 与外部存档隔离的库存副本 */
        const counts: Record<string, number> = Object.create(null);
        if (data !== undefined) {
            if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error('[UserModel] 消耗品库存存档非法');
            for (const [key, count] of Object.entries(data)) {
                if (!Number.isSafeInteger(Number(key)) || Number(key) <= 0 || String(Number(key)) !== key || !Number.isSafeInteger(count) || count <= 0) {
                    throw new Error(`[UserModel] 消耗品库存存档非法: itemId=${key}, count=${count}`);
                }
                counts[key] = count;
            }
        }
        return counts;
    }
    /** 账号天赋进度，和金币一起写入本地与云端快照 */
    public readonly talent = new TalentData(
        () => app.dataConfig.getTable<Record<string, TalentRow>>('talentData'),
        price => this.purchaseTalent(price),
        () => this._gold,
    );

    /** 扣费与进化进度一次保存，失败时回滚金币并暴露错误 */
    private purchaseTalent(price: number) {
        this._gold -= price;
        try {
            this.saveToLocalCache();
        } catch (error) {
            this._gold += price;
            throw error;
        }
    }

    /** 保存成功后再发送通知，界面异常不会撤销已经落盘的进化 */
    public evolveTalent(level: number) {
        /** 本次天赋进化结果 */
        const result = this.talent.evolve(level);
        if (result === 'success') {
            app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
            this.reportIaaItemChange(2, '金币', '天赋进化', this._gold);
        }
        return result;
    }

    /** 每日签到进度与奖励纳入同一份本地及云端快照 */
    public readonly dailySign = new DailySignData(
        () => app.dataConfig.getTable<Record<string, DailySignRow>>('dailySignData'),
        (itemId, count) => this.grantDailySignReward(itemId, count),
    );
    /** 每日商城统一接入本地与云端用户快照 */
    public readonly dailyShop = new DailyShopData(
        <T>(name: string) => app.dataConfig.getTable<Record<string, T>>(name),
        () => this.saveToLocalCache(),
        () => this._gold,
        (itemId, count, price, weapon) => this.purchaseDailyShopGoods(itemId, count, price, weapon),
        () => app.dataConfig.getTable('gameRules')['1'].shopRefreshLimit,
    );
    /** 装备数据统一接入本地及云端用户快照 */
    public readonly equipment = new EquipmentData(
        () => app.dataConfig.getTable<Record<string, EquipmentRow>>('equipmentData'),
        (itemsAdded = false) => {
            this.saveToLocalCache();
            if (itemsAdded) this.requestItemCloudSave();
            app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        },
        (grade) => app.equipmentGrowthData.getGrowth(grade),
        (attributes) => app.combatPowerWeightData.calculate(attributes),
    );
    /** 用户缓存版本 */
    private static readonly CACHE_VERSION = 1;

    /** 用户缓存键 */
    private static readonly CACHE_KEY = 'snapshot';

    /** 全局本地缓存管理器 */
    private _localCacheMgr: LocalCacheMgr = null;
    /** 当前同步调用链是否已经安排物品变更云同步 */
    private _itemCloudSavePending = false;

    /** 是否尚未成功进入过首局游戏 */
    private _isFirstGameEntry: boolean = true;

    /** 是否已完成新手教程 */
    private _hasCompletedTutorial: boolean = false;

    /** 首局教程弹窗是否已经关闭 */
    private _hasClosedTutorialHelp: boolean = false;

    /** 是否已经上报过新手教程开始 */
    private _hasReportedTutorialStart: boolean = false;
    /** 第一关结算引导结束是否已经上报 */
    private _hasReportedTutorialFinish = false;

    /** 启动界面三个功能教程已展示的位标记 */
    private _homeTutorialShownMask = 0;

    /** 查询指定功能教程是否已经展示 */
    public hasShownHomeTutorial(flag: 1 | 2 | 4) {
        return (this._homeTutorialShownMask & flag) !== 0;
    }

    /** 玩家点击高亮入口，或展示满三秒后点击空白处关闭时持久化完成记录 */
    public markHomeTutorialShown(flag: 1 | 2 | 4) {
        /** 保存失败时恢复本次展示前的记录 */
        const previousMask = this._homeTutorialShownMask;
        this._homeTutorialShownMask |= flag;
        try {
            this.saveToLocalCache();
        } catch (error) {
            this._homeTutorialShownMask = previousMask;
            throw error;
        }
    }

    /** 是否需要按游戏基础规则初始化新用户 */
    private _needInitializeNewUserByGameRules: boolean = false;

    /** IAA 日志统计数据 */
    private _iaaStatistics: IaaStatisticsCacheData = null;

    /**玩家金币*/
    private _gold: number = 0;

    /**设置玩家金币*/
    public set gold(val: number) {
        if (this._trainingBusy || this._trainingFrozen) throw new Error('[训练] 金币写入冻结');
        this._gold = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
    }
    /**获取玩家金币*/
    public get gold(): number {
        return this._gold;
    }

    /** 增加金币并上报产出流水 */
    public addGold(gold: number, getWay: string) {
        if (!Number.isInteger(gold) || gold <= 0) {
            throw new Error(`[UserModel] 增加金币数量非法: gold=${gold}`);
        }
        this.gold = this._gold + gold;
        this.reportIaaItemChange(1, '金币', getWay, this._gold);
    }

    /** 消耗金币并上报消耗流水 */
    public consumeGold(gold: number, useWay: string) {
        if (!Number.isInteger(gold) || gold <= 0 || gold > this._gold) {
            throw new Error(`[UserModel] 消耗金币数量非法: gold=${gold}, current=${this._gold}`);
        }
        this.gold = this._gold - gold;
        this.reportIaaItemChange(2, '金币', useWay, this._gold);
    }

    /** 复用现有金币、装备及角色碎片入口，保存时已包含签到进度 */
    private grantDailySignReward(itemId: number, count: number) {
        if (itemId === 501) {
            this.addGold(count, '每日签到');
        } else if (app.dataConfig.getTable('equipmentData')[String(itemId)] !== undefined) {
            this.equipment.addItem(itemId, count);
        } else {
            this.addConsumableItem(itemId, count);
        }
        this.requestItemCloudSave();
    }

    /** 发放已校验的任务活跃奖励，沿用金币、装备及消耗品入口 */
    public grantTaskActivityReward(itemId: number, count: number) {
        if (itemId === 501) {
            this.addGold(count, '任务活跃奖励');
        } else if (app.dataConfig.getTable('equipmentData')[String(itemId)] !== undefined) {
            this.equipment.addItem(itemId, count);
        } else {
            this.addConsumableItem(itemId, count);
        }
    }

    /** 商城扣费与商品一起保存，发奖异常时显式回滚扣费并抛出 */
    private purchaseDailyShopGoods(itemId: number, count: number, price: number, weapon?: EquipmentReward) {
        this._gold -= price;
        try {
            if (weapon !== undefined) {
                if (weapon.itemId !== itemId) throw new Error('[UserModel] 陈列武器与购买商品不一致');
                this.equipment.addRewardItems(Array.from({ length: count }, () => weapon));
            } else if (app.dataConfig.getTable('equipmentData')[String(itemId)] !== undefined) {
                if (app.dataConfig.getTable('equipmentData')[String(itemId)].itemType === 'weapon') {
                    throw new Error('[UserModel] 购买武器缺少陈列快照');
                }
                this.equipment.addItem(itemId, count, 'shop');
            } else {
                this.addConsumableItem(itemId, count);
            }
        } catch (error) {
            this._gold += price;
            throw error;
        }
        app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
        this.reportIaaItemChange(2, '金币', '每日商城购买', this._gold);
        app.taskSystem.recordTaskProgressByAdd('dailyShopBuy', 'all', 1);
        this.requestItemCloudSave();
    }

    /** 强化材料未持有时数量为零，库存沿用普通消耗品存档 */
    public getEnhanceMaterialCount(itemId: number) {
        /** 当前库存，未持有的物品没有记录 */
        const count = this._consumableCounts[itemId];
        return count === undefined ? 0 : count;
    }

    /** 界面与扣费共用本次费用，金币排在材料之前，满级没有费用 */
    public getEquipmentEnhanceCosts(uid: number) {
        /** 现有品质对应的金币费用 */
        const gold = this.equipment.getEnhanceCost(uid);
        if (gold === null) return null;
        return [
            { itemId: 501, count: gold },
            ...app.equipmentGrowthData.getEnhanceMaterialCosts(this.equipment.getInstance(uid).enhanceLevel + 1),
        ];
    }

    /** 装备等级、金币和材料在同一次存档中提交，保存失败时一起回滚 */
    public enhanceEquipment(uid: number) {
        /** 界面和实际扣除共用的完整费用 */
        const costs = this.getEquipmentEnhanceCosts(uid);
        if (costs === null) return 'MAX_LEVEL';
        /** 保留既有金币不足提示的优先级 */
        const goldCost = costs[0].count;
        if (this._gold < goldCost) return 'INSUFFICIENT_GOLD';
        /** 除金币外的材料费用 */
        const materials = costs.slice(1);
        for (const material of materials) {
            if (this.getEnhanceMaterialCount(material.itemId) < material.count) return 'INSUFFICIENT_MATERIAL';
        }
        /** 发生提交异常时恢复的金币余额 */
        const previousGold = this._gold;
        /** 保留材料原记录，回滚时区分零库存和不存在的键 */
        const previousCounts = materials.map(material => this._consumableCounts[material.itemId]);
        /** 数据层返回的本次强化结果 */
        let result: ReturnType<EquipmentData['enhance']>;
        try {
            result = this.equipment.enhance(uid, this._gold, amount => {
                this._gold -= amount;
                for (const material of materials) {
                    /** 扣除后的剩余库存，零库存不写入存档 */
                    const remaining = this.getEnhanceMaterialCount(material.itemId) - material.count;
                    if (remaining === 0) delete this._consumableCounts[material.itemId];
                    else this._consumableCounts[material.itemId] = remaining;
                }
            }, () => this.saveToLocalCache());
        } catch (error) {
            this._gold = previousGold;
            for (let index = 0; index < materials.length; index++) {
                /** 本次回滚的材料编号 */
                const itemId = materials[index].itemId;
                if (previousCounts[index] === undefined) delete this._consumableCounts[itemId];
                else this._consumableCounts[itemId] = previousCounts[index];
            }
            throw error;
        }
        if (result === 'SUCCESS') {
            app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
            app.taskSystem.recordTaskProgressByAdd('equipEnhance', 'all', 1);
        }
        if (result === 'SUCCESS' && goldCost > 0) {
            app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
            this.reportIaaItemChange(2, '金币', '装备强化', this._gold);
        }
        return result;
    }

    /** 累计强化材料按勾玉定价折算，与基础价值及强化勾玉统一折现 */
    public getEquipmentSalvageGold(uid: number) {
        /** 待分解装备实例 */
        const item = this.equipment.getInstance(uid);
        /** 装备的初始强化等级配置 */
        const row = this.equipment.getRow(item.itemId);
        /** 强化材料的勾玉定价 */
        const materials = app.dataConfig.getTable<Record<string, { currencyType: string; price: number }>>('consumableData');
        /** 已消耗强化材料折算的勾玉总额 */
        let materialGold = 0;
        /** 每个已完成强化的目标等级 */
        for (let level = row.initEnhanceLevel + 1; level <= item.enhanceLevel; level++) {
            /** 当前目标等级消耗的材料费用 */
            for (const cost of app.equipmentGrowthData.getEnhanceMaterialCosts(level)) {
                /** 当前材料的物品定价 */
                const material = materials[String(cost.itemId)];
                if (material.currencyType !== 'gold' || !Number.isSafeInteger(material.price) || material.price < 0) {
                    throw new Error(`[UserModel] 强化材料回收定价非法: itemId=${cost.itemId}, price=${material.price}`);
                }
                materialGold += material.price * cost.count;
            }
        }
        /** 高于装备初始等级才算已强化，系统赠送的初始等级不算付费升级。 */
        const multiplier = item.enhanceLevel > row.initEnhanceLevel
            ? app.gameRulesConfig.salvageMultiplier : app.gameRulesConfig.salvageUnenhancedMultiplier;
        return this.equipment.getSalvageGold(uid, multiplier, materialGold);
    }

    /** 装备删除与回收金币同步保存，再统一通知金币变化 */
    public decomposeEquipment(uid: number) {
        /** 本次装备回收金币 */
        const gold = this.getEquipmentSalvageGold(uid);
        if (!Number.isSafeInteger(this._gold + gold)) {
            throw new Error(`[UserModel] 分解后金币数量非法: gold=${this._gold}, salvageGold=${gold}`);
        }
        this._gold += gold;
        try {
            this.equipment.remove(uid);
        } catch (error) {
            this._gold -= gold;
            throw error;
        }
        if (gold > 0) {
            app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
            this.reportIaaItemChange(1, '金币', '装备分解', this._gold);
        }
        return gold;
    }

    /** 玩家体力，启动前按默认上限满体力，规则加载后以 maxStamina 校准 */
    private _physical: {physical: number, maxPhysical: number,time:number} = {physical: 120, maxPhysical: 120,time:0};
    /**设置玩家体力*/
    public set physical(val: {physical: number, maxPhysical: number,time:number}) {
        if (this.trainingWriteBlocked) throw new Error('[训练] 体力写入冻结');
        /** 修改前的体力数量 */
        const previousPhysical = this._physical.physical;
        this._physical = {
            physical: Math.max(0, val.physical | 0),
            maxPhysical: this._physical.maxPhysical,
            time: Math.max(0, val.time | 0),
        };
        this.saveToLocalCache();
        app.notification.emit(AppEventType.GAME_UPDATE_PHYSICAL);
        if (this._physical.physical > previousPhysical) {
            this.reportIaaItemChange(1, '体力', '启动', this._physical.physical);
        }
    }
    /**获取玩家体力*/
    public get physical(): {physical: number, maxPhysical: number,time:number} {
        return this._physical;
    }

    /** 获取 IAA 日志统计数据 */
    public get iaaStatistics() {
        return this._iaaStatistics;
    }

    /** 按北京时间更新当日登录统计，返回数据是否发生变化 */
    public updateIaaLoginStatistics(nowMs: number) {
        /** 当前北京时间日期 */
        const today = this.getChinaDateText(nowMs);
        if (this._iaaStatistics === null) {
            this._iaaStatistics = {
                registerTime: Math.floor(nowMs / 1000),
                lastLoginDate: today,
                continuousLoginDays: 1,
                totalAd: 0,
                dayAdDate: today,
                dayAd: 0,
            };
            this.saveToLocalCache();
            return true;
        }
        if (this._iaaStatistics.lastLoginDate === today) {
            return false;
        }
        /** 上次登录日期与今天相隔的自然日数 */
        const elapsedDay = this.getDateIntervalDay(this._iaaStatistics.lastLoginDate, today);
        this._iaaStatistics.continuousLoginDays = elapsedDay === 1
            ? this._iaaStatistics.continuousLoginDays + 1
            : 1;
        this._iaaStatistics.lastLoginDate = today;
        if (this._iaaStatistics.dayAdDate !== today) {
            this._iaaStatistics.dayAdDate = today;
            this._iaaStatistics.dayAd = 0;
        }
        this.saveToLocalCache();
        return true;
    }

    /** 记录一次完整观看广告 */
    public recordIaaRewardedAd(nowMs: number) {
        if (this._iaaStatistics === null) {
            throw new Error('[UserModel] IAA 登录统计尚未初始化');
        }
        /** 当前北京时间日期 */
        const today = this.getChinaDateText(nowMs);
        if (this._iaaStatistics.dayAdDate !== today) {
            this._iaaStatistics.dayAdDate = today;
            this._iaaStatistics.dayAd = 0;
        }
        this._iaaStatistics.totalAd = this._iaaStatistics.totalAd + 1;
        this._iaaStatistics.dayAd = this._iaaStatistics.dayAd + 1;
        this.saveToLocalCache();
    }

    /** 获取北京时间日期文本 */
    private getChinaDateText(nowMs: number) {
        const chinaDate = new Date(nowMs + 8 * 60 * 60 * 1000);
        return chinaDate.toISOString().slice(0, 10);
    }

    /** 计算两个日期文本相隔的自然日数 */
    private getDateIntervalDay(fromDate: string, toDate: string) {
        const fromTime = Date.parse(`${fromDate}T00:00:00Z`);
        const toTime = Date.parse(`${toDate}T00:00:00Z`);
        if (!Number.isFinite(fromTime) || !Number.isFinite(toTime)) {
            throw new Error(`[UserModel] IAA 登录日期格式非法: from=${fromDate}, to=${toDate}`);
        }
        return Math.floor((toTime - fromTime) / (24 * 60 * 60 * 1000));
    }

    /** 增加玩家体力 */
    public addPhysical(physical: number, getWay: string) {
        if (this.trainingWriteBlocked) throw new Error('[训练] 体力写入冻结');
        if (!Number.isInteger(physical) || physical <= 0) {
            throw new Error(`[UserModel] 增加体力数量非法: physical=${physical}`);
        }
        this._physical = {
            physical: Math.max(0, this._physical.physical + (physical | 0)),
            maxPhysical: this._physical.maxPhysical,
            time: this._physical.time,
        };
        this.saveToLocalCache();
        app.notification.emit(AppEventType.GAME_UPDATE_PHYSICAL);
        this.reportIaaItemChange(1, '体力', getWay, this._physical.physical);
    }

    /** GM 增加体力，不产生正式日志 */
    public addPhysicalByGm(physical: number) {
        if (this.trainingWriteBlocked) throw new Error('[训练] 体力写入冻结');
        this._physical = {
            physical: Math.max(0, this._physical.physical + (physical | 0)),
            maxPhysical: this._physical.maxPhysical,
            time: this._physical.time,
        };
        this.saveToLocalCache();
        app.notification.emit(AppEventType.GAME_UPDATE_PHYSICAL);
    }

    /** 消耗玩家体力 */
    public tryConsumePhysical(physical: number, useWay: string = '关卡') {
        if (this.trainingWriteBlocked) return false;
        if (this._physical.physical < physical) {
            return false;
        }
        /** 消耗后的当前体力 */
        const nextPhysical = this._physical.physical - physical;
        /** 消耗前是否已达到自然恢复阈值 */
        const wasPhysicalFull = this._physical.physical >= this._physical.maxPhysical;
        /** 消耗后的恢复时间戳 */
        const nextRecoverTime = wasPhysicalFull && nextPhysical < this._physical.maxPhysical
            ? Math.floor(Date.now() / 1000)
            : this._physical.time;
        this.physical = {
            physical: nextPhysical,
            maxPhysical: this._physical.maxPhysical,
            time: nextRecoverTime,
        };
        this.reportIaaItemChange(2, '体力', useWay, nextPhysical);
        return true;
    }

    /** 上报金币或体力数量变化 */
    private reportIaaItemChange(changeType: 1 | 2, itemName: '金币' | '体力', way: string, changeNum: number) {
        app.iaaMgr.reportItemChangeLog(changeType, itemName, way, changeNum).catch((error) => {
            console.warn(`[UserModel] 道具变化日志上报失败: item=${itemName}, way=${way}`, error);
        });
    }

    /**当前使用的英雄*/
    private _useHeroId: number = 1;
    /** 开发试用只覆盖运行时选择，不写入账号的出战或展示字段。 */
    private _trialHeroId = 0;
    /** 主动试用后仍允许单独切换头像，恢复战斗不覆盖头像。 */
    private _trialDisplayHeroId = 0;
    /** 仅在首关城市续局期间覆盖运行角色，不写入账号快照。 */
    public cityResumeHeroId = 0;
    /** 两位出战角色共用同一个首关新局偏好。 */
    private _cityLoadout: 'rifle' | 'shotgun' | 'smg' | 'hmg';

    public get cityLoadout() {
        return this._cityLoadout || 'rifle';
    }

    /** 只记录基础配装选择，不修改物品、金币或当前战斗档。 */
    public selectCityLoadout(value: 'rifle' | 'shotgun' | 'smg' | 'hmg') {
        if (!['rifle', 'shotgun', 'smg', 'hmg'].includes(value) || !this._localCacheMgr
            || this.trainingWriteBlocked || !app.heroDataSystem.isHeroUnlocked(this.useHeroId)) return false;
        if (this.cityLoadout === value) return true;
        /** 保存失败时维持原选择。 */
        const previous = this._cityLoadout;
        this._cityLoadout = value;
        try {
            this.saveToLocalCache();
            return true;
        } catch (error) {
            this._cityLoadout = previous;
            console.warn('[UserModel] 首关配装保存失败', error);
            return false;
        }
    }
    /**设置当前使用的英雄*/
    public set useHeroId(val: number) {
        // 旧续局可能在角色系统就绪前恢复战斗，只从账号记录判断二号是否已获得。
        if (val === 2 && app.developmentAccess === true && !this._heroList.some(hero => hero.heroId === 2 && hero.unlocked)) {
            this._trialHeroId = val;
        } else {
            this._trialHeroId = 0;
            this._useHeroId = val;
            this.saveToLocalCache();
        }
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /** 主动出战时一次保存战斗与大厅选择，续局恢复仍只修改战斗角色。 */
    public deployHero(heroId: number) {
        if (this.trainingWriteBlocked || this.cityResumeHeroId || !app.heroDataSystem.canDeployHero(heroId)) return false;
        if (app.heroDataSystem.isHeroUnlocked(heroId)) {
            /** 正式出战保存失败时，原有试用和账号选择都保持不变。 */
            const previous = [this._useHeroId, this._displayHeroId];
            this._useHeroId = this._displayHeroId = heroId;
            try {
                this.saveToLocalCache();
            } catch (error) {
                [this._useHeroId, this._displayHeroId] = previous;
                throw error;
            }
            this._trialHeroId = this._trialDisplayHeroId = 0;
        } else {
            this._trialHeroId = this._trialDisplayHeroId = heroId;
        }
        app.notification.emit(AppEventType.UPDATE_HERO_DISPLAY_EVENT);
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        return true;
    }
    /**获取当前使用的英雄*/
    public get useHeroId(): number {
        return this.cityResumeHeroId || (this._trialHeroId && app.developmentAccess === true ? this._trialHeroId : this._useHeroId);
    }

    /**当前启动页展示的英雄*/
    private _displayHeroId: number = 1;
    /**设置当前启动页展示的英雄*/
    public set displayHeroId(val: number) {
        this._trialDisplayHeroId = 0;
        this._displayHeroId = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_DISPLAY_EVENT);
    }
    /**获取当前启动页展示的英雄*/
    public get displayHeroId(): number {
        return this._trialDisplayHeroId && app.developmentAccess === true ? this._trialDisplayHeroId : this._displayHeroId;
    }

    /**当前玩家额外解锁的属性槽位数*/
    private _unlockedExtraAttributeSlotCount: number = 0;
    /**增加当前玩家额外解锁的属性槽位数*/
    public addUnlockedAttributeSlot(count: number) {
        /** 增加后的额外属性槽位数 */
        const nextExtraSlotCount = this._unlockedExtraAttributeSlotCount + Math.max(0, count | 0);
        this._unlockedExtraAttributeSlotCount = Math.min(BATTLE_ENTRY_SLOT_CAPACITY, nextExtraSlotCount);
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /**获取当前玩家可用属性槽位总数*/
    public get unlockedAttributeSlot(): number {
        if (app.directPlayMgr.isActive) {
            return BATTLE_ENTRY_SLOT_CAPACITY;
        }
        return Math.min(
            BATTLE_ENTRY_SLOT_CAPACITY,
            app.gameRulesConfig.defaultAttributeSlotCount + this._unlockedExtraAttributeSlotCount,
        );
    }
    /**当前玩家额外解锁的武器槽位数*/
    private _unlockedExtraWeaponSlotCount: number = 0;
    /**增加当前玩家额外解锁的武器槽位数*/
    public addUnlockedWeaponSlot(count: number) {
        /** 增加后的额外武器槽位数 */
        const nextExtraSlotCount = this._unlockedExtraWeaponSlotCount + Math.max(0, count | 0);
        this._unlockedExtraWeaponSlotCount = Math.min(BATTLE_WEAPON_SLOT_CAPACITY, nextExtraSlotCount);
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /** 根据已领取任务奖励同步永久授权 */
    public syncClaimedTaskRewardAuthorization(
        attributeSlotCount: number,
        weaponSlotCount: number,
        entryIdList: number[],
        weaponEntryIdList: number[],
        colorAffixIdList: number[],
        shopUpgradeEntryKeyList: string[],
    ) {
        /** 校准后的额外属性槽位数 */
        const syncedAttributeSlotCount = Math.max(0, Math.min(BATTLE_ENTRY_SLOT_CAPACITY, attributeSlotCount | 0));
        /** 校准后的额外武器槽位数 */
        const syncedWeaponSlotCount = Math.max(0, Math.min(BATTLE_WEAPON_SLOT_CAPACITY, weaponSlotCount | 0));
        if (syncedAttributeSlotCount === this._unlockedExtraAttributeSlotCount
            && syncedWeaponSlotCount === this._unlockedExtraWeaponSlotCount
            && this.isNumberListEqual(this._unlockedExtraEntryIdList, entryIdList)
            && this.isNumberListEqual(this._unlockedExtraWeaponEntryIdList, weaponEntryIdList)
            && this.isNumberListEqual(this._unlockedColorAffixIdList, colorAffixIdList)
            && this.isStringListEqual(this._unlockedExtraShopUpgradeEntryKeyList, shopUpgradeEntryKeyList)) {
            return;
        }
        this._unlockedExtraAttributeSlotCount = syncedAttributeSlotCount;
        this._unlockedExtraWeaponSlotCount = syncedWeaponSlotCount;
        this._unlockedExtraEntryIdList = entryIdList.slice();
        this._unlockedExtraWeaponEntryIdList = weaponEntryIdList.slice();
        this._unlockedColorAffixIdList = colorAffixIdList.slice();
        this._unlockedExtraShopUpgradeEntryKeyList = shopUpgradeEntryKeyList.slice();
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /**获取当前玩家可用武器槽位总数*/
    public get unlockedWeaponSlot(): number {
        if (app.directPlayMgr.isActive) {
            return BATTLE_WEAPON_SLOT_CAPACITY;
        }
        return Math.min(
            BATTLE_WEAPON_SLOT_CAPACITY,
            app.gameRulesConfig.defaultWeaponSlotCount + this._unlockedExtraWeaponSlotCount,
        );
    }

    /** 当前玩家额外解锁属性词条池 */
    private _unlockedExtraEntryIdList: number[] = [];

    /** 当前玩家额外解锁武器词条池 */
    private _unlockedExtraWeaponEntryIdList: number[] = [];

    /** 当前玩家已解锁彩词条池 */
    private _unlockedColorAffixIdList: number[] = [];

    /** 当前玩家额外解锁局外属性列表 */
    private _unlockedExtraShopUpgradeEntryKeyList: string[] = [];

    /** 当前玩家任务进度结果 */
    private _taskProgressMap: { [taskId: number]: PlayerTaskProgressData } = Object.create(null);

    /** 当前周期状态，与任务进度一起保存 */
    public taskCycleData: TaskCycleData = {
        weeklyLoginDayList: [],
        daily: { period: 0, point: 0, claimedTierList: [] },
        weekly: { period: 0, point: 0, claimedTierList: [] },
    };

    /** 地图最高已解锁关卡映射 */
    private _mapHighestUnlockedLevelMap: Map<string, number> = new Map();

    /** 已通关关卡编号集合 */
    private _clearedMapIdSet: Set<number> = new Set();

    /**玩家英雄局外养成数据*/
    private _heroList: PlayerHeroData[] = [
        {
            heroId: 1,
            unlocked: true,
            outGameLevel: 0,
            fragmentCount: 0,
            attributeUpgradeList: [],
        },
    ];

    /**设置玩家英雄局外养成数据*/
    public set heroList(val: PlayerHeroData[]) {
        this._heroList = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /**获取玩家英雄局外养成数据*/
    public get heroList(): PlayerHeroData[] {
        return this._heroList;
    }

    /** 获取当前玩家额外解锁属性词条池 */
    public get unlockedExtraEntryIdList() {
        return this._unlockedExtraEntryIdList;
    }

    /** 设置当前玩家额外解锁属性词条池 */
    public set unlockedExtraEntryIdList(val: number[]) {
        this._unlockedExtraEntryIdList = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 获取当前玩家额外解锁武器词条池 */
    public get unlockedExtraWeaponEntryIdList() {
        return this._unlockedExtraWeaponEntryIdList;
    }

    /** 设置当前玩家额外解锁武器词条池 */
    public set unlockedExtraWeaponEntryIdList(val: number[]) {
        this._unlockedExtraWeaponEntryIdList = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 获取当前玩家已解锁彩词条池 */
    public get unlockedColorAffixIdList() {
        return this._unlockedColorAffixIdList;
    }

    /** 解锁指定彩词条 */
    public unlockColorAffix(affixId: number) {
        /** 彩词条编号 */
        const safeAffixId = affixId | 0;
        if (safeAffixId <= 0) {
            throw new Error(`[UserModel] 彩词条编号非法: affixId=${safeAffixId}`);
        }
        if (this._unlockedColorAffixIdList.indexOf(safeAffixId) >= 0) {
            return;
        }
        this._unlockedColorAffixIdList.push(safeAffixId);
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 获取当前玩家额外解锁局外属性列表 */
    public get unlockedExtraShopUpgradeEntryKeyList() {
        return this._unlockedExtraShopUpgradeEntryKeyList;
    }

    /** 设置当前玩家额外解锁局外属性列表 */
    public set unlockedExtraShopUpgradeEntryKeyList(val: string[]) {
        this._unlockedExtraShopUpgradeEntryKeyList = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 获取当前玩家任务进度结果 */
    public get taskProgressMap() {
        return this._taskProgressMap;
    }

    /** 设置当前玩家任务进度结果 */
    public set taskProgressMap(val: { [taskId: number]: PlayerTaskProgressData }) {
        this._taskProgressMap = val;
        this.saveToLocalCache();
    }

    /** 获取地图最高已解锁关卡 */
    public getMapHighestUnlockedLevel(mapKey: string) {
        /** 已记录最高已解锁关卡 */
        const highestUnlockedLevel = this._mapHighestUnlockedLevelMap.get(mapKey);
        if (highestUnlockedLevel === undefined) {
            return 1;
        }
        return highestUnlockedLevel;
    }

    /** 解锁地图指定关卡 */
    public unlockMapLevel(mapKey: string, level: number) {
        /** 当前已记录最高已解锁关卡 */
        const highestUnlockedLevel = this.getMapHighestUnlockedLevel(mapKey);
        if (level <= highestUnlockedLevel) {
            return;
        }
        this._mapHighestUnlockedLevelMap.set(mapKey, level);
        this.saveToLocalCache();
    }

    /** 批量更新各地图最高已解锁关卡，仅在数据变化时保存一次缓存 */
    public unlockMapLevelList(mapHighestUnlockedLevelRecord: { [mapKey: string]: number }) {
        /** 是否存在新的解锁记录 */
        let hasNewUnlockedLevel = false;
        /** 地图稳定键列表 */
        const mapKeyList = Object.keys(mapHighestUnlockedLevelRecord);

        for (let i = 0; i < mapKeyList.length; i++) {
            /** 当前地图稳定键 */
            const mapKey = mapKeyList[i];
            /** 目标最高已解锁关卡 */
            const targetHighestUnlockedLevel = mapHighestUnlockedLevelRecord[mapKey];
            /** 当前已记录最高已解锁关卡 */
            const highestUnlockedLevel = this.getMapHighestUnlockedLevel(mapKey);

            if (targetHighestUnlockedLevel > highestUnlockedLevel) {
                this._mapHighestUnlockedLevelMap.set(mapKey, targetHighestUnlockedLevel);
                hasNewUnlockedLevel = true;
            }
        }

        if (hasNewUnlockedLevel) {
            this.saveToLocalCache();
        }
    }

    /** 记录关卡通关并返回本次是否为首次通关 */
    public recordMapClear(mapId: number) {
        if (!Number.isInteger(mapId) || mapId <= 0) {
            throw new Error(`[UserModel] 通关关卡编号非法: mapId=${mapId}`);
        }
        if (this._clearedMapIdSet.has(mapId)) {
            return false;
        }
        this._clearedMapIdSet.add(mapId);
        this.saveToLocalCache();
        return true;
    }

    /** 查询实际通关记录，不把解锁关卡或击杀进度当成通关。 */
    public hasClearedMap(mapId: number) {
        return this._clearedMapIdSet.has(mapId);
    }

    /** 获取历史最高通关关卡编号 */
    public get highestClearedMapId() {
        /** 历史最高通关关卡编号 */
        let highestClearedMapId = 0;
        this._clearedMapIdSet.forEach((mapId) => {
            if (mapId > highestClearedMapId) {
                highestClearedMapId = mapId;
            }
        });
        return highestClearedMapId;
    }

    /**背景音乐状态*/
    private _isMusic: boolean = true;
    /**设置背景音乐状态*/
    public set isMusic(val: boolean) {
        this._isMusic = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.MSG_UPDATE_ISMUSIC);
    }
    /**获取背景音乐状态*/
    public get isMusic(): boolean {
        return this._isMusic;
    }

    /**音效状态*/
    private _isSound: boolean = true;
    /**设置音效状态*/
    public set isSound(val: boolean) {
        this._isSound = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.MSG_UPDATE_ISEFFECT);
    }
    /**获取音效状态*/
    public get isSound(): boolean {
        return this._isSound;
    }
    /**震动状态*/
    private _isVibration: boolean = true;
    /**设置震动状态*/
    public set isVibration(val: boolean) {
        this._isVibration = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.MSG_UPDATE_ISVIBRATION);
    }
    /**获取震动状态*/
    public get isVibration(): boolean {
        return this._isVibration;
    }

    /** 自动摇杆状态 */
    private _isJoystickAuto: boolean = false;
    /** 设置自动摇杆状态 */
    public set isJoystickAuto(val: boolean) {
        this._isJoystickAuto = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.MSG_UPDATE_JOYSTICK_MODE, this._isJoystickAuto);
    }
    /** 获取自动摇杆状态 */
    public get isJoystickAuto(): boolean {
        return this._isJoystickAuto;
    }

    /** 主动技能自动施法状态 */
    private _isCastModeAuto: boolean = true;
    /** 设置主动技能自动施法状态 */
    public set isCastModeAuto(val: boolean) {
        this._isCastModeAuto = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.MSG_UPDATE_CAST_MODE, this._isCastModeAuto);
    }
    /** 获取主动技能自动施法状态 */
    public get isCastModeAuto(): boolean {
        return this._isCastModeAuto;
    }

    /** 技能栏是否显示在右侧 */
    private _isSkillLayoutOpen: boolean = true;
    /** 设置技能栏布局位置 */
    public set isSkillLayoutOpen(val: boolean) {
        this._isSkillLayoutOpen = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.MSG_UPDATE_SKILL_LAYOUT, this._isSkillLayoutOpen);
    }
    /** 获取技能栏是否显示在右侧 */
    public get isSkillLayoutOpen(): boolean {
        return this._isSkillLayoutOpen;
    }

    /**玩家关卡*/
    private _level: number = 1;
    /***设置玩家关卡*/
    public set level(val: number) {
        this._level = val;
        this.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_LEVEL_RECORD_EVENT);
    }
    /**获取玩家关卡*/
    public get level(): number {
        return this._level;
    }

    /** 从本地缓存恢复用户数据 */
    public loadFromLocalCache(localCacheMgr: LocalCacheMgr) {
        if (this._trainingBusy) throw new Error('[训练] 事务中禁止重载');
        this._initialAccount = null;
        this._trainingFrozen = true;
        this._localCacheMgr = localCacheMgr;
        this._needInitializeNewUserByGameRules = !localCacheMgr.has(LocalCacheModule.USER, UserModel.CACHE_KEY);
        /** 默认缓存快照 */
        const defaultSnapshot = this.createDefaultCacheSnapshot();
        /** 当前缓存快照 */
        const cacheSnapshot = localCacheMgr.getObject<UserCacheSnapshot>(
            LocalCacheModule.USER,
            UserModel.CACHE_KEY,
            defaultSnapshot,
        );

        if (cacheSnapshot.progress && cacheSnapshot.progress.training !== undefined
            && (cacheSnapshot.version !== UserModel.CACHE_VERSION || !this.isSnapshotStructValid(cacheSnapshot)
            || !Number.isSafeInteger(cacheSnapshot.progress.gold) || cacheSnapshot.progress.gold < 0)) {
            throw new Error('[训练] 账号结构或金币异常，保留原档');
        }
        if (cacheSnapshot.version !== UserModel.CACHE_VERSION) {
            this._trainingFrozen = false;
            this._needInitializeNewUserByGameRules = true;
            console.warn(
                `[UserModel] 本地缓存版本不匹配，已重置为默认值: version=${cacheSnapshot.version}, expected=${UserModel.CACHE_VERSION}`,
            );
            this.saveSnapshotToLocalCache(defaultSnapshot);
            return;
        }
        if (!this.isSnapshotStructValid(cacheSnapshot)) {
            this._trainingFrozen = false;
            this._needInitializeNewUserByGameRules = true;
            console.warn('[UserModel] 本地缓存结构非法，已重置为默认值');
            this.saveSnapshotToLocalCache(defaultSnapshot);
            return;
        }

        this._loadedSnapshot = cacheSnapshot;
        this.applySettingCacheData(cacheSnapshot.setting);
        /** 全部用户数据恢复完成后再保存零级装备清理结果 */
        const equipmentReset = this.applyProgressCacheData(cacheSnapshot.progress);
        this.applyIaaStatisticsCacheData(cacheSnapshot.iaaStatistics);
        /** 迁移历史教程标记，全部进度加载完成后统一保存 */
        const tutorialMigrated = this.applyTutorialCacheData(cacheSnapshot);
        this._trainingFrozen = false;
        if (equipmentReset || tutorialMigrated) this.saveSnapshotToLocalCache(this.buildCacheSnapshot());
    }

    /** 本地与云存档共用教程迁移，已进入正式流程的历史用户不重跑第0关 */
    private applyTutorialCacheData(cacheSnapshot: UserCacheSnapshot) {
        if (cacheSnapshot.homeTutorialCompletedMask !== undefined) {
            this._homeTutorialShownMask = cacheSnapshot.homeTutorialCompletedMask;
        } else {
            /** 旧版最后弹出的教程可能在玩家关闭游戏前尚未看完 */
            const shownMask = cacheSnapshot.homeTutorialShownMask === undefined ? 0 : cacheSnapshot.homeTutorialShownMask;
            // 教程按顺序展示，保留前面已关闭的项目，将最后弹出的一项恢复为待完成。
            this._homeTutorialShownMask = shownMask >= 4 ? shownMask & 3 : shownMask >= 2 ? shownMask & 1 : 0;
        }
        this._hasCompletedTutorial = cacheSnapshot.hasCompletedTutorial !== false
            || cacheSnapshot.hasCompletedFirstGameEntry === true || this._level > 1
            || this._clearedMapIdSet.size > 0 || this._mapHighestUnlockedLevelMap.size > 0;
        this._isFirstGameEntry = cacheSnapshot.hasCompletedFirstGameEntry === false && !this._hasCompletedTutorial;
        this._hasClosedTutorialHelp = cacheSnapshot.hasClosedTutorialHelp === true || this._hasCompletedTutorial;
        // 显式未上报的首局账号不能因跳过第0关而被误标为已上报。
        this._hasReportedTutorialStart = cacheSnapshot.hasReportedTutorialStart === true
            || (cacheSnapshot.hasReportedTutorialStart === undefined && this._hasCompletedTutorial);
        // 历史教程已完整上报的账号不重复计数；跳过教程但尚未上报开始的账号保留待上报状态。
        this._hasReportedTutorialFinish = cacheSnapshot.hasReportedTutorialFinish === undefined
            ? this._hasCompletedTutorial && this._hasReportedTutorialStart : cacheSnapshot.hasReportedTutorialFinish;
        return (cacheSnapshot.hasCompletedTutorial === false && this._hasCompletedTutorial)
            || (cacheSnapshot.homeTutorialCompletedMask === undefined && cacheSnapshot.homeTutorialShownMask !== undefined);
    }

    /** 按游戏基础规则同步全局体力阈值，并初始化新用户默认数值 */
    public applyGameRules(gameRules: GameRulesConfig) {
        this._physical.maxPhysical = gameRules.maxStamina;
        if (!this._needInitializeNewUserByGameRules) {
            return;
        }
        /** 加载和应用规则之间若已出现主档，不能把它当成初始化产物。 */
        const fresh = this._localCacheMgr.emptyAtStartup;
        if (fresh && this._localCacheMgr.has(LocalCacheModule.USER, UserModel.CACHE_KEY)) {
            throw new Error('[训练] 初始化期间已出现账号记录');
        }
        this._gold = gameRules.defaultGold;
        this._physical = {
            physical: gameRules.maxStamina,
            maxPhysical: gameRules.maxStamina,
            time: 0,
        };
        this._unlockedExtraAttributeSlotCount = 0;
        this._unlockedExtraWeaponSlotCount = 0;
        this._needInitializeNewUserByGameRules = false;
        this.saveToLocalCache();
        if (fresh) this._initialAccount = this.buildCacheSnapshot();
    }

    /** 游戏规则之后、登录之前只有任务初始化可补齐周期和任务行。 */
    public takeInitialAccount() {
        /** 一次性消费，登录失败、离线或稍后手动同步不能沿用旧证据。 */
        const initial = this._initialAccount;
        this._initialAccount = null;
        if (!initial || !this._localCacheMgr.emptyAtStartup || this._localCacheMgr.hasBattleRecords()) return null;
        /** 任务初始化已完成，后续等待期间连任务变化也不能覆盖。 */
        const current = this.buildCacheSnapshot();
        /** 首次周期仅允许自动登录进度，任何领取或其他任务积累都视为已有进度。 */
        const cycle = this.taskCycleData;
        if (cycle.weeklyLoginDayList.length > 1 || cycle.daily.point || cycle.weekly.point
            || cycle.daily.claimedTierList.length || cycle.weekly.claimedTierList.length) return null;
        for (const task of Object.values(current.progress.taskProgressMap)) {
            if (task.claimedStageIdList.length || task.isFinished) return null;
            if (task.progressValue === 0) continue;
            /** 登录任务由配置确定，不依赖固定任务编号。 */
            const row = app.dataConfig.getTable<Record<string, { eventKey: string }>>('taskData')[task.taskId];
            if (!row || row.eventKey !== 'dailyLogin' || task.progressValue !== 1) return null;
        }
        initial.progress.taskProgressMap = current.progress.taskProgressMap;
        initial.progress.taskCycleData = current.progress.taskCycleData;
        const raw = JSON.stringify(current);
        if (raw !== JSON.stringify(initial) || raw !== this._localCacheMgr.getString(LocalCacheModule.USER, UserModel.CACHE_KEY)) return null;
        // 只有本次启动能拿到恢复方法，外部不能自行构造初始快照授权覆盖。
        return (snapshot: UserCacheSnapshot, serialize: (value: unknown) => string) =>
            this.restoreInitialTraining(snapshot, raw, serialize);
    }

    /** 首次同账号恢复。先在隔离模型中完整重放，原文落盘核实后再发布。 */
    private restoreInitialTraining(snapshot: UserCacheSnapshot, initial: string, serialize: (value: unknown) => string) {
        this.validateCloudCacheSnapshot(snapshot);
        if (!initial || !snapshot.progress.training || !this._localCacheMgr.emptyAtStartup
            || this._localCacheMgr.hasBattleRecords() || JSON.stringify(this.buildCacheSnapshot()) !== initial
            || this._localCacheMgr.getString(LocalCacheModule.USER, UserModel.CACHE_KEY) !== initial) {
            throw new Error('[训练] 初始账号证据已失效');
        }
        /** 隔离解析，装备或任务等子记录异常不能部分污染当前账号。 */
        const staged = new UserModel();
        staged.restoreAccountFields(snapshot);
        if (serialize(staged.buildCacheSnapshot()) !== serialize(snapshot)) throw new Error('[训练] 云档不能完整重放');
        this._trainingFrozen = true;
        const committed = this._localCacheMgr.commitTraining(initial, JSON.stringify(snapshot));
        if (!committed) {
            this._trainingFrozen = false;
            throw new Error('[训练] 首次恢复未写入，保留原档');
        }
        this.restoreAccountFields(snapshot);
        this._trainingFrozen = false;
        this._trainingPublishing = true;
        try {
            this.emitCloudCacheAppliedEvents();
        } catch (error) {
            console.warn('[训练] 首次恢复已落盘，刷新通知异常', error);
        } finally {
            this._trainingPublishing = false;
        }
    }

    /** 单次恢复全部账号子模块，不执行扣费和奖励逻辑。 */
    private restoreAccountFields(snapshot: UserCacheSnapshot) {
        this._loadedSnapshot = snapshot;
        this.applySettingCacheData(snapshot.setting);
        this.applyProgressCacheData(snapshot.progress);
        this.applyIaaStatisticsCacheData(snapshot.iaaStatistics);
        this.applyTutorialCacheData(snapshot);
    }

    /** 是否需要直接进入首局战斗 */
    public get isFirstGameEntry() {
        return this._isFirstGameEntry;
    }

    /** 首局战斗成功进入后固化首局完成状态 */
    public completeFirstGameEntry() {
        if (!this._isFirstGameEntry) {
            return;
        }
        this._isFirstGameEntry = false;
        this.saveToLocalCache();
    }

    /** 是否已经完成新手教程 */
    public get hasCompletedTutorial() {
        return this._hasCompletedTutorial;
    }

    /** 首局教程完成后固化新手教程完成状态 */
    public completeTutorial() {
        if (this._hasCompletedTutorial) {
            return;
        }
        this._hasCompletedTutorial = true;
        this.saveToLocalCache();
    }

    /** 记录首局教程弹窗已经关闭 */
    public markTutorialHelpClosed() {
        if (this._hasClosedTutorialHelp) {
            return;
        }
        this._hasClosedTutorialHelp = true;
        this.saveToLocalCache();
    }

    /** 是否已经上报过新手教程开始 */
    public get hasReportedTutorialStart() {
        return this._hasReportedTutorialStart;
    }

    /** 固化新手教程开始已上报状态 */
    public markTutorialStartReported() {
        if (this._hasReportedTutorialStart) {
            return;
        }
        this._hasReportedTutorialStart = true;
        this.saveToLocalCache();
    }

    /** 是否已经上报第一关引导结束 */
    public get hasReportedTutorialFinish() {
        return this._hasReportedTutorialFinish;
    }

    /** 第一关完成结算后固化引导结束已上报状态 */
    public markTutorialFinishReported() {
        this._hasReportedTutorialFinish = true;
        this.saveToLocalCache();
    }

    /** 主动保存当前用户数据到本地缓存 */
    public saveToLocalCache() {
        if (!this._localCacheMgr) {
            return;
        }
        this.saveSnapshotToLocalCache(this.buildCacheSnapshot());
    }

    /** 同一次同步发奖、扣费与领取状态更新完成后上传一次，避免交易中途上传及重复请求 */
    public requestItemCloudSave() {
        if (this._itemCloudSavePending) return;
        this._itemCloudSavePending = true;
        Promise.resolve().then(() => {
            this._itemCloudSavePending = false;
            return app.iaaMgr.reportCloudSave();
        }).catch((error) => {
            console.warn('[UserModel] 物品入库或领取购买后的云存档同步失败', error);
        });
    }

    /** 计时恢复必须在变更内存前识别跨实例的未决凭据。 */
    public get trainingWriteBlocked(): boolean {
        return this._trainingBusy || this._trainingFrozen
            || !!this._localCacheMgr && this._localCacheMgr.has(LocalCacheModule.USER, 'trainingPending');
    }

    /** 尚无本地训练的旧实例也不能导出已被其他实例替换的余额。 */
    private checkTrainingSync() {
        if (this.trainingWriteBlocked) throw new Error('[训练] 禁止同步未确认快照');
        if (this._training !== undefined) this.trainingSource.read();
        else if (this._localCacheMgr) {
            const raw = this._localCacheMgr.getString(LocalCacheModule.USER, UserModel.CACHE_KEY);
            if (raw && JSON.parse(raw).progress.training !== undefined) throw new Error('[训练] 账号已更新，请重载');
        }
    }

    /** 导出完整用户存档快照 */
    public exportCacheSnapshot() {
        this.checkTrainingSync();
        return this.buildCacheSnapshot();
    }

    /** 写入前校验云端存档，避免异常库存造成进度部分应用 */
    public validateCloudCacheSnapshot(cacheSnapshot: UserCacheSnapshot) {
        this.checkTrainingSync();
        if (cacheSnapshot.saveEpoch !== GAME_SAVE_EPOCH) {
            throw new Error(`[UserModel] 云端存档清档批次不匹配: epoch=${cacheSnapshot.saveEpoch}`);
        }
        if (cacheSnapshot.version !== UserModel.CACHE_VERSION) {
            throw new Error(
                `[UserModel] 云端存档版本不匹配: version=${cacheSnapshot.version}, expected=${UserModel.CACHE_VERSION}`,
            );
        }
        if (!this.isSnapshotStructValid(cacheSnapshot)) {
            throw new Error('[UserModel] 云端存档结构非法');
        }
        this.cloneConsumableCounts(cacheSnapshot.progress.consumableCounts);
        if (cacheSnapshot.progress.training !== undefined) {
            new TrainingModel(this.trainingSource.catalog, cacheSnapshot.progress.training, cacheSnapshot.progress.gold);
        }
    }

    /** 应用云端完整用户存档并统一刷新依赖界面 */
    public applyCloudCacheSnapshot(cacheSnapshot: UserCacheSnapshot) {
        this.validateCloudCacheSnapshot(cacheSnapshot);
        if (this._training !== undefined || cacheSnapshot.progress.training !== undefined) {
            this.trainingSource.read();
            if (JSON.stringify(cacheSnapshot.progress.training) !== JSON.stringify(this._training)
                || cacheSnapshot.progress.gold !== this._gold) throw new Error('[训练] 云端冲突，保留本地记录');
        }
        this._loadedSnapshot = cacheSnapshot;
        this.applySettingCacheData(cacheSnapshot.setting);
        this.applyProgressCacheData(cacheSnapshot.progress);
        this.applyIaaStatisticsCacheData(cacheSnapshot.iaaStatistics);
        this.applyTutorialCacheData(cacheSnapshot);
        this.saveSnapshotToLocalCache(this.buildCacheSnapshot());
        this.emitCloudCacheAppliedEvents();
    }

    /** 广播云端存档应用后的数据刷新事件 */
    private emitCloudCacheAppliedEvents() {
        app.notification.emit(AppEventType.MSG_UPDATE_ISMUSIC);
        app.notification.emit(AppEventType.MSG_UPDATE_ISEFFECT);
        app.notification.emit(AppEventType.MSG_UPDATE_ISVIBRATION);
        app.notification.emit(AppEventType.MSG_UPDATE_JOYSTICK_MODE, this._isJoystickAuto);
        app.notification.emit(AppEventType.MSG_UPDATE_CAST_MODE, this._isCastModeAuto);
        app.notification.emit(AppEventType.MSG_UPDATE_SKILL_LAYOUT, this._isSkillLayoutOpen);
        app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
        app.notification.emit(AppEventType.GAME_UPDATE_PHYSICAL);
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        app.notification.emit(AppEventType.UPDATE_HERO_DISPLAY_EVENT);
        app.notification.emit(AppEventType.UPDATE_LEVEL_RECORD_EVENT);
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
    }

    /** 按当前商店配置修正历史局外属性等级 */
    public normalizeShopUpgradeLevelsByConfig(dataConfig: DataConfig) {
        /** 属性键对应的最高升级等级 */
        const maxLevelByEntryKey: Map<string, number> = new Map();
        /** 当前商店完整配置列表 */
        const shopUpgradeConfigList = buildShopUpgradeConfigList(dataConfig);
        for (let i = 0; i < shopUpgradeConfigList.length; i++) {
            /** 当前商店升级配置 */
            const shopUpgradeConfig = shopUpgradeConfigList[i];
            maxLevelByEntryKey.set(shopUpgradeConfig.entryKey, shopUpgradeConfig.levelConfigList.length);
        }

        /** 是否已修正历史等级 */
        let hasNormalizedLevel = false;
        for (let heroIndex = 0; heroIndex < this._heroList.length; heroIndex++) {
            /** 当前英雄局外数据 */
            const heroData = this._heroList[heroIndex];
            for (let upgradeIndex = 0; upgradeIndex < heroData.attributeUpgradeList.length; upgradeIndex++) {
                /** 当前局外属性升级数据 */
                const attributeUpgradeData = heroData.attributeUpgradeList[upgradeIndex];
                /** 当前属性配置最高等级 */
                const maxLevel = maxLevelByEntryKey.get(attributeUpgradeData.entryKey);
                if (maxLevel === undefined || attributeUpgradeData.level <= maxLevel) {
                    continue;
                }
                attributeUpgradeData.level = maxLevel;
                hasNormalizedLevel = true;
            }
        }

        if (hasNormalizedLevel) {
            this.saveToLocalCache();
        }
    }

    /** 生成默认缓存快照 */
    private createDefaultCacheSnapshot(): UserCacheSnapshot {
        return {
            saveEpoch: GAME_SAVE_EPOCH,
            version: UserModel.CACHE_VERSION,
            hasCompletedFirstGameEntry: false,
            hasCompletedTutorial: false,
            hasClosedTutorialHelp: false,
            hasReportedTutorialStart: false,
            hasReportedTutorialFinish: false,
            homeTutorialCompletedMask: 0,
            setting: {
                isMusic: true,
                isSound: true,
                isVibration: true,
                isJoystickAuto: false,
                isCastModeAuto: true,
                isSkillLayoutOpen: true,
            },
            progress: {
                highestEndlessWave: 0,
                talentLevel: 0,
                gold: 0,
                physical: { physical: this._physical.maxPhysical, time: 0 },
                useHeroId: 1,
                displayHeroId: 1,
                unlockedExtraAttributeSlotCount: 0,
                unlockedExtraWeaponSlotCount: 0,
                heroList: [
                    {
                        heroId: 1,
                        unlocked: true,
                        outGameLevel: 0,
                        fragmentCount: 0,
                        attributeUpgradeList: [],
                    },
                ],
                unlockedExtraEntryIdList: [],
                unlockedExtraWeaponEntryIdList: [],
                unlockedColorAffixIdList: [],
                unlockedExtraShopUpgradeEntryKeyList: [],
                taskProgressMap: Object.create(null),
                mapHighestUnlockedLevelRecord: Object.create(null),
                clearedMapIdList: [],
                level: 1,
            },
            iaaStatistics: undefined,
        };
    }

    /** 构建当前缓存快照 */
    private buildCacheSnapshot(): UserCacheSnapshot {
        return {
            ...this._loadedSnapshot,
            saveEpoch: GAME_SAVE_EPOCH,
            version: UserModel.CACHE_VERSION,
            hasCompletedFirstGameEntry: !this._isFirstGameEntry,
            hasCompletedTutorial: this._hasCompletedTutorial,
            hasClosedTutorialHelp: this._hasClosedTutorialHelp,
            hasReportedTutorialStart: this._hasReportedTutorialStart,
            hasReportedTutorialFinish: this._hasReportedTutorialFinish,
            homeTutorialCompletedMask: this._homeTutorialShownMask,
            setting: {
                ...(this._loadedSnapshot && this._loadedSnapshot.setting),
                isMusic: this._isMusic,
                isSound: this._isSound,
                isVibration: this._isVibration,
                isJoystickAuto: this._isJoystickAuto,
                isCastModeAuto: this._isCastModeAuto,
                isSkillLayoutOpen: this._isSkillLayoutOpen,
            },
            progress: {
                ...(this._loadedSnapshot && this._loadedSnapshot.progress),
                ...(this._training === undefined ? {} : { training: JSON.parse(JSON.stringify(this._training)) }),
                equipment: this.equipment.snapshot(),
                highestEndlessWave: this._highestEndlessWave,
                endlessFreeEntryDate: this._endlessFreeEntryDate,
                pendingTreasureMapToken: this._pendingTreasureMapToken,
                balanceV2Migrated: this._balanceV2Migrated,
                pendingBattleBuffs: this._pendingBattleBuffs.slice(),
                consumableCounts: { ...this._consumableCounts },
                dailyShop: this.dailyShop.snapshot(),
                dailySign: this.dailySign.snapshot(),
                talentLevel: this.talent.level,
                ...(this._cityLoadout ? { cityLoadout: this._cityLoadout } : {}),
                gold: this._gold,
                physical: {
                    physical: this._physical.physical,
                    time: this._physical.time,
                },
                useHeroId: this._useHeroId,
                displayHeroId: this._displayHeroId,
                unlockedExtraAttributeSlotCount: this._unlockedExtraAttributeSlotCount,
                unlockedExtraWeaponSlotCount: this._unlockedExtraWeaponSlotCount,
                heroList: this.cloneHeroList(this._heroList),
                unlockedExtraEntryIdList: this._unlockedExtraEntryIdList.slice(),
                unlockedExtraWeaponEntryIdList: this._unlockedExtraWeaponEntryIdList.slice(),
                unlockedColorAffixIdList: this._unlockedColorAffixIdList.slice(),
                unlockedExtraShopUpgradeEntryKeyList: this._unlockedExtraShopUpgradeEntryKeyList.slice(),
                taskProgressMap: this.cloneTaskProgressMap(this._taskProgressMap),
                taskCycleData: {
                    weeklyLoginDayList: this.taskCycleData.weeklyLoginDayList.slice(),
                    daily: { ...this.taskCycleData.daily, claimedTierList: this.taskCycleData.daily.claimedTierList.slice() },
                    weekly: { ...this.taskCycleData.weekly, claimedTierList: this.taskCycleData.weekly.claimedTierList.slice() },
                },
                mapHighestUnlockedLevelRecord: this.buildMapHighestUnlockedLevelRecord(),
                clearedMapIdList: Array.from(this._clearedMapIdSet).sort((leftMapId, rightMapId) => leftMapId - rightMapId),
                level: this._level,
            },
            iaaStatistics: this._iaaStatistics === null ? undefined : { ...this._iaaStatistics },
        };
    }

    /** 应用设置缓存 */
    private applySettingCacheData(settingCacheData: UserSettingCacheData) {
        this._isMusic = settingCacheData.isMusic === true;
        this._isSound = settingCacheData.isSound === true;
        this._isVibration = settingCacheData.isVibration === true;
        this._isJoystickAuto = settingCacheData.isJoystickAuto === true;
        this._isCastModeAuto = settingCacheData.isCastModeAuto !== false;
        this._isSkillLayoutOpen = settingCacheData.isSkillLayoutOpen !== false;
    }

    /** 应用进度缓存 */
    private applyProgressCacheData(progressCacheData: UserProgressCacheData) {
        /** 兼容旧存档缺失纪录，外部存档数值非法时直接暴露 */
        const highestEndlessWave = progressCacheData.highestEndlessWave;
        if (highestEndlessWave !== undefined && (!Number.isSafeInteger(highestEndlessWave) || highestEndlessWave < 0)) {
            throw new Error('[UserModel] 无尽最高完成波次存档非法');
        }
        this._highestEndlessWave = highestEndlessWave === undefined ? 0 : highestEndlessWave;
        /** 仅兼容旧存档缺失字段，非法日期明确暴露。 */
        const endlessDate = progressCacheData.endlessFreeEntryDate;
        if (endlessDate !== undefined && (!Number.isSafeInteger(endlessDate) || endlessDate < 0)) {
            throw new Error('[UserModel] 无尽免费次数存档日期非法');
        }
        this._endlessFreeEntryDate = endlessDate === undefined ? 0 : endlessDate;
        /** 旧用户存档没有待生效宝图 */
        const treasureMapToken = progressCacheData.pendingTreasureMapToken;
        if (progressCacheData.balanceV2Migrated !== undefined && typeof progressCacheData.balanceV2Migrated !== 'boolean') throw new Error('[UserModel] v2迁移状态非法');
        this._balanceV2Migrated = progressCacheData.balanceV2Migrated === true;
        /** 只迁移旧版本缺失字段，非法增益列表显式报错。 */
        const pendingBuffs = progressCacheData.pendingBattleBuffs;
        if (pendingBuffs !== undefined && (!Array.isArray(pendingBuffs) || new Set(pendingBuffs).size !== pendingBuffs.length
            || pendingBuffs.some(id => ![20008, 20009, 20010, 20011].includes(id)))) throw new Error('[UserModel] 下场增益存档非法');
        this._pendingBattleBuffs = pendingBuffs === undefined ? [] : pendingBuffs.slice();
        if (treasureMapToken !== undefined && typeof treasureMapToken !== 'string') throw new Error('[UserModel] 待生效宝图批次非法');
        this._pendingTreasureMapToken = treasureMapToken === undefined ? '' : treasureMapToken;
        this._consumableCounts = this.cloneConsumableCounts(progressCacheData.consumableCounts);
        this.talent.restore(progressCacheData.talentLevel);
        /** 无偏好或不支持的配装沿用基础步枪。 */
        const loadout = progressCacheData.cityLoadout;
        this._cityLoadout = ['rifle', 'shotgun', 'smg', 'hmg'].includes(loadout) ? loadout : undefined;
        this._training = progressCacheData.training === undefined ? undefined : JSON.parse(JSON.stringify(progressCacheData.training));
        this.dailySign.restore(progressCacheData.dailySign);
        this.dailyShop.restore(progressCacheData.dailyShop);
        /** 本次恢复是否清理了旧版零级装备 */
        const equipmentReset = this.equipment.restore(progressCacheData.equipment);
        this._gold = Number.isSafeInteger(progressCacheData.gold) && progressCacheData.gold >= 0
            ? progressCacheData.gold : Math.max(0, progressCacheData.gold | 0);
        /** 固定最大体力值 */
        const maxPhysical = this._physical.maxPhysical;
        this._physical = {
            physical: Math.max(0, progressCacheData.physical.physical | 0),
            maxPhysical,
            time: Math.max(0, progressCacheData.physical.time | 0),
        };
        this._trialHeroId = this._trialDisplayHeroId = 0;
        this._useHeroId = Math.max(1, progressCacheData.useHeroId | 0);
        this._displayHeroId = progressCacheData.displayHeroId === undefined
            ? this._useHeroId
            : Math.max(1, progressCacheData.displayHeroId | 0);
        if (progressCacheData.unlockedExtraAttributeSlotCount !== undefined) {
            this._unlockedExtraAttributeSlotCount = Math.max(0, Math.min(BATTLE_ENTRY_SLOT_CAPACITY, progressCacheData.unlockedExtraAttributeSlotCount | 0));
            this._unlockedExtraWeaponSlotCount = Math.max(0, Math.min(BATTLE_WEAPON_SLOT_CAPACITY, (progressCacheData.unlockedExtraWeaponSlotCount as number) | 0));
        } else {
            this._unlockedExtraAttributeSlotCount = 0;
            this._unlockedExtraWeaponSlotCount = 0;
        }
        this._heroList = this.cloneHeroList(progressCacheData.heroList);
        if (Array.isArray(progressCacheData.unlockedExtraEntryIdList)) {
            this._unlockedExtraEntryIdList = this.cloneNumberList(progressCacheData.unlockedExtraEntryIdList);
        } else {
            this._unlockedExtraEntryIdList = [];
        }
        if (Array.isArray(progressCacheData.unlockedExtraWeaponEntryIdList)) {
            this._unlockedExtraWeaponEntryIdList = this.cloneNumberList(progressCacheData.unlockedExtraWeaponEntryIdList);
        } else {
            this._unlockedExtraWeaponEntryIdList = [];
        }
        if (Array.isArray(progressCacheData.unlockedColorAffixIdList)) {
            this._unlockedColorAffixIdList = this.cloneNumberList(progressCacheData.unlockedColorAffixIdList);
        } else {
            this._unlockedColorAffixIdList = [];
        }
        if (Array.isArray(progressCacheData.unlockedExtraShopUpgradeEntryKeyList)) {
            this._unlockedExtraShopUpgradeEntryKeyList = this.cloneStringList(progressCacheData.unlockedExtraShopUpgradeEntryKeyList);
        } else {
            this._unlockedExtraShopUpgradeEntryKeyList = [];
        }
        this._taskProgressMap = this.cloneTaskProgressMap(progressCacheData.taskProgressMap);
        this.taskCycleData = this.cloneTaskCycleData(progressCacheData.taskCycleData);
        this.applyMapHighestUnlockedLevelRecord(progressCacheData.mapHighestUnlockedLevelRecord);
        if (Array.isArray(progressCacheData.clearedMapIdList)) {
            this._clearedMapIdSet = new Set(this.cloneNumberList(progressCacheData.clearedMapIdList));
        } else {
            /** 旧版本存档没有关卡通关记录，从空记录开始迁移 */
            this._clearedMapIdSet.clear();
        }
        this._level = Math.max(1, progressCacheData.level | 0);
        return equipmentReset;
    }

    /** 应用 IAA 日志统计缓存 */
    private applyIaaStatisticsCacheData(iaaStatistics: IaaStatisticsCacheData | undefined) {
        if (iaaStatistics === undefined) {
            this._iaaStatistics = null;
            return;
        }
        this._iaaStatistics = {
            registerTime: Math.max(0, Math.floor(iaaStatistics.registerTime)),
            lastLoginDate: String(iaaStatistics.lastLoginDate),
            continuousLoginDays: Math.max(1, iaaStatistics.continuousLoginDays | 0),
            totalAd: Math.max(0, iaaStatistics.totalAd | 0),
            dayAdDate: String(iaaStatistics.dayAdDate),
            dayAd: Math.max(0, iaaStatistics.dayAd | 0),
        };
    }

    /** 保存缓存快照 */
    private saveSnapshotToLocalCache(cacheSnapshot: UserCacheSnapshot) {
        if (this._trainingBusy || this._trainingFrozen) throw new Error('[训练] 禁止覆盖未确认快照');
        this._localCacheMgr.setObject(LocalCacheModule.USER, UserModel.CACHE_KEY, cacheSnapshot);
    }

    /** 校验缓存结构是否可用 */
    private isSnapshotStructValid(cacheSnapshot: UserCacheSnapshot) {
        if (cacheSnapshot.hasReportedTutorialFinish !== undefined && typeof cacheSnapshot.hasReportedTutorialFinish !== 'boolean') {
            throw new Error('[UserModel] 新手引导结束上报记录非法');
        }
        if (cacheSnapshot.homeTutorialCompletedMask !== undefined
            && (!Number.isInteger(cacheSnapshot.homeTutorialCompletedMask)
                || cacheSnapshot.homeTutorialCompletedMask < 0 || cacheSnapshot.homeTutorialCompletedMask > 7)) {
            throw new Error('[UserModel] 启动界面教程完成记录非法');
        }
        if (cacheSnapshot.homeTutorialShownMask !== undefined
            && (!Number.isInteger(cacheSnapshot.homeTutorialShownMask)
                || cacheSnapshot.homeTutorialShownMask < 0 || cacheSnapshot.homeTutorialShownMask > 7)) {
            throw new Error('[UserModel] 启动界面教程展示记录非法');
        }
        if (cacheSnapshot.hasCompletedFirstGameEntry !== undefined) {
            if (typeof cacheSnapshot.hasCompletedFirstGameEntry !== 'boolean') {
                return false;
            }
        }
        if (cacheSnapshot.hasCompletedTutorial !== undefined) {
            if (typeof cacheSnapshot.hasCompletedTutorial !== 'boolean') {
                return false;
            }
        }
        if (cacheSnapshot.hasClosedTutorialHelp !== undefined) {
            if (typeof cacheSnapshot.hasClosedTutorialHelp !== 'boolean') {
                return false;
            }
        }
        if (cacheSnapshot.hasReportedTutorialStart !== undefined) {
            if (typeof cacheSnapshot.hasReportedTutorialStart !== 'boolean') {
                return false;
            }
        }
        if (!cacheSnapshot.setting) {
            return false;
        }
        if (!cacheSnapshot.progress) {
            return false;
        }
        if (!cacheSnapshot.progress.physical) {
            return false;
        }
        /** 是否包含新版额外属性槽位字段 */
        const hasExtraAttributeSlotCount = cacheSnapshot.progress.unlockedExtraAttributeSlotCount !== undefined;
        /** 是否包含新版额外武器槽位字段 */
        const hasExtraWeaponSlotCount = cacheSnapshot.progress.unlockedExtraWeaponSlotCount !== undefined;
        if (hasExtraAttributeSlotCount !== hasExtraWeaponSlotCount) {
            return false;
        }
        if (hasExtraAttributeSlotCount) {
            if (!Number.isInteger(cacheSnapshot.progress.unlockedExtraAttributeSlotCount)
                || !Number.isInteger(cacheSnapshot.progress.unlockedExtraWeaponSlotCount)) {
                return false;
            }
        } else if (!Number.isInteger(cacheSnapshot.progress.unlockedAttributeSlot)
            || !Number.isInteger(cacheSnapshot.progress.unlockedWeaponSlot)) {
            return false;
        }
        if (!Array.isArray(cacheSnapshot.progress.heroList)) {
            return false;
        }
        if (cacheSnapshot.progress.unlockedExtraEntryIdList !== undefined) {
            if (!Array.isArray(cacheSnapshot.progress.unlockedExtraEntryIdList)) {
                return false;
            }
        }
        if (cacheSnapshot.progress.unlockedExtraWeaponEntryIdList !== undefined) {
            if (!Array.isArray(cacheSnapshot.progress.unlockedExtraWeaponEntryIdList)) {
                return false;
            }
        }
        if (cacheSnapshot.progress.unlockedColorAffixIdList !== undefined) {
            if (!Array.isArray(cacheSnapshot.progress.unlockedColorAffixIdList)) {
                return false;
            }
        }
        if (cacheSnapshot.progress.unlockedExtraShopUpgradeEntryKeyList !== undefined) {
            if (!Array.isArray(cacheSnapshot.progress.unlockedExtraShopUpgradeEntryKeyList)) {
                return false;
            }
        }
        if (!cacheSnapshot.progress.taskProgressMap) {
            return false;
        }
        if (cacheSnapshot.progress.mapHighestUnlockedLevelRecord !== undefined) {
            if (cacheSnapshot.progress.mapHighestUnlockedLevelRecord === null || typeof cacheSnapshot.progress.mapHighestUnlockedLevelRecord !== 'object') {
                return false;
            }
        }
        if (cacheSnapshot.progress.clearedMapIdList !== undefined
            && !Array.isArray(cacheSnapshot.progress.clearedMapIdList)) {
            return false;
        }
        if (cacheSnapshot.iaaStatistics !== undefined) {
            /** IAA 日志统计缓存 */
            const statistics = cacheSnapshot.iaaStatistics;
            if (!Number.isInteger(statistics.registerTime)
                || statistics.registerTime <= 0
                || !/^\d{4}-\d{2}-\d{2}$/.test(statistics.lastLoginDate)
                || !Number.isInteger(statistics.continuousLoginDays)
                || statistics.continuousLoginDays <= 0
                || !Number.isInteger(statistics.totalAd)
                || statistics.totalAd < 0
                || !/^\d{4}-\d{2}-\d{2}$/.test(statistics.dayAdDate)
                || !Number.isInteger(statistics.dayAd)
                || statistics.dayAd < 0) {
                return false;
            }
        }
        return true;
    }

    /** 构建地图最高已解锁关卡缓存记录 */
    private buildMapHighestUnlockedLevelRecord() {
        /** 地图最高已解锁关卡缓存记录 */
        const mapHighestUnlockedLevelRecord: { [mapKey: string]: number } = Object.create(null);
        this._mapHighestUnlockedLevelMap.forEach((highestUnlockedLevel, mapKey) => {
            mapHighestUnlockedLevelRecord[mapKey] = highestUnlockedLevel;
        });
        return mapHighestUnlockedLevelRecord;
    }

    /** 应用地图最高已解锁关卡缓存记录 */
    private applyMapHighestUnlockedLevelRecord(mapHighestUnlockedLevelRecord: { [mapKey: string]: number }) {
        this._mapHighestUnlockedLevelMap.clear();
        if (mapHighestUnlockedLevelRecord === undefined) {
            return;
        }
        /** 地图键列表 */
        const mapKeyList = Object.keys(mapHighestUnlockedLevelRecord);
        for (let i = 0; i < mapKeyList.length; i++) {
            /** 当前地图键 */
            const mapKey = mapKeyList[i];
            /** 当前地图最高已解锁关卡 */
            const highestUnlockedLevel = mapHighestUnlockedLevelRecord[mapKey] | 0;
            if (highestUnlockedLevel > 1) {
                this._mapHighestUnlockedLevelMap.set(mapKey, highestUnlockedLevel);
            }
        }
    }

    /** 克隆英雄列表 */
    private cloneHeroList(heroList: PlayerHeroData[]) {
        /** 新英雄列表 */
        const nextHeroList: PlayerHeroData[] = [];
        for (let i = 0; i < heroList.length; i++) {
            /** 当前英雄数据 */
            const heroData = heroList[i];
            // 旧存档没有碎片字段，仅在存档迁移边界补零。
            /** 当前碎片数量 */
            const fragmentCount = heroData.fragmentCount === undefined ? 0 : heroData.fragmentCount;
            if (!Number.isSafeInteger(fragmentCount) || fragmentCount < 0 ||
                !Number.isInteger(heroData.outGameLevel) || heroData.outGameLevel < 0 || heroData.outGameLevel > 5) {
                throw new Error(`[UserModel] 角色进阶存档非法: heroId=${heroData.heroId}`);
            }
            nextHeroList.push({
                heroId: heroData.heroId | 0,
                unlocked: heroData.unlocked === true,
                outGameLevel: Math.max(0, heroData.outGameLevel | 0),
                fragmentCount,
                attributeUpgradeList: this.cloneAttributeUpgradeList(heroData.attributeUpgradeList),
            });
        }
        return nextHeroList;
    }

    /** 克隆英雄属性升级列表 */
    private cloneAttributeUpgradeList(attributeUpgradeList: PlayerHeroAttributeUpgradeData[]) {
        /** 新属性升级列表 */
        const nextAttributeUpgradeList: PlayerHeroAttributeUpgradeData[] = [];
        for (let i = 0; i < attributeUpgradeList.length; i++) {
            /** 当前属性升级数据 */
            const attributeUpgradeData = attributeUpgradeList[i];
            nextAttributeUpgradeList.push({
                entryKey: String(attributeUpgradeData.entryKey),
                level: Math.max(0, attributeUpgradeData.level | 0),
            });
        }
        return nextAttributeUpgradeList;
    }

    /** 克隆字符串列表 */
    private cloneStringList(stringList: string[]) {
        /** 新字符串列表 */
        const nextStringList: string[] = [];
        for (let i = 0; i < stringList.length; i++) {
            /** 当前字符串 */
            const value = String(stringList[i]).trim();
            if (value.length <= 0) {
                continue;
            }
            nextStringList.push(value);
        }
        return nextStringList;
    }

    /** 克隆数字列表 */
    private cloneNumberList(numList: number[]) {
        /** 新数字列表 */
        const nextNumList: number[] = [];
        for (let i = 0; i < numList.length; i++) {
            nextNumList.push(numList[i] | 0);
        }
        return nextNumList;
    }

    /** 判断两个数字列表是否完全一致 */
    private isNumberListEqual(leftList: number[], rightList: number[]) {
        if (leftList.length !== rightList.length) {
            return false;
        }
        for (let i = 0; i < leftList.length; i++) {
            if (leftList[i] !== rightList[i]) {
                return false;
            }
        }
        return true;
    }

    /** 判断两个字符串列表是否完全一致 */
    private isStringListEqual(leftList: string[], rightList: string[]) {
        if (leftList.length !== rightList.length) {
            return false;
        }
        for (let i = 0; i < leftList.length; i++) {
            if (leftList[i] !== rightList[i]) {
                return false;
            }
        }
        return true;
    }

    /** 复制周期状态，旧存档缺失字段时迁移，损坏数据显式报错 */
    private cloneTaskCycleData(data: TaskCycleData | undefined): TaskCycleData {
        if (data === undefined) {
            return {
                weeklyLoginDayList: [],
                daily: { period: 0, point: 0, claimedTierList: [] },
                weekly: { period: 0, point: 0, claimedTierList: [] },
            };
        }
        /** 隔离数组引用后的周期存档 */
        const result = {} as TaskCycleData;
        for (const type of ['daily', 'weekly'] as const) {
            /** 外部存档中的单个周期 */
            const cycle = data[type];
            if (cycle === undefined || !Number.isSafeInteger(cycle.period) || cycle.period < 0
                || !Number.isSafeInteger(cycle.point) || cycle.point < 0 || !Array.isArray(cycle.claimedTierList)
                || cycle.claimedTierList.some(tier => !Number.isInteger(tier) || tier < 1 || tier > 5)
                || new Set(cycle.claimedTierList).size !== cycle.claimedTierList.length) {
                throw new Error(`[UserModel] 任务周期存档非法: type=${type}`);
            }
            result[type] = { period: cycle.period, point: cycle.point, claimedTierList: cycle.claimedTierList.slice() };
        }
        /** 旧存档缺少周登录日期时从本次登录开始记录 */
        const loginDays = data.weeklyLoginDayList === undefined ? [] : data.weeklyLoginDayList;
        if (!Array.isArray(loginDays) || loginDays.length > 7 || new Set(loginDays).size !== loginDays.length
            || loginDays.some(day => !Number.isSafeInteger(day) || day < 0 || Math.floor((day - 4) / 7) !== result.weekly.period)) {
            throw new Error('[UserModel] 每周登录日期存档非法');
        }
        result.weeklyLoginDayList = loginDays.slice();
        return result;
    }

    /** 复制任务进度并隔离阶段数组 */
    private cloneTaskProgressMap(taskProgressMap: { [taskId: number]: PlayerTaskProgressData }) {
        /** 新任务进度映射 */
        const nextTaskProgressMap: { [taskId: number]: PlayerTaskProgressData } = Object.create(null);
        /** 任务编号列表 */
        const taskIdList = Object.keys(taskProgressMap);
        for (let i = 0; i < taskIdList.length; i++) {
            /** 当前任务编号 */
            const taskId = taskIdList[i];
            /** 当前任务进度 */
            const taskProgressData = taskProgressMap[taskId];
            /** 安全任务编号 */
            const safeTaskId = Math.max(0, taskProgressData.taskId | 0);
            nextTaskProgressMap[safeTaskId] = {
                taskId: safeTaskId,
                currentStageId: Math.max(0, taskProgressData.currentStageId | 0),
                progressValue: Math.max(0, taskProgressData.progressValue | 0),
                isClaimable: taskProgressData.isClaimable === true,
                claimedStageIdList: this.cloneNumberList(taskProgressData.claimedStageIdList),
                isFinished: taskProgressData.isFinished === true,
            };
        }
        return nextTaskProgressMap;
    }
}


