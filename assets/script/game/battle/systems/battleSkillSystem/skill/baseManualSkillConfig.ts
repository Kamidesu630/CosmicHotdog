import { _decorator, CCFloat, Enum } from 'cc';
import {
    BaseSkillConfig,
    BattleSkillCastMode,
    BattleManualSkillIndicatorShape,
    BattleManualSkillIndicatorSize,
} from './baseSkillConfig';

const { ccclass, property } = _decorator;

/** 主动技能基类，仅负责方向瞄准器预览相关配置 */
@ccclass('BaseManualSkillConfig')
export abstract class BaseManualSkillConfig extends BaseSkillConfig {
    /** 是否需要进入方向瞄准状态 */
    @property({
        displayName: '需要方向瞄准',
        tooltip: '关闭后点击技能按钮立即释放，不显示方向瞄准器',
    })
    public configNeedManualAim: boolean = true;

    /** 是否需要进入方向瞄准状态 */
    public needManualAim() {
        return this.configNeedManualAim;
    }

    /** 主动技能瞄准器形状 */
    @property({
        type: Enum(BattleManualSkillIndicatorShape),
        displayName: '瞄准器形状',
        tooltip: '仅用于主动技能方向瞄准器预览，不参与实际命中计算',
        visible(this: BaseManualSkillConfig) {
            return this.configNeedManualAim;
        },
    })
    public configIndicatorShape: BattleManualSkillIndicatorShape = BattleManualSkillIndicatorShape.RECT;

    /** 主动技能矩形瞄准器长度 */
    @property({
        type: CCFloat,
        displayName: '矩形长度',
        tooltip: '仅在矩形瞄准器下生效，仅用于预览',
        visible(this: BaseManualSkillConfig) {
            return this.configNeedManualAim
                && this.configIndicatorShape === BattleManualSkillIndicatorShape.RECT;
        },
    })
    public configIndicatorRectLength: number = 200;

    /** 主动技能矩形瞄准器宽度 */
    @property({
        type: CCFloat,
        displayName: '矩形宽度',
        tooltip: '仅在矩形瞄准器下生效，仅用于预览',
        visible(this: BaseManualSkillConfig) {
            return this.configNeedManualAim
                && this.configIndicatorShape === BattleManualSkillIndicatorShape.RECT;
        },
    })
    public configIndicatorRectWidth: number = 100;

    /** 主动技能圆形瞄准器半径 */
    @property({
        type: CCFloat,
        displayName: '圆形半径',
        tooltip: '仅在圆形瞄准器下生效，仅用于预览',
        visible(this: BaseManualSkillConfig) {
            return this.configNeedManualAim
                && this.configIndicatorShape === BattleManualSkillIndicatorShape.CIRCLE;
        },
    })
    public configIndicatorCircleRadius: number = 100;

    /** 读取当前主动技能的瞄准器形状 */
    public getManualIndicatorShape() {
        return this.configIndicatorShape;
    }

    /** 读取当前主动技能的瞄准器尺寸 */
    public getManualIndicatorSize(skillLevel: number) {

        const indicatorSize: BattleManualSkillIndicatorSize = {
            length: this.configIndicatorRectLength,
            width: this.configIndicatorRectWidth,
            radius: this.configIndicatorCircleRadius,
        };
        return indicatorSize;
    }

    /** 当前技能是否允许手动释放 */
    public isManualCastSkill() {
        return true;
    }

    /** 主动技能固定返回手动施法 */
    protected getSkillCastMode() {
        return BattleSkillCastMode.MANUAL;
    }

    /** 主动技能默认不可升级 */
    protected getSkillIsUpgrade() {
        return false;
    }
}
