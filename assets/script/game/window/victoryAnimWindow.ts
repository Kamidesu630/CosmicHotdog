import { _decorator, Animation, instantiate, isValid, Prefab } from 'cc';
import { BaseWindow, BOTTOM_WINDOW_SHOW_DURATION } from '../../framework/base/baseWindow';
import app from '../../app';
import { CitySettlement } from './citySettlement';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

@ccclass('victoryAnimWindow')
export class VictoryAnimWindow extends BaseWindow {
    /** 胜利过渡动画总时长 */
    private _victoryAnimDuration: number = 3.33;
    /** 是否已经触发过胜利结算 */
    private _hasTriggeredVictoryWindow: boolean = false;
    /** 角色大立绘加载序号 */
    private _heroBigSpineLoadVersion: number = 0;

    constructor() {
        super();
        this.views['hero'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        if (CitySettlement.active || CitySettlement.otherMode) {
            this.uiReady = new CitySettlement().show(this.node, true);
            this.scheduleOnce(this.showVictoryWindow, this._victoryAnimDuration * 0.5);
            return;
        }
        this.addListener();
        this.loadHeroBigSpine();
    }

    public addListener() {
        this.playInAnimation();
    }

    /** 加载当前出战英雄的大立绘 */
    private async loadHeroBigSpine() {
        /** 本次大立绘加载序号 */
        const loadVersion = ++this._heroBigSpineLoadVersion;
        await app.heroRuntimeData.ensureInitialized();
        /** 当前出战英雄运行时数据 */
        const heroRuntime = app.heroRuntimeData.getHeroRuntime(app.userModel.useHeroId);
        /** 角色大立绘预制体 */
        const heroBigSpinePrefab = await app.loadResMgr.loadAsset<Prefab>(
            heroRuntime.bigSpinePath,
            Prefab,
            heroRuntime.bundle,
        );
        if (loadVersion !== this._heroBigSpineLoadVersion || !isValid(this.node, true)) {
            return;
        }
        this.views['hero'].destroyAllChildren();
        this.views['hero'].addChild(instantiate(heroBigSpinePrefab));
    }

    /**播放入场动画*/
    public playInAnimation() {
        const anim = this.node.getComponent(Animation);
        anim.play();
        this.scheduleOnce(this.showVictoryWindow, this._victoryAnimDuration * 0.5);
    }

    /** 触发胜利结算窗口 */
    private showVictoryWindow = async () => {
        if (this._hasTriggeredVictoryWindow) {
            return;
        }
        this._hasTriggeredVictoryWindow = true;
        this.unschedule(this.showVictoryWindow);
        /** 最终胜利结算窗口 */
        const victoryWindow = await app.uiMgr.showUniqueWindow(AppEventType.GAME_VICTORY_WINDOW);
        if (victoryWindow === null) {
            throw new Error('[VictoryAnimWindow] 胜利结算窗口创建请求被取消');
        }
        /** 异步加载期间过渡窗口可能已随场景切换销毁 */
        if (!this.isValid) {
            return;
        }
        /** 等待最终结算窗口的底部入场动画结束后再关闭过渡界面 */
        this.scheduleOnce(() => {
            this.closeSelf();
        }, BOTTOM_WINDOW_SHOW_DURATION);
    }

}
