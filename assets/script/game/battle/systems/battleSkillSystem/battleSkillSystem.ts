import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { SkillRuntime } from '../../../../cfg/skillRuntimeData';
import { SpecialSkillRuntime } from '../../../../cfg/specialSkillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EffectApplyContext } from '../battleEffectSystem/battleEffectSystem';
import { BattleAttributeStats } from '../../../entity/common/battleAttributeStats';
import '../../../weapon/bullet/primaryBullet';
import '../../../weapon/bullet/piercingBullet';
import '../../../weapon/bullet/missileBullet';
import { ChainLightning } from './skill/chainLightning';
import { ExplodeProjectile } from './skill/explodeProjectile';
import { FlameCone } from './skill/flameCone';
import { OrbitSword } from './skill/orbitSword';
import { PierceProjectile } from './skill/pierceProjectile';
import { RocketStorm } from './skill/rocketStorm';
import { RuneStrike } from './skill/runeStrike';
import { TrainCharge } from './skill/trainCharge';
import {
    BattleSkillCastMode,
    BattleSkillCastResult,
    BattleSkillCastTypeKey,
    BattleSkillSourceConfig,
    BattleSkillSpecialProjectileResult,
    BattleSkillSourceRuntime,
} from './battleSkillTypes';
import { BattleFrameTimerRunner } from './battleFrameTimer';
import { BattleSkillProjectileCaster } from './battleSkillProjectileCaster';
import { SkillTriggerResolver } from './skillTriggerResolver';
import { SkillCastResolver } from './skillCastResolver';
import { SkillHitResolver } from './skillHitResolver';
import { BattleSkillDotCaster } from './battleSkillDotCaster';

const { ccclass } = _decorator;

/** 特殊技能执行器接口 */
interface SpecialSkillExecutor {
    /** 执行一次特殊技能 */
    cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult, specialSkillRuntime: SpecialSkillRuntime): Promise<void>;
}

/** 特殊投射物单发执行器接口 */
interface SpecialProjectileExecutor {
    /** 技能来源注册后的常驻表现入口 */
    onSkillSourceRegistered?(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ): Promise<void>;

    /** 技能来源注销前的常驻表现清理入口 */
    onSkillSourceUnregistered?(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ): void;

    /** 是否在注册后立刻进入冷却，而不是直接获得一次可释放次数 */
    shouldStartCooldownOnRegister?(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ): boolean;

    /** 无目标时是否允许本次投射物技能继续释放 */
    canCastWithoutTarget?(
        skillSource: BattleSkillSourceRuntime,
        specialSkillRuntime: SpecialSkillRuntime,
    ): boolean;

    /** 技能整体开始前的表现入口 */
    onCastStart?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
    ): Promise<void>;

    /** 技能整体结束后的表现入口 */
    onCastEnd?(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
    ): Promise<void>;

    /** 构建单发投射物几何结果 */
    buildProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        specialSkillRuntime: SpecialSkillRuntime,
        projectileIndex: number,
        waveIndex: number,
    ): BattleSkillSpecialProjectileResult;
}

@ccclass('BattleSkillSystem')
export class BattleSkillSystem extends BaseWindow {
    /** 技能来源索引 */
    private _skillSourceMap: Map<string, BattleSkillSourceRuntime> = new Map();

    /** 技能触发解析器 */
    private _skillTriggerResolver: SkillTriggerResolver = new SkillTriggerResolver();

    /** 技能目标解析器 */
    private _skillCastResolver: SkillCastResolver = new SkillCastResolver();

    /** 技能命中解析器 */
    private _skillHitResolver: SkillHitResolver = new SkillHitResolver();

    /** 技能投射物执行器 */
    private _projectileCaster: BattleSkillProjectileCaster;

    /** 持续伤害技能执行器 */
    private _dotCaster: BattleSkillDotCaster;

    /** 特殊技能执行器索引 */
    private _specialSkillExecutorMap: Map<string, SpecialSkillExecutor> = new Map();

    /** 特殊投射物单发执行器索引 */
    private _specialProjectileExecutorMap: Map<string, SpecialProjectileExecutor> = new Map();

    /** 战斗技能帧计时器 */
    private _battleFrameTimer: BattleFrameTimerRunner = new BattleFrameTimerRunner();

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    constructor() {
        super();
        this._dotCaster = new BattleSkillDotCaster({
            resolveSkillCastResult: (skillSource) => this.resolveSkillCastResult(skillSource),
            isPaused: () => this._isPaused,
            timer: this._battleFrameTimer,
        });
        this._projectileCaster = new BattleSkillProjectileCaster({
            resolveSkillCastResult: (skillSource) => this.resolveSkillCastResult(skillSource),
            readSkillSearchRange: (skillSource) => this.readSkillSearchRange(skillSource),
            buildSpecialProjectileResult: (skillSource, castResult, projectileIndex, waveIndex) => this.buildSpecialProjectileResult(
                skillSource,
                castResult,
                projectileIndex,
                waveIndex,
            ),
            isPaused: () => this._isPaused,
            timer: this._battleFrameTimer,
        });
        this._specialSkillExecutorMap.set('ChainLightning', new ChainLightning(this._battleFrameTimer));
        this._specialSkillExecutorMap.set('FlameCone', new FlameCone(this._battleFrameTimer));
        this._specialSkillExecutorMap.set('OrbitSword', new OrbitSword(this._battleFrameTimer));
        this._specialSkillExecutorMap.set('RuneStrike', new RuneStrike(this._battleFrameTimer));
        this._specialProjectileExecutorMap.set('ExplodeProjectile', new ExplodeProjectile());
        this._specialProjectileExecutorMap.set('PierceProjectile', new PierceProjectile());
        this._specialProjectileExecutorMap.set('RocketStorm', new RocketStorm());
        this._specialProjectileExecutorMap.set('TrainCharge', new TrainCharge());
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
        const skillSource = this._skillSourceMap.get(sourceKey);
        if (skillSource === undefined) {
            return;
        }

        this.invokeSpecialProjectileSourceUnregistered(skillSource);
        this._skillSourceMap.delete(sourceKey);
    }

    /** 设置技能当前等级 */
    public setSkillLevel(casterNode: Node, skillId: number, skillLevel: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        const safeSkillLevel = skillLevel | 0;
        if (safeSkillLevel <= 0) {
            throw new Error(`[BattleSkillSystem] 技能等级必须大于0: skillId=${skillId}, skillLevel=${skillLevel}`);
        }
        if (!skillSource.skillRuntime.isUpgrade && safeSkillLevel > 1) {
            throw new Error(`[BattleSkillSystem] 当前技能不可升级: skillId=${skillId}, skillLevel=${safeSkillLevel}`);
        }
        skillSource.skillLevel = safeSkillLevel;
        this.syncActiveSkillCooldown(skillSource);
    }

    /** 获取技能当前等级 */
    public getSkillLevel(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        return skillSource.skillLevel;
    }

    /** 通知指定施法者完成一次击杀 */
    public notifyEnemyKilled(casterNode: Node, addCount: number = 1) {
        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            if (skillSource.casterNode !== casterNode) {
                continue;
            }
            this._skillTriggerResolver.notifyEnemyKilled(skillSource, addCount, this.readSkillTriggerValue(skillSource));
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
    public castManualSkill(casterNode: Node, skillId: number, aimDirection: Vec3) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        if (skillSource.triggerState.readyCastCount <= 0) {
            throw new Error(`[BattleSkillSystem] 手动技能尚未准备完成: skillId=${skillId}`);
        }
        if (aimDirection.lengthSqr() <= 0) {
            throw new Error(`[BattleSkillSystem] 手动技能缺少有效的瞄准方向: skillId=${skillId}`);
        }
        if (skillSource.manualAimDirection === null) {
            skillSource.manualAimDirection = new Vec3();
        }
        skillSource.manualAimDirection.set(aimDirection);
        void this.castReadySkill(skillSource);
    }

    /** 获取手动技能当前冷却遮罩进度，0 表示冷却完成 */
    public getManualSkillCooldownProgress(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        this.syncActiveSkillCooldown(skillSource);
        return this._skillTriggerResolver.getManualCooldownProgress(skillSource, this.readSkillTriggerValue(skillSource));
    }

    /** 获取手动技能当前剩余冷却秒数，0 表示冷却完成 */
    public getManualSkillCooldownRemaining(casterNode: Node, skillId: number) {
        const skillSource = this.getRegisteredSkillSource(casterNode, skillId);
        if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillSystem] 当前技能不是手动施法模式: skillId=${skillId}, castMode=${skillSource.skillRuntime.castMode}`);
        }
        this.syncActiveSkillCooldown(skillSource);
        return this._skillTriggerResolver.getManualCooldownRemaining(skillSource, this.readSkillTriggerValue(skillSource));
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
            skillLevel: 1,
            manualAimDirection: null,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 1,
                activeCooldownDuration: 0,
                isCasting: false,
            },
        };
        void this.castReadySkill(tempSkillSource);
    }

    protected update(deltaTime: number) {
        if (this._isPaused || !app.commonModel.gameStatus) {
            return;
        }
        this._battleFrameTimer.update(deltaTime);

        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            this.syncActiveSkillCooldown(skillSource);
            this._skillTriggerResolver.updateTriggerState(skillSource, deltaTime, this.readSkillTriggerValue(skillSource));
            if (skillSource.skillRuntime.castMode !== BattleSkillCastMode.AUTO) {
                continue;
            }
            if (skillSource.triggerState.isCasting) {
                continue;
            }
            if (skillSource.triggerState.readyCastCount > 0) {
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
            skillLevel: 1,
            manualAimDirection: null,
            triggerState: {
                elapsedTime: 0,
                killEnemyCount: 0,
                readyCastCount: 0,
                activeCooldownDuration: 0,
                isCasting: false,
            },
        };
        this._skillSourceMap.set(sourceKey, skillSource);
        this.invokeSpecialProjectileSourceRegistered(skillSource);

        if (config.skillRuntime.castMode === BattleSkillCastMode.PASSIVE) {
            skillSource.triggerState.readyCastCount = 1;
            void this.castReadySkill(skillSource);
            return;
        }

        if (config.skillRuntime.triggerRuntime.triggerKey === 'activeCast') {
            if (this.shouldSkillStartCooldownOnRegister(skillSource)) {
                const activeCooldownDuration = this.buildActiveSkillCooldown(skillSource);
                if (activeCooldownDuration > 0) {
                    skillSource.triggerState.activeCooldownDuration = activeCooldownDuration;
                    return;
                }
            }

            skillSource.triggerState.readyCastCount = 1;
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
        const runtimeIterator = this._skillSourceMap.values();
        for (const skillSource of runtimeIterator) {
            this.invokeSpecialProjectileSourceUnregistered(skillSource);
        }
        this._skillSourceMap.clear();
        this._battleFrameTimer.cancelAll();
        if (this._isPauseListenerRegistered) {
            app.notification.off(AppEventType.GAME_PAUSE, this._onGamePause, this);
            app.notification.off(AppEventType.GAME_START, this._onGameStart, this);
            this._isPauseListenerRegistered = false;
        }
        super.onDestroy();
    }

    /** 执行一次已就绪技能 */
    private async castReadySkill(skillSource: BattleSkillSourceRuntime) {
        if (skillSource.triggerState.isCasting) {
            return;
        }

        const castTypeKey = skillSource.skillRuntime.castRuntime.castTypeKey as BattleSkillCastTypeKey;
        let castResult = this.resolveSkillCastResult(skillSource);
        if (castResult === null) {
            if (castTypeKey !== BattleSkillCastTypeKey.PROJECTILE) {
                if (skillSource.skillRuntime.specialSkillId > 0) {
                    castResult = this._skillCastResolver.buildSelfCastResult(skillSource);
                } else {
                    return;
                }
            } else {
                if (skillSource.skillRuntime.specialSkillId > 0) {
                    if (!this.canSpecialProjectileCastWithoutTarget(skillSource)) {
                        return;
                    }
                    castResult = this._skillCastResolver.buildSelfCastResult(skillSource);
                } else {
                    castResult = this.buildProjectileNoTargetCastResult(skillSource);
                }
            }
        }

        skillSource.triggerState.isCasting = true;
        try {
            if (this.hasSpecialSkillExecutor(skillSource)) {
                await this.castSpecialSkill(skillSource, castResult);
                if (!this.isSkillSourceActiveAfterAwait(skillSource)) {
                    return;
                }
                this.consumeSkillReadyCast(skillSource);
                return;
            }

            if (castTypeKey === BattleSkillCastTypeKey.INSTANT) {
                this.applyInstantSkill(skillSource, castResult);
                this.consumeSkillReadyCast(skillSource);
                return;
            }

            if (castTypeKey === BattleSkillCastTypeKey.DOT) {
                await this.castDotSkill(skillSource, castResult);
                if (!this.isSkillSourceActiveAfterAwait(skillSource)) {
                    return;
                }
                this.consumeSkillReadyCast(skillSource);
                return;
            }

            if (castTypeKey === BattleSkillCastTypeKey.PROJECTILE) {
                await this.castProjectileSkill(skillSource, castResult);
                if (!this.isSkillSourceActiveAfterAwait(skillSource)) {
                    return;
                }
                this.consumeSkillReadyCast(skillSource);
                return;
            }
        } finally {
            skillSource.manualAimDirection = null;
            skillSource.triggerState.isCasting = false;
        }

        throw new Error(`[BattleSkillSystem] 当前未实现该技能执行类型: skillId=${skillSource.skillRuntime.skillId}, castTypeKey=${castTypeKey}`);
    }

    /** 执行特殊技能 */
    private async castSpecialSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const specialSkillId = skillSource.skillRuntime.specialSkillId | 0;
        if (specialSkillId <= 0) {
            throw new Error(`[BattleSkillSystem] 特殊技能编号非法: skillId=${skillSource.skillRuntime.skillId}, specialSkillId=${specialSkillId}`);
        }

        const specialSkillRuntime = app.specialSkillRuntimeData.getSpecialSkillRuntime(specialSkillId);
        const scriptName = specialSkillRuntime.scriptName;
        const specialSkillExecutor = this._specialSkillExecutorMap.get(scriptName);
        if (!specialSkillExecutor) {
            throw new Error(`[BattleSkillSystem] 特殊技能执行器未注册: skillId=${skillSource.skillRuntime.skillId}, scriptName=${scriptName}`);
        }

        await specialSkillExecutor.cast(skillSource, castResult, specialSkillRuntime);
    }

    /** 执行瞬发技能 */
    private applyInstantSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const effectList = app.skillRuntimeData.buildSkillEffectList(skillSource.skillRuntime, skillSource.skillLevel);
        const targetNodeList = this._skillHitResolver.resolveHitTargetList(skillSource, castResult);
        for (let i = 0; i < targetNodeList.length; i++) {
            const targetNode = targetNodeList[i];
            const context: EffectApplyContext = {
                sourceType: 'skill',
                sourceId: skillSource.skillRuntime.skillId,
                casterNode: skillSource.casterNode,
            };
            app.combatData.battleEffectSystem.applyEffectList(effectList, context, targetNode);
        }
    }

    /** 执行投射物技能 */
    private async castProjectileSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        const specialProjectileExecutor = this.getSpecialProjectileExecutor(skillSource);
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        try {
            if (specialProjectileExecutor !== null && specialSkillRuntime !== null && specialProjectileExecutor.onCastStart !== undefined) {
                await specialProjectileExecutor.onCastStart(skillSource, castResult, specialSkillRuntime);
            }
            await this._projectileCaster.castSkill(skillSource, castResult);
        } finally {
            if (specialProjectileExecutor !== null && specialSkillRuntime !== null && specialProjectileExecutor.onCastEnd !== undefined) {
                await specialProjectileExecutor.onCastEnd(skillSource, castResult, specialSkillRuntime);
            }
        }
    }

    /** 构建特殊投射物单发几何结果 */
    private buildSpecialProjectileResult(
        skillSource: BattleSkillSourceRuntime,
        castResult: BattleSkillCastResult,
        projectileIndex: number,
        waveIndex: number,
    ) {
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        if (specialSkillRuntime === null) {
            return null;
        }

        const specialProjectileExecutor = this.getSpecialProjectileExecutor(skillSource);
        if (specialProjectileExecutor === null) {
            return null;
        }

        return specialProjectileExecutor.buildProjectileResult(
            skillSource,
            castResult,
            specialSkillRuntime,
            projectileIndex,
            waveIndex,
        );
    }

    /** 获取技能特殊投射物执行器 */
    private getSpecialProjectileExecutor(skillSource: BattleSkillSourceRuntime) {
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        if (specialSkillRuntime === null) {
            return null;
        }

        const specialProjectileExecutor = this._specialProjectileExecutorMap.get(specialSkillRuntime.scriptName);
        if (specialProjectileExecutor === undefined) {
            return null;
        }
        return specialProjectileExecutor;
    }

    /** 技能来源注册后，触发特殊投射物常驻表现 */
    private invokeSpecialProjectileSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        if (specialSkillRuntime === null) {
            return;
        }

        const specialProjectileExecutor = this.getSpecialProjectileExecutor(skillSource);
        if (specialProjectileExecutor === null) {
            return;
        }
        if (specialProjectileExecutor.onSkillSourceRegistered === undefined) {
            return;
        }

        specialProjectileExecutor.onSkillSourceRegistered(skillSource, specialSkillRuntime).catch((error) => {
            console.warn(
                `[BattleSkillSystem] 特殊投射物注册表现执行失败: skillId=${skillSource.skillRuntime.skillId}, scriptName=${specialSkillRuntime.scriptName}`,
                error,
            );
        });
    }

    /** 技能来源注销前，触发特殊投射物常驻表现清理 */
    private invokeSpecialProjectileSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        if (specialSkillRuntime === null) {
            return;
        }

        const specialProjectileExecutor = this.getSpecialProjectileExecutor(skillSource);
        if (specialProjectileExecutor === null) {
            return;
        }
        if (specialProjectileExecutor.onSkillSourceUnregistered === undefined) {
            return;
        }

        specialProjectileExecutor.onSkillSourceUnregistered(skillSource, specialSkillRuntime);
    }

    /** 判断技能注册后是否应该先进入冷却 */
    private shouldSkillStartCooldownOnRegister(skillSource: BattleSkillSourceRuntime) {
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        if (specialSkillRuntime === null) {
            return false;
        }

        const specialProjectileExecutor = this.getSpecialProjectileExecutor(skillSource);
        if (specialProjectileExecutor === null) {
            return false;
        }
        if (specialProjectileExecutor.shouldStartCooldownOnRegister === undefined) {
            return false;
        }
        return specialProjectileExecutor.shouldStartCooldownOnRegister(skillSource, specialSkillRuntime);
    }

    /** 判断特殊投射物在无目标时是否允许继续释放 */
    private canSpecialProjectileCastWithoutTarget(skillSource: BattleSkillSourceRuntime) {
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        if (specialSkillRuntime === null) {
            return true;
        }

        const specialProjectileExecutor = this.getSpecialProjectileExecutor(skillSource);
        if (specialProjectileExecutor === null) {
            return true;
        }
        if (specialProjectileExecutor.canCastWithoutTarget === undefined) {
            return true;
        }
        return specialProjectileExecutor.canCastWithoutTarget(skillSource, specialSkillRuntime);
    }

    /** 获取技能特殊运行时数据 */
    private getSkillSpecialRuntime(skillSource: BattleSkillSourceRuntime) {
        const specialSkillId = skillSource.skillRuntime.specialSkillId | 0;
        if (specialSkillId <= 0) {
            return null;
        }
        return app.specialSkillRuntimeData.getSpecialSkillRuntime(specialSkillId);
    }

    /** 判断当前技能是否挂载了特殊技能执行器 */
    private hasSpecialSkillExecutor(skillSource: BattleSkillSourceRuntime) {
        const specialSkillRuntime = this.getSkillSpecialRuntime(skillSource);
        if (specialSkillRuntime === null) {
            return false;
        }
        return this._specialSkillExecutorMap.has(specialSkillRuntime.scriptName);
    }

    /** 执行持续伤害技能 */
    private async castDotSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        await this._dotCaster.cast(skillSource, castResult);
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

    /** 统一解析技能施法结果，保证索敌范围始终由施法模式表驱动 */
    private resolveSkillCastResult(skillSource: BattleSkillSourceRuntime) {
        const targetKey = skillSource.skillRuntime.targetRuntime.targetKey;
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
        const triggerRuntime = skillSource.skillRuntime.triggerRuntime;
        const baseCooldown = this.readSkillTriggerValue(skillSource);
        if (triggerRuntime.triggerKey !== 'activeCast') {
            return 0;
        }
        if (baseCooldown <= 0) {
            return 0;
        }
        if (skillSource.casterNode === null) {
            return 0;
        }
        if (!skillSource.casterNode.isValid) {
            return 0;
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            return 0;
        }
        return this.getAttributeStats(casterRuntime.stats).buildActiveSkillCooldown(baseCooldown, skillSource.skillRuntime);
    }

    /** 消耗一次技能释放次数，并在完整释放后进入冷却 */
    private consumeSkillReadyCast(skillSource: BattleSkillSourceRuntime) {
        const activeCooldownDuration = this.buildActiveSkillCooldown(skillSource);
        this._skillTriggerResolver.consumeReadyCast(skillSource, activeCooldownDuration);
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
        this._skillTriggerResolver.syncActiveCooldownDuration(skillSource, activeCooldownDuration, this.readSkillTriggerValue(skillSource));
    }

    /** 异步技能返回后，确认技能来源仍然处于有效战斗上下文中 */
    private isSkillSourceActiveAfterAwait(skillSource: BattleSkillSourceRuntime) {
        if (!this.node) {
            return false;
        }
        if (!this.node.isValid) {
            return false;
        }
        if (skillSource.casterNode === null) {
            return false;
        }
        if (!skillSource.casterNode.isValid) {
            return false;
        }
        const registeredSkillSource = this._skillSourceMap.get(skillSource.sourceKey);
        if (registeredSkillSource === undefined) {
            return true;
        }
        return registeredSkillSource === skillSource;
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
        const baseSearchRange = app.skillRuntimeData.resolveSkillLevelNumberValue(
            skillSource.skillRuntime.searchRange,
            skillSource.skillLevel,
            'searchRange',
        );
        if (baseSearchRange <= 0) {
            return 0;
        }

        const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(skillSource.casterNode);
        if (!casterRuntime) {
            throw new Error(`[BattleSkillSystem] 技能施法者未注册到单位系统，无法计算索敌范围: skillId=${skillSource.skillRuntime.skillId}, node=${skillSource.casterNode.name}`);
        }
        return this.getAttributeStats(casterRuntime.stats).buildSkillRangeValue(baseSearchRange, skillSource.skillRuntime);
    }

    /** 读取技能当前等级触发值 */
    private readSkillTriggerValue(skillSource: BattleSkillSourceRuntime) {
        return app.skillRuntimeData.resolveSkillLevelNumberValue(
            skillSource.skillRuntime.triggerRuntime.value,
            skillSource.skillLevel,
            'triggerValue',
        );
    }

}
