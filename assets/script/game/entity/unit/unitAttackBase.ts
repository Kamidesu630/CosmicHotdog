import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { UnitBrainBase } from './unitBrainBase';
import type { UnitController } from './unitController';
import type { UnitStats } from './unitStats';

const { ccclass } = _decorator;

/**
 * UnitAttackBase - 通用单位攻击行为基类
 *
 * 用途
 * - 统一承接动画命中帧触发后的实际攻击逻辑；
 * - 为近战/远程攻击脚本提供公共上下文；
 * - 避免把战斗逻辑继续堆进动画脚本。
 */
@ccclass('UnitAttackBase')
export abstract class UnitAttackBase extends BaseWindow {
    /** 单位控制器 */
    public unitController: UnitController = null;

    /** 单位数值脚本 */
    public unitStats: UnitStats = null;

    /** 单位决策脚本 */
    public unitBrain: UnitBrainBase = null;

    /** 注入攻击运行时上下文 */
    public setupAttackContext(unitController: UnitController, unitStats: UnitStats, unitBrain: UnitBrainBase) {
        this.unitController = unitController;
        this.unitStats = unitStats;
        this.unitBrain = unitBrain;
    }

    /** 执行一次攻击 */
    public abstract executeAttack(): void | Promise<void>;
}
