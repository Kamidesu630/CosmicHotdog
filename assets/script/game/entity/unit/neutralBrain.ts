import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { UnitBrainBase } from './unitBrainBase';
import { UnitStatus } from './unitStatus';

const { ccclass } = _decorator;

/**
 * NeutralBrain - 中立静止单位大脑
 *
 * 用途
 * - 用于 GM Boss 靶场等需要静止待机的单位；
 * - 不执行追击与主动攻击决策；
 * - 只维持待机状态，等待被外部交互或受击链路驱动。
 */
@ccclass('NeutralBrain')
export class NeutralBrain extends UnitBrainBase {
    /** 目标节点占位 */
    private _attackTarget: Node = null;

    /** 目标坐标复用缓存 */
    private _attackTargetWorldPosition: Vec3 = new Vec3();

    public initUI(data?: any) {
        super.initUI(data);
        this._attackTarget = this.node;
        this.node.getWorldPosition(this._attackTargetWorldPosition);
    }

    update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (this.unitController.getCurrentStatus() === UnitStatus.DIE) {
            return;
        }
        if (this.unitController.isBusy()) {
            return;
        }
        if (this.unitController.getCurrentStatus() !== UnitStatus.IDLE) {
            this.unitController.setStatus(UnitStatus.IDLE);
        }
    }

    /** 获取当前攻击目标 */
    public get attackTarget(): Node {
        return this._attackTarget;
    }

    /** 获取当前攻击目标坐标 */
    public get attackTargetPosition(): Vec3 {
        return this.node.getWorldPosition(this._attackTargetWorldPosition);
    }
}
