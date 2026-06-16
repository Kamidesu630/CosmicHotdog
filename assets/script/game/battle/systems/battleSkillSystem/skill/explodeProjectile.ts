import { Vec3 } from 'cc';
import app from '../../../../../app';
import { SpecialSkillRuntime } from '../../../../../cfg/specialSkillRuntimeData';
import {
    BattleSkillCastResult,
    BattleSkillSpecialProjectileResult,
    BattleSkillSourceRuntime,
} from '../battleSkillTypes';

/** 爆炸投射物技能几何执行器 */
export class ExplodeProjectile {
    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 单发结果缓存 */
    private _projectileResult: BattleSkillSpecialProjectileResult;

    constructor() {
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: false,
        };
    }

    /** 构建爆炸投射物单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
        projectileIndex: number,
        waveIndex: number,
    ) {
        void specialSkillRuntime;
        void projectileIndex;
        void waveIndex;
        if (castResult.castDirection.lengthSqr() <= 0) {
            throw new Error(`[ExplodeProjectile] 爆炸投射物缺少有效方向: skillId=${skillSource.skillRuntime.skillId}`);
        }

        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        this._projectileResult.spawnWorldPosition.set(this._casterWorldPosition);
        this._projectileResult.landingWorldPosition.set(castResult.targetWorldPosition);
        this._projectileResult.direction.set(castResult.castDirection);
        this._projectileResult.hasLandingPoint = false;
        return this._projectileResult;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ExplodeProjectile] 爆炸投射物施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }
}
