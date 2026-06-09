import { Node, Vec3 } from 'cc';
import app from '../../../../app';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './battleSkillTypes';

/** 技能施法解析器 */
export class SkillCastResolver {
    /** 施法中心坐标缓存 */
    private _centerWorldPosition: Vec3 = new Vec3();

    /**
     * 解析技能施法结果
     * @param skillSource 技能来源运行时
     */
    public resolveCastResult(skillSource: BattleSkillSourceRuntime) {
        const targetRuntime = skillSource.skillRuntime.targetRuntime;
        if (targetRuntime.targetKey === 'self') {
            return this.resolveSelfCast(skillSource);
        }

        if (targetRuntime.targetKey === 'nearestEnemy') {
            return this.resolveNearestEnemyCast(skillSource);
        }

        throw new Error(`[SkillCastResolver] 未处理的目标类型: targetKey=${targetRuntime.targetKey}, skillId=${skillSource.skillRuntime.skillId}`);
    }

    /** 解析自身施法 */
    private resolveSelfCast(skillSource: BattleSkillSourceRuntime): BattleSkillCastResult {
        skillSource.casterNode.getWorldPosition(this._centerWorldPosition);
        return {
            centerNode: skillSource.casterNode,
            centerWorldPosition: this._centerWorldPosition.clone(),
            targetNode: skillSource.casterNode,
        };
    }

    /** 解析最近敌人施法 */
    private resolveNearestEnemyCast(skillSource: BattleSkillSourceRuntime) {
        skillSource.casterNode.getWorldPosition(this._centerWorldPosition);
        const targetNode = app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._centerWorldPosition,
            skillSource.campId,
            Number.MAX_SAFE_INTEGER,
        );
        if (targetNode === null) {
            return null;
        }

        targetNode.getWorldPosition(this._centerWorldPosition);
        return {
            centerNode: targetNode,
            centerWorldPosition: this._centerWorldPosition.clone(),
            targetNode: targetNode,
        };
    }
}
