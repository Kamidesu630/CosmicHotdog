import { _decorator, Component, Node, Vec3 } from 'cc';
import app from '../../app';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 无人机独立跟随初始化参数 */
interface FollowerDroneFollowData {
    /** 本次技能所属的角色节点 */
    target: Node;
}

/** 无人机在玩家附近停留，超过跟随范围后平滑追赶。 */
@ccclass('FollowerDroneFollow')
export class FollowerDroneFollow extends Component {
    /** 平滑追赶强度，越大越贴近角色，当前响应时间约为 0.125 秒 */
    private readonly _followRate = 8;
    /** 跟随停止范围，进入玩家周围此范围后保持当前位置 */
    private readonly _stopDistance = 75;
    /** 本次跟随角色 */
    private _target: Node = null;
    /** 无人机当前位置及下一位置复用缓存 */
    private readonly _position = new Vec3();
    /** 角色目标位置复用缓存 */
    private readonly _targetPosition = new Vec3();

    public initUI(data: FollowerDroneFollowData) {
        this._target = data.target;
        this.enabled = true;
        this._target.getWorldPosition(this._targetPosition);
        this.node.setWorldPosition(this._targetPosition);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 在角色移动之后检查范围，范围内停留，范围外平滑跟随。 */
    protected lateUpdate(dt: number) {
        if (!app.commonModel.gameStatus || dt <= 0) return;
        // 技能注销和角色销毁可能跨帧发生，目标已销毁时停止旧跟随。
        if (!this._target.isValid) {
            this.enabled = false;
            return;
        }
        this.node.getWorldPosition(this._position);
        this._target.getWorldPosition(this._targetPosition);
        /** 当前与目标的位置差平方 */
        const distanceSq = Vec3.squaredDistance(this._position, this._targetPosition);
        if (distanceSq <= this._stopDistance * this._stopDistance) return;
        /** 当前与玩家的距离 */
        const distance = Math.sqrt(distanceSq);
        /** 平滑追赶比例，限制单帧最多抵达停止范围边缘 */
        const followRatio = Math.min(1 - Math.exp(-this._followRate * dt), (distance - this._stopDistance) / distance);
        Vec3.lerp(this._position, this._position, this._targetPosition, followRatio);
        this.node.setWorldPosition(this._position);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 对象池回收时释放旧角色引用，下次出池重新绑定。 */
    protected onDisable() {
        this._target = null;
    }
}
