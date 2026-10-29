import { _decorator } from 'cc';
import { RadialBarrage } from './radialBarrage';

/** 引擎组件注册装饰器 */
const { ccclass } = _decorator;

/** 散弹沿用环形弹幕施法流程，分裂由现有直线弹丸的终点事件驱动。 */
@ccclass('ScatterBarrage')
export class ScatterBarrage extends RadialBarrage {
    /** 母弹分裂数量，当前限定为三颗 */
    public configSplitCount = 3;
    /** 分裂阈值模式 */
    public configSplitMode = 'distance';
    /** 母弹分裂距离 */
    public configSplitDistance = 0;
    /** 母弹分裂时间 */
    public configSplitTime = 0;
    /** 子弹扇形总夹角 */
    public configSplitAngle = 0;
    /** 子弹相对母弹的速度倍率 */
    public configChildSpeedMultiplier = 1.5;
    /** 子弹射程 */
    public configChildRange = 0;
}
