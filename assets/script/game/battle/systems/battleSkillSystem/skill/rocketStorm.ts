import { _decorator, Animation, CCFloat, CCInteger, Enum, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import {
    BattleSkillCastResult,
    BattleSkillScriptProjectileResult,
    BattleSkillSourceRuntime,
} from '../battleSkillTypes';
import { BaseSkillConfig } from './baseSkillConfig';

const { ccclass, property } = _decorator;

const FULL_CIRCLE_RADIAN = Math.PI * 2;
const FOLLOWER_DRONE_POOL_KEY = 'followerDrone';
const FOLLOWER_DRONE_PREFAB_PATH = 'rocketStorm/prefab/followerDrone';
const FOLLOWER_DRONE_BUNDLE = 'skill';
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

/** 技能释放模式配置 */
enum RocketStormConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 火箭风暴脚本投射物几何执行器 */
@ccclass('RocketStorm')
export class RocketStorm extends BaseSkillConfig {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 5;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = 'UWVU魔爆炮';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_weapon_4';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每{triggerValue}秒，对最近敌人，发射{waveCount}枚火箭轰炸。对命中的敌人造成伤害。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = true;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(RocketStormConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: RocketStormConfigCastMode = RocketStormConfigCastMode.AUTO;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = 'common';

    /** 常驻无人机特效 */
    @property({
        type: Prefab,
        displayName: '常驻无人机特效',
        tooltip: '拖入火箭风暴常驻跟随无人机预制体',
    })
    public configDroneEffectPrefab: Prefab | null = null;

    /** 受影响基础属性编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响基础属性ID',
        tooltip: '1 代表吃全部基础属性；当前沿用旧配表含义',
    })
    public configAffectedAttrIdList: number[] = [1];

    /** 受影响词条编号列表 */
    @property({
        type: [CCInteger],
        displayName: '受影响词条ID',
        tooltip: '当前技能会被这些武器词条放大或改变',
    })
    public configAffectedEntryIdList: number[] = [1, 8, 3, 9];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的主动释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [1, 0.85, 0.7, 0.65, 0.5];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '每枚火箭命中时使用的基础伤害',
    })
    public configDamageByLevel: number[] = [45, 50, 55, 60, 65];

    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '优先锁定最近敌人的最大搜索半径',
    })
    public configSearchRange: number = 600;

    /** 单轮发射数量 */
    @property({
        type: CCInteger,
        displayName: '单轮火箭数',
        tooltip: '每一轮同时发射的火箭数量',
    })
    public configProjectileCount: number = 3;

    /** 每级波次数量 */
    @property({
        type: [CCInteger],
        displayName: '发射波次',
        tooltip: '每次技能总共发射多少轮火箭',
    })
    public configWaveCountByLevel: number[] = [1, 1, 2, 2, 3];

    /** 波次间隔 */
    @property({
        type: CCFloat,
        displayName: '波次间隔',
        tooltip: '相邻两轮火箭发射之间的等待时间',
    })
    public configWaveInterval: number = 0.25;

    /** 随机落点半径 */
    @property({
        type: CCFloat,
        displayName: '落点半径',
        tooltip: '围绕目标中心随机散布的半径',
    })
    public configSpawnRadius: number = 5;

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
    private _projectileResult: BattleSkillScriptProjectileResult;

    /** 当前活跃无人机索引 */
    private _followerDroneRuntimeMap: Map<string, FollowerDroneRuntime> = new Map();

    constructor() {
        super();
        this._projectileResult = {
            spawnWorldPosition: new Vec3(),
            landingWorldPosition: new Vec3(),
            direction: new Vec3(),
            hasLandingPoint: true,
        };
    }

    /** 构建当前预制体配置快照，便于后续正式接入技能读取流程 */
    public buildPrefabConfigPreview() {
        return {
            skillId: this.configSkillId,
            skillName: this.configSkillName,
            iconPath: this.configIconPath,
            desc: this.configDesc,
            isUpgrade: this.configIsUpgrade,
            castMode: this.buildConfigCastModeName(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            bundleName: this.configBundleName,
            droneEffectPrefab: this.configDroneEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldownByLevel: this.configCooldownByLevel.slice(),
            damageByLevel: this.configDamageByLevel.slice(),
            searchRange: this.configSearchRange,
            projectileCount: this.configProjectileCount,
            waveCountByLevel: this.configWaveCountByLevel.slice(),
            waveInterval: this.configWaveInterval,
            spawnRadius: this.configSpawnRadius,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === RocketStormConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 构建火箭风暴单发几何结果 */
    public buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const spawnRadius = this.configSpawnRadius;
        if (spawnRadius <= 0) {
            throw new Error(`[RocketStorm] 火箭风暴随机落点半径必须大于0: skillId=${skillSource.skillId}, spawnRadius=${spawnRadius}`);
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
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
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
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this.recycleFollowerDroneImmediately(skillSource.sourceKey);
    }

    /** 技能注册后先进入冷却 */
    public shouldStartCooldownOnRegister(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        return true;
    }

    /** 无目标时不允许释放火箭风暴 */
    public canCastWithoutTarget(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        return false;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RocketStorm] 火箭风暴施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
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
            return;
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
