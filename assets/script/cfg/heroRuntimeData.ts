import { DataConfig } from './dataConfig';

/** 英雄原始配置 */
interface HeroRow {
    /** 新角色默认赠送并装备的武器物品编号 */
    defaultWeaponItemId: number;
    /** 角色碎片物品编号 */
    fragmentItemId: number;
    /** 星级成长组编号 */
    starGrowthGroupId: number;
    /** 英雄键 */
    key: string;
    /** 英雄名称 */
    name: string;
    /** 分包名 */
    bundle: string;
    /** 预制体路径 */
    prefab: string;
    /** 战斗准备中等立绘路径 */
    middlePath: string;
    /** 大立绘 Spine 预制体路径 */
    bigSpinePath: string;
    /** 战斗预览预制体路径 */
    battlePreviewPath: string;
    /** 角色头像路径 */
    headPath: string;
    /** 角色说明 */
    desc: string;
    /** 基础攻击力 */
    baseAttack: number;
    /** 基础暴击率 */
    baseCritRate: number;
    /** 基础暴击伤害 */
    baseCritDamage: number;
    /** 体积 */
    size: number;
    /** 移动速度 */
    speed: number;
    /** 生命值 */
    health: number;
    /** 每秒自然生命回复值 */
    hpRegen: number;
    /** 护甲 */
    armor: number;
    /** 经验组编号 */
    expGroupId: number;
    /** 拾取半径 */
    pickupRadius: number;
    /** 基础攻击动画速度 */
    baseAttackAnim: number;
    /** 是否启用动画剪辑驱动 */
    animation?: boolean;
    /** 是否默认解锁 */
    defaultUnlocked: boolean;
    /** 使用技能编号列表 */
    useSkill?: number[];
    /** 初始武器词条编号列表 */
    initWeapon?: number[];
}

/** 英雄经验原始配置 */
interface HeroExpRow {
    /** 经验组编号 */
    expGroupId: number;
    /** 等级 */
    level: number;
    /** 升级所需经验 */
    needExp: number;
}

/** 英雄等级运行时数据 */
export interface HeroLevelRuntime {
    /** 配置行编号 */
    rowId: number;
    /** 经验组编号 */
    expGroupId: number;
    /** 等级 */
    level: number;
    /** 升级所需经验 */
    needExp: number;
}

/** 英雄运行时数据 */
export interface HeroRuntime {
    /** 新角色默认赠送并装备的武器物品编号 */
    defaultWeaponItemId: number;
    /** 角色碎片物品编号 */
    fragmentItemId: number;
    /** 星级成长组编号 */
    starGrowthGroupId: number;
    /** 英雄编号 */
    heroId: number;
    /** 英雄键 */
    key: string;
    /** 英雄名称 */
    name: string;
    /** 分包名 */
    bundle: string;
    /** 预制体路径 */
    prefab: string;
    /** 战斗准备中等立绘路径 */
    middlePath: string;
    /** 大立绘 Spine 预制体路径 */
    bigSpinePath: string;
    /** 战斗预览预制体路径 */
    battlePreviewPath: string;
    /** 角色头像路径 */
    headPath: string;
    /** 角色说明 */
    desc: string;
    /** 基础攻击力 */
    baseAttack: number;
    /** 基础暴击率 */
    baseCritRate: number;
    /** 基础暴击伤害 */
    baseCritDamage: number;
    /** 体积 */
    size: number;
    /** 移动速度 */
    speed: number;
    /** 最大生命值 */
    health: number;
    /** 每秒自然生命回复值 */
    hpRegen: number;
    /** 护甲 */
    armor: number;
    /** 使用技能编号列表 */
    useSkillList: number[];
    /** 初始武器词条编号列表 */
    initWeaponEntryIdList: number[];
    /** 经验组编号 */
    expGroupId: number;
    /** 拾取半径 */
    pickupRadius: number;
    /** 等级配置列表 */
    levelList: HeroLevelRuntime[];
    /** 等级配置索引 */
    levelMap: Map<number, HeroLevelRuntime>;
    /** 最大等级 */
    maxLevel: number;
    /** 基础攻击动画速度 */
    baseAttackAnim: number;
    /** 是否启用动画剪辑驱动 */
    useFrameAnimation: boolean;
    /** 是否默认解锁 */
    defaultUnlocked: boolean;
}

export class HeroRuntimeData {
    /** 配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 是否已完成整理 */
    private _isReady = false;

    /** 英雄运行时索引 */
    private _heroRuntimeMap: Map<number, HeroRuntime> = new Map();

    /** 经验组运行时索引 */
    private _heroLevelRuntimeMapByExpGroup: Map<number, HeroLevelRuntime[]> = new Map();

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /** 确保运行时整理完成 */
    public async ensureInitialized(): Promise<void> {
        if (this._isReady) {
            return;
        }

        await this._dataConfig.ensureLoaded();
        this.buildRuntimeData();
        this._isReady = true;
    }

    /**
     * 获取英雄运行时数据
     * @param heroId 英雄编号，对应 heroData 表主键
     * @returns HeroRuntime 英雄运行时结构
     * - `heroId`：英雄编号
     * - `key`：英雄资源键
     * - `bundle`：英雄资源分包名
     * - `prefab`：英雄预制体路径
     * - `middlePath`：战斗准备中等立绘路径
     * - `bigSpinePath`：大立绘 Spine 预制体路径
     * - `battlePreviewPath`：角色选择战斗预览预制体路径
     * - `headPath`：角色头像路径
     * - `desc`：角色说明
     * - `baseAttack`：英雄基础攻击力
     * - `baseCritRate`：英雄基础暴击率
     * - `baseCritDamage`：英雄基础暴击伤害
     * - `speed`：英雄移动速度
     * - `health`：英雄最大生命值
     * - `hpRegen`：英雄每秒自然生命回复值
     * - `useSkillList`：英雄初始技能编号列表
     * - `expGroupId`：英雄经验组编号
     * - `levelList`：当前经验组等级配置列表
     * - `levelMap`：按等级索引的等级配置
     * - `maxLevel`：当前英雄可达到的最大等级
     */
    public getHeroRuntime(heroId: number) {
        this.ensureReady();

        /** 安全英雄编号 */
        const safeHeroId = heroId | 0;
        /** 目标英雄运行时数据 */
        const heroRuntime = this._heroRuntimeMap.get(safeHeroId);
        if (!heroRuntime) {
            throw new Error(`[HeroRuntimeData] 英雄运行时数据不存在: heroId=${safeHeroId}`);
        }
        return heroRuntime;
    }

    /**
     * 获取经验组等级列表
     * @param expGroupId 经验组编号，对应 heroData.expGroupId / expData.expGroupId
     * @returns HeroLevelRuntime[] 当前经验组的等级配置列表
     * - `rowId`：expData 配置行编号
     * - `expGroupId`：经验组编号
     * - `level`：等级
     * - `needExp`：升到下一等级所需经验
     */
    public getHeroLevelRuntimeList(expGroupId: number) {
        this.ensureReady();

        /** 安全经验组编号 */
        const safeExpGroupId = expGroupId | 0;
        /** 目标经验组等级列表 */
        const heroLevelRuntimeList = this._heroLevelRuntimeMapByExpGroup.get(safeExpGroupId);
        if (!heroLevelRuntimeList) {
            throw new Error(`[HeroRuntimeData] 英雄经验组不存在: expGroupId=${safeExpGroupId}`);
        }
        return heroLevelRuntimeList;
    }

    /**
     * 获取全部英雄运行时索引
     * @returns Map<number, HeroRuntime>
     * - key：英雄编号 heroId
     * - value：HeroRuntime 英雄运行时结构
     */
    public get heroRuntimeMap() {
        this.ensureReady();
        return this._heroRuntimeMap;
    }

    /**
     * 获取全部经验组等级索引
     * @returns Map<number, HeroLevelRuntime[]>
     * - key：经验组编号 expGroupId
     * - value：HeroLevelRuntime[] 等级配置列表
     */
    public get heroLevelRuntimeMapByExpGroup() {
        this.ensureReady();
        return this._heroLevelRuntimeMapByExpGroup;
    }

    /** 构建完整运行时缓存 */
    private buildRuntimeData() {
        /** 英雄原始配置表 */
        const heroTable = this._dataConfig.getTable<Record<string, HeroRow>>('heroData');
        /** 英雄经验原始配置表 */
        const heroExpTable = this._dataConfig.getTable<Record<string, HeroExpRow>>('expData');

        this._heroLevelRuntimeMapByExpGroup = this.buildHeroLevelRuntimeMapByExpGroup(heroExpTable);
        this._heroRuntimeMap = this.buildHeroRuntimeMap(heroTable, this._heroLevelRuntimeMapByExpGroup);
    }

    /** 构建英雄等级运行时索引 */
    private buildHeroLevelRuntimeMapByExpGroup(heroExpTable: Record<string, HeroExpRow>) {
        /** 经验组等级运行时索引 */
        const heroLevelRuntimeMapByExpGroup: Map<number, HeroLevelRuntime[]> = new Map();
        /** 经验配置键列表 */
        const heroExpRowKeyList = Object.keys(heroExpTable);
        for (let i = 0; i < heroExpRowKeyList.length; i++) {
            /** 经验配置键 */
            const heroExpRowKey = heroExpRowKeyList[i];
            /** 经验配置 */
            const heroExpRow = heroExpTable[heroExpRowKey];
            /** 配置行编号 */
            const rowId = this.parseRequiredNumber(heroExpRowKey, 'expData', heroExpRowKey, true);
            /** 经验组编号 */
            const expGroupId = this.readRequiredNumberField(heroExpRow, 'expGroupId', 'expData', heroExpRowKey);
            /** 等级 */
            const level = this.parseRequiredNumber(heroExpRow.level, 'expData', heroExpRowKey, true, 'level');
            /** 升级所需经验 */
            const needExp = this.parseRequiredNumber(heroExpRow.needExp, 'expData', heroExpRowKey, false, 'needExp');

            let heroLevelRuntimeList = heroLevelRuntimeMapByExpGroup.get(expGroupId);
            if (!heroLevelRuntimeList) {
                heroLevelRuntimeList = [];
                heroLevelRuntimeMapByExpGroup.set(expGroupId, heroLevelRuntimeList);
            }

            for (let j = 0; j < heroLevelRuntimeList.length; j++) {
                /** 当前等级配置 */
                const currentLevelRuntime = heroLevelRuntimeList[j];
                if (currentLevelRuntime.level === level) {
                    throw new Error(`[HeroRuntimeData] 英雄等级重复: table=expData, row=${heroExpRowKey}, expGroupId=${expGroupId}, level=${level}`);
                }
            }

            heroLevelRuntimeList.push({
                rowId: rowId,
                expGroupId: expGroupId,
                level: level,
                needExp: needExp,
            });
        }

        /** 经验组编号列表 */
        const expGroupIdList = Array.from(heroLevelRuntimeMapByExpGroup.keys());
        for (let i = 0; i < expGroupIdList.length; i++) {
            /** 当前经验组编号 */
            const expGroupId = expGroupIdList[i];
            /** 当前经验组等级列表 */
            const heroLevelRuntimeList = heroLevelRuntimeMapByExpGroup.get(expGroupId);
            heroLevelRuntimeList.sort((left, right) => left.level - right.level);

            for (let j = 0; j < heroLevelRuntimeList.length; j++) {
                /** 当前等级配置 */
                const currentLevelRuntime = heroLevelRuntimeList[j];
                /** 期望等级 */
                const expectedLevel = j + 1;
                if (currentLevelRuntime.level !== expectedLevel) {
                    throw new Error(`[HeroRuntimeData] 英雄等级不连续: table=expData, expGroupId=${expGroupId}, level=${currentLevelRuntime.level}, expectedLevel=${expectedLevel}`);
                }
            }
        }

        return heroLevelRuntimeMapByExpGroup;
    }

    /** 构建英雄运行时索引 */
    private buildHeroRuntimeMap(
        heroTable: Record<string, HeroRow>,
        heroLevelRuntimeMapByExpGroup: Map<number, HeroLevelRuntime[]>,
    ) {
        /** 英雄运行时索引 */
        const heroRuntimeMap: Map<number, HeroRuntime> = new Map();
        /** 英雄配置键列表 */
        const heroRowKeyList = Object.keys(heroTable);
        for (let i = 0; i < heroRowKeyList.length; i++) {
            /** 英雄配置键 */
            const heroRowKey = heroRowKeyList[i];
            /** 英雄配置 */
            const heroRow = heroTable[heroRowKey];
            /** 英雄编号 */
            const heroId = this.parseRequiredNumber(heroRowKey, 'heroData', heroRowKey, true);
            /** 经验组编号 */
            const expGroupId = this.readRequiredNumberField(heroRow, 'expGroupId', 'heroData', heroRowKey);
            /** 对应经验等级列表 */
            const heroLevelRuntimeList = heroLevelRuntimeMapByExpGroup.get(expGroupId);
            if (!heroLevelRuntimeList) {
                throw new Error(`[HeroRuntimeData] 英雄经验组不存在: table=heroData, row=${heroRowKey}, expGroupId=${expGroupId}`);
            }

            /** 等级索引 */
            const levelMap: Map<number, HeroLevelRuntime> = new Map();
            for (let j = 0; j < heroLevelRuntimeList.length; j++) {
                /** 当前等级配置 */
                const heroLevelRuntime = heroLevelRuntimeList[j];
                levelMap.set(heroLevelRuntime.level, heroLevelRuntime);
            }

            heroRuntimeMap.set(heroId, {
                heroId: heroId,
                key: String(heroRow.key),
                name: String(heroRow.name),
                bundle: String(heroRow.bundle),
                prefab: String(heroRow.prefab),
                middlePath: this.readRequiredStringField(heroRow, 'middlePath', 'heroData', heroRowKey),
                bigSpinePath: this.readRequiredStringField(heroRow, 'bigSpinePath', 'heroData', heroRowKey),
                battlePreviewPath: this.readRequiredStringField(heroRow, 'battlePreviewPath', 'heroData', heroRowKey),
                headPath: this.readRequiredStringField(heroRow, 'headPath', 'heroData', heroRowKey),
                desc: this.readRequiredStringField(heroRow, 'desc', 'heroData', heroRowKey),
                baseAttack: Number(heroRow.baseAttack),
                baseCritRate: Number(heroRow.baseCritRate),
                baseCritDamage: Number(heroRow.baseCritDamage),
                size: Number(heroRow.size),
                speed: Number(heroRow.speed),
                health: Number(heroRow.health),
                hpRegen: Number(heroRow.hpRegen),
                armor: Number(heroRow.armor),
                baseAttackAnim: Number(heroRow.baseAttackAnim),
                useFrameAnimation: heroRow.animation === true,
                defaultUnlocked: this.readRequiredBooleanField(heroRow, 'defaultUnlocked', 'heroData', heroRowKey),
                fragmentItemId: this.readRequiredNumberField(heroRow, 'fragmentItemId', 'heroData', heroRowKey),
                starGrowthGroupId: this.readRequiredNumberField(heroRow, 'starGrowthGroupId', 'heroData', heroRowKey),
                useSkillList: this.readUseSkillIdList(heroRow, 'heroData', heroRowKey),
                initWeaponEntryIdList: this.readInitWeaponEntryIdList(heroRow, 'heroData', heroRowKey),
                defaultWeaponItemId: this.readRequiredNumberField(heroRow, 'defaultWeaponItemId', 'heroData', heroRowKey),
                pickupRadius: Number(heroRow.pickupRadius),
                expGroupId: expGroupId,
                levelList: heroLevelRuntimeList,
                levelMap: levelMap,
                maxLevel: heroLevelRuntimeList[heroLevelRuntimeList.length - 1].level,
            });
        }
        return heroRuntimeMap;
    }

    /** 读取英雄技能编号列表，优先读取 useSkill 数组字段 */
    private readUseSkillIdList(
        row: object,
        tableName: string,
        rowKey: string,
    ) {
        /** 行数据键值对对象 */
        const rowRecord = row as { [key: string]: unknown };
        /** useSkill 原始值 */
        const useSkillValue = rowRecord.useSkill;
        if (Array.isArray(useSkillValue)) {
            /** 技能编号列表 */
            const useSkillList: number[] = [];
            for (let i = 0; i < useSkillValue.length; i++) {
                /** 当前技能编号 */
                const skillId = this.parseRequiredNumber(useSkillValue[i], tableName, rowKey, true, `useSkill[${i}]`);
                useSkillList.push(skillId);
            }
            return useSkillList;
        }

        /** 技能字段数据列表 */
        const skillFieldList: { order: number, fieldKey: string, skillId: number }[] = [];
        /** 字段键列表 */
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            /** 当前字段键 */
            const fieldKey = fieldKeyList[i];
            /** 字段匹配结果 */
            const matchResult = /^useSkill_(\d+)$/.exec(fieldKey.trim());
            if (!matchResult) {
                continue;
            }

            /** 原始技能编号 */
            const rawSkillId = rowRecord[fieldKey];
            if (rawSkillId === undefined || rawSkillId === null || rawSkillId === '') {
                continue;
            }

            /** 技能顺序编号 */
            const order = this.parseRequiredNumber(matchResult[1], tableName, rowKey, true, fieldKey);
            /** 技能编号 */
            const skillId = this.parseRequiredNumber(rawSkillId, tableName, rowKey, true, fieldKey);
            skillFieldList.push({
                order: order,
                fieldKey: fieldKey,
                skillId: skillId,
            });
        }

        skillFieldList.sort((left, right) => left.order - right.order);

        /** 技能编号列表 */
        const useSkillList: number[] = [];
        for (let i = 0; i < skillFieldList.length; i++) {
            /** 当前技能字段 */
            const skillField = skillFieldList[i];
            /** 期望字段顺序 */
            const expectedOrder = i + 1;
            if (skillField.order !== expectedOrder) {
                throw new Error(`[HeroRuntimeData] 技能字段序号不连续: table=${tableName}, row=${rowKey}, field=${skillField.fieldKey}, expectedOrder=${expectedOrder}, actualOrder=${skillField.order}`);
            }
            useSkillList.push(skillField.skillId);
        }
        return useSkillList;
    }

    /** 读取初始武器词条编号列表 */
    private readInitWeaponEntryIdList(
        row: object,
        tableName: string,
        rowKey: string,
    ) {
        const rowRecord = row as { [key: string]: unknown };
        const initWeaponValue = rowRecord.initWeapon;
        if (!Array.isArray(initWeaponValue)) {
            return [];
        }

        const initWeaponEntryIdList: number[] = [];
        for (let i = 0; i < initWeaponValue.length; i++) {
            const entryId = this.parseRequiredNumber(initWeaponValue[i], tableName, rowKey, true, `initWeapon[${i}]`);
            initWeaponEntryIdList.push(entryId);
        }
        return initWeaponEntryIdList;
    }

    /** 读取允许存在尾部空格的必填字符串字段 */
    private readRequiredStringField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        /** 行数据键值对象 */
        const rowRecord = row as { [key: string]: unknown };
        /** 字段键列表 */
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            /** 当前字段键 */
            const fieldKey = fieldKeyList[i];
            if (fieldKey.trim() !== fieldName) {
                continue;
            }
            /** 原始字段值 */
            const rawValue = rowRecord[fieldKey];
            if (typeof rawValue !== 'string' || rawValue.trim().length <= 0) {
                throw new Error(`[HeroRuntimeData] 配置字段不是有效字符串: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
            }
            return rawValue.trim();
        }
        throw new Error(`[HeroRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 读取允许存在尾部空格的必填数字字段 */
    private readRequiredNumberField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        /** 行数据键值对象 */
        const rowRecord = row as { [key: string]: unknown };
        /** 字段键列表 */
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            /** 当前字段键 */
            const fieldKey = fieldKeyList[i];
            if (fieldKey.trim() !== fieldName) {
                continue;
            }
            return this.parseRequiredNumber(rowRecord[fieldKey], tableName, rowKey, false, fieldName);
        }
        throw new Error(`[HeroRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 读取必填布尔字段 */
    private readRequiredBooleanField(
        row: object,
        fieldName: string,
        tableName: string,
        rowKey: string,
    ) {
        /** 行数据键值对象 */
        const rowRecord = row as { [key: string]: unknown };
        /** 字段键列表 */
        const fieldKeyList = Object.keys(rowRecord);
        for (let i = 0; i < fieldKeyList.length; i++) {
            /** 当前字段键 */
            const fieldKey = fieldKeyList[i];
            if (fieldKey.trim() !== fieldName) {
                continue;
            }
            /** 原始字段值 */
            const rawValue = rowRecord[fieldKey];
            if (typeof rawValue !== 'boolean') {
                throw new Error(`[HeroRuntimeData] 配置字段不是布尔值: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
            }
            return rawValue;
        }
        throw new Error(`[HeroRuntimeData] 配置缺少字段: table=${tableName}, row=${rowKey}, field=${fieldName}`);
    }

    /** 解析必填数字字段 */
    private parseRequiredNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        mustBePositive: boolean,
        fieldName: string = 'id',
    ) {
        /** 数值结果 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[HeroRuntimeData] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive) {
            if (numberValue <= 0) {
                throw new Error(`[HeroRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
            }
        }
        return numberValue | 0;
    }

    /** 确保当前实例已完成整理 */
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[HeroRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}

