import { _decorator, CCFloat, CCInteger, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { hasPreviewAffectedEntryId } from '../../../../../cfg/prefabSkillRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { BoomerangBullet } from '../../../../weapon/bullet/boomerangBullet';
import { PrimaryBullet } from '../../../../weapon/bullet/primaryBullet';
import { BattleUnitRuntime } from '../../unitRegistrySystem';
import { BattleSkillCastResult, BattleSkillPrefabConfigPreview, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass, property } = _decorator;

/** 移动速度词条编号 */
const BOOMERANG_MOVE_SPEED_ENTRY_ID = 105;

/** 进化散射弹对象池预热数量 */
const SCATTER_PROJECTILE_WARM_COUNT = 40;

/** 回旋镖单轮释放状态 */
interface BoomerangCycleRuntime {
    /** 本轮最终回旋镖总数快照 */
    projectileCount: number;

    /** 本轮剩余待发射数量 */
    remainingLaunchCount: number;
    /** 当前已占用目标编号集合 */
    activeTargetUnitIdSet: Set<number>;
    /** 当前仍在飞行中的回旋镖数量 */
    activeBoomerangCount: number;
}

/** 回旋镖技能脚本执行器 */
@ccclass('Boomerang')
export class Boomerang extends BaseAutoSkillConfig {
    /** 是否启用进化散射效果 */
    @property({
        displayName: '进化武器',
        tooltip: '启用后，回旋镖首次命中敌人时在目标中心均匀散射常规子弹',
    })
    public configIsAdvancedWeapon: boolean = false;

    /** 回旋镖弹丸预制体 */
    @property({
        type: Prefab,
        displayName: '回旋镖弹丸预制体',
        tooltip: '拖入回旋镖技能实际使用的弹丸预制体',
    })
    public configProjectilePrefab: Prefab | null = null;

    /** 命中特效预制体 */
    @property({
        type: Prefab,
        displayName: '命中特效预制体',
        tooltip: '拖入回旋镖沿途命中敌人时播放的特效预制体',
    })
    public configImpactEffectPrefab: Prefab | null = null;

    /** 进化散射常规弹预制体 */
    @property({
        type: Prefab,
        displayName: '进化散射子弹预制体',
        tooltip: '拖入挂载 PrimaryBullet 的常规弹表现预制体',
        visible() {
            return this.configIsAdvancedWeapon;
        },
    })
    public configScatterProjectilePrefab: Prefab | null = null;

    /** 进化散射常规弹飞行速度 */
    @property({
        type: CCFloat,
        displayName: '进化散射子弹速度',
        tooltip: '进化散射常规弹的飞行速度',
        visible() {
            return this.configIsAdvancedWeapon;
        },
    })
    public configScatterProjectileFlySpeed: number = 1200;

    /** 进化散射常规弹最大飞行距离 */
    @property({
        type: CCFloat,
        displayName: '进化散射子弹最大距离',
        tooltip: '进化散射常规弹的基础最大飞行距离，会受技能范围属性影响',
        visible() {
            return this.configIsAdvancedWeapon;
        },
    })
    public configScatterProjectileFlyDistance: number = 600;

    /** 进化散射常规弹命中判定半径 */
    @property({
        type: CCFloat,
        displayName: '进化散射子弹命中半径',
        tooltip: '进化散射常规弹的命中判定半径，也用于同步显示体积',
        visible() {
            return this.configIsAdvancedWeapon;
        },
    })
    public configScatterProjectileHitRadius: number = 50;

    /** 进化散射常规弹自定义伤害 */
    @property({
        type: CCFloat,
        displayName: '进化散射子弹自定义伤害',
        tooltip: '0 表示沿用回旋镖最终伤害，大于 0 时散射子弹使用该伤害',
        visible() {
            return this.configIsAdvancedWeapon;
        },
    })
    public configScatterProjectileDamage: number = 0;

    /** 每级回旋镖数量 */
    @property({
        type: [CCInteger],
        displayName: '回旋镖数量',
        tooltip: '按技能等级配置的单轮总发射数量',
    })
    public configProjectileCountByLevel: number[] = [1, 2, 3, 4, 5];

    /** 回旋镖飞行速度 */
    @property({
        type: CCFloat,
        displayName: '回旋镖飞行速度',
        tooltip: '去程与回程统一使用的飞行速度',
    })
    public configProjectileFlySpeed: number = 720;

    /** 回旋镖命中半径 */
    @property({
        type: CCFloat,
        displayName: '回旋镖命中半径',
        tooltip: '沿途扫描宽度的一半，也作为受击特效缩放依据',
    })
    public configProjectileHitRadius: number = 50;

    /** 移动速度转伤比例 */
    @property({
        type: CCFloat,
        displayName: '移速转伤比例',
        tooltip: '按最终移动速度乘以该比例，转化为额外伤害；0.3 表示取 30%',
    })
    public configMoveSpeedToDamageRatio: number = 0.3;

    /** 回旋镖弹丸对象池预热数量 */
    @property({
        type: CCInteger,
        displayName: '弹丸预热数量',
        tooltip: '技能注册成功时预热的回旋镖弹丸数量',
    })
    public configProjectileWarmCount: number = 8;

    /** 命中特效对象池预热数量 */
    @property({
        type: CCInteger,
        displayName: '命中特效预热数量',
        tooltip: '技能注册成功时预热的命中特效数量',
    })
    public configImpactEffectWarmCount: number = 8;

    /** 已注册弹丸对象池键集合 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredImpactEffectPoolKeySet: Set<string> = new Set<string>();

    /** 已注册进化散射弹对象池键集合 */
    private _registeredScatterProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 当前发射方向缓存 */
    private _launchDirection: Vec3 = new Vec3();

    /** 当前目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 排序时左侧目标世界坐标缓存 */
    private _sortLeftWorldPosition: Vec3 = new Vec3();

    /** 排序时右侧目标世界坐标缓存 */
    private _sortRightWorldPosition: Vec3 = new Vec3();

    /** 自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否正在执行自动循环 */
    private _isAutoCasting: boolean = false;

    /** 等待回收的恢复回调列表 */
    private _recoverWaitResolveList: Array<(result: boolean) => void> = [];

    constructor() {
        super();
        this.configDesc = '每隔{triggerValue}秒发射回旋镖，命中去程与回程沿途敌人各一次。升级会提高回旋镖数量。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 103, 105, 108, 109];
        this.configCooldownByLevel = [6, 6, 6, 6, 6];
        this.configDamageByLevel = [60, 85, 110, 135, 160];
        this.configEffectiveDamageRangeScaleBase = 1;
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = 150;
        this.configProjectileBasePixelDiameter = 80;
        this.configSearchRange = 400;
    }

    /** 当前技能是否由脚本自管自动释放循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后启动自动释放循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureSkillPoolRegistered(skillSource.skillId);
        if (!this.isSelfManagedAutoSkill()) {
            return;
        }
        if (this._isAutoCasting) {
            return;
        }

        this._isAutoCasting = true;
        this._autoCastLoopVersion += 1;
        const loopVersion = this._autoCastLoopVersion;
        try {
            await this.runAutoCastLoop(skillSource, loopVersion);
        }
        finally {
            if (this._autoCastLoopVersion === loopVersion) {
                this._isAutoCasting = false;
            }
        }
    }

    /** 技能来源注销前停止自动循环并取消等待 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
        this.cancelRecoverWaitTask();
    }

    /** 构建技能预览配置 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            projectilePrefab: this.configProjectilePrefab,
            impactEffectPrefab: this.configImpactEffectPrefab,
            searchRange: this.configSearchRange,
            projectileCount: this.configProjectileCountByLevel.slice(),
            projectileCountByLevel: this.configProjectileCountByLevel.slice(),
            projectileFlySpeed: this.configProjectileFlySpeed,
            projectileHitRadius: this.configProjectileHitRadius,
        };
    }

    /** 执行一次完整回旋镖释放 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        void castResult;
        await this.castSingleCycle(skillSource);
    }

    /** 自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }

            await this.castSingleCycle(skillSource);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }

            const cooldownSeconds = this.buildCooldownDuration(skillSource);
            if (cooldownSeconds <= 0) {
                continue;
            }

            const hasCooldownCompleted = await this.waitForDynamicCooldown(
                skillSource,
                cooldownSeconds,
                () => this.isAutoCastLoopActive(skillSource, loopVersion),
                () => this.buildCooldownDuration(skillSource),
            );
            if (!hasCooldownCompleted) {
                return;
            }
        }
    }

    /** 执行单轮回旋镖发射调度 */
    private async castSingleCycle(skillSource: BattleSkillSourceRuntime) {
        if (this.configProjectilePrefab === null) {
            throw new Error(`[Boomerang] 技能缺少弹丸预制体: skillId=${skillSource.skillId}`);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null || casterRuntime === undefined) {
            throw new Error(`[Boomerang] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const projectileCount = this.buildProjectileCount(
            attributeStats,
            this.readLevelNumberConfigValue(this.configProjectileCountByLevel, skillSource.skillLevel, 'configProjectileCountByLevel'),
        );
        const effectList = this.buildEffectList(skillSource, attributeStats);
        const effectContext = this.buildEffectContext(skillSource);
        const cycleRuntime: BoomerangCycleRuntime = {
            projectileCount: projectileCount,
            remainingLaunchCount: projectileCount,
            activeTargetUnitIdSet: new Set<number>(),
            activeBoomerangCount: 0,
        };

        while (cycleRuntime.remainingLaunchCount > 0) {
            const launchedCount = await this.tryLaunchBoomerangBatch(
                skillSource,
                attributeStats,
                effectList,
                effectContext,
                cycleRuntime,
            );
            if (launchedCount > 0) {
                continue;
            }

            if (cycleRuntime.activeBoomerangCount <= 0) {
                throw new Error(`[Boomerang] 回旋镖调度卡死: skillId=${skillSource.skillId}, remainingLaunchCount=${cycleRuntime.remainingLaunchCount}`);
            }

            const hasRecovered = await this.waitForRecoveredBoomerang();
            if (!hasRecovered) {
                return;
            }
        }
    }

    /** 尝试按当前场上状态发射一批回旋镖 */
    private async tryLaunchBoomerangBatch(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        cycleRuntime: BoomerangCycleRuntime,
    ) {
        const searchRange = this.buildSearchRange(attributeStats, this.configSearchRange);
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        const targetRuntimeList = this.findTargetRuntimeList(skillSource.campId, searchRange);
        if (targetRuntimeList.length <= 0) {
            if (cycleRuntime.activeBoomerangCount > 0) {
                return 0;
            }

            await this.spawnRandomBoomerang(skillSource, attributeStats, effectList, effectContext, cycleRuntime);
            cycleRuntime.remainingLaunchCount -= 1;
            cycleRuntime.activeBoomerangCount += 1;
            return 1;
        }

        let launchCount = 0;
        for (let i = 0; i < targetRuntimeList.length; i++) {
            if (cycleRuntime.remainingLaunchCount <= 0) {
                break;
            }

            const targetRuntime = targetRuntimeList[i];
            if (cycleRuntime.activeTargetUnitIdSet.has(targetRuntime.unitId)) {
                continue;
            }

            await this.spawnTargetBoomerang(
                skillSource,
                attributeStats,
                effectList,
                effectContext,
                targetRuntime,
                cycleRuntime,
            );
            cycleRuntime.remainingLaunchCount -= 1;
            cycleRuntime.activeBoomerangCount += 1;
            cycleRuntime.activeTargetUnitIdSet.add(targetRuntime.unitId);
            launchCount += 1;
        }
        return launchCount;
    }

    /** 生成一枚定向回旋镖 */
    private async spawnTargetBoomerang(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        targetRuntime: BattleUnitRuntime,
        cycleRuntime: BoomerangCycleRuntime,
    ) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        this.readUnitWorldPosition(targetRuntime, this._targetWorldPosition);
        Vec3.subtract(this._launchDirection, this._targetWorldPosition, this._casterWorldPosition);
        if (this._launchDirection.lengthSqr() <= 0) {
            this.buildRandomDirection(this._launchDirection);
        }
        else {
            this._launchDirection.normalize();
        }

        await this.spawnBoomerangBullet(
            skillSource,
            attributeStats,
            effectList,
            effectContext,
            this._launchDirection,
            targetRuntime.unitId,
            cycleRuntime,
        );
    }

    /** 生成一枚随机方向回旋镖 */
    private async spawnRandomBoomerang(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        cycleRuntime: BoomerangCycleRuntime,
    ) {
        this.buildRandomDirection(this._launchDirection);
        await this.spawnBoomerangBullet(
            skillSource,
            attributeStats,
            effectList,
            effectContext,
            this._launchDirection,
            0,
            cycleRuntime,
        );
    }

    /** 生成并初始化回旋镖弹丸 */
    private async spawnBoomerangBullet(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        direction: Vec3,
        targetUnitId: number,
        cycleRuntime: BoomerangCycleRuntime,
    ) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        bulletNode.setWorldPosition(this._casterWorldPosition);
        bulletNode.angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode, skillSource.skillId);
        const finalHitRadius = this.buildProjectileHitRadius(attributeStats, this.configProjectileHitRadius);
        const finalFlyDistance = this.buildProjectileFlyDistance(attributeStats, this.configSearchRange);
        const finalScatterFlyDistance = this.buildScatterProjectileFlyDistance(
            attributeStats,
            this.configScatterProjectileFlyDistance,
        );
        const finalScatterHitRadius = this.buildScatterProjectileHitRadius(
            attributeStats,
            this.configScatterProjectileHitRadius,
        );
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildImpactEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildProjectileFlySpeed(this.configProjectileFlySpeed);
        bulletScript.flyDistance = finalFlyDistance;
        bulletScript.hitRadius = finalHitRadius;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalHitRadius);
        bulletScript.hitEffectScale = this.buildExplosionEffectScale(finalHitRadius);
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.lockedTargetUnitId = targetUnitId;
        if (this.configIsAdvancedWeapon) {
            bulletScript.onFirstTargetHit = (runtime: BattleUnitRuntime) => {
                this.spawnScatterProjectiles(
                    skillSource,
                    effectList,
                    effectContext,
                    cycleRuntime.projectileCount,
                    finalScatterFlyDistance,
                    finalScatterHitRadius,
                    runtime,
                );
            };
        }
        bulletScript.onRecovered = (recoveredTargetUnitId: number) => {
            cycleRuntime.activeBoomerangCount -= 1;
            if (cycleRuntime.activeBoomerangCount < 0) {
                throw new Error(`[Boomerang] 回旋镖回收计数异常: skillId=${skillSource.skillId}, activeBoomerangCount=${cycleRuntime.activeBoomerangCount}`);
            }
            if (recoveredTargetUnitId > 0) {
                cycleRuntime.activeTargetUnitIdSet.delete(recoveredTargetUnitId);
            }
            this.notifyRecoveredBoomerang();
        };
        bulletScript.initBullet(direction, skillSource.campId);
    }

    /** 以首个命中目标为中心均匀散射常规子弹 */
    private spawnScatterProjectiles(
        skillSource: BattleSkillSourceRuntime,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        projectileCount: number,
        flyDistance: number,
        hitRadius: number,
        targetRuntime: BattleUnitRuntime,
    ) {
        const scatterWorldPosition = new Vec3();
        this.readUnitWorldPosition(targetRuntime, scatterWorldPosition);
        const scatterProjectilePoolKey = this.buildScatterProjectilePoolKey(skillSource.skillId);
        const scatterEffectList = this.buildScatterProjectileEffectList(effectList);
        const scatterAngleStep = Math.PI * 2 / projectileCount;
        for (let i = 0; i < projectileCount; i++) {
            const scatterAngle = scatterAngleStep * i;
            const scatterDirection = new Vec3(Math.cos(scatterAngle), Math.sin(scatterAngle), 0);
            void this.spawnScatterProjectile(
                scatterProjectilePoolKey,
                scatterWorldPosition,
                scatterDirection,
                skillSource,
                scatterEffectList,
                effectContext,
                flyDistance,
                hitRadius,
                targetRuntime.unitId,
            );
        }
    }

    /** 生成一枚进化散射常规子弹 */
    private async spawnScatterProjectile(
        scatterProjectilePoolKey: string,
        scatterWorldPosition: Vec3,
        scatterDirection: Vec3,
        skillSource: BattleSkillSourceRuntime,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        flyDistance: number,
        hitRadius: number,
        ignoredHitUnitId: number,
    ) {
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            scatterProjectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        bulletNode.setWorldPosition(scatterWorldPosition);
        bulletNode.angle = Math.atan2(scatterDirection.y, scatterDirection.x) * 180 / Math.PI;

        const bulletScript = this.getScatterBulletScript(bulletNode, skillSource.skillId);
        bulletScript.poolKey = scatterProjectilePoolKey;
        bulletScript.hitEffectKey = this.buildImpactEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildScatterProjectileFlySpeed(this.configScatterProjectileFlySpeed);
        bulletScript.flyDistance = flyDistance;
        bulletScript.hitRadius = hitRadius;
        bulletScript.damageRange = 0;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(hitRadius);
        bulletScript.hitEffectScale = this.buildExplosionEffectScale(hitRadius);
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.ignoredHitUnitId = ignoredHitUnitId;
        bulletScript.initBullet(scatterDirection, skillSource.campId);
    }

    /** 查找当前范围内全部敌方目标，并按距离升序排序 */
    private findTargetRuntimeList(campId: number, searchRange: number) {
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            this._casterWorldPosition,
            campId,
            searchRange,
        );
        targetRuntimeList.sort((left, right) => {
            this.readUnitWorldPosition(left, this._sortLeftWorldPosition);
            this.readUnitWorldPosition(right, this._sortRightWorldPosition);
            const leftDistance = Vec3.distance(this._casterWorldPosition, this._sortLeftWorldPosition);
            const rightDistance = Vec3.distance(this._casterWorldPosition, this._sortRightWorldPosition);
            return leftDistance - rightDistance;
        });
        return targetRuntimeList;
    }

    /** 等待下一枚回旋镖完成回收 */
    private waitForRecoveredBoomerang() {
        return new Promise<boolean>((resolve) => {
            this._recoverWaitResolveList.push(resolve);
        });
    }

    /** 通知一条等待中的回收事件 */
    private notifyRecoveredBoomerang() {
        if (this._recoverWaitResolveList.length <= 0) {
            return;
        }
        const resolve = this._recoverWaitResolveList.shift();
        if (resolve === undefined) {
            return;
        }
        resolve(true);
    }

    /** 取消当前全部等待中的回收任务 */
    private cancelRecoverWaitTask() {
        if (this._recoverWaitResolveList.length <= 0) {
            return;
        }
        const waitResolveList = this._recoverWaitResolveList.slice();
        this._recoverWaitResolveList.length = 0;
        for (let i = 0; i < waitResolveList.length; i++) {
            waitResolveList[i](false);
        }
    }

    /** 构建当前等级最终冷却时长 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null || casterRuntime === undefined) {
            throw new Error(`[Boomerang] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'configCooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[Boomerang] 技能冷却时间不能小于0: skillId=${skillSource.skillId}, cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, this.buildAttributeSkillPreview());
    }

    /** 构建最终索敌范围 */
    private buildSearchRange(
        attributeStats: BattleAttributeStats,
        searchRange: number,
    ) {
        const baseSearchRange = this.buildBaseSearchRange(searchRange);
        return attributeStats.buildSkillRangeValue(baseSearchRange, this.buildAttributeSkillPreview());
    }

    /** 构建基础索敌范围 */
    private buildBaseSearchRange(searchRange: number) {
        if (searchRange <= 0) {
            throw new Error(`[Boomerang] 索敌范围必须大于0: searchRange=${searchRange}`);
        }
        return searchRange;
    }

    /** 构建当前总发射数量 */
    private buildProjectileCount(
        attributeStats: BattleAttributeStats,
        projectileCount: number,
    ) {
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount <= 0) {
            throw new Error(`[Boomerang] 回旋镖数量必须大于0: projectileCount=${projectileCount}`);
        }
        return attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), safeProjectileCount);
    }

    /** 构建回旋镖飞行速度 */
    private buildProjectileFlySpeed(projectileFlySpeed: number) {
        if (projectileFlySpeed <= 0) {
            throw new Error(`[Boomerang] 回旋镖飞行速度必须大于0: projectileFlySpeed=${projectileFlySpeed}`);
        }
        return projectileFlySpeed;
    }

    /** 构建进化散射常规弹飞行速度 */
    private buildScatterProjectileFlySpeed(projectileFlySpeed: number) {
        if (projectileFlySpeed <= 0) {
            throw new Error(`[Boomerang] 进化散射子弹飞行速度必须大于0: projectileFlySpeed=${projectileFlySpeed}`);
        }
        return projectileFlySpeed;
    }

    /** 构建进化散射常规弹最大飞行距离 */
    private buildScatterProjectileFlyDistance(
        attributeStats: BattleAttributeStats,
        projectileFlyDistance: number,
    ) {
        if (projectileFlyDistance <= 0) {
            throw new Error(`[Boomerang] 进化散射子弹最大飞行距离必须大于0: projectileFlyDistance=${projectileFlyDistance}`);
        }
        return attributeStats.buildSkillRangeValue(projectileFlyDistance, this.buildAttributeSkillPreview());
    }

    /** 构建进化散射常规弹命中判定半径 */
    private buildScatterProjectileHitRadius(
        attributeStats: BattleAttributeStats,
        projectileHitRadius: number,
    ) {
        if (projectileHitRadius <= 0) {
            throw new Error(`[Boomerang] 进化散射子弹命中半径必须大于0: projectileHitRadius=${projectileHitRadius}`);
        }
        return attributeStats.buildSkillRangeValue(projectileHitRadius, this.buildAttributeSkillPreview());
    }

    /** 构建进化散射常规弹伤害效果列表 */
    private buildScatterProjectileEffectList(effectList: EffectRuntime[]) {
        const customDamage = this.configScatterProjectileDamage;
        if (customDamage < 0) {
            throw new Error(`[Boomerang] 进化散射子弹自定义伤害不能小于0: customDamage=${customDamage}`);
        }
        if (customDamage === 0) {
            return effectList;
        }

        const scatterEffectList: EffectRuntime[] = [];
        let hasDamageEffect = false;
        for (let i = 0; i < effectList.length; i++) {
            const effectRuntime = effectList[i];
            if (effectRuntime.effectKey === 'damage') {
                scatterEffectList.push({
                    ...effectRuntime,
                    value: customDamage,
                });
                hasDamageEffect = true;
                continue;
            }
            scatterEffectList.push(effectRuntime);
        }
        if (!hasDamageEffect) {
            throw new Error('[Boomerang] 进化散射子弹伤害效果不存在');
        }
        return scatterEffectList;
    }

    /** 构建回旋镖最大飞行距离 */
    private buildProjectileFlyDistance(
        attributeStats: BattleAttributeStats,
        flyDistance: number,
    ) {
        const baseFlyDistance = this.buildBaseSearchRange(flyDistance);
        return attributeStats.buildSkillRangeValue(baseFlyDistance, this.buildAttributeSkillPreview());
    }

    /** 构建最终命中半径 */
    private buildProjectileHitRadius(
        attributeStats: BattleAttributeStats,
        projectileHitRadius: number,
    ) {
        const baseProjectileHitRadius = this.buildBaseProjectileHitRadius(projectileHitRadius);
        return attributeStats.buildSkillRangeValue(baseProjectileHitRadius, this.buildAttributeSkillPreview());
    }

    /** 构建基础命中半径 */
    private buildBaseProjectileHitRadius(projectileHitRadius: number) {
        if (projectileHitRadius <= 0) {
            throw new Error(`[Boomerang] 回旋镖命中半径必须大于0: projectileHitRadius=${projectileHitRadius}`);
        }
        return projectileHitRadius;
    }

    /** 构建弹丸对象池预热数量 */
    private buildProjectileWarmCount(projectileWarmCount: number) {
        const safeProjectileWarmCount = projectileWarmCount | 0;
        if (safeProjectileWarmCount <= 0) {
            throw new Error(`[Boomerang] 弹丸对象池预热数量必须大于0: projectileWarmCount=${projectileWarmCount}`);
        }
        return safeProjectileWarmCount;
    }

    /** 构建命中特效对象池预热数量 */
    private buildImpactEffectWarmCount(impactEffectWarmCount: number) {
        const safeImpactEffectWarmCount = impactEffectWarmCount | 0;
        if (safeImpactEffectWarmCount <= 0) {
            throw new Error(`[Boomerang] 命中特效对象池预热数量必须大于0: impactEffectWarmCount=${impactEffectWarmCount}`);
        }
        return safeImpactEffectWarmCount;
    }

    /** 构建随机方向 */
    private buildRandomDirection(out: Vec3) {
        const randomAngle = Math.random() * Math.PI * 2;
        out.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
    }

    /** 判断自动释放循环当前是否仍然有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (this._autoCastLoopVersion !== loopVersion) {
            return false;
        }
        if (!this._isAutoCasting) {
            return false;
        }
        if (!skillSource.casterNode.isValid) {
            return false;
        }
        if (!this.node.isValid) {
            return false;
        }
        return true;
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null || casterRuntime === undefined) {
            throw new Error(`[Boomerang] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        this.readUnitWorldPosition(casterRuntime, out);
    }

    /** 读取任意单位世界坐标 */
    private readUnitWorldPosition(unitRuntime: BattleUnitRuntime, out: Vec3) {
        if (unitRuntime.damagePos !== null) {
            if (!unitRuntime.damagePos.isValid) {
                app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
                return;
            }
            unitRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, out);
    }

    /** 构建供属性系统使用的最小技能预览 */
    private buildAttributeSkillPreview(): BattleSkillPrefabConfigPreview {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
        };
    }

    /** 构建伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        /** 技能基础伤害 */
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'configDamageByLevel');
        /** 技能伤害结算后的基础最终值 */
        const skillPreview = this.buildAttributeSkillPreview();
        const finalDamage = attributeStats.buildSkillFinalDamage(skillPreview, baseDamage);
        /** 由最终移动速度转化的额外伤害 */
        const moveSpeedBonusDamage = this.buildMoveSpeedBonusDamage(attributeStats, skillPreview);
        const damageEffectTemplate = this.findEffectTemplateByKey('damage');
        return [{
            effectId: damageEffectTemplate.effectId,
            name: damageEffectTemplate.name,
            effectKey: damageEffectTemplate.effectKey,
            value: finalDamage + moveSpeedBonusDamage,
            duration: 0,
        }];
    }

    /** 按最终移动速度构建额外伤害 */
    private buildMoveSpeedBonusDamage(
        attributeStats: BattleAttributeStats,
        skillPreview: BattleSkillPrefabConfigPreview,
    ) {
        if (!hasPreviewAffectedEntryId(skillPreview, BOOMERANG_MOVE_SPEED_ENTRY_ID)) {
            return 0;
        }
        /** 角色当前最终移动速度 */
        const finalMoveSpeed = attributeStats.speed;
        if (finalMoveSpeed < 0) {
            throw new Error(`[Boomerang] 最终移动速度不能小于0: speed=${finalMoveSpeed}`);
        }
        const moveSpeedToDamageRatio = this.buildMoveSpeedToDamageRatio(this.configMoveSpeedToDamageRatio);
        return finalMoveSpeed * moveSpeedToDamageRatio;
    }

    /** 构建移速转伤比例 */
    private buildMoveSpeedToDamageRatio(moveSpeedToDamageRatio: number) {
        if (moveSpeedToDamageRatio < 0) {
            throw new Error(`[Boomerang] 移速转伤比例不能小于0: moveSpeedToDamageRatio=${moveSpeedToDamageRatio}`);
        }
        return moveSpeedToDamageRatio;
    }

    /** 构建效果上下文 */
    private buildEffectContext(skillSource: BattleSkillSourceRuntime) {
        return {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        } as EffectApplyContext;
    }

    /** 按效果键查找效果模板 */
    private findEffectTemplateByKey(effectKey: string) {
        const effectRuntimeMap = app.effectRuntimeData.effectRuntimeMap;
        const effectRuntimeList = Array.from(effectRuntimeMap.values());
        for (let i = 0; i < effectRuntimeList.length; i++) {
            const effectRuntime = effectRuntimeList[i];
            if (effectRuntime.effectKey === effectKey) {
                return effectRuntime;
            }
        }
        throw new Error(`[Boomerang] 效果模板不存在: effectKey=${effectKey}`);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[Boomerang] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保技能对象池已注册 */
    private ensureSkillPoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[Boomerang] 弹丸预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                projectilePoolKey,
                this.configProjectilePrefab,
                this.buildProjectileWarmCount(this.configProjectileWarmCount),
                9999,
                'BoomerangBullet',
            );
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }

        const impactEffectPoolKey = this.buildImpactEffectPoolKey(skillId);
        if (!this._registeredImpactEffectPoolKeySet.has(impactEffectPoolKey)) {
            if (this.configImpactEffectPrefab === null) {
                throw new Error(`[Boomerang] 命中特效预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                impactEffectPoolKey,
                this.configImpactEffectPrefab,
                this.buildImpactEffectWarmCount(this.configImpactEffectWarmCount),
                9999,
            );
            this._registeredImpactEffectPoolKeySet.add(impactEffectPoolKey);
        }

        if (!this.configIsAdvancedWeapon) {
            return;
        }

        const scatterProjectilePoolKey = this.buildScatterProjectilePoolKey(skillId);
        if (this._registeredScatterProjectilePoolKeySet.has(scatterProjectilePoolKey)) {
            return;
        }
        if (this.configScatterProjectilePrefab === null) {
            throw new Error(`[Boomerang] 进化散射子弹预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(
            scatterProjectilePoolKey,
            this.configScatterProjectilePrefab,
            SCATTER_PROJECTILE_WARM_COUNT,
            9999,
            'PrimaryBullet',
        );
        this._registeredScatterProjectilePoolKeySet.add(scatterProjectilePoolKey);
    }

    /** 获取回旋镖弹丸脚本 */
    private getBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(BoomerangBullet);
        if (bulletScript === null) {
            throw new Error(`[Boomerang] 弹丸节点缺少 BoomerangBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
    }

    /** 获取进化散射常规弹脚本 */
    private getScatterBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(PrimaryBullet);
        if (bulletScript === null) {
            throw new Error(`[Boomerang] 进化散射弹节点缺少 PrimaryBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_boomerang_bullet`;
    }

    /** 构建进化散射弹对象池键 */
    private buildScatterProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_boomerang_scatter_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildImpactEffectPoolKey(skillId: number) {
        return `skill_${skillId}_boomerang_hit`;
    }
}
