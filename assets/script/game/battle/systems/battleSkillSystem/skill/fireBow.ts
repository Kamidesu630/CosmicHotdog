import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { EffectPlayAnim } from '../../../../common/effectPlayAnim';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { FireBowBullet } from '../../../../weapon/bullet/fireBowBullet';
import { BattleSkillPrefabConfigPreview, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 火弓技能编号 */
const FIRE_BOW_SKILL_ID = 1007;

/** 技能资源分包 */
const FIRE_BOW_BUNDLE = 'skill';

/** 火弓弹丸资源路径 */
const FIRE_BOW_PROJECTILE_PREFAB_PATH = 'heroSkill/weapon/fireBow/prefab/fireBowBullet';

/** 火弓命中特效资源路径 */
const FIRE_BOW_HIT_EFFECT_PREFAB_PATH = 'common/prefab/goldBoom_1';

/** 火圈表现资源路径 */
const FIRE_BOW_DOT_AREA_PREFAB_PATH = 'heroSkill/weapon/fireBow/prefab/fireBowRang';

/** 火圈运行时 */
interface FireBowDotAreaRuntime {
    /** 火圈中心世界坐标 */
    centerWorldPosition: Vec3;
    /** 火圈剩余持续时间 */
    remainingDuration: number;
    /** 火圈总持续时间 */
    totalDuration: number;
    /** 下次伤害触发剩余时间 */
    tickRemaining: number;
    /** 伤害触发间隔 */
    tickInterval: number;
    /** 火圈伤害半径 */
    radius: number;
    /** 火圈缩放 */
    visualScale: number;
    /** 火圈效果列表 */
    effectList: EffectRuntime[];
    /** 火圈效果上下文 */
    effectContext: EffectApplyContext;
    /** 火圈来源阵营 */
    campId: number;
    /** 火圈对象池键 */
    poolKey: string;
    /** 火圈表现节点 */
    areaNode: Node | null;
}

/** 火弓技能脚本执行器 */
@ccclass('FireBow')
export class FireBow extends BaseWeaponSkillConfig {
    /** 单波弹丸数 */
    public configProjectileCount: number = 1;

    /** 每级波次数量 */
    public configWaveCountByLevel: number[] = [1, 2, 3, 4, 5];

    /** 单波内弹丸间隔 */
    public configProjectileInterval: number = 0.08;

    /** 波次间隔 */
    public configWaveInterval: number = 0.1;

    /** 弹丸飞行距离 */
    public configProjectileFlyDistance: number = 1500;

    /** 弹丸命中半径 */
    public configProjectileHitRadius: number = 20;

    /** 弹丸对象池预热数量 */
    public configProjectileWarmCount: number = 8;

    /** 命中特效对象池预热数量 */
    public configHitEffectWarmCount: number = 8;

    /** 火圈半径 */
    public configDotRadius: number = 50;

    /** 火圈持续时间 */
    public configDotDuration: number = 1.2;

    /** 火圈伤害间隔 */
    public configDotTickInterval: number = 0.2;

    /** 每级火圈伤害 */
    public configDotDamageByLevel: number[] = [20, 28, 36, 44, 52];

    /** 火圈对象池预热数量 */
    public configDotAreaWarmCount: number = 6;

    /** 已注册弹丸对象池键集合 */
    private _registeredBulletKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectKeySet: Set<string> = new Set<string>();

    /** 已注册火圈对象池键集合 */
    private _registeredDotAreaKeySet: Set<string> = new Set<string>();

    /** 施法者坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 当前发射落点缓存 */
    private _shotImpactWorldPosition: Vec3 = new Vec3();

    /** 当前发射方向缓存 */
    private _shotDirection: Vec3 = new Vec3();

    /** 命中火圈位置缓存 */
    private _dotSpawnWorldPosition: Vec3 = new Vec3();

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否已经启动自动循环 */
    private _isAutoCasting: boolean = false;

    /** 火圈实例列表 */
    private _dotAreaRuntimeList: FireBowDotAreaRuntime[] = [];

    constructor() {
        super();
        this.configDesc = '自动锁定敌人发射火焰箭，命中后在落点生成持续伤害火圈。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 103, 107, 108, 109];
        this.configCooldownByLevel = [2.5];
        this.configDamageByLevel = [40, 60, 80, 100, 120];
        this.configEnableProjectileEffectScale = true;
        this.configExplosionEffectBasePixelDiameter = 100;
        this.configProjectileBasePixelDiameter = 20;
        this.configEnableProjectileDurationSpeed = true;
        this.configProjectileFlyDuration = 2;
        this.configSearchRange = 600;
    }

    /** 按技能编号写入完整硬编码默认配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== FIRE_BOW_SKILL_ID) {
            throw new Error(`[FireBow] 不支持的技能编号: skillId=${skillId}`);
        }
        this.configDesc = '对敌人发射火焰箭，命中后在落点生成持续伤害火圈。';
        this.configCooldownByLevel = [2.5];
        this.configDamageByLevel = [40, 60, 80, 100, 120];
        this.configSearchRange = 600;
        this.configProjectileCount = 1;
        this.configWaveCountByLevel = [1, 2, 3, 4, 5];
        this.configProjectileInterval = 0.08;
        this.configWaveInterval = 0.1;
        this.configProjectileFlyDistance = 1500;
        this.configProjectileHitRadius = 20;
        this.configDotRadius = 50;
        this.configDotDuration = 1.2;
        this.configDotTickInterval = 0.2;
        this.configDotDamageByLevel = [20, 28, 36, 44, 52];
    }

    /** 当前技能是否由脚本自身管理自动释放循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后启动自动释放循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        await this.ensureSkillPoolRegistered(skillSource.skillId);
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
        } finally {
            if (this._autoCastLoopVersion === loopVersion) {
                this._isAutoCasting = false;
            }
        }
    }

    /** 技能来源注销前停止自动释放循环并清理火圈 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
        this.recycleAllDotArea();
    }

    /** 构建当前技能对外暴露的最小元信息 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            searchRange: this.configSearchRange,
            projectileCount: this.configProjectileCount,
            waveCountByLevel: this.configWaveCountByLevel.slice(),
            projectileInterval: this.configProjectileInterval,
            waveInterval: this.configWaveInterval,
            projectileFlyDuration: this.configProjectileFlyDuration,
            projectileFlyDistance: this.configProjectileFlyDistance,
            projectileHitRadius: this.configProjectileHitRadius,
            dotRadius: this.configDotRadius,
            dotDuration: this.configDotDuration,
            dotTickInterval: this.configDotTickInterval,
            dotDamageByLevel: this.configDotDamageByLevel.slice(),
        };
    }

    /** 执行火弓一次释放 */
    protected async castWeaponSkill(
        skillSource: BattleSkillSourceRuntime,
    ) {
        await this.castSingleCycle(skillSource);
    }

    protected update(dt: number) {
        if (!this.node.isValid) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (dt <= 0) {
            return;
        }
        if (this._dotAreaRuntimeList.length <= 0) {
            return;
        }

        this.updateDotAreaRuntime(dt);
    }

    /** 执行自动释放循环 */
    private async runAutoCastLoop(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        while (this.isAutoCastLoopActive(skillSource, loopVersion)) {
            const hasGameStarted = await this.waitForGameRunning(() => this.isAutoCastLoopActive(skillSource, loopVersion));
            if (!hasGameStarted) {
                return;
            }
            await this.cast(skillSource);
            if (!this.isAutoCastLoopActive(skillSource, loopVersion)) {
                return;
            }

            const cooldownSeconds = this.buildCooldownDuration(skillSource);
            if (cooldownSeconds <= 0) {
                continue;
            }
            const hasWaitCompleted = await this.waitForDynamicCooldown(
                skillSource,
                cooldownSeconds,
                () => this.isAutoCastLoopActive(skillSource, loopVersion),
                () => this.buildCooldownDuration(skillSource),
            );
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 执行一次完整释放周期 */
    private async castSingleCycle(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[FireBow] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const projectileCount = this.buildProjectileCount(this.configProjectileCount);
        const waveCount = this.buildWaveCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configWaveCountByLevel, skillSource.skillLevel, 'configWaveCountByLevel'),
        );
        const projectileInterval = this.buildProjectileInterval(this.configProjectileInterval);
        const waveInterval = this.buildWaveInterval(this.configWaveInterval);
        const hitEffectList = this.buildHitEffectList(skillSource, attributeStats);
        const dotEffectList = this.buildDotEffectList(skillSource, attributeStats);
        const effectContext = this.buildEffectContext(skillSource);
        const finalDotRadius = this.buildFinalDotRadius(skillSource, attributeStats, this.configDotRadius);
        const finalDotDuration = this.buildFinalDotDuration(skillSource, attributeStats, this.configDotDuration);
        const finalDotTickInterval = this.buildDotTickInterval(this.configDotTickInterval);
        const finalDotVisualScale = this.buildDotVisualScale(finalDotRadius);

        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                const shotTargetNode = this.buildCurrentShotTargetData(skillSource, attributeStats);
                await this.spawnFireBowBullet(
                    skillSource,
                    attributeStats,
                    shotTargetNode,
                    hitEffectList,
                    effectContext,
                    dotEffectList,
                    finalDotRadius,
                    finalDotDuration,
                    finalDotTickInterval,
                    finalDotVisualScale,
                );
                if (projectileIndex >= projectileCount - 1) {
                    continue;
                }
                const hasProjectileWaitCompleted = await this.waitForSeconds(projectileInterval);
                if (!hasProjectileWaitCompleted) {
                    return;
                }
            }

            if (waveIndex >= waveCount - 1) {
                continue;
            }
            const hasWaveWaitCompleted = await this.waitForSeconds(waveInterval);
            if (!hasWaveWaitCompleted) {
                return;
            }
        }
    }

    /** 生成单发火弓弹丸 */
    private async spawnFireBowBullet(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        targetNode: Node | null,
        hitEffectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        dotEffectList: EffectRuntime[],
        dotRadius: number,
        dotDuration: number,
        dotTickInterval: number,
        dotVisualScale: number,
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
        bulletNode.angle = Math.atan2(this._shotDirection.y, this._shotDirection.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode);
        const finalHitRadius = this.buildFinalProjectileHitRadius(skillSource, attributeStats, this.configProjectileHitRadius);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        const finalFlyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        bulletScript.flySpeed = this.buildFireBowProjectileFlySpeed(finalFlyDistance);
        bulletScript.hitRadius = finalHitRadius;
        bulletScript.flyDistance = finalFlyDistance;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalHitRadius);
        bulletScript.skillEffectList = hitEffectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.onHitCreateDotArea = (worldPosition: Vec3) => {
            this._dotSpawnWorldPosition.set(worldPosition);
            this.createDotAreaAtWorldPosition(
                skillSource,
                dotEffectList,
                effectContext,
                dotRadius,
                dotDuration,
                dotTickInterval,
                dotVisualScale,
                this._dotSpawnWorldPosition,
            );
        };
        bulletScript.setTargetData(targetNode, this._shotImpactWorldPosition);
        bulletScript.initBullet(this._shotDirection, skillSource.campId);
        app.audioMgr.playFireBowCastClip();
    }

    /** 在指定世界坐标生成火圈 */
    private createDotAreaAtWorldPosition(
        skillSource: BattleSkillSourceRuntime,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        radius: number,
        duration: number,
        tickInterval: number,
        visualScale: number,
        worldPosition: Vec3,
    ) {
        const dotAreaRuntime: FireBowDotAreaRuntime = {
            centerWorldPosition: new Vec3(worldPosition.x, worldPosition.y, worldPosition.z),
            remainingDuration: duration,
            totalDuration: duration,
            tickRemaining: 0,
            tickInterval: tickInterval,
            radius: radius,
            visualScale: visualScale,
            effectList: effectList.slice(),
            effectContext: effectContext,
            campId: skillSource.campId,
            poolKey: this.buildDotAreaPoolKey(skillSource.skillId),
            areaNode: null,
        };
        this._dotAreaRuntimeList.push(dotAreaRuntime);
        this.spawnDotAreaVisual(dotAreaRuntime);
        this.applyDotAreaDamage(dotAreaRuntime);
        dotAreaRuntime.tickRemaining = tickInterval;
    }

    /** 生成火圈表现节点 */
    private async spawnDotAreaVisual(dotAreaRuntime: FireBowDotAreaRuntime) {
        const areaNode = await app.objectPoolManager.spawnAndInit(
            dotAreaRuntime.poolKey,
            this.buildDotAreaEffectInitData(dotAreaRuntime),
            app.combatData.worldRoot.mapRoot,
            dotAreaRuntime.centerWorldPosition,
        );
        if (dotAreaRuntime.remainingDuration <= 0) {
            app.objectPoolManager.recycle(dotAreaRuntime.poolKey, areaNode);
            return;
        }

        areaNode.active = true;
        areaNode.angle = 0;
        areaNode.setScale(dotAreaRuntime.visualScale, dotAreaRuntime.visualScale, dotAreaRuntime.visualScale);
        dotAreaRuntime.areaNode = areaNode;
        this.playDotAreaAnimation(areaNode);
    }

    /** 播放火圈特效动画 */
    private playDotAreaAnimation(areaNode: Node) {
        const effectPlayAnim = app.objectPoolManager.getCachedScript<EffectPlayAnim>(areaNode);
        effectPlayAnim.playAnimation();
    }

    /** 构建火圈特效初始化参数 */
    private buildDotAreaEffectInitData(dotAreaRuntime: FireBowDotAreaRuntime) {
        return {
            poolKey: dotAreaRuntime.poolKey,
            autoRecycleOnFinished: false,
            recycleDelaySeconds: dotAreaRuntime.totalDuration,
            animationNodeName: '',
        };
    }

    /** 推进全部火圈实例 */
    private updateDotAreaRuntime(dt: number) {
        for (let i = this._dotAreaRuntimeList.length - 1; i >= 0; i--) {
            const dotAreaRuntime = this._dotAreaRuntimeList[i];
            dotAreaRuntime.remainingDuration -= dt;
            dotAreaRuntime.tickRemaining -= dt;

            while (dotAreaRuntime.tickRemaining <= 0) {
                if (dotAreaRuntime.remainingDuration <= 0) {
                    break;
                }
                this.applyDotAreaDamage(dotAreaRuntime);
                dotAreaRuntime.tickRemaining += dotAreaRuntime.tickInterval;
            }

            if (dotAreaRuntime.remainingDuration > 0) {
                continue;
            }

            this.recycleDotArea(dotAreaRuntime);
            this._dotAreaRuntimeList.splice(i, 1);
        }
    }

    /** 对火圈范围内目标结算一次伤害 */
    private applyDotAreaDamage(dotAreaRuntime: FireBowDotAreaRuntime) {
        const targetRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            dotAreaRuntime.centerWorldPosition,
            dotAreaRuntime.campId,
            dotAreaRuntime.radius,
        );
        for (let i = 0; i < targetRuntimeList.length; i++) {
            app.combatData.battleEffectSystem.applyEffectList(
                dotAreaRuntime.effectList,
                dotAreaRuntime.effectContext,
                targetRuntimeList[i].node,
            );
        }
    }

    /** 回收单个火圈表现 */
    private recycleDotArea(dotAreaRuntime: FireBowDotAreaRuntime) {
        if (dotAreaRuntime.areaNode === null) {
            return;
        }
        if (!dotAreaRuntime.areaNode.isValid) {
            dotAreaRuntime.areaNode = null;
            return;
        }
        app.objectPoolManager.recycle(dotAreaRuntime.poolKey, dotAreaRuntime.areaNode);
        dotAreaRuntime.areaNode = null;
    }

    /** 回收全部火圈表现 */
    private recycleAllDotArea() {
        for (let i = 0; i < this._dotAreaRuntimeList.length; i++) {
            this.recycleDotArea(this._dotAreaRuntimeList[i]);
        }
        this._dotAreaRuntimeList.length = 0;
    }

    /** 构建当前一发的锁定目标与飞行方向 */
    private buildCurrentShotTargetData(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
    ) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        const searchRange = this.buildSearchRange(skillSource, attributeStats, this.configSearchRange);
        const targetNode = this.findNearestEnemyNode(skillSource, searchRange);
        if (targetNode !== null) {
            this.readTargetWorldPosition(targetNode, this._shotImpactWorldPosition);
            Vec3.subtract(this._shotDirection, this._shotImpactWorldPosition, this._casterWorldPosition);
            if (this._shotDirection.lengthSqr() <= 0) {
                this.buildRandomDirection(this._shotDirection);
            }
            else {
                this._shotDirection.normalize();
            }
            return targetNode;
        }

        this.buildRandomDirection(this._shotDirection);
        const flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        this._shotImpactWorldPosition.set(
            this._casterWorldPosition.x + this._shotDirection.x * flyDistance,
            this._casterWorldPosition.y + this._shotDirection.y * flyDistance,
            0,
        );
        return null;
    }

    /** 构建当前等级最终冷却时长 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[FireBow] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'configCooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[FireBow] 技能冷却时间不能小于0: skillId=${skillSource.skillId}, cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, this.buildAttributeSkillPreview());
    }

    /** 构建最终索敌范围 */
    private buildSearchRange(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        searchRange: number,
    ) {
        if (searchRange <= 0) {
            return 0;
        }
        return searchRange;
    }

    /** 构建单波子弹数 */
    private buildProjectileCount(projectileCount: number) {
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount <= 0) {
            throw new Error(`[FireBow] 单波子弹数必须大于0: projectileCount=${projectileCount}`);
        }
        return safeProjectileCount;
    }

    /** 构建波次数量 */
    private buildWaveCount(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        waveCount: number,
    ) {
        const safeWaveCount = waveCount | 0;
        if (safeWaveCount <= 0) {
            throw new Error(`[FireBow] 波次数必须大于0: skillId=${skillSource.skillId}, waveCount=${waveCount}`);
        }
        return attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), safeWaveCount);
    }

    /** 构建单波内弹丸间隔 */
    private buildProjectileInterval(projectileInterval: number) {
        if (projectileInterval < 0) {
            throw new Error(`[FireBow] 单波内弹丸间隔不能小于0: projectileInterval=${projectileInterval}`);
        }
        return projectileInterval;
    }

    /** 构建波次间隔 */
    private buildWaveInterval(waveInterval: number) {
        if (waveInterval < 0) {
            throw new Error(`[FireBow] 波次间隔不能小于0: waveInterval=${waveInterval}`);
        }
        return waveInterval;
    }

    /** 按最终飞行距离和配置时长计算速度 */
    private buildFireBowProjectileFlySpeed(flyDistance: number) {
        if (this.configProjectileFlyDuration <= 0) {
            throw new Error(`[FireBow] 弹丸飞行时长必须大于0: flyDuration=${this.configProjectileFlyDuration}`);
        }
        return flyDistance / this.configProjectileFlyDuration;
    }

    /** 构建弹丸飞行距离 */
    private buildProjectileFlyDistance(projectileFlyDistance: number) {
        if (projectileFlyDistance <= 0) {
            throw new Error(`[FireBow] 弹丸飞行距离必须大于0: projectileFlyDistance=${projectileFlyDistance}`);
        }
        return projectileFlyDistance;
    }

    /** 构建弹丸命中半径 */
    private buildProjectileHitRadius(projectileHitRadius: number) {
        if (projectileHitRadius <= 0) {
            throw new Error(`[FireBow] 弹丸命中半径必须大于0: projectileHitRadius=${projectileHitRadius}`);
        }
        return projectileHitRadius;
    }

    /** 构建火圈半径 */
    private buildDotRadius(dotRadius: number) {
        if (dotRadius <= 0) {
            throw new Error(`[FireBow] 火圈半径必须大于0: dotRadius=${dotRadius}`);
        }
        return dotRadius;
    }

    /** 构建火圈持续时间 */
    private buildDotDuration(dotDuration: number) {
        if (dotDuration <= 0) {
            throw new Error(`[FireBow] 火圈持续时间必须大于0: dotDuration=${dotDuration}`);
        }
        return dotDuration;
    }

    /** 构建火圈伤害间隔 */
    private buildDotTickInterval(dotTickInterval: number) {
        if (dotTickInterval <= 0) {
            throw new Error(`[FireBow] 火圈伤害间隔必须大于0: dotTickInterval=${dotTickInterval}`);
        }
        return dotTickInterval;
    }

    /** 构建最终弹丸命中半径 */
    private buildFinalProjectileHitRadius(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        projectileHitRadius: number,
    ) {
        const baseProjectileHitRadius = this.buildProjectileHitRadius(projectileHitRadius);
        return attributeStats.buildSkillRangeValue(baseProjectileHitRadius, this.buildAttributeSkillPreview());
    }

    /** 构建最终火圈半径 */
    private buildFinalDotRadius(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        dotRadius: number,
    ) {
        const baseDotRadius = this.buildDotRadius(dotRadius);
        return attributeStats.buildSkillRangeValue(baseDotRadius, this.buildAttributeSkillPreview());
    }

    /** 构建最终火圈持续时间 */
    private buildFinalDotDuration(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        dotDuration: number,
    ) {
        const baseDotDuration = this.buildDotDuration(dotDuration);
        return attributeStats.buildSkillDurationValue(this.buildAttributeSkillPreview(), baseDotDuration);
    }

    /** 构建火圈缩放 */
    private buildDotVisualScale(finalDotRadius: number) {
        return this.buildExplosionEffectScale(finalDotRadius);
    }

    /** 构建弹丸对象池预热数量 */
    private buildProjectileWarmCount(projectileWarmCount: number) {
        const safeProjectileWarmCount = projectileWarmCount | 0;
        if (safeProjectileWarmCount <= 0) {
            throw new Error(`[FireBow] 弹丸对象池预热数量必须大于0: projectileWarmCount=${projectileWarmCount}`);
        }
        return safeProjectileWarmCount;
    }

    /** 构建命中特效对象池预热数量 */
    private buildHitEffectWarmCount(hitEffectWarmCount: number) {
        const safeHitEffectWarmCount = hitEffectWarmCount | 0;
        if (safeHitEffectWarmCount <= 0) {
            throw new Error(`[FireBow] 命中特效对象池预热数量必须大于0: hitEffectWarmCount=${hitEffectWarmCount}`);
        }
        return safeHitEffectWarmCount;
    }

    /** 构建火圈对象池预热数量 */
    private buildDotAreaWarmCount(dotAreaWarmCount: number) {
        const safeDotAreaWarmCount = dotAreaWarmCount | 0;
        if (safeDotAreaWarmCount <= 0) {
            throw new Error(`[FireBow] 火圈对象池预热数量必须大于0: dotAreaWarmCount=${dotAreaWarmCount}`);
        }
        return safeDotAreaWarmCount;
    }

    /** 构建随机方向 */
    private buildRandomDirection(out: Vec3) {
        const randomAngle = Math.random() * Math.PI * 2;
        out.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
    }

    /** 判断自动释放循环当前是否仍然有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (!skillSource.isAutoCastAllowed()) {
            return false;
        }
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

    /** 查找索敌范围内最近敌人 */
    private findNearestEnemyNode(skillSource: BattleSkillSourceRuntime, searchRange: number) {
        if (searchRange <= 0) {
            return null;
        }
        return app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(
            this._casterWorldPosition,
            skillSource.campId,
            searchRange,
        );
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[FireBow] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.body !== null) {
            casterRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[FireBow] 锁定目标未注册到单位系统: node=${targetNode.name}`);
        }

        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, out);
    }

    /** 构建供属性系统使用的最小技能预览 */
    private buildAttributeSkillPreview(): BattleSkillPrefabConfigPreview {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
        };
    }

    /** 构建直接命中伤害效果列表 */
    private buildHitEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'configDamageByLevel');
        const finalDamage = attributeStats.buildSkillFinalDamage(this.buildAttributeSkillPreview(), baseDamage);
        const damageEffectTemplate = this.findEffectTemplateByKey('damage');
        return [{
            effectId: damageEffectTemplate.effectId,
            name: damageEffectTemplate.name,
            effectKey: damageEffectTemplate.effectKey,
            value: finalDamage,
            duration: 0,
        }];
    }

    /** 构建火圈伤害效果列表 */
    private buildDotEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDotDamageByLevel, skillSource.skillLevel, 'configDotDamageByLevel');
        const finalDamage = attributeStats.buildSkillFinalDamage(this.buildAttributeSkillPreview(), baseDamage);
        const damageEffectTemplate = this.findEffectTemplateByKey('damage');
        return [{
            effectId: damageEffectTemplate.effectId,
            name: damageEffectTemplate.name,
            effectKey: damageEffectTemplate.effectKey,
            value: finalDamage,
            duration: 0,
        }];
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
        throw new Error(`[FireBow] 效果模板不存在: effectKey=${effectKey}`);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[FireBow] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保技能对象池已注册 */
    private async ensureSkillPoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredBulletKeySet.has(projectilePoolKey)) {
            await app.objectPoolManager.registerConfigByPath(
                projectilePoolKey,
                FIRE_BOW_PROJECTILE_PREFAB_PATH,
                this.buildProjectileWarmCount(this.configProjectileWarmCount),
                100,
                FIRE_BOW_BUNDLE,
                'FireBowBullet',
            );
            this._registeredBulletKeySet.add(projectilePoolKey);
        }

        const hitEffectKey = this.buildHitEffectPoolKey(skillId);
        if (!this._registeredHitEffectKeySet.has(hitEffectKey)) {
            await app.objectPoolManager.registerConfigByPath(
                hitEffectKey,
                FIRE_BOW_HIT_EFFECT_PREFAB_PATH,
                this.buildHitEffectWarmCount(this.configHitEffectWarmCount),
                100,
                FIRE_BOW_BUNDLE,
            );
            this._registeredHitEffectKeySet.add(hitEffectKey);
        }

        const dotAreaKey = this.buildDotAreaPoolKey(skillId);
        if (this._registeredDotAreaKeySet.has(dotAreaKey)) {
            return;
        }
        await app.objectPoolManager.registerConfigByPath(
            dotAreaKey,
            FIRE_BOW_DOT_AREA_PREFAB_PATH,
            this.buildDotAreaWarmCount(this.configDotAreaWarmCount),
            100,
            FIRE_BOW_BUNDLE,
            'EffectPlayAnim',
        );
        this._registeredDotAreaKeySet.add(dotAreaKey);
    }

    /** 读取火弓弹丸脚本 */
    private getBulletScript(bulletNode: Node) {
        return app.objectPoolManager.getCachedScript<FireBowBullet>(bulletNode);
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_fireBow_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_fireBow_hit`;
    }

    /** 构建火圈对象池键 */
    private buildDotAreaPoolKey(skillId: number) {
        return `skill_${skillId}_fireBow_dotArea`;
    }
}
