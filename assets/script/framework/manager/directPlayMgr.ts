import { DataConfig } from '../../cfg/dataConfig';

/** 直玩入口管理器 */
export class DirectPlayMgr {
    /** 当前是否为微信直玩模式 */
    private _isActive: boolean = false;
    /** 玩家是否已经通过首次触摸启动直玩战斗 */
    private _hasPlayerEntered: boolean = false;
    /** 直玩战斗场景与界面是否已经加载完成 */
    private _isBattleReady: boolean = false;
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
        // 直玩只识别入口标志，外部关卡参数不能指定地图或波次。
        this._isActive = true;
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

    /** 与普通首关共用同一份城市配置。 */
    public prepareMapConfig(dataConfig: DataConfig) {
        if (this._isActive && !dataConfig.getTable<Record<string, unknown>>('mapData')['1']) {
            throw new Error('[DirectPlayMgr] 缺少首关配置');
        }
    }

    /** 退出时不修改地图配置。 */
    public exit(_dataConfig: DataConfig) {
        if (!this._isActive) {
            throw new Error('[DirectPlayMgr] 当前不在直玩模式，不能执行退出');
        }
        this._isActive = false;
        this._isBattleReady = false;
        this._hasPlayerEntered = false;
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

    /** 直玩固定进入城市首关 */
    public get levelId() {
        if (!this._isActive) {
            throw new Error('[DirectPlayMgr] 非直玩模式不能读取直玩关卡编号');
        }
        return 1;
    }
}
