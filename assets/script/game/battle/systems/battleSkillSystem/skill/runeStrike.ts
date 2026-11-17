import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { PrimaryBullet } from '../../../../weapon/bullet/primaryBullet';
import { PiercingBullet } from '../../../../weapon/bullet/piercingBullet';
import { BattleSkillRuntimeConfig, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';

const { ccclass } = _decorator;

/** 符箓技能编号 */
const RUNE_STRIKE_SKILL_ID = 1006;
/** 技能资源分包 */
const RUNE_STRIKE_BUNDLE = 'skill';
/** 符箓弹丸资源路径 */
const RUNE_STRIKE_PROJECTILE_PATH = 'heroSkill/weapon/runeStrike/prefab/runeStrikeBullet';
/** 符箓命中特效资源路径 */
const RUNE_STRIKE_HIT_EFFECT_PATH = 'heroSkill/weapon/runeStrike/prefab/runeStrikeBoom';
/** 弹丸对象池预热数量 */
const RUNE_STRIKE_PROJECTILE_WARM_COUNT = 10;
/** 命中特效对象池预热数量 */
const RUNE_STRIKE_HIT_EFFECT_WARM_COUNT = 10;

/** 符文打击技能脚本执行器 */
@ccclass('RuneStrike')
export class RuneStrike extends BaseWeaponSkillConfig {
    /** 单波弹丸数 */
    public configProjectileCount: number = 0;

    /** 每级波次数量 */
    public configWaveCountByLevel: number[] = [];

    /** 单波内弹丸间隔 */
    public configProjectileInterval: number = 0;

    /** 波次间隔 */
    public configWaveInterval: number = 0;

    /** 弹丸飞行距离 */
    public configProjectileFlyDistance: number = 0;

    /** 弹丸命中半径 */
    public configProjectileHitRadius: number = 0;
    /** 每级额外扩散符箓数 */
    public configScatterCountByLevel: number[] = [];
    /** 扩散符箓夹角 */
    public configScatterAngle = 0;
    /** 当前等级是否启用穿透 */
    public configPiercing = false;

    /** 弹丸对象池预热数量 */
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
    }

    /** 按技能编号初始化表外固定配置 */
    public initializeSkillConfig(skillId: number) {
        if (skillId !== RUNE_STRIKE_SKILL_ID) {
            throw new Error(`[RuneStrike] 不支持的技能编号: skillId=${skillId}`);
        }
    }

    /** 当前技能是否由脚本自身管理自动释放循环 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后启动自动释放循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        await this.ensureSkillBulletPoolRegistered(skillSource.skillId);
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
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 执行符文打击 */
    protected async castWeaponSkill(
        skillSource: BattleSkillSourceRuntime,
    ) {
        await this.castSingleCycle(skillSource);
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
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const projectileCount = this.buildProjectileCount(
            this.configProjectileCount + attributeStats.readWeaponEquipmentEffect(skillSource.skillId, 'runeCount'),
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

        /** 当前施法锁定装备扩散概率，扩散弹不递归判定 */
        const equipmentScatterChance = attributeStats.readWeaponEquipmentEffect(skillSource.skillId, 'runeScatter');
        const lockedTargetNode = this.buildLockedTargetData(skillSource, attributeStats);
        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                await this.spawnRuneStrikeBullet(
                    skillSource,
                    attributeStats,
                    effectList,
                    effectContext,
                    lockedTargetNode,
                );
                if (equipmentScatterChance > 0 && Math.random() * 100 < equipmentScatterChance) {
                    await this.castScatter(skillSource, attributeStats, effectList, effectContext, lockedTargetNode, 2);
                }
                /** 包含本枚在内的剩余主弹数量 */
                const remainingProjectileCount = (waveCount - waveIndex) * projectileCount - projectileIndex;
                // 四级仅最后一枚扩散，五级从倒数第二枚开始扩散。
                if (skillSource.skillLevel >= 4 && remainingProjectileCount <= (skillSource.skillLevel >= 5 ? 2 : 1)) {
                    await this.castScatter(skillSource, attributeStats, effectList, effectContext, lockedTargetNode);
                }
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

    /** 末尾主弹使用同一批伤害快照，按当前等级数量向两侧扩散 */
    private async castScatter(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats,
        effectList: EffectRuntime[], context: EffectApplyContext, target: Node | null, scatterCount?: number) {
        /** 当前等级额外扩散数量 */
        const count = scatterCount === undefined
            ? this.readLevelNumberConfigValue(this.configScatterCountByLevel, skillSource.skillLevel, 'scatterCountByLevel') : scatterCount;
        for (let index = 0; index < count; index++) {
            /** 扩散方向在锁定方向两侧对称展开 */
            const offset = (index - (count - 1) / 2) * this.configScatterAngle;
            await this.spawnRuneStrikeBullet(skillSource, attributeStats, effectList, context, target, offset);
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
        return attributeStats.buildActiveSkillCooldown(baseCooldown, this.buildAttributeSkillConfig());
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
        angleOffset = 0,
    ) {
        /** 本发弹丸是否已解锁穿透 */
        const isPiercing = this.configPiercing;
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId, isPiercing);
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            projectilePoolKey,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        bulletNode.active = true;
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        bulletNode.setWorldPosition(this._casterWorldPosition);
        /** 扩散弹独立方向，不改写本轮锁定方向 */
        const angle = angleOffset * Math.PI / 180;
        const direction = new Vec3(this._lockedDirection.x * Math.cos(angle) - this._lockedDirection.y * Math.sin(angle),
            this._lockedDirection.x * Math.sin(angle) + this._lockedDirection.y * Math.cos(angle), 0);
        bulletNode.angle = Math.atan2(direction.y, direction.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode);
        /** 当前最终命中半径 */
        /** 碰撞范围使用本次施法快照 */
        const finalHitRadius = this.buildProjectileHitRadius(this.configProjectileHitRadius) * this.readDamageRangeScale(effectList);
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildProjectileFlySpeed();
        bulletScript.hitRadius = finalHitRadius;
        bulletScript.flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        bulletScript.damageRange = 0;
        bulletScript.skillHitRadius = 0;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalHitRadius);
        bulletScript.hitEffectScale = 1;
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.setTargetData(lockedTargetNode, this._lockedImpactWorldPosition);
        if (isPiercing) {
            /** 穿透弹只在命中目标时播放特效，终点不播放爆炸表现 */
            const piercingBullet = bulletScript as PiercingBullet;
            piercingBullet.playHitEffectOnTarget = true;
            piercingBullet.playEndHitEffect = false;
        }
        bulletScript.initBullet(direction, skillSource.campId);
        bulletScript.playHero1AttackHitSound = true;
        app.audioMgr.playHero1AttackCastClip();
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
        return attributeStats.buildSkillCountValue(this.buildAttributeSkillConfig(), safeWaveCount);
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
    private buildProjectileFlySpeed() {
        if (this.configProjectileFlySpeed <= 0) {
            throw new Error(`[RuneStrike] 弹丸飞行速度必须大于0: speed=${this.configProjectileFlySpeed}`);
        }
        return this.configProjectileFlySpeed;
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
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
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
            throw new Error(`[RuneStrike] 锁定目标未注册到单位系统: node=${targetNode.name}`);
        }

        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, out);
    }

    /** 构建供属性系统使用的最小技能运行配置 */
    private buildAttributeSkillConfig(): BattleSkillRuntimeConfig {
        return {
            ...this.buildBaseAttributeSkillConfig(),
            targetRelation: 'enemy',
        };
    }

    /** 构建当前等级伤害效果列表 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        /** 施法等级对应的攻击力百分比系数 */
        const damagePercent = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'damageByLevel');
        return [attributeStats.buildSkillDamageEffect(skillSource.skillRuntimeConfig, damagePercent)];
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[RuneStrike] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 确保技能弹丸与命中特效对象池已注册 */
    private async ensureSkillBulletPoolRegistered(skillId: number) {
        for (const isPiercing of [false, true]) {
            /** 普通弹与穿透弹使用独立对象池，避免组件混用 */
            const projectilePoolKey = this.buildProjectilePoolKey(skillId, isPiercing);
            if (this._registeredBulletKeySet.has(projectilePoolKey)) {
                continue;
            }
            await app.objectPoolManager.registerConfigByPath(
                projectilePoolKey,
                RUNE_STRIKE_PROJECTILE_PATH,
                RUNE_STRIKE_PROJECTILE_WARM_COUNT,
                100,
                RUNE_STRIKE_BUNDLE,
                isPiercing ? 'PiercingBullet' : 'PrimaryBullet',
            );
            this._registeredBulletKeySet.add(projectilePoolKey);
        }

        const hitEffectKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectKeySet.has(hitEffectKey)) {
            return;
        }

        await app.objectPoolManager.registerConfigByPath(
            hitEffectKey,
            RUNE_STRIKE_HIT_EFFECT_PATH,
            RUNE_STRIKE_HIT_EFFECT_WARM_COUNT,
            100,
            RUNE_STRIKE_BUNDLE,
        );
        this._registeredHitEffectKeySet.add(hitEffectKey);
    }

    /** 获取符文打击弹丸脚本 */
    private getBulletScript(bulletNode: Node) {
        return app.objectPoolManager.getCachedScript<PrimaryBullet | PiercingBullet>(bulletNode);
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number, isPiercing = false) {
        return isPiercing ? `skill_${skillId}_runeStrike_piercing_bullet` : `skill_${skillId}_runeStrike_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_runeStrike_hit`;
    }
}
