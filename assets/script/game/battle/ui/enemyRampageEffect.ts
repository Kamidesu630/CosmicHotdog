import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 狂暴跟随特效初始化数据 */
interface EnemyRampageEffectData {
    /** 所属敌人的身体挂点 */
    target: Node;
}

/** 复用血条的独立层跟随方式，避免怪物翻转和缩放影响特效 */
@ccclass('EnemyRampageEffect')
export class EnemyRampageEffect extends BaseWindow {
    /** 当前跟随挂点 */
    private _target: Node = null;
    /** 特效动画组件 */
    private _animation: Animation = null;
    /** 跟随坐标缓存 */
    private readonly _worldPosition = new Vec3();

    public initUI(data: EnemyRampageEffectData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化挂点、动画及暂停事件 */
    private addListener(data: EnemyRampageEffectData) {
        this._target = data.target;
        this._animation = this.node.getComponent(Animation);
        this.node.active = true;
        this._animation.play();
        // 挂点所属单位可能在对象池异步排队期间回收，由调用方验明出生版本后再跟随。
        app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
        app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
        if (!app.commonModel.gameStatus) this.pauseAnimation();
    }

    /** 只在特效激活时跟随身体挂点 */
    protected lateUpdate() {
        this.syncPosition();
    }

    /** 使用复用向量同步世界坐标 */
    private syncPosition() {
        this._target.getWorldPosition(this._worldPosition);
        this.node.setWorldPosition(this._worldPosition);
    }

    /** 战斗暂停时冻结强化动画 */
    private pauseAnimation() {
        this._animation.pause();
    }

    /** 战斗继续时恢复强化动画 */
    private resumeAnimation() {
        this._animation.resume();
    }

    /** 死亡、复用或异步请求过期时归还特效 */
    public recycleSelf() {
        app.notification.off(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
        app.notification.off(AppEventType.GAME_START, this.resumeAnimation, this);
        this._animation.stop();
        this._target = null;
        app.objectPoolManager.recycle('rampage', this.node);
    }
}
