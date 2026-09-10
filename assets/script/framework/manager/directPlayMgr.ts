import { DataConfig } from '../../cfg/dataConfig';

/** 直玩专用关卡编号 */
const DIRECT_PLAY_SPECIAL_LEVEL_ID = 99999;
/** 直玩专用关卡复用的配置关卡编号 */
const DIRECT_PLAY_SPECIAL_CONFIG_LEVEL_ID = 50;

/** 直玩入口管理器 */
export class DirectPlayMgr {
    /** 当前是否为微信直玩模式 */
    private _isActive: boolean = false;
    /** 启动参数指定的关卡编号 */
    private _levelId: number = 0;
    /** 玩家是否已经穿过直玩广告蒙层 */
    private _hasPlayerEntered: boolean = false;
    /** 玩家正式进入直玩后的启动回调 */
    private _playableStartHandler: (() => void) = null;

    /** 读取本次微信进入参数 */
    public initialize() {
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
        wx.onDirectAdStatusChange((status) => {
            if (status.isEndByAbnormal) {
                console.warn('[DirectPlayMgr] 直玩广告异常结束');
                return;
            }
            if (status.isInMask) {
                return;
            }
            if (this._hasPlayerEntered) {
                return;
            }
            this._hasPlayerEntered = true;
            if (this._playableStartHandler !== null) {
                this._playableStartHandler();
            }
        });
    }

    /** 注册玩家正式进入直玩后的启动回调 */
    public setPlayableStartHandler(handler: () => void) {
        this._playableStartHandler = handler;
        if (this._hasPlayerEntered) {
            handler();
        }
    }

    /** 校验目标关卡并安装直玩专用配置映射 */
    public prepareMapConfig(dataConfig: DataConfig) {
        if (!this._isActive) {
            return;
        }
        /** 地图配置表 */
        const mapDataTable = dataConfig.getTable<Record<string, unknown>>('mapData');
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
        Object.defineProperty(mapDataTable, String(DIRECT_PLAY_SPECIAL_LEVEL_ID), {
            value: sourceMapData,
            enumerable: false,
            configurable: true,
        });
    }

    /** 当前是否为微信直玩模式 */
    public get isActive() {
        return this._isActive;
    }

    /** 玩家是否已经穿过直玩广告蒙层 */
    public get hasPlayerEntered() {
        return this._hasPlayerEntered;
    }

    /** 获取启动参数指定的关卡编号 */
    public get levelId() {
        if (!this._isActive) {
            throw new Error('[DirectPlayMgr] 非直玩模式不能读取直玩关卡编号');
        }
        return this._levelId;
    }
}
