import { DataConfig } from '../../../cfg/dataConfig';

/** 词条槽固定总上限 */
export const BATTLE_ENTRY_SLOT_CAPACITY: number = 6;

/** 武器槽固定总上限 */
export const BATTLE_WEAPON_SLOT_CAPACITY: number = 5;

/** 游戏基础规则配置行 */
interface GameRulesRow {
    /** 最大自然恢复体力阈值 */
    maxStamina: number;
    /** 自然体力恢复间隔秒数 */
    staminaRecoveryInterval: number;
    /** 新用户初始金币 */
    defaultGold: number;
    /** 局内默认免费刷新词条次数 */
    defaultAffixRerollCount: number;
    /** 每局广告刷新词条次数 */
    refreshCount: number;
    /** 每局全都要广告次数 */
    rerollCount: number;
    /** 新用户默认可用属性槽数量 */
    defaultAttributeSlotCount: number;
    /** 新用户默认可用武器槽数量 */
    defaultWeaponSlotCount: number;
    /** 广告金币奖励基数 */
    goldAdReward: number;
    /** 广告体力奖励基数 */
    physicalAdReward: number;
    /** 侧边栏每日金币奖励 */
    sidebarGoldReward: number;
    /** 本局最大复活次数 */
    maxReviveCount: number;
    /** 复活与加时后的无敌持续秒数 */
    reviveInvincibility: number;
    /** 抖音分享素材模板编号 */
    templateId: string;
    /** 已强化装备分解回收价值的百分比 */
    salvageMultiplier: number;
    /** 未强化装备分解回收基础价值的百分比 */
    salvageUnenhancedMultiplier: number;
    /** 非经验物品和宝箱共用的拾取半径 */
    itemPickupRadius: number;
    /** 常规狼相对玩家当前移速的追速倍率 */
    wolfPlayerSpeedMultiplier: number;
    /** 飞龙相对玩家当前移速的追速倍率 */
    dragonPlayerSpeedMultiplier: number;
    /** 月升追加狼相对玩家当前移速的倍率 */
    moonriseWolfPlayerSpeedMultiplier: number;
    /** 常规追速上限相对玩家基础移速的倍率 */
    chasePlayerBaseSpeedLimitMultiplier: number;
}

/** 游戏基础规则配置表 */
interface GameRulesTable {
    /** 默认规则配置行 */
    '1': GameRulesRow;
}

/** 战斗规则配置 */
export class GameRulesConfig {
    /** 全局配置表缓存中心 */
    private _dataConfig: DataConfig;

    /** 是否已完成初始化 */
    private _isReady: boolean = false;

    /** 最大自然恢复体力阈值 */
    private _maxStamina: number = 0;

    /** 自然体力恢复间隔秒数 */
    private _staminaRecoveryInterval: number = 0;

    /** 新用户初始金币 */
    private _defaultGold: number = 0;

    /** 局内默认免费刷新词条次数 */
    private _defaultAffixRerollCount: number = 0;

    /** 每局广告刷新词条次数 */
    private _refreshCount: number = 0;

    /** 每局全都要广告次数 */
    private _rerollCount: number = 0;

    /** 新用户默认可用属性槽数量 */
    private _defaultAttributeSlotCount: number = 0;

    /** 新用户默认可用武器槽数量 */
    private _defaultWeaponSlotCount: number = 0;

    /** 广告金币奖励基数 */
    private _goldAdReward: number = 0;

    /** 广告体力奖励基数 */
    private _physicalAdReward: number = 0;

    /** 侧边栏每日金币奖励 */
    private _sidebarGoldReward: number = 0;

    /** 本局最大复活次数 */
    private _maxReviveCount: number = 0;

    /** 复活与加时后的无敌持续秒数 */
    private _reviveInvincibility: number = 0;

    /** 抖音分享素材模板编号 */
    private _templateId: string = '';
    /** 已强化装备分解回收价值的百分比 */
    private _salvageMultiplier = 0;
    /** 未强化装备分解回收基础价值的百分比 */
    private _salvageUnenhancedMultiplier = 0;
    /** 非经验物品和宝箱共用的拾取半径 */
    private _itemPickupRadius = 0;
    /** 常规狼的动态追速倍率 */
    private _wolfPlayerSpeedMultiplier = 0;
    /** 飞龙的动态追速倍率 */
    private _dragonPlayerSpeedMultiplier = 0;
    /** 月升追加狼的动态追速倍率 */
    private _moonriseWolfPlayerSpeedMultiplier = 0;
    /** 常规追速上限相对玩家基础移速的倍率 */
    private _chasePlayerBaseSpeedLimitMultiplier = 0;

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /** 确保规则配置初始化完成 */
    public async ensureInitialized() {
        if (this._isReady) {
            return;
        }
        /** 游戏基础规则配置表 */
        const gameRulesTable = this._dataConfig.getTable<GameRulesTable>('gameRules');
        /** 默认游戏基础规则 */
        const gameRules = gameRulesTable['1'];
        if (!gameRules || typeof gameRules !== 'object') {
            throw new Error('[GameRulesConfig] 游戏基础规则配置不存在: table=gameRules, row=1');
        }
        this._maxStamina = this.readIntegerRule(gameRules.maxStamina, 'maxStamina', 0);
        this._staminaRecoveryInterval = this.readIntegerRule(gameRules.staminaRecoveryInterval, 'staminaRecoveryInterval', 1);
        this._defaultGold = this.readIntegerRule(gameRules.defaultGold, 'defaultGold', 0);
        this._defaultAffixRerollCount = this.readIntegerRule(gameRules.defaultAffixRerollCount, 'defaultAffixRerollCount', 0);
        this._refreshCount = this.readIntegerRule(gameRules.refreshCount, 'refreshCount', 0);
        this._rerollCount = this.readIntegerRule(gameRules.rerollCount, 'rerollCount', 0);
        this._defaultAttributeSlotCount = this.readIntegerRule(gameRules.defaultAttributeSlotCount, 'defaultAttributeSlotCount', 0, BATTLE_ENTRY_SLOT_CAPACITY);
        this._defaultWeaponSlotCount = this.readIntegerRule(gameRules.defaultWeaponSlotCount, 'defaultWeaponSlotCount', 0, BATTLE_WEAPON_SLOT_CAPACITY);
        this._goldAdReward = this.readIntegerRule(gameRules.goldAdReward, 'goldAdReward', 0);
        this._physicalAdReward = this.readIntegerRule(gameRules.physicalAdReward, 'physicalAdReward', 0);
        this._sidebarGoldReward = this.readIntegerRule(gameRules.sidebarGoldReward, 'sidebarGoldReward', 0);
        this._maxReviveCount = this.readIntegerRule(gameRules.maxReviveCount, 'maxReviveCount', 0);
        this._reviveInvincibility = this.readIntegerRule(gameRules.reviveInvincibility, 'reviveInvincibility', 1);
        this._templateId = gameRules.templateId;
        if (!Number.isFinite(gameRules.salvageMultiplier) || gameRules.salvageMultiplier < 0 || gameRules.salvageMultiplier > 100) {
            throw new Error(`[GameRulesConfig] 装备分解回收百分比非法: salvageMultiplier=${gameRules.salvageMultiplier}`);
        }
        this._salvageMultiplier = gameRules.salvageMultiplier;
        if (!Number.isFinite(gameRules.salvageUnenhancedMultiplier) || gameRules.salvageUnenhancedMultiplier < 0 || gameRules.salvageUnenhancedMultiplier > 100) {
            throw new Error(`[GameRulesConfig] 未强化装备分解回收百分比非法: salvageUnenhancedMultiplier=${gameRules.salvageUnenhancedMultiplier}`);
        }
        this._salvageUnenhancedMultiplier = gameRules.salvageUnenhancedMultiplier;
        this._itemPickupRadius = this.readIntegerRule(gameRules.itemPickupRadius, 'itemPickupRadius', 0);
        /** 远端调参必须完整提供正数，字段缺失或非法直接暴露配置错误。 */
        for (const field of ['wolfPlayerSpeedMultiplier', 'dragonPlayerSpeedMultiplier',
            'moonriseWolfPlayerSpeedMultiplier', 'chasePlayerBaseSpeedLimitMultiplier'] as const) {
            const value = gameRules[field];
            if (!Number.isFinite(value) || value <= 0) {
                throw new Error(`[GameRulesConfig] 移动倍率非法: field=${field}, value=${value}`);
            }
        }
        this._wolfPlayerSpeedMultiplier = gameRules.wolfPlayerSpeedMultiplier;
        this._dragonPlayerSpeedMultiplier = gameRules.dragonPlayerSpeedMultiplier;
        this._moonriseWolfPlayerSpeedMultiplier = gameRules.moonriseWolfPlayerSpeedMultiplier;
        this._chasePlayerBaseSpeedLimitMultiplier = gameRules.chasePlayerBaseSpeedLimitMultiplier;
        this._isReady = true;
    }

    /** 常规狼追速倍率 */
    public get wolfPlayerSpeedMultiplier() {
        return this._wolfPlayerSpeedMultiplier;
    }

    /** 飞龙追速倍率 */
    public get dragonPlayerSpeedMultiplier() {
        return this._dragonPlayerSpeedMultiplier;
    }

    /** 月升追加狼追速倍率 */
    public get moonriseWolfPlayerSpeedMultiplier() {
        return this._moonriseWolfPlayerSpeedMultiplier;
    }

    /** 常规追速上限倍率 */
    public get chasePlayerBaseSpeedLimitMultiplier() {
        return this._chasePlayerBaseSpeedLimitMultiplier;
    }

    /** 获取已强化装备分解回收价值的百分比 */
    public get salvageMultiplier() {
        return this._salvageMultiplier;
    }

    /** 获取未强化装备分解回收基础价值的百分比 */
    public get salvageUnenhancedMultiplier() {
        return this._salvageUnenhancedMultiplier;
    }

    /** 获取非经验物品和宝箱共用的拾取半径 */
    public get itemPickupRadius() {
        return this._itemPickupRadius;
    }

    /** 按当前配置表重新读取游戏规则 */
    public async reload() {
        this._isReady = false;
        await this.ensureInitialized();
    }

    /** 获取最大自然恢复体力阈值 */
    public get maxStamina() {
        return this._maxStamina;
    }

    /** 获取自然体力恢复间隔秒数 */
    public get staminaRecoveryInterval() {
        return this._staminaRecoveryInterval;
    }

    /** 获取新用户初始金币 */
    public get defaultGold() {
        return this._defaultGold;
    }

    /** 获取局内默认免费刷新词条次数 */
    public get defaultAffixRerollCount() {
        return this._defaultAffixRerollCount;
    }

    /** 获取每局广告刷新词条次数 */
    public get refreshCount() {
        return this._refreshCount;
    }

    /** 获取每局全都要广告次数 */
    public get rerollCount() {
        return this._rerollCount;
    }

    /** 获取新用户默认可用属性槽数量 */
    public get defaultAttributeSlotCount() {
        return this._defaultAttributeSlotCount;
    }

    /** 获取新用户默认可用武器槽数量 */
    public get defaultWeaponSlotCount() {
        return this._defaultWeaponSlotCount;
    }

    /** 获取广告金币奖励基数 */
    public get goldAdReward() {
        return this._goldAdReward;
    }

    /** 获取广告体力奖励基数 */
    public get physicalAdReward() {
        return this._physicalAdReward;
    }

    /** 获取侧边栏每日金币奖励 */
    public get sidebarGoldReward() {
        return this._sidebarGoldReward;
    }

    /** 获取本局最大复活次数 */
    public get maxReviveCount() {
        return this._maxReviveCount;
    }

    /** 获取复活与加时后的无敌持续秒数 */
    public get reviveInvincibility() {
        return this._reviveInvincibility;
    }

    /** 获取抖音分享素材模板编号 */
    public get templateId() {
        return this._templateId;
    }

    /** 读取并校验非负整数规则 */
    private readIntegerRule(value: number, fieldName: string, minValue: number, maxValue?: number) {
        if (!Number.isInteger(value) || value < minValue) {
            throw new Error(`[GameRulesConfig] 游戏基础规则字段非法: field=${fieldName}, value=${value}`);
        }
        if (maxValue !== undefined && value > maxValue) {
            throw new Error(`[GameRulesConfig] 游戏基础规则字段超过上限: field=${fieldName}, value=${value}, max=${maxValue}`);
        }
        return value;
    }
}
