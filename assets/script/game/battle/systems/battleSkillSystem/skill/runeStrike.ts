import { Component, Node, Vec3, js } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { SpecialSkillRuntime } from '../../../../../cfg/specialSkillRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { RuneStrikeBullet } from '../../../../weapon/bullet/runeStrikeBullet';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from '../battleSkillTypes';
import { SkillCastResolver } from '../skillCastResolver';

interface SkillProjectileBulletRow {
    key: string;
    hitKey?: string;
    prefab: string;
    hitPrefab?: string;
    bundle: string;
    flySpeed: number;
    flyDistance: number;
    damageRang?: number;
    hitRadius?: number;
    skillHitId?: number;
    scriptName: string;
}

/** 符文打击特殊技能执行器 */
export class RuneStrike {
    /** 单波子弹固定间隔 */
    private _projectileInterval: number = 0.05;

    /** 波次固定间隔 */
    private _waveInterval: number = 0.1;

    /** 技能目标解析器 */
    private _skillCastResolver: SkillCastResolver = new SkillCastResolver();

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

    /** 执行符文打击 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
    ) {
        void specialSkillRuntime;

        const bulletId = skillSource.skillRuntime.bulletId | 0;
        if (bulletId <= 0) {
            throw new Error(`[RuneStrike] 技能缺少有效弹丸配置: skillId=${skillSource.skillRuntime.skillId}`);
        }

        const bulletData = this.getSkillBulletData(bulletId);
        await this.ensureSkillBulletPoolRegistered(bulletData);

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        const attributeStats = this.getAttributeStats(casterRuntime.stats, skillSource.skillRuntime.skillId);
        const projectileCount = this.buildProjectileCount(
            app.skillRuntimeData.resolveSkillLevelNumberValue(
                skillSource.skillRuntime.castRuntime.projectileCount,
                skillSource.skillLevel,
                'cast.projectileCount',
            ),
        );
        const waveCount = this.buildWaveCount(
            skillSource,
            attributeStats,
            app.skillRuntimeData.resolveSkillLevelNumberValue(
                skillSource.skillRuntime.castRuntime.waveCount,
                skillSource.skillLevel,
                'cast.waveCount',
            ),
        );
        const effectList = app.skillRuntimeData.buildSkillEffectList(skillSource.skillRuntime, skillSource.skillLevel);
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillRuntime.skillId,
            casterNode: skillSource.casterNode,
        };

        for (let waveIndex = 0; waveIndex < waveCount; waveIndex++) {
            const waveCastResult = this.resolveWaveCastResult(skillSource, attributeStats, castResult);
            const lockedTargetNode = this.buildLockedTargetData(skillSource, waveCastResult, bulletData);
            for (let projectileIndex = 0; projectileIndex < projectileCount; projectileIndex++) {
                await this.spawnRuneStrikeBullet(
                    skillSource,
                    bulletData,
                    effectList,
                    effectContext,
                    lockedTargetNode,
                    projectileIndex === 0,
                );
                if (projectileIndex >= projectileCount - 1) {
                    continue;
                }
                await this.waitSeconds(this._projectileInterval);
            }

            if (waveIndex >= waveCount - 1) {
                continue;
            }
            await this.waitSeconds(this._waveInterval);
        }
    }

    /** 构建本次技能固定锁定数据 */
    private buildLockedTargetData(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        bulletData: SkillProjectileBulletRow,
    ) {
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        const targetNode = castResult.targetNode;
        if (targetNode !== null && targetNode !== skillSource.casterNode) {
            this._lockedImpactWorldPosition.set(castResult.targetWorldPosition);
            Vec3.subtract(this._lockedDirection, this._lockedImpactWorldPosition, this._casterWorldPosition);
            if (this._lockedDirection.lengthSqr() <= 0) {
                this.buildRandomDirection(this._lockedDirection);
            }
            else {
                this._lockedDirection.normalize();
            }
            return targetNode;
        }

        this.buildRandomDirection(this._lockedDirection);
        const flyDistance = Number(bulletData.flyDistance);
        this._lockedImpactWorldPosition.set(
            this._casterWorldPosition.x + this._lockedDirection.x * flyDistance,
            this._casterWorldPosition.y + this._lockedDirection.y * flyDistance,
            0,
        );
        return null;
    }

    /** 解析当前波次施法结果 */
    private resolveWaveCastResult(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
        fallbackCastResult: BattleSkillCastResult,
    ) {
        if (skillSource.skillRuntime.targetRuntime.targetKey !== 'nearestEnemy') {
            return fallbackCastResult;
        }

        const searchRange = this.buildSearchRange(skillSource, attributeStats);
        if (searchRange <= 0) {
            return fallbackCastResult;
        }

        const currentCastResult = this._skillCastResolver.buildNearestEnemyCastResultByMaxDistance(skillSource, searchRange);
        if (currentCastResult === null) {
            return fallbackCastResult;
        }
        return currentCastResult;
    }

    /** 生成单发符文打击弹丸 */
    private async spawnRuneStrikeBullet(
        skillSource: BattleSkillSourceRuntime,
        bulletData: SkillProjectileBulletRow,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        lockedTargetNode: Node | null,
        shouldDealDamage: boolean,
    ) {
        const bulletNode = await app.objectPoolManager.spawnAndInit(
            bulletData.key,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        this.readCasterWorldPosition(skillSource, this._casterWorldPosition);
        bulletNode.setWorldPosition(this._casterWorldPosition);
        bulletNode.angle = Math.atan2(this._lockedDirection.y, this._lockedDirection.x) * 180 / Math.PI;

        const bulletScript = this.getBulletScript(bulletNode, bulletData);
        bulletScript.poolKey = bulletData.key;
        bulletScript.hitEffectKey = this.readHitEffectKey(bulletData);
        bulletScript.flySpeed = Number(bulletData.flySpeed);
        bulletScript.hitRadius = Number(bulletData.hitRadius || 0);
        bulletScript.flyDistance = Vec3.distance(this._casterWorldPosition, this._lockedImpactWorldPosition);
        bulletScript.shouldDealDamage = shouldDealDamage;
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
            throw new Error(`[RuneStrike] 波次数必须大于0: skillId=${skillSource.skillRuntime.skillId}, waveCount=${waveCount}`);
        }
        return attributeStats.buildSkillCountValue(skillSource.skillRuntime, safeWaveCount);
    }

    /** 构建当前技能索敌半径 */
    private buildSearchRange(
        skillSource: BattleSkillSourceRuntime,
        attributeStats: BattleAttributeStats,
    ) {
        const baseSearchRange = app.skillRuntimeData.resolveSkillLevelNumberValue(
            skillSource.skillRuntime.searchRange,
            skillSource.skillLevel,
            'searchRange',
        );
        if (baseSearchRange <= 0) {
            return 0;
        }
        return attributeStats.buildSkillRangeValue(baseSearchRange, skillSource.skillRuntime);
    }

    /** 构建随机方向 */
    private buildRandomDirection(out: Vec3) {
        const randomAngle = Math.random() * Math.PI * 2;
        out.set(Math.cos(randomAngle), Math.sin(randomAngle), 0);
    }

    /** 读取施法者世界坐标 */
    private readCasterWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(casterRuntime.node, out);
    }

    /** 获取支持战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown, skillId: number) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[RuneStrike] 技能施法者数值脚本不支持战斗属性计算: skillId=${skillId}`);
        }
        return stats as BattleAttributeStats;
    }

    /** 获取技能弹丸配置 */
    private getSkillBulletData(bulletId: number) {
        const bulletTable = app.dataConfig.getTable<Record<string, SkillProjectileBulletRow>>('bulletData');
        const bulletData = bulletTable[String(bulletId)];
        if (!bulletData) {
            throw new Error(`[RuneStrike] 技能弹丸配置不存在: bulletId=${bulletId}`);
        }

        const bulletKey = String(bulletData.key || '').trim();
        const prefabPath = String(bulletData.prefab || '').trim();
        const scriptName = String(bulletData.scriptName || '').trim();
        if (!bulletKey) {
            throw new Error(`[RuneStrike] 技能弹丸配置缺少 key: bulletId=${bulletId}`);
        }
        if (!prefabPath) {
            throw new Error(`[RuneStrike] 技能弹丸配置缺少 prefab: bulletId=${bulletId}, key=${bulletKey}`);
        }
        if (!scriptName) {
            throw new Error(`[RuneStrike] 技能弹丸配置缺少 scriptName: bulletId=${bulletId}, key=${bulletKey}`);
        }
        return bulletData;
    }

    /** 确保技能弹丸对象池已注册 */
    private async ensureSkillBulletPoolRegistered(bulletData: SkillProjectileBulletRow) {
        const bulletKey = String(bulletData.key).trim();
        if (!this._registeredBulletKeySet.has(bulletKey)) {
            await app.objectPoolManager.registerConfigByPath(
                bulletKey,
                String(bulletData.prefab).trim(),
                5,
                9999,
                String(bulletData.bundle || '').trim(),
                String(bulletData.scriptName).trim(),
            );
            this._registeredBulletKeySet.add(bulletKey);
        }

        const hitEffectKey = this.readHitEffectKey(bulletData);
        if (this._registeredHitEffectKeySet.has(hitEffectKey)) {
            return;
        }

        const hitPrefabPath = String(bulletData.hitPrefab || '').trim();
        if (!hitPrefabPath) {
            this._registeredHitEffectKeySet.add(hitEffectKey);
            return;
        }

        await app.objectPoolManager.registerConfigByPath(
            hitEffectKey,
            hitPrefabPath,
            5,
            9999,
            String(bulletData.bundle || '').trim(),
        );
        this._registeredHitEffectKeySet.add(hitEffectKey);
    }

    /** 获取符文打击弹丸脚本 */
    private getBulletScript(bulletNode: Node, bulletData: SkillProjectileBulletRow) {
        const scriptName = String(bulletData.scriptName).trim();
        const bulletScriptCtor = js.getClassByName(scriptName) as new () => Component;
        if (!bulletScriptCtor) {
            throw new Error(`[RuneStrike] 技能弹丸脚本未注册: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }

        const bulletScript = bulletNode.getComponent(bulletScriptCtor);
        if (!(bulletScript instanceof RuneStrikeBullet)) {
            throw new Error(`[RuneStrike] 技能弹丸节点缺少 RuneStrikeBullet 组件: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }
        return bulletScript as RuneStrikeBullet;
    }

    /** 读取命中特效对象池键 */
    private readHitEffectKey(bulletData: SkillProjectileBulletRow) {
        const hitEffectKey = String(bulletData.hitKey || '').trim();
        if (!hitEffectKey) {
            throw new Error(`[RuneStrike] 技能弹丸配置缺少 hitKey: bulletKey=${bulletData.key}`);
        }
        return hitEffectKey;
    }

    /** 等待指定秒数 */
    private waitSeconds(seconds: number) {
        return new Promise<void>((resolve) => {
            if (seconds <= 0) {
                resolve();
                return;
            }

            let elapsedSeconds = 0;
            let lastTimestamp = Date.now();
            const timer = setInterval(() => {
                const nowTimestamp = Date.now();
                const deltaSeconds = (nowTimestamp - lastTimestamp) / 1000;
                lastTimestamp = nowTimestamp;
                if (!app.commonModel.gameStatus) {
                    return;
                }

                elapsedSeconds += deltaSeconds;
                if (elapsedSeconds < seconds) {
                    return;
                }

                clearInterval(timer);
                resolve();
            }, 16);
        });
    }
}
