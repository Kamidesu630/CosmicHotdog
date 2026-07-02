import { Node, Vec3 } from 'cc';
import { BaseSkillConfig } from './skill/baseSkillConfig';
import {
    BattleSkillCastMode,
    BattleSkillCastResult,
    BattleSkillPrefabConfigPreview,
    BattleSkillSourceRuntime,
    BattleSkillTriggerState,
} from './battleSkillTypes';
import { readSkillCastMode, readSkillTriggerKey } from './prefabSkillConfigUtils';
import { SkillTriggerResolver } from './skillTriggerResolver';

/** 技能实例依赖集合 */
export interface BattleSkillInstanceDeps {
    /** 解析本次技能施法结果 */
    resolveSkillCastResult(skillSource: BattleSkillSourceRuntime): BattleSkillCastResult | null;

    /** 构建以自身为中心的施法结果 */
    buildSelfCastResult(skillSource: BattleSkillSourceRuntime): BattleSkillCastResult;

    /** 无目标时是否允许投射物技能继续释放 */
    canProjectileCastWithoutTarget(skillSource: BattleSkillSourceRuntime): boolean;

    /** 判断技能脚本是否自行处理释放 */
    hasSkillScriptCast(skillSource: BattleSkillSourceRuntime): boolean;

    /** 执行技能脚本自定义释放 */
    castSkillScript(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult): Promise<void>;

    /** 执行瞬发技能 */
    applyInstantSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult): void;

    /** 执行投射物技能 */
    castProjectileSkill(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult): Promise<void>;

    /** 构建投射物无目标时的占位施法结果 */
    buildProjectileNoTargetCastResult(skillSource: BattleSkillSourceRuntime): BattleSkillCastResult;

    /** 异步步骤恢复后确认实例仍然有效 */
    isSkillSourceActiveAfterAwait(skillSource: BattleSkillSourceRuntime): boolean;

    /** 计算当前主动技能冷却 */
    buildActiveSkillCooldown(skillSource: BattleSkillSourceRuntime): number;

    /** 读取当前等级触发值 */
    readSkillTriggerValue(skillSource: BattleSkillSourceRuntime): number;
}

/** 技能实例初始化参数 */
export interface BattleSkillInstanceConfig {
    /** 技能实例唯一键 */
    sourceKey: string;

    /** 施法节点 */
    casterNode: Node;

    /** 阵营编号 */
    campId: number;

    /** 技能编号 */
    skillId: number;

    /** 技能预览配置 */
    skillPreview: BattleSkillPrefabConfigPreview;

    /** 技能配置组件实例 */
    skillConfig: BaseSkillConfig;
}

/** 技能实例运行时包装 */
export class BattleSkillInstance {
    /** 单实例状态数据 */
    private _runtime: BattleSkillSourceRuntime;

    /** 技能触发解析器 */
    private _skillTriggerResolver: SkillTriggerResolver;

    /** 管理器能力代理 */
    private _deps: BattleSkillInstanceDeps;

    /** 技能配置根节点 */
    private _skillConfigNode: Node;

    constructor(
        config: BattleSkillInstanceConfig,
        skillTriggerResolver: SkillTriggerResolver,
        deps: BattleSkillInstanceDeps,
    ) {
        this._runtime = {
            sourceKey: config.sourceKey,
            casterNode: config.casterNode,
            campId: config.campId,
            skillId: config.skillId,
            skillPreview: config.skillPreview,
            skillConfig: config.skillConfig,
            skillLevel: 1,
            manualAimDirection: null,
            triggerState: this.buildTriggerState(),
        };
        this._skillTriggerResolver = skillTriggerResolver;
        this._deps = deps;
        this._skillConfigNode = config.skillConfig.node;
    }

    /** 获取底层技能来源运行时 */
    public get runtime() {
        return this._runtime;
    }

    /** 获取技能配置组件 */
    public get skillConfig() {
        return this._runtime.skillConfig;
    }

    /** 设置技能等级 */
    public setSkillLevel(skillLevel: number) {
        const safeSkillLevel = skillLevel | 0;
        if (safeSkillLevel <= 0) {
            throw new Error(`[BattleSkillInstance] 技能等级必须大于0: skillId=${this._runtime.skillId}, skillLevel=${skillLevel}`);
        }
        if (!this._runtime.skillPreview.isUpgrade && safeSkillLevel > 1) {
            throw new Error(`[BattleSkillInstance] 当前技能不可升级: skillId=${this._runtime.skillId}, skillLevel=${safeSkillLevel}`);
        }

        this._runtime.skillLevel = safeSkillLevel;
        this.syncActiveSkillCooldown();
    }

    /** 获取技能等级 */
    public getSkillLevel() {
        return this._runtime.skillLevel;
    }

    /** 注册后初始化首个可释放状态 */
    public initializeOnRegistered(shouldStartCooldownOnRegister: boolean) {
        if (this.isSelfManagedAutoSkill()) {
            return;
        }
        if (readSkillCastMode(this._runtime.skillPreview) === BattleSkillCastMode.PASSIVE) {
            this._runtime.triggerState.readyCastCount = 1;
            void this.castReadySkill();
            return;
        }

        if (readSkillTriggerKey(this._runtime.skillPreview) !== 'activeCast') {
            return;
        }

        if (shouldStartCooldownOnRegister) {
            const activeCooldownDuration = this._deps.buildActiveSkillCooldown(this._runtime);
            if (activeCooldownDuration > 0) {
                this._runtime.triggerState.activeCooldownDuration = activeCooldownDuration;
                return;
            }
        }

        this._runtime.triggerState.readyCastCount = 1;
    }

    /** 按帧推进当前技能实例 */
    public update(deltaTime: number) {
        if (this.isSelfManagedAutoSkill()) {
            return;
        }
        this.syncActiveSkillCooldown();
        this._skillTriggerResolver.updateTriggerState(this._runtime, deltaTime, this.readSkillTriggerValue());
        if (readSkillCastMode(this._runtime.skillPreview) !== BattleSkillCastMode.AUTO) {
            return;
        }
        if (this._runtime.triggerState.isCasting) {
            return;
        }
        if (this._runtime.triggerState.readyCastCount <= 0) {
            return;
        }
        void this.castReadySkill();
    }

    /** 通知实例累计击杀 */
    public notifyEnemyKilled(addCount: number) {
        if (this.isSelfManagedAutoSkill()) {
            return;
        }
        this._skillTriggerResolver.notifyEnemyKilled(this._runtime, addCount, this.readSkillTriggerValue());
    }

    /** 判断手动技能是否可释放 */
    public canManualCast() {
        if (readSkillCastMode(this._runtime.skillPreview) !== BattleSkillCastMode.MANUAL) {
            return false;
        }
        return this._runtime.triggerState.readyCastCount > 0;
    }

    /** 释放一次手动技能 */
    public castManualSkill(aimDirection: Vec3) {
        const castMode = readSkillCastMode(this._runtime.skillPreview);
        if (castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillInstance] 当前技能不是手动施法模式: skillId=${this._runtime.skillId}, castMode=${castMode}`);
        }
        if (this._runtime.triggerState.readyCastCount <= 0) {
            throw new Error(`[BattleSkillInstance] 手动技能尚未准备完成: skillId=${this._runtime.skillId}`);
        }
        if (aimDirection.lengthSqr() <= 0) {
            throw new Error(`[BattleSkillInstance] 手动技能缺少有效的瞄准方向: skillId=${this._runtime.skillId}`);
        }

        if (this._runtime.manualAimDirection === null) {
            this._runtime.manualAimDirection = new Vec3();
        }
        this._runtime.manualAimDirection.set(aimDirection);
        void this.castReadySkill();
    }

    /** 获取手动技能冷却遮罩进度 */
    public getManualSkillCooldownProgress() {
        const castMode = readSkillCastMode(this._runtime.skillPreview);
        if (castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillInstance] 当前技能不是手动施法模式: skillId=${this._runtime.skillId}, castMode=${castMode}`);
        }
        this.syncActiveSkillCooldown();
        return this._skillTriggerResolver.getManualCooldownProgress(this._runtime, this.readSkillTriggerValue());
    }

    /** 获取手动技能剩余冷却 */
    public getManualSkillCooldownRemaining() {
        const castMode = readSkillCastMode(this._runtime.skillPreview);
        if (castMode !== BattleSkillCastMode.MANUAL) {
            throw new Error(`[BattleSkillInstance] 当前技能不是手动施法模式: skillId=${this._runtime.skillId}, castMode=${castMode}`);
        }
        this.syncActiveSkillCooldown();
        return this._skillTriggerResolver.getManualCooldownRemaining(this._runtime, this.readSkillTriggerValue());
    }

    /** 立即执行一次临时技能 */
    public async castOnce() {
        this._runtime.triggerState.readyCastCount = 1;
        await this.castReadySkill();
    }

    /** 销毁技能实例持有的配置节点 */
    public destroy() {
        if (this._skillConfigNode.isValid) {
            this._skillConfigNode.destroy();
        }
    }

    /** 同步主动技能冷却 */
    private syncActiveSkillCooldown() {
        if (readSkillTriggerKey(this._runtime.skillPreview) !== 'activeCast') {
            return;
        }
        if (this._runtime.triggerState.readyCastCount > 0) {
            return;
        }

        const activeCooldownDuration = this._deps.buildActiveSkillCooldown(this._runtime);
        this._skillTriggerResolver.syncActiveCooldownDuration(this._runtime, activeCooldownDuration, this.readSkillTriggerValue());
    }

    /** 执行一次已就绪技能 */
    private async castReadySkill() {
        if (this._runtime.triggerState.isCasting) {
            return;
        }

        let castResult = this._deps.resolveSkillCastResult(this._runtime);
        if (castResult === null) {
            if (this._deps.hasSkillScriptCast(this._runtime)) {
                castResult = this._deps.buildSelfCastResult(this._runtime);
            } else {
                if (!this.hasProjectileCast()) {
                    return;
                }
                if (!this._deps.canProjectileCastWithoutTarget(this._runtime)) {
                    return;
                }
                castResult = this._deps.buildProjectileNoTargetCastResult(this._runtime);
            }
        }

        this._runtime.triggerState.isCasting = true;
        try {
            if (this._deps.hasSkillScriptCast(this._runtime)) {
                await this._deps.castSkillScript(this._runtime, castResult);
                if (!this._deps.isSkillSourceActiveAfterAwait(this._runtime)) {
                    return;
                }
                this.consumeSkillReadyCast();
                return;
            }

            if (this.hasProjectileCast()) {
                await this._deps.castProjectileSkill(this._runtime, castResult);
                if (!this._deps.isSkillSourceActiveAfterAwait(this._runtime)) {
                    return;
                }
                this.consumeSkillReadyCast();
                return;
            }

            this._deps.applyInstantSkill(this._runtime, castResult);
            this.consumeSkillReadyCast();
            return;
        } finally {
            this._runtime.manualAimDirection = null;
            this._runtime.triggerState.isCasting = false;
        }

        throw new Error(`[BattleSkillInstance] 当前技能释放链路执行失败: skillId=${this._runtime.skillId}`);
    }

    /** 消耗一次技能释放次数 */
    private consumeSkillReadyCast() {
        const activeCooldownDuration = this._deps.buildActiveSkillCooldown(this._runtime);
        this._skillTriggerResolver.consumeReadyCast(this._runtime, activeCooldownDuration);
    }

    /** 读取当前等级触发值 */
    private readSkillTriggerValue() {
        return this._deps.readSkillTriggerValue(this._runtime);
    }

    /** 判断当前技能是否走通用投射物执行链 */
    private hasProjectileCast() {
        return this._runtime.skillConfig.buildProjectileResult !== undefined;
    }

    /** 判断当前技能是否由脚本自身管理自动循环 */
    private isSelfManagedAutoSkill() {
        if (this._runtime.skillConfig.isSelfManagedAutoSkill === undefined) {
            return false;
        }
        return this._runtime.skillConfig.isSelfManagedAutoSkill();
    }

    /** 构建默认触发状态 */
    private buildTriggerState(): BattleSkillTriggerState {
        return {
            elapsedTime: 0,
            killEnemyCount: 0,
            readyCastCount: 0,
            activeCooldownDuration: 0,
            isCasting: false,
        };
    }
}
