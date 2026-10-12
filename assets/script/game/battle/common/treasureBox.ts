import { _decorator, Tween, tween, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';

/** Cocos 脚本注册装饰器 */
const { ccclass } = _decorator;

/** 宝箱对象池键 */
export const TREASURE_BOX_POOL_KEY = 'treasureBox';

/** 宝箱开启动画时长 */
const BOX_OPEN_DURATION = 0.3;

/** 宝箱初始化数据 */
export interface TreasureBoxInitData {
    /** 宝箱出生世界坐标 */
    worldPosition: Vec3;
    /** 拾取后启动奖励，返回开箱动画完成时执行的通知 */
    onPickup: (box: TreasureBox) => () => void;
    /** 回收前清理地块与空间索引 */
    onRecycle: (box: TreasureBox) => void;
}

/** 宝箱地面交互组件，奖励抽取交给宝箱系统 */
@ccclass('TreasureBox')
export class TreasureBox extends BaseWindow {
    /** 宝箱关闭状态的缩放缓存 */
    private readonly _closedScale = new Vec3(1, 1, 1);
    /** 宝箱开启结束时的缩放缓存 */
    private readonly _openedScale = new Vec3(0, 0, 0);
    /** 本次交互初始化数据 */
    private _data: TreasureBoxInitData = null;
    /** 是否已经开始拾取 */
    private _isPicked: boolean = false;

    constructor() {
        super();
        this.views['img'] = null;
        this.views['goldLine'] = null;
        this.views['img_1'] = null;
        this.views['img_2'] = null;
    }

    public initUI(data: TreasureBoxInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 恢复关闭状态并绑定本次拾取与回收入口 */
    private addListener(data: TreasureBoxInitData) {
        this._data = data;
        this._isPicked = false;
        this.resetClosedState();
        this.node.setWorldPosition(data.worldPosition);
        this.views['goldLine'].active = false;
        this.views['img'].active = true;
        this.node.active = true;
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 复用时取消旧动画，恢复关闭状态并绑定暂停事件 */
    private resetClosedState() {
        Tween.stopAllByTarget(this.node);
        this.node.setScale(this._closedScale);
        this.views['img_1'].active = true;
        this.views['img_2'].active = false;
        app.notification.off(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.off(AppEventType.GAME_START, this.onGameStart, this);
        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
    }

    /** 显示或隐藏离屏宝箱的图片 */
    public setVisualCulled(isCulled: boolean) {
        this.views['img'].active = !isCulled;
    }

    /** 执行一次近身拾取，同一宝箱只结算一次 */
    public pickup() {
        if (this._isPicked) {
            return;
        }
        this._isPicked = true;
        this.setVisualCulled(false);
        /** 动画完成后执行的奖励通知 */
        const onOpened = this._data.onPickup(this);
        this.playOpenAnimation(() => {
            this.recycleSelf();
            onOpened();
        });
    }

    /** 切换开箱图片并收缩整个节点 */
    private playOpenAnimation(finishedCallback: () => void) {
        app.audioMgr.playTreasureBoxClip();
        this.views['img_1'].active = false;
        this.views['img_2'].active = true;
        tween(this.node)
            .to(BOX_OPEN_DURATION, { scale: this._openedScale }, { easing: 'backInOut' })
            .call(finishedCallback)
            .start();
        if (!app.commonModel.gameStatus) {
            this.onGamePause();
        }
    }

    /** 暂停当前宝箱缓动 */
    private onGamePause() {
        Tween.pauseAllByTarget(this.node);
    }

    /** 恢复当前宝箱缓动 */
    private onGameStart() {
        Tween.resumeAllByTarget(this.node);
    }

    /** 回收时同时清理缓动和地面索引 */
    public recycleSelf() {
        Tween.stopAllByTarget(this.node);
        this._data.onRecycle(this);
        app.objectPoolManager.recycle(TREASURE_BOX_POOL_KEY, this.node);
    }
}
