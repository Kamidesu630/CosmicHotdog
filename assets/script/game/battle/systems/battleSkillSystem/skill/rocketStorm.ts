import { Vec3 } from 'cc';
import app from '../../../../../app';
import { SpecialSkillRuntime } from '../../../../../cfg/specialSkillRuntimeData';
import {
    BattleSkillCastResult,
    BattleSkillSpecialProjectileResult,
    BattleSkillSourceRuntime,
} from '../battleSkillTypes';

const FULL_CIRCLE_RADIAN = Math.PI * 2;

/** 火箭风暴特殊投射物几何执行器 */
export class RocketStorm {
    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 目标中心世界坐标缓存 */
    private _targetCenterWorldPosition: Vec3 = new Vec3();

    /** 随机落点缓存 */
    private _landingWorldPosition: Vec3 = new Vec3();

    /** 发射方向缓存 */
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

    /** 构建火箭风暴单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const spawnRadius = app.specialSkillRuntimeData.resolveSpecialSkillLevelNumberValue(
            specialSkillRuntime.spawnRadius,
            skillSource.skillLevel,
            'spawnRadius',
        );
        if (spawnRadius <= 0) {
            throw new Error(`[RocketStorm] 火箭风暴随机落点半径必须大于0: skillId=${skillSource.skillRuntime.skillId}, spawnRadius=${spawnRadius}`);
        }

        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        this.readTargetCenterWorldPosition(skillSource, castResult, this._targetCenterWorldPosition);
        this.sampleRandomPointInCircle(
            this._targetCenterWorldPosition,
            spawnRadius,
            projectileIndex,
            waveIndex,
            this._landingWorldPosition,
        );
        this.buildRandomDirection(projectileIndex, waveIndex, this._direction);

        this._projectileResult.spawnWorldPosition.set(this._casterWorldPosition);
        this._projectileResult.landingWorldPosition.set(this._landingWorldPosition);
        this._projectileResult.direction.set(this._direction);
        this._projectileResult.hasLandingPoint = true;
        return this._projectileResult;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 读取本发导弹的目标中心坐标，无敌人时回退到施法者自身 */
    private readTargetCenterWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        out: Vec3,
    ) {
        const targetNode = castResult.targetNode;
        if (targetNode === null) {
            this.readCasterWorldPosition(skillSource, out);
            return;
        }

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴目标未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${targetNode.name}`);
        }

        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, out);
    }

    /** 在目标中心附近随机采样导弹落点 */
    private sampleRandomPointInCircle(
        centerWorldPosition: Vec3,
        radius: number,
        projectileIndex: number,
        waveIndex: number,
        out: Vec3,
    ) {
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.23 + waveIndex * 0.41;
        const randomRadius = Math.sqrt(Math.random()) * radius;
        out.set(
            centerWorldPosition.x + Math.cos(randomAngle) * randomRadius,
            centerWorldPosition.y + Math.sin(randomAngle) * randomRadius,
            0,
        );
    }

    /** 构建导弹初始随机方向 */
    private buildRandomDirection(projectileIndex: number, waveIndex: number, out: Vec3) {
        const randomAngle = Math.random() * FULL_CIRCLE_RADIAN + projectileIndex * 0.19 + waveIndex * 0.29;
        out.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
    }
}
