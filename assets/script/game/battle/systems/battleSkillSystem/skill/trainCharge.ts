import { Vec3 } from 'cc';
import app from '../../../../../app';
import { SpecialSkillRuntime } from '../../../../../cfg/specialSkillRuntimeData';
import {
    BattleSkillCastResult,
    BattleSkillSpecialProjectileResult,
    BattleSkillSourceRuntime,
} from '../battleSkillTypes';

const FULL_CIRCLE_RADIAN = Math.PI * 2;

/** 列车冲刺特殊投射物几何执行器 */
export class TrainCharge {
    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 回退目标点坐标缓存 */
    private _fallbackTargetWorldPosition: Vec3 = new Vec3();

    /** 圆周起点坐标缓存 */
    private _spawnWorldPosition: Vec3 = new Vec3();

    /** 冲锋方向缓存 */
    private _direction: Vec3 = new Vec3();

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillSpecialProjectileResult;

    constructor() {
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: true,
        };
    }

    /** 构建列车冲刺单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const targetNode = castResult.targetNode;
        const spawnRadius = app.specialSkillRuntimeData.resolveSpecialSkillLevelNumberValue(
            specialSkillRuntime.spawnRadius,
            skillSource.skillLevel,
            'spawnRadius',
        );
        if (spawnRadius <= 0) {
            throw new Error(`[TrainCharge] 列车冲刺圆周采样半径必须大于0: skillId=${skillSource.skillRuntime.skillId}, spawnRadius=${spawnRadius}`);
        }

        if (targetNode !== null) {
            const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
            if (targetRuntime === null) {
                throw new Error(`[TrainCharge] 列车冲刺目标未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${targetNode.name}`);
            }
            if (targetRuntime.damagePos !== null) {
                targetRuntime.damagePos.getWorldPosition(this._targetWorldPosition);
            } else {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, this._targetWorldPosition);
            }
        } else {
            this.buildFallbackTargetWorldPosition(skillSource, spawnRadius, this._targetWorldPosition);
        }

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.37 + waveIndex * 0.61;
        this._spawnWorldPosition.set(
            this._targetWorldPosition.x + Math.cos(randomAngle) * spawnRadius,
            this._targetWorldPosition.y + Math.sin(randomAngle) * spawnRadius,
            0,
        );

        Vec3.subtract(this._direction, this._targetWorldPosition, this._spawnWorldPosition);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error(`[TrainCharge] 列车冲刺方向计算失败，出生点与目标点重合: skillId=${skillSource.skillRuntime.skillId}`);
        }
        this._direction.normalize();

        this._projectileResult.spawnWorldPosition.set(this._spawnWorldPosition);
        this._projectileResult.landingWorldPosition.set(this._targetWorldPosition);
        this._projectileResult.direction.set(this._direction);
        this._projectileResult.hasLandingPoint = true;
        return this._projectileResult;
    }

    /** 构建无敌人时的回退目标点 */
    private buildFallbackTargetWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        spawnRadius: number,
        out: Vec3,
    ) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[TrainCharge] 列车冲刺施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(this._fallbackTargetWorldPosition);
        } else {
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, this._fallbackTargetWorldPosition);
        }

        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN;
        out.set(
            this._fallbackTargetWorldPosition.x + Math.cos(randomAngle) * spawnRadius,
            this._fallbackTargetWorldPosition.y + Math.sin(randomAngle) * spawnRadius,
            0,
        );
    }
}
