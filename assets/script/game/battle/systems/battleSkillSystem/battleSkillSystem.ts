import { _decorator, Component, js, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { SkillRuntime } from '../../../../cfg/skillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EffectApplyContext } from '../battleEffectSystem/battleEffectSystem';
import { bulletBase } from '../../../weapon/base/bulletBase';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import '../../../weapon/bullet/primaryBullet';
import '../../../weapon/bullet/piercingBullet';
import {
    BattleSkillCastMode,
    BattleSkillCastResult,
    BattleSkillCastTypeKey,
    BattleSkillSourceConfig,
    BattleSkillSourceRuntime,
} from './battleSkillTypes';
import { SkillTriggerResolver } from './skillTriggerResolver';
import { SkillCastResolver } from './skillCastResolver';
import { SkillHitResolver } from './skillHitResolver';

const { ccclass } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;

interface BulletRow {
    key: string;
    prefab: string;
    bundle: string;
    flySpeed: number;
    flyDistance: number;
    damageRang?: number;
    hitRadius?: number;
    skillHitId?: number;
    scriptName: string;
}

@ccclass('BattleSkillSystem')
export class BattleSkillSystem extends BaseWindow {
    /** 技能来源索引 */
    private _skillSourceMap: Map<string, BattleSkillSourceRuntime> = new Map();

    /** 已注册的技能弹对象池键集合 */
    private _registeredSkillBulletKeySet: Set<string> = new Set<string>();

    /** 技能触发解析器 */
    private _skillTriggerResolver: SkillTriggerResolver = new SkillTriggerResolver();

    /** 技能目标解析器 */
    private _skillCastResolver: SkillCastResolver = new SkillCastResolver();

    /** 技能命中解析器 */
    private _skillHitResolver: SkillHitResolver = new SkillHitResolver();

    /** 技能投射物发射坐标缓存 */
    private _projectileSpawnWorldPosition: Vec3 = new Vec3();

    /** 技能投射物方向缓存 */
    private _projectileDirection: Vec3 = new Vec3();

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    constructor() {
        super();
    }

    public initUI(data?: unknown): void {
        super.initUI(data);
        this._registerPauseListener();
    }

    /** 按技能编号注册一个技能来源 */
    public registerSkillById(casterNode: Node, campId: number, skillId: number) {
        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        this.registerSkillSource({
            casterNode: casterNode,
            campId: campId,
            skillRuntime: skillRuntime,
        });
    }

    /** 按技能编号注销一个技能来源 */
    public unregisterSkillById(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        this._skillSourceMap.delete(sourceKey);
    }

    /** 通知指定施法者完成一次击杀 */
    public notifyEnemyKilled(casterNode: Node, addCount: number = 1) {
        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            if (skillSource.casterNode !== casterNode) {
                continue;
            }
            this._skillTriggerResolver.notifyEnemyKilled(skillSource, addCount);
        }
    }

    /** 判断手动技能当前是否可释放 */
    public canManualCast(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            return false;
        }
        return skillSource.triggerState.readyCastCount > 0;
    }

    /** 释放一次手动技能 */
    public castManualSkill(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        if (skillSource.triggerState.readyCastCount <= 0) {
            throw new Error(`[BattleSkillSystem] 手动技能尚未准备完成: skillId=${skillId}`);
        }
        void this.castReadySkill(skillSource);
    }

    /** 获取手动技能当前冷却遮罩进度，0 表示冷却完成 */
    public getManualSkillCooldownProgress(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        this.syncActiveSkillCooldown(skillSource);
        return this._skillTriggerResolver.getManualCooldownProgress(skillSource);
    }

    /** 按技能编号执行技能效果入口 */
    public async applySkillById(skillId: number, casterNode: Node, campId: number) {
        await app.skillRuntimeData.ensureInitialized();
        const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
        this.applySkillRuntime(skillRuntime, casterNode, campId);
    }

    /** 按技能运行时数据执行技能效果入口 */
    public applySkillRuntime(
        skillRuntime: SkillRuntime,
        casterNode: Node,
        campId: number,
    ) {
        this.ensureSupportedCastMode(skillRuntime);
        const sourceKey = this.buildSourceKey(casterNode, skillRuntime.skillId);
        const tempSkillSource: BattleSkillSourceRuntime = {
            sourceKey: sourceKey,
            casterNode: casterNode,
            campId: campId,
            skillRuntime: skillRuntime,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 1,
                activeCooldownDuration: 0,
            },
        };
        void this.castReadySkill(tempSkillSource);
    }

    protected update(deltaTime: number) {
        if (this._isPaused || !app.commonModel.gameStatus) {
            return;
        }

        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            this.syncActiveSkillCooldown(skillSource);
            this._skillTriggerResolver.updateTriggerState(skillSource, deltaTime);
            if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.AUTO) {
                continue;
            }
            while (skillSource.triggerState.readyCastCount > 0) {
                void this.castReadySkill(skillSource);
            }
        }
    }

    /** 注册一个技能来源 */
    private registerSkillSource(config: BattleSkillSourceConfig) {
        this.ensureSupportedCastMode(config.skillRuntime);
        const sourceKey = this.buildSourceKey(config.casterNode, config.skillRuntime.skillId);
        const skillSource: BattleSkillSourceRuntime = {
            sourceKey: sourceKey,
            casterNode: config.casterNode,
            campId: config.campId,
            skillRuntime: config.skillRuntime,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 0,
                activeCooldownDuration: 0,
            },
        };
        this._skillSourceMap.set(sourceKey, skillSource);

        if (config.skillRuntime.castMode === BattleSkillCastMode.PASSIVE) {
            skillSource.triggerState.readyCastCount = 1;
            void this.castReadySkill(skillSource);
        }
    }

    /** 注册暂停恢复事件 */
    private _registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameStart, this);
        this._isPauseListenerRegistered = true;
    }

    /** 游戏暂停 */
    private _onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复 */
    private _onGameStart() {
        this._isPaused = false;
    }

    protected onDestroy(): void {
        if (this._isPauseListenerRegistered) {
            app.notification.off(AppEventType.GAME_PAUSE, this._onGamePause, this);
            app.notification.off(AppEventType.GAME_START, this._onGameStart, this);
            this._isPauseListenerRegistered = false;
        }
        super.onDestroy();
    }

    /** 执行一次已就绪技能 */
    private async castReadySkill(skillSource: BattleSkillSourceRuntime) {
        const castResult = this._skillCastResolver.resolveCastResult(skillSource);
        const activeCooldownDuration = this.buildActiveSkillCooldown(skillSource);
        this._skillTriggerResolver.consumeReadyCast(skillSource, activeCooldownDuration);
        if (castResult === null) {
            return;
        }

        const castTypeKey = skillSource.skillRuntime.castRuntime.castTypeKey as BattleSkillCastTypeKey;
        if (castTypeKey === BattleSkillCastTypeKey.INSTANT) {
            this.applyInstantSkill(skillSource, castResult);
            return;
        }

        if (castTypeKey === BattleSkillCastTypeKey.PROJECTILE) {
            await this.castProjectileSkill(skillSource, castResult);
            return;
        }

        throw new Error(`[BattleSkillSystem] 当前未实现该技能执行类型: skillId=${skillSource.skillRuntime.skillId}, castTypeKey=${castTypeKey}`);
    }

    /** 执行瞬发技能 */
    private applyInstantSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const targetNodeList = this._skillHitResolver.resolveHitTargetList(skillSource, castResult);
        for (let i = 0; i < targetNodeList.length; i++) {
            const targetNode = targetNodeList[i];
            const context: EffectApplyContext = {
                sourceType: 'skill',
                sourceId: skillSource.skillRuntime.skillId,
                casterNode: skillSource.casterNode,
            };
            app.combatData.battleEffectSystem.applyEffectList(skillSource.skillRuntime.effectList, context, targetNode);
        }
    }

    /** 执行投射物技能 */
    private async castProjectileSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const bulletId = skillSource.skillRuntime.bulletId | 0;
        if (bulletId <= 0) {
            throw new Error(`[BattleSkillSystem] 投射物技能缺少 bulletId: skillId=${skillSource.skillRuntime.skillId}`);
        }

        const bulletData = this.getSkillBulletData(bulletId);
        await this.ensureSkillBulletPoolRegistered(bulletData);

        const bulletNode = await app.objectPoolManager.spawnAndInit(
            bulletData.key,
            null,
            app.combatData.worldRoot.bulletRoot,
        );
        const bulletScript = this.getBulletScript(bulletNode, bulletData);

        this.readProjectileSpawnWorldPosition(skillSource, this._projectileSpawnWorldPosition);
        this._projectileDirection.set(castResult.castDirection);
        if (this._projectileDirection.lengthSqr() <= 0) {
            throw new Error(`[BattleSkillSystem] 投射物技能方向为空: skillId=${skillSource.skillRuntime.skillId}`);
        }
        this._projectileDirection.normalize();

        bulletNode.setWorldPosition(this._projectileSpawnWorldPosition);
        bulletNode.angle = Math.atan2(this._projectileDirection.y, this._projectileDirection.x) * RADIAN_TO_DEGREE;

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        bulletScript.poolKey = bulletData.key;
        bulletScript.attack = this.readNumberProperty(casterRuntime.stats, 'currentAttack', 'projectile_attack');
        bulletScript.critRate = this.readNumberProperty(casterRuntime.stats, 'currentCritRate', 'projectile_crit_rate');
        bulletScript.critDamage = this.readNumberProperty(casterRuntime.stats, 'currentCritDamage', 'projectile_crit_damage');
        bulletScript.flySpeed = Number(bulletData.flySpeed);
        bulletScript.flyDistance = Number(bulletData.flyDistance);
        bulletScript.hitRadius = Number(bulletData.hitRadius || 0);
        bulletScript.skillHitId = Number(bulletData.skillHitId || skillSource.skillRuntime.hitId || 0);
        bulletScript.skillHitLength = 0;
        bulletScript.skillHitWidth = 0;
        this.applyProjectileSkillRangeProfile(bulletScript, this.getAttributeStats(casterRuntime.stats));
        this.alignProjectileFlyDistanceWithSkillHit(bulletScript);
        bulletScript.damageRange = this.buildProjectileExplosionRange(Number(bulletData.damageRang || 0), this.getAttributeStats(casterRuntime.stats));
        bulletScript.skillEffectList = skillSource.skillRuntime.effectList;
        bulletScript.skillEffectContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillRuntime.skillId,
            casterNode: skillSource.casterNode,
        };
        bulletScript.initBullet(this._projectileDirection, skillSource.campId);
    }

    /** 获取技能投射物配置 */
    private getSkillBulletData(bulletId: number) {
        const bulletTable = app.dataConfig.getTable<Record<string, BulletRow>>('bulletData');
        const bulletData = bulletTable[String(bulletId)];
        if (!bulletData) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置不存在: bulletId=${bulletId}`);
        }

        const bulletKey = String(bulletData.key || '').trim();
        const prefabPath = String(bulletData.prefab || '').trim();
        const scriptName = String(bulletData.scriptName || '').trim();
        if (!bulletKey) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置缺少 key: bulletId=${bulletId}`);
        }
        if (!prefabPath) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置缺少 prefab: bulletId=${bulletId}, key=${bulletKey}`);
        }
        if (!scriptName) {
            throw new Error(`[BattleSkillSystem] 技能投射物配置缺少 scriptName: bulletId=${bulletId}, key=${bulletKey}`);
        }
        return bulletData;
    }

    /** 确保技能投射物对象池已注册 */
    private async ensureSkillBulletPoolRegistered(bulletData: BulletRow) {
        const bulletKey = String(bulletData.key).trim();
        if (this._registeredSkillBulletKeySet.has(bulletKey)) {
            return;
        }

        await app.objectPoolManager.registerConfigByPath(
            bulletKey,
            String(bulletData.prefab).trim(),
            5,
            9999,
            String(bulletData.bundle || '').trim(),
            String(bulletData.scriptName).trim(),
        );
        this._registeredSkillBulletKeySet.add(bulletKey);
    }

    /** 获取弹丸脚本 */
    private getBulletScript(bulletNode: Node, bulletData: BulletRow) {
        const scriptName = String(bulletData.scriptName).trim();
        const bulletScriptCtor = js.getClassByName(scriptName) as new () => Component;
        if (!bulletScriptCtor) {
            throw new Error(`[BattleSkillSystem] 技能投射物脚本未注册: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }

        const bulletScript = bulletNode.getComponent(bulletScriptCtor) as bulletBase & {
            initBullet(direction: Vec3, campId: number): void;
        };
        if (!bulletScript) {
            throw new Error(`[BattleSkillSystem] 技能投射物节点缺少脚本组件: scriptName=${scriptName}, bulletKey=${bulletData.key}`);
        }
        return bulletScript;
    }

    /** 让技能投射物最大飞行距离与技能命中配置保持一致 */
    private alignProjectileFlyDistanceWithSkillHit(bulletScript: bulletBase) {
        const safeSkillHitId = bulletScript.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return;
        }

        const hitRuntime = app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }
        const hitLength = bulletScript.skillHitLength > 0 ? bulletScript.skillHitLength : hitRuntime.length;
        if (hitLength <= 0) {
            throw new Error(`[BattleSkillSystem] rect 技能命中长度非法: hitId=${hitRuntime.hitId}, length=${hitLength}`);
        }

        bulletScript.flyDistance = Math.min(bulletScript.flyDistance, hitLength);
    }

    /** 应用投射物技能范围快照 */
    private applyProjectileSkillRangeProfile(bulletScript: bulletBase, attributeStats: BattleAttributeStats) {
        const safeSkillHitId = bulletScript.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return;
        }

        const hitRuntime = app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }

        bulletScript.skillHitLength = attributeStats.buildSkillRangeValue(hitRuntime.length);
        bulletScript.skillHitWidth = attributeStats.buildSkillRangeValue(hitRuntime.width);
    }

    /** 计算投射物爆炸范围 */
    private buildProjectileExplosionRange(baseRange: number, attributeStats: BattleAttributeStats) {
        if (baseRange <= 0) {
            return 0;
        }
        return attributeStats.buildSkillRangeValue(baseRange);
    }

    /** 读取投射物发射世界坐标 */
    private readProjectileSpawnWorldPosition(skillSource: BattleSkillSourceRuntime, out: Vec3) {
        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }

        if (casterRuntime.damagePos !== null) {
            casterRuntime.damagePos.getWorldPosition(out);
            return;
        }

        skillSource.casterNode.getWorldPosition(out);
    }

    /** 读取数值属性 */
    private readNumberProperty(target: object, propertyName: string, label: string) {
        const rawValue = (target as { [key: string]: unknown })[propertyName];
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[BattleSkillSystem] ${label} is not a valid number: property=${propertyName}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 构建技能来源唯一键 */
    private buildSourceKey(casterNode: Node, skillId: number) {
        return `${casterNode.uuid}_${skillId}`;
    }

    /** 获取已注册技能来源 */
    private getRegisteredSkillSource(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        const skillSource = this._skillSourceMap.get(sourceKey);
        if (!skillSource) {
            throw new Error(`[BattleSkillSystem] 技能来源未注册: skillId=${skillId}, node=${casterNode.name}`);
        }
        return skillSource;
    }

    /** 检查施法模式是否受支持 */
    private ensureSupportedCastMode(skillRuntime: SkillRuntime) {
        if (skillRuntime.castMode === BattleSkillCastMode.AUTO) {
            return;
        }
        if (skillRuntime.castMode === BattleSkillCastMode.MANUAL) {
            return;
        }
        if (skillRuntime.castMode === BattleSkillCastMode.PASSIVE) {
            return;
        }
        throw new Error(`[BattleSkillSystem] 未支持的施法模式: skillId=${skillRuntime.skillId}, castMode=${skillRuntime.castMode}`);
    }

    /** 计算本次主动技能释放后的冷却时长 */
    private buildActiveSkillCooldown(skillSource: BattleSkillSourceRuntime) {
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        const baseCooldown = triggerRuntime.value;
        if (triggerRuntime.triggerKey !== 'activeCast') {
            return 0;
        }
        if (baseCooldown <= 0) {
            return 0;
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统，无法计算技能冷却: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        return this.getAttributeStats(casterRuntime.stats).buildActiveSkillCooldown(baseCooldown);
    }

    /** 同步正在冷却中的主动技能时长 */
    private syncActiveSkillCooldown(skillSource: BattleSkillSourceRuntime) {
        if (skillSource.skillRuntime.triggerRuntime.triggerKey !== 'activeCast') {
            return;
        }
        if (skillSource.triggerState.readyCastCount > 0) {
            return;
        }

        const activeCooldownDuration = this.buildActiveSkillCooldown(skillSource);
        this._skillTriggerResolver.syncActiveCooldownDuration(skillSource, activeCooldownDuration);
    }

    /** 获取可参与战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error('[BattleSkillSystem] 施法者数值脚本不支持战斗属性计算');
        }
        return stats as BattleAttributeStats;
    }
}
