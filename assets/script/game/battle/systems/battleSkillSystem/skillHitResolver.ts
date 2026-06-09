import { Node, Vec3 } from 'cc';
import app from '../../../../app';
import { BattleUnitRuntime } from '../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime, BattleSkillTargetRelation } from './battleSkillTypes';

/** 技能命中解析器 */
export class SkillHitResolver {
    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /**
     * 解析命中目标列表
     * @param skillSource 技能来源运行时
     * @param castResult 技能目标解析结果
     */
    public resolveHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const hitRuntime = skillSource.skillRuntime.hitRuntime;
        if (hitRuntime.hitKey === 'circle') {
            return this.resolveCircleHitTargetList(skillSource, castResult);
        }

        throw new Error(`[SkillHitResolver] 未处理的命中类型: hitKey=${hitRuntime.hitKey}, skillId=${skillSource.skillRuntime.skillId}`);
    }

    /** 解析圆形命中目标列表 */
    private resolveCircleHitTargetList(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const targetRelation = skillSource.skillRuntime.targetRelation as BattleSkillTargetRelation;
        const hitRadius = skillSource.skillRuntime.hitRuntime.radius;
        if (hitRadius <= 0) {
            throw new Error(`[SkillHitResolver] 圆形命中半径必须大于0: skillId=${skillSource.skillRuntime.skillId}, radius=${hitRadius}`);
        }

        const targetNodeList: Node[] = [];
        const unitList = app.combatData.unitRegistrySystem.getAllUnits();
        for (let i = 0; i < unitList.length; i++) {
            const unitRuntime = unitList[i];
            if (!this.matchTargetRelation(skillSource, unitRuntime, targetRelation)) {
                continue;
            }

            this.readUnitWorldPosition(unitRuntime, this._targetWorldPosition);
            const distance = Vec3.distance(castResult.centerWorldPosition, this._targetWorldPosition);
            if (distance > hitRadius) {
                continue;
            }

            targetNodeList.push(unitRuntime.node);
        }
        return targetNodeList;
    }

    /** 判断目标关系是否匹配 */
    private matchTargetRelation(
        skillSource: BattleSkillSourceRuntime,
        unitRuntime: BattleUnitRuntime,
        targetRelation: BattleSkillTargetRelation,
    ) {
        const sourceCampId = skillSource.campId;
        if (targetRelation === BattleSkillTargetRelation.ALLY) {
            return unitRuntime.campId === sourceCampId;
        }
        if (targetRelation === BattleSkillTargetRelation.ALLY_EXCEPT_SELF) {
            if (unitRuntime.campId !== sourceCampId) {
                return false;
            }
            return unitRuntime.node !== skillSource.casterNode;
        }
        if (targetRelation === BattleSkillTargetRelation.ENEMY) {
            return unitRuntime.campId !== sourceCampId;
        }
        throw new Error(`[SkillHitResolver] 未处理的目标关系: targetRelation=${targetRelation}`);
    }

    /** 读取单位世界坐标 */
    private readUnitWorldPosition(unitRuntime: BattleUnitRuntime, out: Vec3) {
        if (unitRuntime.damagePos !== null) {
            unitRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
    }
}
