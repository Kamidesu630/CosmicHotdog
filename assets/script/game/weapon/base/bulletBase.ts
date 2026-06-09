import { _decorator, Animation } from 'cc';
import type { EffectRuntime } from '../../../cfg/effectRuntimeData';
import type { EffectApplyContext } from '../../battle/systems/battleEffectSystem';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

@ccclass('bulletBase')
export class bulletBase extends BaseWindow {
    /** 对象池键名 */
    public poolKey: string = '';

    /** 飞行距离 */
    public flyDistance: number = 0;

    /** 弹丸伤害 */
    public attack: number = 0;

    /** 暴击率 */
    public critRate: number = 0;

    /** 暴击伤害 */
    public critDamage: number = 0;

    /** 飞行速度 */
    public flySpeed: number = 0;

    /** 命中判定半径 */
    public hitRadius: number = 0;

    /** 技能命中配置编号，0 表示使用普通弹丸判定 */
    public skillHitId: number = 0;

    /** 范围伤害半径 */
    public damageRange: number = 0;

    /** 技能效果列表，为空表示沿用普通弹丸伤害逻辑 */
    public skillEffectList: EffectRuntime[] | null = null;

    /** 技能效果上下文 */
    public skillEffectContext: EffectApplyContext | null = null;

    /** 缓存飞行动画组件 */
    public flyAnim: Animation = null;

    /** 缓存爆炸动画组件 */
    public boomAnim: Animation = null;

    /** 是否初始化完成 */
    public isInit: boolean = false;
}
