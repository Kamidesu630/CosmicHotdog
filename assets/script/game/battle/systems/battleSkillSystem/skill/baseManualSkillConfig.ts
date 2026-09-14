import { _decorator, Vec3 } from 'cc';
import app from '../../../../../app';
import {
    BaseSkillConfig,
    BattleSkillCastResult,
    BattleSkillCastMode,
    BattleManualSkillIndicatorShape,
    BattleManualSkillIndicatorSize,
    BattleSkillSourceRuntime,
} from './baseSkillConfig';

const { ccclass } = _decorator;

/** 主动技能基类，仅负责方向瞄准器预览相关配置 */
@ccclass('BaseManualSkillConfig')
export abstract class BaseManualSkillConfig extends BaseSkillConfig {
    /** 自动施法索敌距离，0 表示以自身为中心直接施放 */
    public configAutoCastSearchRange: number = 600;

    /** 是否需要进入方向瞄准状态 */
    public configNeedManualAim: boolean = true;

    /** 是否需要进入方向瞄准状态 */
    public needManualAim() {
        return this.configNeedManualAim;
    }

    /** 主动技能瞄准器形状 */
    public configIndicatorShape: BattleManualSkillIndicatorShape = BattleManualSkillIndicatorShape.RECT;

    /** 主动技能圆形瞄准器半径 */
    public configIndicatorCircleRadius: number = 100;

    /** 读取当前主动技能的瞄准器形状 */
    public getManualIndicatorShape() {
        return this.configIndicatorShape;
    }

    /** 读取当前主动技能的瞄准器尺寸 */
    public getManualIndicatorSize(skillLevel: number) {

        const indicatorSize: BattleManualSkillIndicatorSize = {
            length: 0,
            width: 0,
            radius: this.configIndicatorCircleRadius,
        };
        return indicatorSize;
    }

    /** 尝试构建自动施法结果，范围内不存在敌人时不释放 */
    public tryBuildAutoCastResult(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const searchRange = this.getAutoCastSearchRange(skillSource);
        if (!Number.isFinite(searchRange) || searchRange < 0) {
            throw new Error(`[BaseManualSkillConfig] 自动施法索敌距离必须大于等于0: skillId=${skillSource.skillId}, range=${searchRange}`);
        }

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(
            skillSource.casterNode,
            castResult.centerWorldPosition,
        );
        if (searchRange === 0) {
            castResult.centerNode = skillSource.casterNode;
            castResult.targetNode = null;
            castResult.targetWorldPosition.set(castResult.centerWorldPosition);
            castResult.castDirection.set(1, 0, 0);
            return true;
        }

        const targetNode = app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            castResult.centerWorldPosition,
            skillSource.campId,
            searchRange,
        );
        if (targetNode === null) {
            return false;
        }

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(
            targetNode,
            castResult.targetWorldPosition,
        );
        Vec3.subtract(
            castResult.castDirection,
            castResult.targetWorldPosition,
            castResult.centerWorldPosition,
        );
        if (castResult.castDirection.lengthSqr() <= 0) {
            castResult.castDirection.set(1, 0, 0);
        } else {
            castResult.castDirection.normalize();
        }
        castResult.centerNode = skillSource.casterNode;
        castResult.targetNode = targetNode;
        return true;
    }

    /** 读取自动施法索敌距离 */
    protected getAutoCastSearchRange(_skillSource: BattleSkillSourceRuntime) {
        return this.configAutoCastSearchRange;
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
