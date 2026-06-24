import { Animation, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { SpecialSkillRuntime } from '../../../../../cfg/specialSkillRuntimeData';
import {
    BattleSkillCastResult,
    BattleSkillSpecialProjectileResult,
    BattleSkillSourceRuntime,
} from '../battleSkillTypes';

const FULL_CIRCLE_RADIAN = Math.PI * 2;
const FOLLOWER_DRONE_POOL_KEY = 'followerDrone';
const FOLLOWER_DRONE_PREFAB_PATH = 'prefab/followerDrone';
const FOLLOWER_DRONE_BUNDLE = 'skillEffect';
const FOLLOWER_DRONE_IN_ANIM = 'followerDroneIn';
const FOLLOWER_DRONE_FLY_ANIM = 'followerDroneFly';

interface FollowerDroneRuntime {
    /** 无人机根节点 */
    droneNode: Node;
    /** 无人机发射挂点 */
    imgNode: Node;
    /** 无人机动画组件 */
    animation: Animation;
}

/** 火箭风暴特殊投射物几何执行器 */
export class RocketStorm {
    /** 跟随无人机对象池注册任务 */
    private static _poolRegisterTask: Promise<void> | null = null;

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

    /** 当前活跃无人机索引 */
    private _followerDroneRuntimeMap: Map<string, FollowerDroneRuntime> = new Map();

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

        this.readProjectileSpawnWorldPosition(skillSource, this._casterWorldPosition);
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

    /** 技能来源注册后挂载常驻无人机 */
    public async onSkillSourceRegistered(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ) {
        void specialSkillRuntime;
        this.recycleFollowerDroneImmediately(skillSource.sourceKey);
        await this.ensureFollowerDronePoolRegistered();

        /** 玩家特效挂点 */
        const effectRootNode = app.combatData.heroData.effectNode;
        if (effectRootNode === null) {
            throw new Error('[RocketStorm] 玩家无人机挂点 effectNode 未初始化');
        }

        const droneNode = await app.objectPoolManager.spawnAndInit(
            FOLLOWER_DRONE_POOL_KEY,
            null,
            effectRootNode,
        );
        droneNode.active = true;
        droneNode.angle = 0;
        droneNode.setPosition(0, 0, 0);
        droneNode.setScale(1, 1, 1);

        const imgNode = droneNode.getChildByName('img') as Node;
        const animation = imgNode.getComponent(Animation) as Animation;
        this._followerDroneRuntimeMap.set(skillSource.sourceKey, {
            droneNode: droneNode,
            imgNode: imgNode,
            animation: animation,
        });

        await this.playAnimationAndWait(animation, FOLLOWER_DRONE_IN_ANIM);
        animation.play(FOLLOWER_DRONE_FLY_ANIM);
    }

    /** 技能来源注销前回收常驻无人机 */
    public onSkillSourceUnregistered(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ) {
        void specialSkillRuntime;
        this.recycleFollowerDroneImmediately(skillSource.sourceKey);
    }

    /** 技能注册后先进入冷却 */
    public shouldStartCooldownOnRegister(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ) {
        void skillSource;
        void specialSkillRuntime;
        return true;
    }

    /** 无目标时不允许释放火箭风暴 */
    public canCastWithoutTarget(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ) {
        void skillSource;
        void specialSkillRuntime;
        return false;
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

    /** 读取当前导弹发射世界坐标 */
    private readProjectileSpawnWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const droneRuntime = this._followerDroneRuntimeMap.get(skillSource.sourceKey);
        if (droneRuntime === undefined) {
            throw new Error(`[RocketStorm] 火箭风暴无人机未创建: skillId=${skillSource.skillRuntime.skillId}, sourceKey=${skillSource.sourceKey}`);
        }
        droneRuntime.imgNode.getWorldPosition(out);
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

    /** 确保跟随无人机对象池已经注册 */
    private async ensureFollowerDronePoolRegistered() {
        if (RocketStorm._poolRegisterTask === null) {
            RocketStorm._poolRegisterTask = app.objectPoolManager.registerConfigByPath(
                FOLLOWER_DRONE_POOL_KEY,
                FOLLOWER_DRONE_PREFAB_PATH,
                1,
                9999,
                FOLLOWER_DRONE_BUNDLE,
            );
        }
        await RocketStorm._poolRegisterTask;
    }

    /** 播放指定动画并等待播放结束 */
    private playAnimationAndWait(animation: Animation, clipName: string) {
        return new Promise<void>((resolve) => {
            const onFinished = () => {
                animation.off(Animation.EventType.FINISHED, onFinished);
                resolve();
            };
            animation.on(Animation.EventType.FINISHED, onFinished);
            animation.play(clipName);
        });
    }

    /** 立即回收无人机，避免技能卸载后残留常驻表现 */
    private recycleFollowerDroneImmediately(sourceKey: string) {
        const droneRuntime = this._followerDroneRuntimeMap.get(sourceKey);
        if (droneRuntime === undefined) {
            return;
        }

        this._followerDroneRuntimeMap.delete(sourceKey);
        if (droneRuntime.droneNode.isValid) {
            app.objectPoolManager.recycle(FOLLOWER_DRONE_POOL_KEY, droneRuntime.droneNode);
        }
    }
}
