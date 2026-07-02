import { _decorator, CCFloat, CCInteger, Component, Enum, Node, Prefab, Vec3, js } from 'cc';
import app from '../../../../../app';
import { resolveLevelNumberValue } from '../../../../../cfg/levelValueResolver';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../../entity/common/battleAttributeStats';
import { RuneStrikeBullet, RuneStrikeWaveImpactRuntime } from '../../../../weapon/bullet/runeStrikeBullet';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from '../battleSkillTypes';
import { BattleFrameTimer } from '../battleFrameTimer';
import { buildSkillPreviewEffectList } from '../prefabSkillConfigUtils';
import { BaseSkillConfig } from './baseSkillConfig';

const { ccclass, property } = _decorator;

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
    scriptName: string;
}

/** 技能释放模式配置 */
enum RuneStrikeConfigCastMode {
    AUTO = 0,
    MANUAL = 1,
}

/** 符文打击技能脚本执行器 */
@ccclass('RuneStrike')
export class RuneStrike extends BaseSkillConfig {
    /** 技能编号 */
    @property({
        type: CCInteger,
        displayName: '技能编号',
        tooltip: '当前配置预制体对应的技能ID，仅用于配置预览',
    })
    public configSkillId: number = 10;

    /** 技能名称 */
    @property({
        displayName: '技能名称',
        tooltip: '用于策划识别当前技能配置',
    })
    public configSkillName: string = '符文打击';

    /** 技能图标路径 */
    @property({
        displayName: '技能图标路径',
        tooltip: '大厅或战斗界面的技能图标资源路径',
    })
    public configIconPath: string = 'icon/icon_common_weapon_1';

    /** 技能说明 */
    @property({
        displayName: '技能说明',
        multiline: true,
        tooltip: '用于直接对照文案与参数是否一致',
    })
    public configDesc: string = '每{triggerValue}秒，对最近敌人，连续发射{waveCount}波符文弹。命中时造成伤害。';

    /** 是否可升级 */
    @property({
        displayName: '是否可升级',
        tooltip: '当前技能是否允许在局内升级',
    })
    public configIsUpgrade: boolean = true;

    /** 释放模式 */
    @property({
        displayName: '释放模式',
        type: Enum(RuneStrikeConfigCastMode),
        tooltip: '当前原型只保留自动与手动两种释放方式',
    })
    public configCastMode: RuneStrikeConfigCastMode = RuneStrikeConfigCastMode.AUTO;

    /** 图标资源分包 */
    @property({
        displayName: '图标分包',
        tooltip: '当前技能图标所在分包',
    })
    public configBundleName: string = 'common';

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
    public configAffectedEntryIdList: number[] = [1, 3, 8, 9];

    /** 每级冷却时间 */
    @property({
        type: [CCFloat],
        displayName: '冷却时间',
        tooltip: '按技能等级配置的主动释放冷却秒数',
    })
    public configCooldownByLevel: number[] = [2.5, 2.5, 2.5, 2.5, 2.5];

    /** 每级基础伤害 */
    @property({
        type: [CCFloat],
        displayName: '伤害数值',
        tooltip: '首发命中时使用的基础伤害',
    })
    public configDamageByLevel: number[] = [60, 80, 100, 120, 140];

    /** 自动索敌范围 */
    @property({
        type: CCFloat,
        displayName: '索敌范围',
        tooltip: '优先锁定最近敌人的最大搜索半径',
    })
    public configSearchRange: number = 400;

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

    /** 战斗帧计时器 */
    private _timer: BattleFrameTimer;

    /** 单波子弹固定间隔 */
    private _projectileInterval: number = 0.05;

    /** 波次固定间隔 */
    private _waveInterval: number = 0.1;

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

    constructor(timer: BattleFrameTimer | null = null) {
        super();
        this._timer = timer;
    }

    /** 绑定战斗帧计时器 */
    public bindBattleFrameTimer(timer: BattleFrameTimer) {
        this._timer = timer;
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
            projectilePrefab: this.configProjectilePrefab,
            hitEffectPrefab: this.configHitEffectPrefab,
            affectedAttrIdList: this.configAffectedAttrIdList.slice(),
            affectedEntryIdList: this.configAffectedEntryIdList.slice(),
            cooldownByLevel: this.configCooldownByLevel.slice(),
            damageByLevel: this.configDamageByLevel.slice(),
            searchRange: this.configSearchRange,
            projectileCount: this.configProjectileCount,
            waveCountByLevel: this.configWaveCountByLevel.slice(),
            projectileInterval: this.configProjectileInterval,
            waveInterval: this.configWaveInterval,
        };
    }

    /** 把当前枚举释放模式转换成运行时更容易消费的字符串 */
    private buildConfigCastModeName() {
        if (this.configCastMode === RuneStrikeConfigCastMode.MANUAL) {
            return 'manual';
        }
        return 'auto';
    }

    /** 执行符文打击 */
    public async cast(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
    ) {
        const bulletId = Number(skillSource.skillPreview['bulletId']) | 0;
        if (bulletId <= 0) {
            throw new Error(`[RuneStrike] 技能缺少有效弹丸配置: skillId=${skillSource.skillId}`);
        }

        const bulletData = this.getSkillBulletData(bulletId);
        await this.ensureSkillBulletPoolRegistered(bulletData);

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
        const effectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
        };

        const lockedTargetNode = this.buildLockedTargetData(skillSource, castResult, bulletData);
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
                    bulletData,
                    effectList,
                    effectContext,
                    lockedTargetNode,
                    projectileIndex === 0,
                    waveImpactRuntime,
                );
                if (projectileIndex >= projectileCount - 1) {
                    continue;
                }
                const hasProjectileWaitCompleted = await this._timer.wait(this._projectileInterval);
                if (!hasProjectileWaitCompleted) {
                    return;
                }
            }

            if (waveIndex >= waveCount - 1) {
                continue;
            }
            const hasWaveWaitCompleted = await this._timer.wait(this._waveInterval);
            if (!hasWaveWaitCompleted) {
                return;
            }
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

    /** 生成单发符文打击弹丸 */
    private async spawnRuneStrikeBullet(
        skillSource: BattleSkillSourceRuntime,
        bulletData: SkillProjectileBulletRow,
        effectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        lockedTargetNode: Node | null,
        shouldDealDamage: boolean,
        waveImpactRuntime: RuneStrikeWaveImpactRuntime,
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
        bulletScript.flyDistance = Number(bulletData.flyDistance);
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
        return attributeStats.buildSkillCountValue(skillSource.skillPreview, safeWaveCount);
    }

    /** 按技能等级读取脚本配置数值 */
    private readLevelNumberConfigValue(levelValue: number | number[], skillLevel: number, fieldName: string) {
        if (Array.isArray(levelValue)) {
            return resolveLevelNumberValue(levelValue, skillLevel, 'runeStrike', fieldName);
        }
        const numberValue = Number(levelValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[RuneStrike] 技能脚本配置字段不是数字: field=${fieldName}, value=${levelValue}`);
        }
        return numberValue;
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
            throw new Error(`[RuneStrike] 技能施法者未注册到单位系统: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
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
}
