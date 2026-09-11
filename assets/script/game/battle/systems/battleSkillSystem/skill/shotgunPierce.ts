import { _decorator, CCFloat, CCInteger, Node, Prefab, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { PiercingBullet } from '../../../../weapon/bullet/piercingBullet';
import { BattleSkillPrefabConfigPreview, BattleSkillSourceRuntime } from './baseSkillConfig';
import { BaseWeaponSkillConfig } from './baseWeaponSkillConfig';
import { ExtraAmmo } from './extraAmmo';

const { ccclass, property } = _decorator;
const DEGREE_TO_RADIAN = Math.PI / 180;
const RADIAN_TO_DEGREE = 180 / Math.PI;

/** 霰弹穿透技能执行器 */
@ccclass('ShotgunPierce')
export class ShotgunPierce extends BaseWeaponSkillConfig {
    /** 穿透弹预制体 */
    @property({ type: Prefab, displayName: '穿透弹预制体' })
    public configProjectilePrefab: Prefab | null = null;

    /** 命中特效预制体 */
    @property({ type: Prefab, displayName: '命中特效预制体' })
    public configHitEffectPrefab: Prefab | null = null;

    /** 每级基础总弹道数 */
    @property({ type: [CCInteger], displayName: '每级基础总弹道数' })
    public configProjectileCountByLevel: number[] = [3, 4, 5, 6, 7];

    /** 单波最大弹道数 */
    @property({ type: CCInteger, displayName: '单波最大弹道数' })
    public configProjectileCountPerWave: number = 3;

    /** 相邻弹道偏转角度 */
    @property({ type: CCFloat, displayName: '相邻弹道偏转角度' })
    public configProjectileAngle: number = 15;

    /** 弹丸圆周出生半径 */
    @property({ type: CCFloat, displayName: '弹丸出生半径' })
    public configProjectileSpawnRadius: number = 60;

    /** 相邻波次等待时间 */
    @property({ type: CCFloat, displayName: '波次间隔' })
    public configWaveInterval: number = 0.1;

    /** 弹丸飞行速度 */
    @property({ type: CCFloat, displayName: '弹丸飞行速度' })
    public configProjectileFlySpeed: number = 750;

    /** 弹丸飞行距离 */
    @property({ type: CCFloat, displayName: '弹丸飞行距离' })
    public configProjectileFlyDistance: number = 1500;

    /** 弹丸命中半径 */
    @property({ type: CCFloat, displayName: '弹丸命中半径' })
    public configProjectileHitRadius: number = 20;

    /** 弹丸对象池预热数量 */
    @property({ type: CCInteger, displayName: '弹丸预热数量' })
    public configProjectileWarmCount: number = 12;

    /** 命中特效对象池预热数量 */
    @property({ type: CCInteger, displayName: '命中特效预热数量' })
    public configHitEffectWarmCount: number = 12;

    /** 已注册弹丸对象池键 */
    private _registeredProjectilePoolKeySet: Set<string> = new Set<string>();

    /** 已注册命中特效对象池键 */
    private _registeredHitEffectPoolKeySet: Set<string> = new Set<string>();

    /** 施法者世界坐标缓存 */
    private _casterWorldPosition: Vec3 = new Vec3();

    /** 锁定目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 本次释放基准方向缓存 */
    private _baseDirection: Vec3 = new Vec3();

    /** 弹道方向计算缓存 */
    private _projectileDirection: Vec3 = new Vec3();

    /** 弹丸圆周出生坐标缓存 */
    private _projectileSpawnWorldPosition: Vec3 = new Vec3();

    /** 自动释放循环版本 */
    private _autoCastLoopVersion: number = 0;

    /** 是否正在自动释放 */
    private _isAutoCasting: boolean = false;

    /** 当前完整施放锁定的额外子弹数量 */
    private _currentCastExtraProjectileCount: number = 0;

    constructor() {
        super();
        this.configDesc = '锁定最近敌人，分波发射扇形穿透弹，对沿途敌人造成伤害。';
        this.configAffectedAttrIdList = [1, 1010];
        this.configAffectedEntryIdList = [101, 103, 108, 109];
        this.configCooldownByLevel = [2.5, 2.5, 2.5, 2.5, 2.5];
        this.configDamageByLevel = [60, 80, 100, 120, 140];
    }

    /** 当前技能由脚本自身管理自动释放 */
    public isSelfManagedAutoSkill() {
        return true;
    }

    /** 技能来源注册后启动自动循环 */
    public async onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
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

    /** 技能来源注销时终止自动循环 */
    public onSkillSourceUnregistered() {
        this._autoCastLoopVersion += 1;
        this._isAutoCasting = false;
    }

    /** 构建技能预览配置 */
    public buildPrefabConfigPreview() {
        return {
            ...this.buildBasePrefabConfigPreview(),
            targetRelation: 'enemy',
            targetKey: 'nearestEnemy',
            triggerKey: 'activeCast',
            projectilePrefab: this.configProjectilePrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            projectileCountByLevel: this.configProjectileCountByLevel.slice(),
            projectileCountPerWave: this.configProjectileCountPerWave,
            projectileAngle: this.configProjectileAngle,
            projectileSpawnRadius: this.configProjectileSpawnRadius,
            waveInterval: this.configWaveInterval,
            searchRange: this.configSearchRange,
        };
    }

    /** 技能施放前领取并锁定本轮额外子弹数量 */
    protected onBeforeWeaponSkillCast(skillSource: BattleSkillSourceRuntime) {
        this._currentCastExtraProjectileCount = ExtraAmmo.consumePendingProjectileCount(skillSource.casterNode);
    }

    /** 执行一次完整霰弹穿透发射 */
    protected async castWeaponSkill(skillSource: BattleSkillSourceRuntime) {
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

    /** 执行一次完整霰弹穿透发射 */
    private async castSingleCycle(skillSource: BattleSkillSourceRuntime) {
        this.ensureProjectilePoolRegistered(skillSource.skillId);
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ShotgunPierce] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillId);
        const baseProjectileCount = this.readLevelNumberConfigValue(this.configProjectileCountByLevel, skillSource.skillLevel, 'configProjectileCountByLevel');
        const regularProjectileCount = attributeStats.buildSkillCountValue(this.buildAttributeSkillPreview(), this.buildProjectileCount(baseProjectileCount));
        const totalProjectileCount = regularProjectileCount + this._currentCastExtraProjectileCount;
        const projectileCountPerWave = this.buildProjectileCountPerWave(this.configProjectileCountPerWave);
        /** 当前弹丸圆周出生半径 */
        const projectileSpawnRadius = this.buildProjectileSpawnRadius(this.configProjectileSpawnRadius);
        const waveInterval = this.buildWaveInterval(this.configWaveInterval);
        const effectList = this.buildEffectList(skillSource, attributeStats);
        const effectContext: EffectApplyContext = { sourceType: 'skill', sourceId: skillSource.skillId, casterNode: skillSource.casterNode };
        const targetNode = this.buildLockedTargetData(skillSource);
        let remainProjectileCount = totalProjectileCount;
        while (remainProjectileCount > 0) {
            const currentWaveProjectileCount = Math.min(remainProjectileCount, projectileCountPerWave);
            await this.spawnWave(skillSource, attributeStats, effectList, effectContext, targetNode, currentWaveProjectileCount, projectileCountPerWave, projectileSpawnRadius);
            remainProjectileCount -= currentWaveProjectileCount;
            if (remainProjectileCount <= 0) {
                return;
            }
            const hasWaitCompleted = await this.waitForSeconds(waveInterval);
            if (!hasWaitCompleted) {
                return;
            }
        }
    }

    /** 发射当前波次全部弹丸 */
    private async spawnWave(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats, effectList: EffectRuntime[], effectContext: EffectApplyContext, targetNode: Node | null, currentWaveProjectileCount: number, projectileCountPerWave: number, projectileSpawnRadius: number) {
        app.audioMgr.playHero2AttackCastClip();
        for (let projectileIndex = 0; projectileIndex < currentWaveProjectileCount; projectileIndex++) {
            const angleOffset = this.buildWaveProjectileAngle(projectileIndex, currentWaveProjectileCount, projectileCountPerWave);
            this.rotateDirection(this._baseDirection, angleOffset, this._projectileDirection);
            await this.spawnPiercingBullet(skillSource, attributeStats, effectList, effectContext, targetNode, this._projectileDirection, projectileSpawnRadius);
        }
    }

    /** 计算当前弹丸偏转角；尾波优先中线，再从左右通道随机补齐 */
    private buildWaveProjectileAngle(projectileIndex: number, currentWaveProjectileCount: number, projectileCountPerWave: number) {
        const angle = this.buildProjectileAngle(this.configProjectileAngle);
        if (currentWaveProjectileCount < projectileCountPerWave) {
            if (projectileIndex === 0) {
                return 0;
            }
            const sideIndex = Math.ceil(projectileIndex * 0.5);
            const sideSign = Math.random() < 0.5 ? -1 : 1;
            return sideSign * sideIndex * angle;
        }
        return (projectileIndex - (projectileCountPerWave - 1) * 0.5) * angle;
    }

    /** 生成一颗穿透弹 */
    private async spawnPiercingBullet(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats, effectList: EffectRuntime[], effectContext: EffectApplyContext, targetNode: Node | null, direction: Vec3, projectileSpawnRadius: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillSource.skillId);
        const bulletNode = await app.objectPoolManager.spawnAndInit(projectilePoolKey, null, app.combatData.worldRoot.bulletRoot);
        bulletNode.active = true;
        this._projectileSpawnWorldPosition.set(
            this._casterWorldPosition.x + direction.x * projectileSpawnRadius,
            this._casterWorldPosition.y + direction.y * projectileSpawnRadius,
            this._casterWorldPosition.z,
        );
        bulletNode.setWorldPosition(this._projectileSpawnWorldPosition);
        bulletNode.angle = Math.atan2(direction.y, direction.x) * RADIAN_TO_DEGREE;
        const bulletScript = app.objectPoolManager.getCachedScript<PiercingBullet>(bulletNode);
        const finalHitRadius = attributeStats.buildSkillRangeValue(this.buildProjectileHitRadius(this.configProjectileHitRadius), this.buildAttributeSkillPreview());
        bulletScript.poolKey = projectilePoolKey;
        bulletScript.hitEffectKey = this.buildHitEffectPoolKey(skillSource.skillId);
        bulletScript.flySpeed = this.buildProjectileFlySpeed(this.configProjectileFlySpeed);
        bulletScript.flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        bulletScript.hitRadius = finalHitRadius;
        bulletScript.damageRange = 0;
        bulletScript.skillHitRadius = 0;
        bulletScript.projectileVisualScale = this.buildProjectileVisualScale(finalHitRadius);
        bulletScript.hitEffectScale = this.buildExplosionEffectScale(finalHitRadius);
        bulletScript.skillEffectList = effectList;
        bulletScript.skillEffectContext = effectContext;
        bulletScript.casterNode = skillSource.casterNode;
        bulletScript.playHitEffectOnTarget = true;
        bulletScript.setTargetData(targetNode, this._targetWorldPosition);
        bulletScript.initBullet(direction, skillSource.campId);
    }

    /** 读取当前等级最终冷却 */
    private buildCooldownDuration(skillSource: BattleSkillSourceRuntime) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ShotgunPierce] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        const baseCooldown = this.readLevelNumberConfigValue(this.configCooldownByLevel, skillSource.skillLevel, 'configCooldownByLevel');
        if (baseCooldown < 0) {
            throw new Error(`[ShotgunPierce] 技能冷却时间不能小于0: skillId=${skillSource.skillId}, cooldown=${baseCooldown}`);
        }
        if (baseCooldown === 0) {
            return 0;
        }
        return this.getAttributeStats(casterRuntime.stats, skillSource.skillId).buildActiveSkillCooldown(baseCooldown, this.buildAttributeSkillPreview());
    }

    /** 构建本次释放锁定目标与基准方向 */
    private buildLockedTargetData(skillSource: BattleSkillSourceRuntime) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        const targetNode = this.configSearchRange > 0 ? app.combatData.unitRegistrySystem.findNearestEnemyNodeByPosition(this._casterWorldPosition, skillSource.campId, this.configSearchRange) : null;
        if (targetNode !== null) {
            this.readTargetWorldPosition(targetNode, this._targetWorldPosition);
            Vec3.subtract(this._baseDirection, this._targetWorldPosition, this._casterWorldPosition);
            if (this._baseDirection.lengthSqr() > 0) {
                this._baseDirection.normalize();
                this.notifyHeroWeaponAttackTarget(skillSource, targetNode);
                return targetNode;
            }
        }
        const randomAngle = Math.random() * Math.PI * 2;
        this._baseDirection.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
        const flyDistance = this.buildProjectileFlyDistance(this.configProjectileFlyDistance);
        this._targetWorldPosition.set(this._casterWorldPosition.x + this._baseDirection.x * flyDistance, this._casterWorldPosition.y + this._baseDirection.y * flyDistance, 0);
        return null;
    }

    /** 计算二维旋转方向 */
    private rotateDirection(baseDirection: Vec3, angleOffset: number, out: Vec3) {
        const angleRadian = angleOffset * DEGREE_TO_RADIAN;
        const cosValue = Math.cos(angleRadian);
        const sinValue = Math.sin(angleRadian);
        out.set(baseDirection.x * cosValue - baseDirection.y * sinValue, baseDirection.x * sinValue + baseDirection.y * cosValue, 0);
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[ShotgunPierce] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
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
            throw new Error(`[ShotgunPierce] 锁定目标未注册到单位系统: node=${targetNode.name}`);
        }
        if (targetRuntime.body !== null) {
            targetRuntime.body.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(targetRuntime.node, out);
    }

    /** 构建伤害效果 */
    private buildEffectList(skillSource: BattleSkillSourceRuntime, attributeStats: BattleAttributeStats) {
        const baseDamage = this.readLevelNumberConfigValue(this.configDamageByLevel, skillSource.skillLevel, 'configDamageByLevel');
        const damageEffectTemplate = this.findEffectTemplateByKey('damage');
        return [{ effectId: damageEffectTemplate.effectId, name: damageEffectTemplate.name, effectKey: damageEffectTemplate.effectKey, value: attributeStats.buildSkillFinalDamage(this.buildAttributeSkillPreview(), baseDamage), duration: 0 }];
    }

    /** 按效果键读取效果模板 */
    private findEffectTemplateByKey(effectKey: string) {
        const effectRuntimeList = Array.from(app.effectRuntimeData.effectRuntimeMap.values());
        for (let i = 0; i < effectRuntimeList.length; i++) {
            if (effectRuntimeList[i].effectKey === effectKey) {
                return effectRuntimeList[i];
            }
        }
        throw new Error(`[ShotgunPierce] 效果模板不存在: effectKey=${effectKey}`);
    }

    /** 获取战斗属性脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[ShotgunPierce] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats;
    }

    /** 构建属性计算预览 */
    private buildAttributeSkillPreview(): BattleSkillPrefabConfigPreview {
        return { ...this.buildBasePrefabConfigPreview(), targetRelation: 'enemy' };
    }

    /** 确保对象池注册完成 */
    private ensureProjectilePoolRegistered(skillId: number) {
        const projectilePoolKey = this.buildProjectilePoolKey(skillId);
        if (!this._registeredProjectilePoolKeySet.has(projectilePoolKey)) {
            if (this.configProjectilePrefab === null) {
                throw new Error(`[ShotgunPierce] 弹丸预制体未配置: skillId=${skillId}`);
            }
            app.objectPoolManager.registerConfig(projectilePoolKey, this.configProjectilePrefab, this.buildWarmCount(this.configProjectileWarmCount, '弹丸'), 100, 'PiercingBullet');
            this._registeredProjectilePoolKeySet.add(projectilePoolKey);
        }
        const hitEffectPoolKey = this.buildHitEffectPoolKey(skillId);
        if (this._registeredHitEffectPoolKeySet.has(hitEffectPoolKey)) {
            return;
        }
        if (this.configHitEffectPrefab === null) {
            throw new Error(`[ShotgunPierce] 命中特效预制体未配置: skillId=${skillId}`);
        }
        app.objectPoolManager.registerConfig(hitEffectPoolKey, this.configHitEffectPrefab, this.buildWarmCount(this.configHitEffectWarmCount, '命中特效'), 100);
        this._registeredHitEffectPoolKeySet.add(hitEffectPoolKey);
    }

    /** 校验总弹道数 */
    private buildProjectileCount(projectileCount: number) {
        const safeProjectileCount = projectileCount | 0;
        if (safeProjectileCount <= 0) {
            throw new Error(`[ShotgunPierce] 总弹道数必须大于0: projectileCount=${projectileCount}`);
        }
        return safeProjectileCount;
    }

    /** 校验单波弹道容量 */
    private buildProjectileCountPerWave(projectileCountPerWave: number) {
        const safeProjectileCountPerWave = projectileCountPerWave | 0;
        if (safeProjectileCountPerWave <= 0) {
            throw new Error(`[ShotgunPierce] 单波最大弹道数必须大于0: projectileCountPerWave=${projectileCountPerWave}`);
        }
        return safeProjectileCountPerWave;
    }

    /** 校验弹道偏转角度 */
    private buildProjectileAngle(projectileAngle: number) {
        if (projectileAngle < 0) {
            throw new Error(`[ShotgunPierce] 相邻弹道偏转角度不能小于0: projectileAngle=${projectileAngle}`);
        }
        return projectileAngle;
    }

    /** 校验弹丸圆周出生半径 */
    private buildProjectileSpawnRadius(projectileSpawnRadius: number) {
        if (projectileSpawnRadius < 0) {
            throw new Error(`[ShotgunPierce] 弹丸出生半径不能小于0: projectileSpawnRadius=${projectileSpawnRadius}`);
        }
        return projectileSpawnRadius;
    }

    /** 校验波次间隔 */
    private buildWaveInterval(waveInterval: number) {
        if (waveInterval < 0) {
            throw new Error(`[ShotgunPierce] 波次间隔不能小于0: waveInterval=${waveInterval}`);
        }
        return waveInterval;
    }

    /** 校验弹丸飞行速度 */
    private buildProjectileFlySpeed(projectileFlySpeed: number) {
        if (projectileFlySpeed <= 0) {
            throw new Error(`[ShotgunPierce] 弹丸飞行速度必须大于0: projectileFlySpeed=${projectileFlySpeed}`);
        }
        return projectileFlySpeed;
    }

    /** 校验弹丸飞行距离 */
    private buildProjectileFlyDistance(projectileFlyDistance: number) {
        if (projectileFlyDistance <= 0) {
            throw new Error(`[ShotgunPierce] 弹丸飞行距离必须大于0: projectileFlyDistance=${projectileFlyDistance}`);
        }
        return projectileFlyDistance;
    }

    /** 校验弹丸命中半径 */
    private buildProjectileHitRadius(projectileHitRadius: number) {
        if (projectileHitRadius <= 0) {
            throw new Error(`[ShotgunPierce] 弹丸命中半径必须大于0: projectileHitRadius=${projectileHitRadius}`);
        }
        return projectileHitRadius;
    }

    /** 校验对象池预热数量 */
    private buildWarmCount(warmCount: number, fieldName: string) {
        const safeWarmCount = warmCount | 0;
        if (safeWarmCount <= 0) {
            throw new Error(`[ShotgunPierce] ${fieldName}对象池预热数量必须大于0: warmCount=${warmCount}`);
        }
        return safeWarmCount;
    }

    /** 构建弹丸对象池键 */
    private buildProjectilePoolKey(skillId: number) {
        return `skill_${skillId}_shotgunPierce_bullet`;
    }

    /** 构建命中特效对象池键 */
    private buildHitEffectPoolKey(skillId: number) {
        return `skill_${skillId}_shotgunPierce_hit`;
    }

    /** 判断自动释放循环是否有效 */
    private isAutoCastLoopActive(skillSource: BattleSkillSourceRuntime, loopVersion: number) {
        if (!skillSource.isAutoCastAllowed()) {
            return false;
        }
        return this._autoCastLoopVersion === loopVersion && this._isAutoCasting && skillSource.casterNode.isValid && this.node.isValid;
    }
}
