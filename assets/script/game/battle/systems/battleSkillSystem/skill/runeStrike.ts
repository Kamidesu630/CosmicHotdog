import { _decorator, CCFloat, CCInteger, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { RuneStrikeBullet, RuneStrikeWaveImpactRuntime } from '../../../../weapon/bullet/runeStrikeBullet';
import { BattleSkillCastResult, BattleSkillPrefabConfigPreview, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseAutoSkillConfig } from './baseAutoSkillConfig';

const { ccclass, property } = _decorator;

/** 符文打击技能脚本执行器 */
@ccclass('RuneStrike')
export class RuneStrike extends BaseAutoSkillConfig {
    /** 符文弹预制体 */
    @property({
        type: Prefab,
        displayName: '符文弹预制体',
        tooltip: '拖入符文打击实际使用的弹丸预制体',
    })
    public configProjectilePrefab: Prefab | null = null;

    /** 命中特效预制体 */
    @property({
        type: Prefab,
        displayName: '命中特效预制体',
        tooltip: '拖入符文弹命中时使用的特效预制体',
    })
    public configHitEffectPrefab: Prefab | null = null;

    /** 单波弹丸数 */
    @property({
        type: CCInteger,
        displayName: '单波弹丸数',
        tooltip: '每一波内连续射出的弹丸数量',
    })
    public configProjectileCount: number = 1;

    /** 每级波次数量 */
    @property({
        type: [CCInteger],
        displayName: '发射波次',
        tooltip: '每次技能总共发射多少波符文弹',
    })
    public configWaveCountByLevel: number[] = [3, 4, 5, 6, 7];

    /** 单波内弹丸间隔 */
    @property({
        type: CCFloat,
        displayName: '单波间隔',
        tooltip: '同一波内连续两发弹丸的间隔时间',
    })
    public configProjectileInterval: number = 0.05;

    /** 波次间隔 */
    @property({
        type: CCFloat,
        displayName: '波次间隔',
        tooltip: '相邻两波符文弹之间的等待时间',
    })
    public configWaveInterval: number = 0.1;

    /** 弹丸飞行速度 */
    @property({
        type: CCFloat,
        displayName: '弹丸飞行速度',
        tooltip: '符文弹飞行速度',
    })
    public configProjectileFlySpeed: number = 750;

    /** 弹丸飞行距离 */
    @property({
        type: CCFloat,
        displayName: '弹丸飞行距离',
        tooltip: '符文弹最远飞行距离',
    })
    public configProjectileFlyDistance: number = 1500;

    /** 弹丸命中半径 */
    @property({
        type: CCFloat,
        displayName: '弹丸命中半径',
        tooltip: '符文弹飞行碰撞半径',
    })
    public configProjectileHitRadius: number = 20;

    /** 弹丸对象池预热数量 */
    @property({
        type: CCInteger,
        displayName: '弹丸预热数量',
        tooltip: '技能注册成功时预热的弹丸数量',
    })
    public configProjectileWarmCount: number = 8;

    /** 命中特效对象池预热数量 */
    @property({
        type: CCInteger,
        displayName: '命中特效预热数量',
        tooltip: '技能注册成功时预热的命中特效数量',
    })
    public configHitEffectWarmCount: number = 8;

    /** 已注册弹丸对象池键集合 */
    private _registeredBulletKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键集合 */
    private _registeredHitEffectKeySet: Set<string> = new Set<string>();

    /** 施法者坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 锁定爆点缓存 */
    private _lockedImpactWorldPosition: Vec3 = new Vec3();

    /** 锁定飞行方向缓存 */
    private _lockedDirection: Vec3 = new Vec3();

    /** 当前自动循环版本号 */
    private _autoCastLoopVersion: number = 0;

    /** 当前是否已经启动自动循环 */
    private _isAutoCasting: boolean = false;

    constructor() {
        super();
        this.configDesc = '自动锁定最近敌人，连续发射多波符文弹并造成伤害。';
        this.configAffectedAttrIdList = [1];
        this.configAffectedEntryIdList = [101, 103, 108, 109];
        this.configCooldownByLevel = [2.5, 2.5, 2.5, 2.5, 2.5];
        this.configDamageByLevel = [60, 80, 100, 120, 140];
        this.configSearchRange = 400;
    }

    /** 当前技能是否由脚本自身管理自动释放循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后启动自动释放循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureSkillBulletPoolRegistered(skillSource.skillId);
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

    /** 技能来源注销前停止自动释放循环 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        void skillSource;
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 构建当前技能对外暴露的最小元信息 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            projectilePrefab: this.configProjectilePrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            searchRange: this.configSearchRange,
            projectileCount: this.configProjectileCount,
            waveCountByLevel: this.configWaveCountByLevel.slice(),
            projectileInterval: this.configProjectileInterval,
            waveInterval: this.configWaveInterval,
            projectileFlySpeed: this.configProjectileFlySpeed,
            projectileFlyDistance: this.configProjectileFlyDistance,
            projectileHitRadius: this.configProjectileHitRadius,
        };
    }

    /** 执行符文打击 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        void castResult;
        await this.castSingleCycle(skillSource);
    }

    /** 执行自动释放循环 */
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
        if (this.configProjectilePrefab === null) {
            throw new Error(`[RuneStrike] 技能缺少弹丸预制体: skillId=${skillSource.skillId}`);
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const projectileCount = this.buildProjectileCount(
            this.configProjectileCount,
        );
        const waveCount = this.buildWaveCount(
            skillSource,
            attributeStats,
            this.readLevelNumberConfigValue(this.configWaveCountByLevel, skillSource.skillLevel, 'waveCountByLevel'),
        );
        const effectList = this.buildEffectList(skillSource, attributeStats);
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };
        const projectileInterval = this.buildProjectileInterval(this.configProjectileInterval);
        const waveInterval = this.buildWaveInterval(this.configWaveInterval);

        const lockedTargetNode = this.buildLockedTargetData(skillSource, attributeStats);
        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            /** 当前波次共享命中结果 */
            const waveImpactRuntime: RuneStrikeWaveImpactRuntime = {
                hasImpact: false,
                impactWorldPosition: new Vec3(
                    this._lockedImpactWorldPosition.x,
                    this._lockedImpactWorldPosition.y,
                    this._lockedImpactWorldPosition.z,
                ),
            };
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                await this.spawnRuneStrikeBullet(
                    skillSource,
                    attributeStats,
                    effectList,
                    effectContext,
                    lockedTargetNode,
                    projectileIndex === 0,
                    waveImpactRuntime,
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

    /** 构建当前等级最终冷却时长 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'configCooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[RuneStrike] 技能冷却时间不能小于0: skillId=${skillSource.skillId}, cooldown=${baseCooldown}`);
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        return attributeStats.buildActiveSkillCooldown(baseCooldown, this.buildAttributeSkillPreview());
    }

    /** 构建本次技能固定锁定数据 */
    private buildLockedTargetData(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
    ) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        const searchRange = this.buildSearchRange(skillSource, attributeStats, this.configSearchRange);
        const targetNode = this.findNearestEnemyNode(skillSource, searchRange);
        if (targetNode !== null) {
            this.readTargetWorldPosition(targetNode, this._lockedImpactWorldPosition);
            Vec3.subtract(this._lockedDirection, this._lockedImpactWorldPosition, this._casterWorldPosition);
            if (this._lockedDirection.lengthSqr() <= 0) {
                this.buildRandomDirection(this._lockedDirection);
            } else {
                this._lockedDirection.normalize();
            }
            return targetNode;
        }

        this.buildRandomDirection(this._lockedDirection);
        const flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        this._lockedImpactWorldPosition.set(
            this._casterWorldPosition.x + this._lockedDirection.x * flyDistance,
            this._casterWorldPosition.y + this._lockedDirection.y * flyDistance,
            0,
        );
        return null;
    }

    /** 构建最终索敌范围 */
    private buildSearchRange(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        searchRange: number,
    ) {
        void skillSource;
        void attributeStats;
        if (searchRange <= 0) {
            return 0;
        }
        return searchRange;
    }

    /** 生成单发符文打击弹丸 */
    private async spawnRuneStrikeBullet(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        lockedTargetNode: Node | null,
        shouldDealDamage: boolean,
        waveImpactRuntime: RuneStrikeWaveImpactRuntime,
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
        bulletNode.angle = Math.atan2(this._lockedDirection.y, this._lockedDirection.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode, skillSource.skillId);
        /** 当前最终命中半径 */
        const finalHitRadius = this.buildFinalProjectileHitRadius(
            skillSource,
            attributeStats,
            this.configProjectileHitRadius,
        );
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildProjectileFlySpeed(this.configProjectileFlySpeed);
        bulletScript.hitRadius = finalHitRadius;
        bulletScript.flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalHitRadius);
        bulletScript.shouldDealDamage = shouldDealDamage;
        bulletScript.waveImpactRuntime = waveImpactRuntime;
        bulletScript.skillEffectList = null;
        bulletScript.skillEffectContext = null;
        if (shouldDealDamage) {
            bulletScript.skillEffectList = effectList;
            bulletScript.skillEffectContext = effectContext;
        }
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.setTargetData(lockedTargetNode, this._lockedImpactWorldPosition);
        bulletScript.initBullet(this._lockedDirection, skillSource.campId);
    }

    /** 构建单波子弹数 */
    private buildProjectileCount(projectileCount: number) {
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount <= 0) {
            throw new Error(`[RuneStrike] 单波子弹数必须大于0: projectileCount=${projectileCount}`);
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
            throw new Error(`[RuneStrike] 波次数必须大于0: skillId=${skillSource.skillId}, waveCount=${waveCount}`);
        }
        return attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), safeWaveCount);
    }

    /** 构建单波内弹丸间隔 */
    private buildProjectileInterval(projectileInterval: number) {
        if (projectileInterval < 0) {
            throw new Error(`[RuneStrike] 单波内弹丸间隔不能小于0: projectileInterval=${projectileInterval}`);
        }
        return projectileInterval;
    }

    /** 构建波次间隔 */
    private buildWaveInterval(waveInterval: number) {
        if (waveInterval < 0) {
            throw new Error(`[RuneStrike] 波次间隔不能小于0: waveInterval=${waveInterval}`);
        }
        return waveInterval;
    }

    /** 构建弹丸飞行速度 */
    private buildProjectileFlySpeed(projectileFlySpeed: number) {
        if (projectileFlySpeed <= 0) {
            throw new Error(`[RuneStrike] 弹丸飞行速度必须大于0: projectileFlySpeed=${projectileFlySpeed}`);
        }
        return projectileFlySpeed;
    }

    /** 构建弹丸飞行距离 */
    private buildProjectileFlyDistance(projectileFlyDistance: number) {
        if (projectileFlyDistance <= 0) {
            throw new Error(`[RuneStrike] 弹丸飞行距离必须大于0: projectileFlyDistance=${projectileFlyDistance}`);
        }
        return projectileFlyDistance;
    }

    /** 构建弹丸命中半径 */
    private buildProjectileHitRadius(projectileHitRadius: number) {
        if (projectileHitRadius <= 0) {
            throw new Error(`[RuneStrike] 弹丸命中半径必须大于0: projectileHitRadius=${projectileHitRadius}`);
        }
        return projectileHitRadius;
    }

    /** 构建最终弹丸命中半径 */
    private buildFinalProjectileHitRadius(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        projectileHitRadius: number,
    ) {
        void skillSource;
        const baseProjectileHitRadius = this.buildProjectileHitRadius(projectileHitRadius);
        return attributeStats.buildSkillRangeValue(baseProjectileHitRadius, this.buildAttributeSkillPreview());
    }

    /** 构建弹丸对象池预热数量 */
    private buildProjectileWarmCount(projectileWarmCount: number) {
        const safeProjectileWarmCount = projectileWarmCount | 0;
        if (safeProjectileWarmCount <= 0) {
            throw new Error(`[RuneStrike] 弹丸对象池预热数量必须大于0: projectileWarmCount=${projectileWarmCount}`);
        }
        return safeProjectileWarmCount;
    }

    /** 构建命中特效对象池预热数量 */
    private buildHitEffectWarmCount(hitEffectWarmCount: number) {
        const safeHitEffectWarmCount = hitEffectWarmCount | 0;
        if (safeHitEffectWarmCount <= 0) {
            throw new Error(`[RuneStrike] 命中特效对象池预热数量必须大于0: hitEffectWarmCount=${hitEffectWarmCount}`);
        }
        return safeHitEffectWarmCount;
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
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 读取目标世界坐标 */
    private readTargetWorldPosition(targetNode: Node, out: Vec3) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[RuneStrike] 锁定目标未注册到单位系统: node=${targetNode.name}`);
        }

        if (targetRuntime.damagePos !== null) {
            targetRuntime.damagePos.getWorldPosition(out);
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

    /** 构建当前等级伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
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
        throw new Error(`[RuneStrike] 效果模板不存在: effectKey=${effectKey}`);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[RuneStrike] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保技能弹丸与命中特效对象池已注册 */
    private ensureSkillBulletPoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredBulletKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[RuneStrike] 弹丸预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(
                projectilePoolKey,
                this.configProjectilePrefab,
                this.buildProjectileWarmCount(this.configProjectileWarmCount),
                9999,
                'RuneStrikeBullet',
            );
            this._registeredBulletKeySet.add(projectilePoolKey);
        }

        const hitEffectKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectKeySet.has(hitEffectKey)) {
            return;
        }

        if (this.configHitEffectPrefab === null) {
            throw new Error(`[RuneStrike] 命中特效预制体未配置: skillId=${skillId}`);
        }

        app.objectPoolManager.registerConfig(
            hitEffectKey,
            this.configHitEffectPrefab,
            this.buildHitEffectWarmCount(this.configHitEffectWarmCount),
            9999,
        );
        this._registeredHitEffectKeySet.add(hitEffectKey);
    }

    /** 获取符文打击弹丸脚本 */
    private getBulletScript(bulletNode: Node, skillId: number) {
        const bulletScript = bulletNode.getComponent(RuneStrikeBullet);
        if (bulletScript === null) {
            throw new Error(`[RuneStrike] 弹丸节点缺少 RuneStrikeBullet 组件: skillId=${skillId}, node=${bulletNode.name}`);
        }
        return bulletScript;
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_runeStrike_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_runeStrike_hit`;
    }
}
