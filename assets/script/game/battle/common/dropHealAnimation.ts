import { _decorator, Animation } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 生命回复掉落物入场动画名称 */
const HEAL_IN_ANIMATION_NAME = 'healInAnim';

/** 生命回复掉落物地面循环动画名称 */
const HEAL_SPIN_ANIMATION_NAME = 'healSpinAnim';

/** 生命回复掉落物拾取动画名称 */
const HEAL_PICKUP_ANIMATION_NAME = 'healPickupAnim';

/** 仅控制生命回复掉落物动画，不参与拾取和回血结算 */
@ccclass('DropHealAnimation')
export class DropHealAnimation extends BaseWindow {
    /** 当前节点的动画组件 */
    private _animation: Animation = null;

    /** 当前单次动画结束后通知掉落物的回调 */
    private _finishedCallback: () => void = null;

    /** 当前单次动画结束后是否切换地面循环动画 */
    private _playSpinOnFinished: boolean = false;

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    /** 缓存固定动画组件并清理上次对象池使用的回调 */
    private addListener() {
        this._animation = this.getComponent(Animation);
        this.reset();
    }

    /** 播放入场动画，结束后先切换循环动画再通知可拾取 */
    public playInAnimation(finishedCallback: () => void) {
        this.reset();
        this._finishedCallback = finishedCallback;
        this._playSpinOnFinished = true;
        this._animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this._animation.play(HEAL_IN_ANIMATION_NAME);
    }

    /** 播放拾取动画，结束后通知掉落物回收 */
    public playPickupAnimation(finishedCallback: () => void) {
        this.reset();
        this._finishedCallback = finishedCallback;
        this._animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this._animation.play(HEAL_PICKUP_ANIMATION_NAME);
    }

    /** 清理本次动画回调，防止对象池复用时重复通知 */
    public reset() {
        this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this._finishedCallback = null;
        this._playSpinOnFinished = false;
    }

    /** 完成单次动画并交回掉落流程控制权 */
    private onAnimationFinished() {
        /** 本次需要执行的掉落流程回调 */
        const finishedCallback = this._finishedCallback;
        /** 本次是否需要切换地面循环动画 */
        const playSpinOnFinished = this._playSpinOnFinished;
        this.reset();
        if (playSpinOnFinished) {
            this._animation.play(HEAL_SPIN_ANIMATION_NAME);
        }
        finishedCallback();
    }
}
