import { Node, Vec3 } from 'cc';
import app from '../../../../app';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './battleSkillTypes';

/** 技能目标解析器 */
export class SkillCastResolver {
    /** 施法中心坐标缓存 */
    private _centerWorldPosition: Vec3 = new Vec3();

    /** 目标坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 施法方向缓存 */
    private _castDirection: Vec3 = new Vec3();

    /**
     * 解析技能目标结果
     * @param skillSource 技能来源运行时
     */
    public resolveCastResult(skillSource: BattleSkillSourceRuntime) {
        const targetRuntime = skillSource.skillRuntime.targetRuntime;
        if (targetRuntime.targetKey === 'self') {
            return this.buildSelfCastResult(skillSource);
        }

        if (targetRuntime.targetKey === 'nearestEnemy') {
            return this.resolveNearestEnemyCast(skillSource);
        }

        if (targetRuntime.targetKey === 'aimDirection') {
            return this.resolveAimDirectionCast(skillSource);
        }

        throw new Error(`[SkillCastResolver] 未处理的目标类型: targetKey=${targetRuntime.targetKey}, skillId=${skillSource.skillRuntime.skillId}`);
    }

    /** 构建以施法者自身为中心的施法结果 */
    public buildSelfCastResult(skillSource: BattleSkillSourceRuntime): BattleSkillCastResult {
        return this.resolveSelfCast(skillSource);
    }

    /** 按最大距离限制构建最近敌人施法结果 */
    public buildNearestEnemyCastResultByMaxDistance(skillSource: BattleSkillSourceRuntime, maxDistance: number) {
        this.readCasterWorldPosition(skillSource, this._centerWorldPosition);
        const targetNode = app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._centerWorldPosition,
            skillSource.campId,
            maxDistance,
        );
        if (targetNode === null) {
            return null;
        }

        this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
        Vec3.subtract(this._castDirection, this._targetWorldPosition, this._centerWorldPosition);
        if (this._castDirection.lengthSqr() > 0) {
            this._castDirection.normalize();
        }

        return {
            centerNode: targetNode,
            centerWorldPosition: this._targetWorldPosition.clone(),
            targetNode: targetNode,
            targetWorldPosition: this._targetWorldPosition.clone(),
            castDirection: this._castDirection.clone(),
        };
    }

    /** 解析自身施法 */
    private resolveSelfCast(skillSource: BattleSkillSourceRuntime): BattleSkillCastResult {
        this.readCasterWorldPosition(skillSource, this._centerWorldPosition);
        this._targetWorldPosition.set(this._centerWorldPosition);
        this._castDirection.set(0, 0, 0);
        return {
            centerNode: skillSource.casterNode,
            centerWorldPosition: this._centerWorldPosition.clone(),
            targetNode: skillSource.casterNode,
            targetWorldPosition: this._targetWorldPosition.clone(),
            castDirection: this._castDirection.clone(),
        };
    }

    /** 解析最近敌人施法 */
    private resolveNearestEnemyCast(skillSource: BattleSkillSourceRuntime) {
        const searchRange = app.skillRuntimeData.resolveSkillLevelNumberValue(
            skillSource.skillRuntime.searchRange,
            skillSource.skillLevel,
            'searchRange',
        );
        if (searchRange <= 0) {
            return this.buildSelfCastResult(skillSource);
        }
        return this.buildNearestEnemyCastResultByMaxDistance(skillSource, searchRange);
    }

    /** 解析瞄准方向施法 */
    private resolveAimDirectionCast(skillSource: BattleSkillSourceRuntime): BattleSkillCastResult {
        this.readCasterWorldPosition(skillSource, this._centerWorldPosition);

        const manualAimDirection = skillSource.manualAimDirection;
        if (manualAimDirection !== null && manualAimDirection.lengthSqr() > 0) {
            this._castDirection.set(manualAimDirection);
            this._castDirection.normalize();
            this._targetWorldPosition.set(this._centerWorldPosition);
            this._targetWorldPosition.add(this._castDirection);

            return {
                centerNode: skillSource.casterNode,
                centerWorldPosition: this._centerWorldPosition.clone(),
                targetNode: null,
                targetWorldPosition: this._targetWorldPosition.clone(),
                castDirection: this._castDirection.clone(),
            };
        }

        const skillAimDirection = app.combatData.skillAimDirection;
        if (skillAimDirection.lengthSqr() > 0) {
            this._castDirection.set(skillAimDirection);
            this._castDirection.normalize();
            this._targetWorldPosition.set(this._centerWorldPosition);
            this._targetWorldPosition.add(this._castDirection);

            return {
                centerNode: skillSource.casterNode,
                centerWorldPosition: this._centerWorldPosition.clone(),
                targetNode: null,
                targetWorldPosition: this._targetWorldPosition.clone(),
                castDirection: this._castDirection.clone(),
            };
        }

        const joystickDirection = app.combatData.joystickData.joystickDir;
        if (joystickDirection.lengthSqr() <= 0) {
            throw new Error(`[SkillCastResolver] 瞄准方向为空，无法释放技能: skillId=${skillSource.skillRuntime.skillId}`);
        }

        this._castDirection.set(joystickDirection);
        this._castDirection.normalize();
        this._targetWorldPosition.set(this._centerWorldPosition);
        this._targetWorldPosition.add(this._castDirection);

        return {
            centerNode: skillSource.casterNode,
            centerWorldPosition: this._centerWorldPosition.clone(),
            targetNode: null,
            targetWorldPosition: this._targetWorldPosition.clone(),
            castDirection: this._castDirection.clone(),
        };
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[SkillCastResolver] 施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }

        skillSource.casterNode.getWorldPosition(out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime && targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(out);
            return;
        }

        targetNode.getWorldPosition(out);
    }
}
