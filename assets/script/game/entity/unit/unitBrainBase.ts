import { _decorator, Node, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import type { UnitController } from './unitController';
import type { UnitStats } from './unitStats';

const { ccclass } = _decorator;

/**
 * UnitBrainBase - 通用单位决策基类
 *
 * 用途
 * - 约束控制器依赖的决策接口；
 * - 为不同单位大脑提供统一上下文；
 * - 避免控制器直接绑定某个具体大脑实现。
 */
@ccclass('UnitBrainBase')
export abstract class UnitBrainBase extends BaseWindow {
    /** 关联控制器 */
    public unitController: UnitController = null;

    /** 关联的单位数值 */
    public unitStats: UnitStats = null;

    /** 获取当前攻击目标 */
    public abstract get attackTarget(): Node;

    /** 获取当前攻击目标坐标 */
    public abstract get attackTargetPosition(): Vec3;

    /** 单位回收到对象池时释放活跃调度资格 */
    public onRecycle() {
    }
}
