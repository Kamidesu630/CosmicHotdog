import { DataConfig } from '../../cfg/dataConfig';

/** 直玩专用关卡编号 */
const DIRECT_PLAY_SPECIAL_LEVEL_ID = 99999;
/** 直玩专用关卡复用的配置关卡编号 */
const DIRECT_PLAY_SPECIAL_CONFIG_LEVEL_ID = 50;
/** 直玩专用怪物波次配置表 */
const DIRECT_PLAY_SPAWN_WAVE_TABLE_NAME = 'spawnWaveData999';
/** 直玩模式默认属性槽位数量 */
const DIRECT_PLAY_ATTRIBUTE_SLOT_COUNT = 6;
/** 直玩模式默认武器槽位数量 */
const DIRECT_PLAY_WEAPON_SLOT_COUNT = 5;

/** 直玩模式需要覆盖的游戏规则 */
interface DirectPlayGameRulesRow {
    /** 默认属性槽位数量 */
    defaultAttributeSlotCount: number;
    /** 默认武器槽位数量 */
    defaultWeaponSlotCount: number;
}

/** 直玩模式复用的地图配置 */
interface DirectPlayMapRow {
    /** 怪物波次配置表名称 */
    spawnWave: string;
    /** 通关额外奖励物品编号列表 */
    reward?: number[];
    /** 通关额外奖励物品数量列表 */
    rewardNum?: number[];
    /** 地图配置扩展字段 */
    [fieldName: string]: unknown;
}

/** 直玩入口管理器 */
export class DirectPlayMgr {
    /** 当前是否为微信直玩模式 */
    private _isActive: boolean = false;
    /** 启动参数指定的关卡编号 */
    private _levelId: number = 0;
    /** 玩家是否已经通过首次触摸启动直玩战斗 */
    private _hasPlayerEntered: boolean = false;
    /** 直玩战斗场景与界面是否已经加载完成 */
    private _isBattleReady: boolean = false;
    /** 正常模式默认属性槽位数量 */
    private _normalAttributeSlotCount: number = 0;
    /** 正常模式默认武器槽位数量 */
    private _normalWeaponSlotCount: number = 0;

    /** 读取本次微信进入参数 */
    public initialize() {
        if (typeof tt !== 'undefined') {
            return;
        }
        if (typeof wx === 'undefined') {
            return;
        }
        /** 本次进入小游戏的参数 */
        const enterOptions = wx.getEnterOptionsSync();
        if (enterOptions.query.direct !== '1') {
            return;
        }
        /** 直玩目标关卡编号 */
        const levelId = Number(enterOptions.query.level);
        if (!Number.isInteger(levelId) || levelId <= 0) {
            throw new Error(`[DirectPlayMgr] 直玩关卡参数非法: level=${enterOptions.query.level}`);
        }
        this._isActive = true;
        this._levelId = levelId;
    }

    /** 记录玩家已通过首次触摸启动直玩战斗 */
    public markPlayerEntered() {
        if (!this._isActive) {
            throw new Error('[DirectPlayMgr] 非直玩模式不能记录直玩启动状态');
        }
        if (!this._isBattleReady) {
            throw new Error('[DirectPlayMgr] 直玩战斗尚未加载完成，不能启动战斗');
        }
        this._hasPlayerEntered = true;
    }

    /** 标记直玩战斗场景与界面已经加载完成 */
    public markBattleReady() {
        if (!this._isActive) {
            throw new Error('[DirectPlayMgr] 非直玩模式不能记录直玩战斗就绪状态');
        }
        this._isBattleReady = true;
    }

    /** 校验目标关卡并安装直玩专用配置映射 */
    public prepareMapConfig(dataConfig: DataConfig) {
        if (!this._isActive) {
            return;
        }
        /** 游戏规则配置表 */
        const gameRulesTable = dataConfig.getTable<Record<string, DirectPlayGameRulesRow>>('gameRules');
        /** 默认游戏规则配置 */
        const gameRules = gameRulesTable['1'];
        if (gameRules === undefined) {
            throw new Error('[DirectPlayMgr] 默认游戏规则配置不存在: row=1');
        }
        this._normalAttributeSlotCount = gameRules.defaultAttributeSlotCount;
        this._normalWeaponSlotCount = gameRules.defaultWeaponSlotCount;
        gameRules.defaultAttributeSlotCount = DIRECT_PLAY_ATTRIBUTE_SLOT_COUNT;
        gameRules.defaultWeaponSlotCount = DIRECT_PLAY_WEAPON_SLOT_COUNT;

        /** 地图配置表 */
        const mapDataTable = dataConfig.getTable<Record<string, DirectPlayMapRow>>('mapData');
        if (this._levelId !== DIRECT_PLAY_SPECIAL_LEVEL_ID) {
            if (mapDataTable[String(this._levelId)] === undefined) {
                throw new Error(`[DirectPlayMgr] 直玩目标关卡配置不存在: level=${this._levelId}`);
            }
            return;
        }
        /** 直玩专用关卡复用的地图配置 */
        const sourceMapData = mapDataTable[String(DIRECT_PLAY_SPECIAL_CONFIG_LEVEL_ID)];
        if (sourceMapData === undefined) {
            throw new Error(`[DirectPlayMgr] 直玩模板关卡配置不存在: level=${DIRECT_PLAY_SPECIAL_CONFIG_LEVEL_ID}`);
        }
        /** 直玩专用地图配置 */
        const directPlayMapData: DirectPlayMapRow = {
            ...sourceMapData,
            spawnWave: DIRECT_PLAY_SPAWN_WAVE_TABLE_NAME,
            reward: [],
            rewardNum: [],
        };
        Object.defineProperty(mapDataTable, String(DIRECT_PLAY_SPECIAL_LEVEL_ID), {
            value: directPlayMapData,
            enumerable: false,
            configurable: true,
        });
    }

    /** 退出直玩模式并恢复被覆盖的配置 */
    public exit(dataConfig: DataConfig) {
        if (!this._isActive) {
            throw new Error('[DirectPlayMgr] 当前不在直玩模式，不能执行退出');
        }
        /** 游戏规则配置表 */
        const gameRulesTable = dataConfig.getTable<Record<string, DirectPlayGameRulesRow>>('gameRules');
        /** 默认游戏规则配置 */
        const gameRules = gameRulesTable['1'];
        if (gameRules === undefined) {
            throw new Error('[DirectPlayMgr] 默认游戏规则配置不存在: row=1');
        }
        gameRules.defaultAttributeSlotCount = this._normalAttributeSlotCount;
        gameRules.defaultWeaponSlotCount = this._normalWeaponSlotCount;
        /** 地图配置表 */
        const mapDataTable = dataConfig.getTable<Record<string, DirectPlayMapRow>>('mapData');
        delete mapDataTable[String(DIRECT_PLAY_SPECIAL_LEVEL_ID)];
        this._isActive = false;
        this._isBattleReady = false;
        this._hasPlayerEntered = false;
        this._levelId = 0;
    }

    /** 当前是否为微信直玩模式 */
    public get isActive() {
        return this._isActive;
    }

    /** 玩家是否已经通过首次触摸启动直玩战斗 */
    public get hasPlayerEntered() {
        return this._hasPlayerEntered;
    }

    /** 直玩战斗场景与界面是否已经加载完成 */
    public get isBattleReady() {
        return this._isBattleReady;
    }

    /** 获取启动参数指定的关卡编号 */
    public get levelId() {
        if (!this._isActive) {
            throw new Error('[DirectPlayMgr] 非直玩模式不能读取直玩关卡编号');
        }
        return this._levelId;
    }
}
