import { _decorator, instantiate, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EffectApplyContext } from '../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import '../../../weapon/bullet/primaryBullet';
import '../../../weapon/bullet/piercingBullet';
import '../../../weapon/bullet/missileBullet';
import { BattleSkillInstance } from './battleSkillInstance';
import {
    BattleSkillCastMode,
    BattleSkillCastResult,
    BattleSkillSourceRuntime,
} from './battleSkillTypes';
import { BaseSkillConfig } from './skill/baseSkillConfig';
import { BattleFrameTimerRunner } from './battleFrameTimer';
import { BattleSkillProjectileCaster } from './battleSkillProjectileCaster';
import {
    buildSkillPreviewEffectList,
    readSkillCastMode,
    readSkillPreviewLevelNumberValue,
    readSkillTargetKey,
    readSkillTriggerKey,
    readSkillTriggerValue,
} from './prefabSkillConfigUtils';
import { SkillTriggerResolver } from './skillTriggerResolver';
import { SkillCastResolver } from './skillCastResolver';
import { SkillHitResolver } from './skillHitResolver';

const { ccclass } = _decorator;

@ccclass('BattleSkillSystem')
export class BattleSkillSystem extends BaseWindow {
    /** 技能实例索引 */
    private _skillInstanceMap: Map<string, BattleSkillInstance> = new Map();

    /** 技能触发解析器 */
    private _skillTriggerResolver: SkillTriggerResolver = new SkillTriggerResolver();

    /** 技能目标解析器 */
    private _skillCastResolver: SkillCastResolver = new SkillCastResolver();

    /** 技能命中解析器 */
    private _skillHitResolver: SkillHitResolver = new SkillHitResolver();

    /** 技能投射物执行器 */
    private _projectileCaster: BattleSkillProjectileCaster;

    /** 战斗技能帧计时器 */
    private _battleFrameTimer: BattleFrameTimerRunner = new BattleFrameTimerRunner();

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    constructor() {
        super();
        this._projectileCaster = new BattleSkillProjectileCaster({
            resolveSkillCastResult: (skillSource) => this.resolveSkillCastResult(skillSource),
            readSkillSearchRange: (skillSource) => this.readSkillSearchRange(skillSource),
            buildScriptProjectileResult: (skillSource, castResult, projectileIndex, waveIndex) => this.buildProjectileResult(
                skillSource,
                castResult,
                projectileIndex,
                waveIndex,
            ),
            isPaused: () => this._isPaused,
            timer: this._battleFrameTimer,
        });
    }

    public initUI(data?: unknown): void {
        super.initUI(data);
        this._registerPauseListener();
    }

    /** 按技能编号注册一个技能来源 */
    public registerSkillById(casterNode: Node, campId: number, skillId: number) {
        const skillInstance = this.createSkillInstance({
            casterNode: casterNode,
            campId: campId,
            skillId: skillId,
            skillPreview: app.prefabSkillRuntimeData.getSkillPreview(skillId),
        });
        this._skillInstanceMap.set(skillInstance.runtime.sourceKey, skillInstance);
        this.invokeSkillSourceRegistered(skillInstance.runtime);
        skillInstance.initializeOnRegistered(this.shouldSkillStartCooldownOnRegister(skillInstance.runtime));
    }

    /** 按技能编号注销一个技能来源 */
    public unregisterSkillById(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        const skillInstance = this._skillInstanceMap.get(sourceKey);
        if (skillInstance === undefined) {
            return;
        }

        this.invokeSkillSourceUnregistered(skillInstance.runtime);
        skillInstance.destroy();
        this._skillInstanceMap.delete(sourceKey);
    }

    /** 设置技能当前等级 */
    public setSkillLevel(casterNode: Node, skillId: number, skillLevel: number) {
        const skillInstance = this.getRegisteredSkillInstance(casterNode, skillId);
        skillInstance.setSkillLevel(skillLevel);
    }

    /** 获取技能当前等级 */
    public getSkillLevel(casterNode: Node, skillId: number) {
        return this.getRegisteredSkillInstance(casterNode, skillId).getSkillLevel();
    }

    /** 通知指定施法者完成一次击杀 */
    public notifyEnemyKilled(casterNode: Node, addCount: number = 1) {
        const instanceIterator = this._skillInstanceMap.values();
        for (const skillInstance of instanceIterator) {
            if (skillInstance.runtime.casterNode !== casterNode) {
                continue;
            }
            skillInstance.notifyEnemyKilled(addCount);
        }
    }

    /** 判断手动技能当前是否可释放 */
    public canManualCast(casterNode: Node, skillId: number) {
        return this.getRegisteredSkillInstance(casterNode, skillId).canManualCast();
    }

    /** 释放一次手动技能 */
    public castManualSkill(casterNode: Node, skillId: number, aimDirection: Vec3) {
        this.getRegisteredSkillInstance(casterNode, skillId).castManualSkill(aimDirection);
    }

    /** 获取手动技能当前冷却遮罩进度，0 表示冷却完成 */
    public getManualSkillCooldownProgress(casterNode: Node, skillId: number) {
        return this.getRegisteredSkillInstance(casterNode, skillId).getManualSkillCooldownProgress();
    }

    /** 获取手动技能当前剩余冷却秒数，0 表示冷却完成 */
    public getManualSkillCooldownRemaining(casterNode: Node, skillId: number) {
        return this.getRegisteredSkillInstance(casterNode, skillId).getManualSkillCooldownRemaining();
    }

    /** 按技能编号执行技能效果入口 */
    public async applySkillById(skillId: number, casterNode: Node, campId: number) {
        const tempSkillInstance = this.createSkillInstance({
            casterNode: casterNode,
            campId: campId,
            skillId: skillId,
            skillPreview: app.prefabSkillRuntimeData.getSkillPreview(skillId),
        });
        tempSkillInstance.castOnce().finally(() => {
            tempSkillInstance.destroy();
        });
    }

    protected update(deltaTime: number) {
        if (this._isPaused || !app.commonModel.gameStatus) {
            return;
        }
        this._battleFrameTimer.update(deltaTime);

        const instanceIterator = this._skillInstanceMap.values();
        for (const skillInstance of instanceIterator) {
            skillInstance.update(deltaTime);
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
        const instanceIterator = this._skillInstanceMap.values();
        for (const skillInstance of instanceIterator) {
            this.invokeSkillSourceUnregistered(skillInstance.runtime);
            skillInstance.destroy();
        }
        this._skillInstanceMap.clear();
        this._battleFrameTimer.cancelAll();
        if (this._isPauseListenerRegistered) {
            app.notification.off(AppEventType.GAME_PAUSE, this._onGamePause, this);
            app.notification.off(AppEventType.GAME_START, this._onGameStart, this);
            this._isPauseListenerRegistered = false;
        }
        super.onDestroy();
    }

    /** 执行技能脚本自定义释放 */
    private async castSkillScript(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const skillConfig = skillSource.skillConfig;
        if (skillConfig.cast === undefined) {
            throw new Error(`[BattleSkillSystem] 技能组件缺少 cast 实现: skillId=${skillSource.skillId}, script=${skillConfig.constructor.name}`);
        }
        await skillConfig.cast(skillSource, castResult);
    }

    /** 执行瞬发技能 */
    private applyInstantSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const effectList = buildSkillPreviewEffectList(skillSource.skillPreview, skillSource.skillLevel);
        const targetNodeList = this._skillHitResolver.resolveHitTargetList(skillSource, castResult);
        for (let i = 0; i < targetNodeList.length; i++) {
            const targetNode = targetNodeList[i];
            const context: EffectApplyContext = {
                sourceType: 'skill',
                sourceId: skillSource.skillId,
                casterNode: skillSource.casterNode,
            };
            app.combatData.battleEffectSystem.applyEffectList(effectList, context, targetNode);
        }
    }

    /** 执行投射物技能 */
    private async castProjectileSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const skillConfig = this.getProjectileSkillConfig(skillSource);
        try {
            if (skillConfig !== null && skillConfig.onCastStart !== undefined) {
                await skillConfig.onCastStart(skillSource, castResult);
            }
            await this._projectileCaster.castSkill(skillSource, castResult);
        } finally {
            if (skillConfig !== null && skillConfig.onCastEnd !== undefined) {
                await skillConfig.onCastEnd(skillSource, castResult);
            }
        }
    }

    /** 构建投射物单发几何结果 */
    private buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const skillConfig = this.getProjectileSkillConfig(skillSource);
        if (skillConfig === null) {
            return null;
        }

        return skillConfig.buildProjectileResult(
            skillSource,
            castResult,
            projectileIndex,
            waveIndex,
        );
    }

    /** 技能来源注册后，触发技能脚本常驻表现 */
    private invokeSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        const skillConfig = this.getProjectileSkillConfig(skillSource);
        if (skillConfig === null) {
            return;
        }
        if (skillConfig.onSkillSourceRegistered === undefined) {
            return;
        }

        skillConfig.onSkillSourceRegistered(skillSource).catch((error) => {
            console.warn(
                `[BattleSkillSystem] 技能组件注册表现执行失败: skillId=${skillSource.skillId}, script=${skillConfig.constructor.name}`,
                error,
            );
        });
    }

    /** 技能来源注销前，触发技能脚本常驻表现清理 */
    private invokeSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        const skillConfig = this.getProjectileSkillConfig(skillSource);
        if (skillConfig === null) {
            return;
        }
        if (skillConfig.onSkillSourceUnregistered === undefined) {
            return;
        }

        skillConfig.onSkillSourceUnregistered(skillSource);
    }

    /** 判断技能注册后是否应该先进入冷却 */
    private shouldSkillStartCooldownOnRegister(skillSource: BattleSkillSourceRuntime) {
        const skillConfig = this.getProjectileSkillConfig(skillSource);
        if (skillConfig === null) {
            return false;
        }
        if (skillConfig.shouldStartCooldownOnRegister === undefined) {
            return false;
        }
        return skillConfig.shouldStartCooldownOnRegister(skillSource);
    }

    /** 判断投射物技能在无目标时是否允许继续释放 */
    private canProjectileCastWithoutTarget(skillSource: BattleSkillSourceRuntime) {
        const skillConfig = this.getProjectileSkillConfig(skillSource);
        if (skillConfig === null) {
            return true;
        }
        if (skillConfig.canCastWithoutTarget === undefined) {
            return true;
        }
        return skillConfig.canCastWithoutTarget(skillSource);
    }

    /** 判断当前技能是否实现了脚本自定义释放 */
    private hasSkillScriptCast(skillSource: BattleSkillSourceRuntime) {
        return skillSource.skillConfig.cast !== undefined;
    }

    /** 构建投射物无目标时的占位施法结果，避免把目标错误兜底成自己 */
    private buildProjectileNoTargetCastResult(skillSource: BattleSkillSourceRuntime) {
        const selfCastResult = this._skillCastResolver.buildSelfCastResult(skillSource);
        return {
            centerNode: selfCastResult.centerNode,
            centerWorldPosition: selfCastResult.centerWorldPosition.clone(),
            targetNode: null,
            targetWorldPosition: selfCastResult.targetWorldPosition.clone(),
            castDirection: selfCastResult.castDirection.clone(),
        };
    }

    /** 获取已注册技能实例 */
    private getRegisteredSkillInstance(casterNode: Node, skillId: number) {
        const sourceKey = this.buildSourceKey(casterNode, skillId);
        const skillInstance = this._skillInstanceMap.get(sourceKey);
        if (skillInstance === undefined) {
            throw new Error(`[BattleSkillSystem] 技能来源未注册: skillId=${skillId}, node=${casterNode.name}`);
        }
        return skillInstance;
    }

    /** 读取投射物技能组件 */
    private getProjectileSkillConfig(skillSource: BattleSkillSourceRuntime) {
        if (skillSource.skillConfig.buildProjectileResult === undefined) {
            return null;
        }
        return skillSource.skillConfig;
    }

    /** 检查施法模式是否受支持 */
    private ensureSupportedCastMode(skillPreview: ReturnType<typeof app.prefabSkillRuntimeData.getSkillPreview>) {
        const castMode = readSkillCastMode(skillPreview);
        if (castMode === BattleSkillCastMode.AUTO) {
            return;
        }
        if (castMode === BattleSkillCastMode.MANUAL) {
            return;
        }
        if (castMode === BattleSkillCastMode.PASSIVE) {
            return;
        }
        throw new Error(`[BattleSkillSystem] 未支持的施法模式: skillId=${skillPreview.skillId}, castMode=${castMode}`);
    }

    /** 统一解析技能施法结果，保证索敌范围始终由施法模式表驱动 */
    private resolveSkillCastResult(skillSource: BattleSkillSourceRuntime) {
        const targetKey = readSkillTargetKey(skillSource.skillPreview);
        if (targetKey !== 'nearestEnemy') {
            return this._skillCastResolver.resolveCastResult(skillSource);
        }

        const searchRadius = this.readSkillSearchRange(skillSource);
        if (searchRadius <= 0) {
            return this._skillCastResolver.buildSelfCastResult(skillSource);
        }
        return this._skillCastResolver.buildNearestEnemyCastResultByMaxDistance(skillSource, searchRadius);
    }

    /** 计算本次主动技能释放后的冷却时长 */
    private buildActiveSkillCooldown(skillSource: BattleSkillSourceRuntime) {
        const baseCooldown = this.readSkillTriggerValue(skillSource);
        if (readSkillTriggerKey(skillSource.skillPreview) !== 'activeCast') {
            return 0;
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        if (!skillSource.casterNode.isValid) {
            return 0;
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            return 0;
        }
        return this.getAttributeStats(casterRuntime.stats).buildActiveSkillCooldown(baseCooldown, skillSource.skillPreview);
    }

    /** 异步技能返回后，确认技能来源仍然处于有效战斗上下文中 */
    private isSkillSourceActiveAfterAwait(skillSource: BattleSkillSourceRuntime) {
        if (!this.node.isValid) {
            return false;
        }
        if (!skillSource.casterNode.isValid) {
            return false;
        }
        const registeredSkillInstance = this._skillInstanceMap.get(skillSource.sourceKey);
        if (registeredSkillInstance === undefined) {
            return true;
        }
        return registeredSkillInstance.runtime === skillSource;
    }

    /** 获取可参与战斗属性计算的数值脚本 */
    private getAttributeStats(stats: unknown) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error('[BattleSkillSystem] 施法者数值脚本不支持战斗属性计算');
        }
        return stats as BattleAttributeStats;
    }

    /** 读取自动技能索敌半径 */
    private readSkillSearchRange(skillSource: BattleSkillSourceRuntime) {
        const baseSearchRange = readSkillPreviewLevelNumberValue(skillSource.skillPreview, 'searchRange', skillSource.skillLevel);
        if (baseSearchRange <= 0) {
            return 0;
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (casterRuntime === null) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统，无法计算索敌范围: skillId=${skillSource.skillId}, node=${skillSource.casterNode.name}`);
        }
        return this.getAttributeStats(casterRuntime.stats).buildSkillRangeValue(baseSearchRange, skillSource.skillPreview);
    }

    /** 读取技能当前等级触发值 */
    private readSkillTriggerValue(skillSource: BattleSkillSourceRuntime) {
        return readSkillTriggerValue(skillSource.skillPreview, skillSource.skillLevel);
    }

    /** 构建技能来源唯一键 */
    private buildSourceKey(casterNode: Node, skillId: number) {
        return `${casterNode.uuid}_${skillId}`;
    }

    /** 创建技能配置组件实例 */
    private createSkillConfig(skillId: number) {
        const skillDefinition = app.prefabSkillRuntimeData.getSkillDefinition(skillId);
        const skillNode = instantiate(skillDefinition.prefab);
        const skillConfig = skillNode.getComponent(BaseSkillConfig);
        if (skillConfig === null) {
            throw new Error(`[BattleSkillSystem] 技能 prefab 根节点缺少 BaseSkillConfig 组件: skillId=${skillId}, path=${skillDefinition.prefabPath}`);
        }
        if (skillConfig.bindBattleFrameTimer !== undefined) {
            skillConfig.bindBattleFrameTimer(this._battleFrameTimer);
        }
        return skillConfig;
    }

    /** 创建单个技能实例 */
    private createSkillInstance(config: {
        casterNode: Node;
        campId: number;
        skillId: number;
        skillPreview: ReturnType<typeof app.prefabSkillRuntimeData.getSkillPreview>;
    }) {
        this.ensureSupportedCastMode(config.skillPreview);
        const skillConfig = this.createSkillConfig(config.skillId);
        return new BattleSkillInstance(
            {
                sourceKey: this.buildSourceKey(config.casterNode, config.skillId),
                casterNode: config.casterNode,
                campId: config.campId,
                skillId: config.skillId,
                skillPreview: config.skillPreview,
                skillConfig: skillConfig,
            },
            this._skillTriggerResolver,
            {
                resolveSkillCastResult: (skillSource) => this.resolveSkillCastResult(skillSource),
                buildSelfCastResult: (skillSource) => this._skillCastResolver.buildSelfCastResult(skillSource),
                canProjectileCastWithoutTarget: (skillSource) => this.canProjectileCastWithoutTarget(skillSource),
                hasSkillScriptCast: (skillSource) => this.hasSkillScriptCast(skillSource),
                castSkillScript: (skillSource, castResult) => this.castSkillScript(skillSource, castResult),
                applyInstantSkill: (skillSource, castResult) => this.applyInstantSkill(skillSource, castResult),
                castProjectileSkill: (skillSource, castResult) => this.castProjectileSkill(skillSource, castResult),
                buildProjectileNoTargetCastResult: (skillSource) => this.buildProjectileNoTargetCastResult(skillSource),
                isSkillSourceActiveAfterAwait: (skillSource) => this.isSkillSourceActiveAfterAwait(skillSource),
                buildActiveSkillCooldown: (skillSource) => this.buildActiveSkillCooldown(skillSource),
                readSkillTriggerValue: (skillSource) => this.readSkillTriggerValue(skillSource),
            },
        );
    }
}
