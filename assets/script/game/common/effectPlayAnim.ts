import { _decorator, Animation } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;

/** 特效动画初始化参数 */
interface EffectPlayAnimInitData {
    /** 对象池键 */
    poolKey?: string;
    /** 播放结束后是否自动回收 */
    autoRecycleOnFinished?: boolean;
}

@ccclass('EffectPlayAnim')
export class EffectPlayAnim extends BaseWindow {
    /** 缓存动画组件 */
    private _animation: Animation = null;

    /** 当前对象池键 */
    private _poolKey: string = '';

    /** 播放结束后是否自动回收 */
    private _autoRecycleOnFinished: boolean = true;

    constructor() {
        super();
    }

    public initUI(data?: EffectPlayAnimInitData) {
        super.initUI(data);
        this.addListener();
        this.applyInitData(data);
    }

    private addListener() {
        this._animation = this.node.getComponent(Animation);
    }

    /** 应用初始化参数 */
    private applyInitData(data?: EffectPlayAnimInitData) {
        this._poolKey = '';
        this._autoRecycleOnFinished = true;
        if (data === undefined) {
            return;
        }
        if (data.poolKey !== undefined) {
            this._poolKey = String(data.poolKey).trim();
        }
        if (data.autoRecycleOnFinished !== undefined) {
            this._autoRecycleOnFinished = data.autoRecycleOnFinished === true;
        }
    }

    /** 播放动画组件 */
    public playAnimation() {
        this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        if (this._autoRecycleOnFinished) {
            this._animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        }
        this._animation.play();
    }

    /** 动画播放结束 */
    private onAnimationFinished() {
        this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this.recycleSelf();
    }

    /** 回收或销毁当前特效节点 */
    public recycleSelf() {
        if (!this.node.isValid) {
            return;
        }

        if (this._poolKey) {
            app.objectPoolManager.recycle(this._poolKey, this.node);
            return;
        }

        this.node.destroy();
    }

    protected onDestroy() {
        if (this._animation !== null) {
            this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        }
        super.onDestroy();
    }
}
