import { _decorator, Node, Vec3 } from 'cc';
import { UnitBrainBase } from './unitBrainBase';

const { ccclass } = _decorator;

/**
 * BossBrain - Boss 单位决策脚本占位
 *
 * 用途
 * - 作为 Boss 专属时间线与技能决策入口；
 * - 当前仅提供基础骨架，后续按详细设计补充内容。
 */
@ccclass('BossBrain')
export class BossBrain extends UnitBrainBase {
    /** 当前攻击目标占位 */
    private _attackTarget: Node = null;

    /** 当前攻击目标坐标缓存 */
    private _attackTargetPosition: Vec3 = new Vec3();

    /** 获取当前攻击目标 */
    public get attackTarget(): Node {
        return this._attackTarget;
    }

    /** 获取当前攻击目标坐标 */
    public get attackTargetPosition(): Vec3 {
        return this._attackTargetPosition;
    }
}
