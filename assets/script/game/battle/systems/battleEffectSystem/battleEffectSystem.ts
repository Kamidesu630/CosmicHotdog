import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import {
    BattleAttributeStats,
    TimedAttributeModifiers,
    createEmptyTimedAttributeModifiers,
} from '../../../entity/common/battleAttributeStats';
import { BattleEffect } from './battleEffect';
import type { BattleStatusVfxKey } from '../battleStatusVfxSystem';
import { UnitController } from '../../../entity/unit/unitController';
import type { BattleUnitRuntime } from '../unitRegistrySystem';

const { ccclass } = _decorator;

/** 效果执行来源上下文 */
export interface EffectApplyContext {
    /** 聚合物品数量，未提供时沿用单件效果。 */
    itemCount?: number;
    sourceType: string;
    sourceId: number;
    casterNode: Node;
    itemExperienceMultiplier?: number;
    /** 是否由生命回复道具拾取触发 */
    isHealItemPickup?: boolean;
    /** 对眩晕目标的额外伤害百分比 */
    damageBonusWhenTargetStunnedPct?: number;
    /** 持续效果唯一来源键 */
    timedEffectSourceKey?: string;
}

/** 持续效果实例 */
interface TimedEffectInstance {
    /** 目标单位编号 */
    unitId: number;
    /** 效果键 */
    effectKey: string;
    /** 效果值 */
    value: number;
    /** 剩余持续时间 */
    remainingDuration: number;
    /** 持续效果唯一来源键 */
    sourceKey: string | null;
}

/** 控制效果实例 */
interface ControlEffectInstance {
    /** 目标单位编号 */
    unitId: number;
    /** 效果来源类型 */
    sourceType: string;
    /** 效果来源编号 */
    sourceId: number;
    /** 控制效果键 */
    effectKey: 'slow' | 'stun' | 'freeze';
    /** 效果数值 */
    value: number;
    /** 剩余持续时间 */
    remainingDuration: number;
}

/** 击退效果实例 */
interface KnockbackEffectInstance {
    /** 目标单位编号 */
    unitId: number;
    /** 击退方向 */
    direction: Vec3;
    /** 剩余击退距离 */
    remainingDistance: number;
    /** 击退速度 */
    speed: number;
}

/** 同技能在同目标上的可刷新持续伤害 */
interface DamageOverTimeInstance {
    /** 目标单位编号 */
    unitId: number;
    /** 施放时锁定的伤害效果 */
    effectList: EffectRuntime[];
    /** 技能来源上下文 */
    context: EffectApplyContext;
    /** 剩余持续秒数 */
    remainingDuration: number;
    /** 距下次伤害的秒数 */
    tickRemaining: number;
    /** 伤害间隔秒数 */
    tickInterval: number;
}

@ccclass('BattleEffectSystem')
export class BattleEffectSystem extends BaseWindow {
    /**战斗效果脚本*/
    public battleEffect: BattleEffect = null;

    /** 持续效果实例列表 */
    private _timedEffectList: TimedEffectInstance[] = [];

    /** 控制效果实例列表 */
    private _controlEffectList: ControlEffectInstance[] = [];

    /** 击退效果实例列表 */
    private _knockbackEffectList: KnockbackEffectInstance[] = [];

    /** 仅在存在点燃时推进的持续伤害实例 */
    private _damageOverTimeList: DamageOverTimeInstance[] = [];

    /** 正在击退的单位编号集合 */
    private _knockbackUnitIdSet: Set<number> = new Set();

    /** 单位当前眩晕来源数量 */
    private _stunSourceCountMap: Map<number, number> = new Map();

    /** 单位当前冻结来源数量 */
    private _freezeSourceCountMap: Map<number, number> = new Map();

    /** 单位霸体来源集合 */
    private _superArmorSourceSetMap: Map<number, Set<string>> = new Map();

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    constructor() {
        super();
    }

    public initUI(data?: unknown) {
        super.initUI();
        this.battleEffect = new BattleEffect();
        this._isPaused = !app.commonModel.gameStatus;
        app.notification.on(AppEventType.GAME_PAUSE, this.onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this.onGameStart, this);
    }

    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (this._timedEffectList.length === 0 && this._controlEffectList.length === 0 && this._knockbackEffectList.length === 0 && this._damageOverTimeList.length === 0) {
            return;
        }
        /** 当前局内时间增量 */
        const battleDeltaSeconds = app.combatData.battleTimeSystem.deltaSeconds;
        this.updateDamageOverTime(battleDeltaSeconds);

        const dirtyUnitIdSet: Set<number> = new Set();
        for (let i = this._timedEffectList.length - 1; i >= 0; i--) {
            const timedEffect = this._timedEffectList[i];
            const unitRuntime = app.combatData.unitRegistrySystem.getUnit(timedEffect.unitId);
            if (!unitRuntime) {
                this._timedEffectList.splice(i, 1);
                continue;
            }

            timedEffect.remainingDuration -= battleDeltaSeconds;
            if (timedEffect.remainingDuration > 0) {
                continue;
            }

            dirtyUnitIdSet.add(timedEffect.unitId);
            this._timedEffectList.splice(i, 1);
        }

        for (let i = this._controlEffectList.length - 1; i >= 0; i--) {
            /** 当前控制效果实例 */
            const controlEffect = this._controlEffectList[i];
            /** 当前目标单位运行时 */
            const unitRuntime = app.combatData.unitRegistrySystem.getUnit(controlEffect.unitId);
            if (!unitRuntime) {
                this.removeControlEffectAt(i);
                continue;
            }

            controlEffect.remainingDuration -= battleDeltaSeconds;
            if (controlEffect.remainingDuration > 0) {
                continue;
            }

            if (controlEffect.effectKey === 'slow') {
                dirtyUnitIdSet.add(controlEffect.unitId);
            }
            this.removeControlEffectAt(i);
        }

        this.updateKnockbackEffects(dt);
        this.refreshTimedEffectModifiers(dirtyUnitIdSet);
    }

    /** 命中刷新同技能点燃，不额外堆叠同来源实例 */
    public applyDamageOverTime(effect: EffectRuntime, interval: number, duration: number, context: EffectApplyContext, targetNode: Node) {
        if (interval <= 0 || duration <= 0) throw new Error('[BattleEffectSystem] 持续伤害间隔和时长必须大于零');
        /** 命中后目标可能已经死亡并注销 */
        const target = this.ensureTargetNode(targetNode);
        if (target === null) return;
        /** 同目标同技能已有的点燃 */
        const existing = this._damageOverTimeList.find(item => item.unitId === target.unitId
            && item.context.sourceId === context.sourceId && item.context.sourceType === context.sourceType);
        if (existing !== undefined) {
            existing.effectList[0] = effect;
            existing.context = context;
            existing.remainingDuration = duration;
            existing.tickInterval = interval;
            existing.tickRemaining = Math.min(existing.tickRemaining, interval);
            return;
        }
        this._damageOverTimeList.push({ unitId: target.unitId, effectList: [effect], context, remainingDuration: duration,
            tickRemaining: interval, tickInterval: interval });
    }

    /** 只推进仍存活目标的点燃，伤害沿用施放快照与正常防御结算 */
    private updateDamageOverTime(dt: number) {
        for (let index = this._damageOverTimeList.length - 1; index >= 0; index--) {
            /** 当前持续伤害及目标 */
            const item = this._damageOverTimeList[index];
            const target = app.combatData.unitRegistrySystem.getUnit(item.unitId);
            if (target === null || target === undefined) {
                this._damageOverTimeList.splice(index, 1);
                continue;
            }
            item.tickRemaining -= Math.min(dt, item.remainingDuration);
            item.remainingDuration -= dt;
            // 步枪点燃的末跳与到期同刻，允许帧时间累减的浮点尾差。
            while (item.tickRemaining <= (item.context.sourceType === 'cityRifleBurn' ? 1e-9 : 0)) {
                item.tickRemaining += item.tickInterval;
                this.applyEffectList(item.effectList, item.context, target.node, target);
            }
            if (item.remainingDuration <= 0) this._damageOverTimeList.splice(index, 1);
        }
    }

    /** 游戏暂停时停止推进持续效果倒计时 */
    private onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复时继续推进持续效果倒计时 */
    private onGameStart() {
        this._isPaused = false;
    }

    /** 执行效果列表 */
    public applyEffectList(
        effectList: EffectRuntime[],
        context: EffectApplyContext,
        targetNode: Node,
        /** 范围扫描或持续伤害保存的原目标，防止节点复用后误结算 */
        expectedTargetRuntime?: BattleUnitRuntime,
    ) {
        const targetRuntime = this.ensureTargetNode(targetNode);
        if (targetRuntime === null || (expectedTargetRuntime !== undefined && targetRuntime !== expectedTargetRuntime)) {
            return;
        }
        /** 普通单位记录属性来源；非属性目标沿用原效果入口。 */
        const attributeStats = targetRuntime.stats instanceof BattleAttributeStats ? targetRuntime.stats : null;
        for (let i = 0; i < effectList.length; i++) {
            /** 前项效果可能击杀并回收目标，剩余效果不能作用于复用后的节点 */
            if (i > 0 && (app.combatData.unitRegistrySystem.getUnitByNode(targetNode) !== targetRuntime
                || (attributeStats !== null && attributeStats.isDead))) break;
            /** 当前效果实例 */
            const effectRuntime = effectList[i];
            // 保留效果顺序；词条升级由英雄的外层事务统一发布。
            if (attributeStats !== null) attributeStats.beginAttributeSource(context.sourceType, context.sourceId);
            try {
                this.applySingleEffect(effectRuntime, context, targetRuntime.node);
            } finally {
                if (attributeStats !== null) attributeStats.endAttributeSource();
            }
        }
    }

    /** 按唯一来源键移除目标的持续效果 */
    public removeTimedEffectsBySource(targetNode: Node, sourceKey: string) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[BattleEffectSystem] 移除持续效果目标未注册: targetNode=${targetNode.name}`);
        }
        let hasRemoved = false;
        for (let i = this._timedEffectList.length - 1; i >= 0; i--) {
            const timedEffect = this._timedEffectList[i];
            if (timedEffect.unitId !== targetRuntime.unitId || timedEffect.sourceKey !== sourceKey) {
                continue;
            }
            this._timedEffectList.splice(i, 1);
            hasRemoved = true;
        }
        if (hasRemoved) {
            const dirtyUnitIdSet: Set<number> = new Set();
            dirtyUnitIdSet.add(targetRuntime.unitId);
            this.refreshTimedEffectModifiers(dirtyUnitIdSet);
        }
    }

    /** 对目标施加可刷新控制效果 */
    public applyControlEffect(
        effectKey: 'slow' | 'stun' | 'freeze',
        value: number,
        duration: number,
        context: EffectApplyContext,
        targetNode: Node,
    ) {
        const targetRuntime = this.ensureTargetNode(targetNode);
        if (targetRuntime === null) {
            return;
        }
        if (duration <= 0) {
            throw new Error(`[BattleEffectSystem] 控制效果持续时间必须大于0: effectKey=${effectKey}, duration=${duration}`);
        }
        if (effectKey === 'slow') {
            if (value < 0 || value > 100) {
                throw new Error(`[BattleEffectSystem] 减速百分比必须在0到100之间: value=${value}`);
            }
        }
        if (this.isUnitIdSuperArmored(targetRuntime.unitId)) {
            return;
        }

        /** 对应抗性只缩短持续时间，完全免疫时不创建控制或特效 */
        const resistance = targetRuntime.controller instanceof UnitController
            ? targetRuntime.controller.getDebuffResistance(effectKey) : 0;
        if (resistance >= 100) return;
        duration *= 1 - resistance / 100;

        /** 同来源控制效果实例下标 */
        const controlEffectIndex = this.findControlEffectIndex(
            targetRuntime.unitId,
            context.sourceType,
            context.sourceId,
            effectKey,
        );
        if (controlEffectIndex >= 0) {
            /** 已存在的控制效果实例 */
            const controlEffect = this._controlEffectList[controlEffectIndex];
            controlEffect.value = value;
            controlEffect.remainingDuration = duration;
        } else {
            this._controlEffectList.push({
                unitId: targetRuntime.unitId,
                sourceType: context.sourceType,
                sourceId: context.sourceId,
                effectKey: effectKey,
                value: value,
                remainingDuration: duration,
            });
            if (effectKey === 'stun') {
                this.addStunSourceCount(targetRuntime.unitId);
            }
            if (effectKey === 'freeze') {
                this.addFreezeSourceCount(targetRuntime.unitId);
            }
        }

        if (effectKey === 'slow') {
            /** 需要刷新减速属性的目标集合 */
            const dirtyUnitIdSet: Set<number> = new Set();
            dirtyUnitIdSet.add(targetRuntime.unitId);
            this.refreshTimedEffectModifiers(dirtyUnitIdSet);
        } else if (targetRuntime.controller instanceof UnitController) {
            /** 硬控施加时立即停止怪物行为，不等待下一次 AI 调度 */
            targetRuntime.controller.interruptEnemySkills();
            targetRuntime.controller.forceStunIdleState();
        }
        app.combatData.battleStatusVfxSystem.applyControlStatusVfx(
            effectKey,
            targetRuntime.unitId,
            targetRuntime.node,
            context,
        );
    }

    /** 对目标施加直到来源主动移除的持续控制效果 */
    public applyPersistentControlEffect(
        effectKey: 'slow',
        value: number,
        context: EffectApplyContext,
        targetNode: Node,
    ) {
        this.applyControlEffect(
            effectKey,
            value,
            Number.POSITIVE_INFINITY,
            context,
            targetNode,
        );
    }

    /** 对目标施加可刷新的击退效果 */
    public applyKnockbackEffect(direction: Vec3, distance: number, duration: number, targetNode: Node) {
        const targetRuntime = this.ensureTargetNode(targetNode);
        if (targetRuntime === null) {
            return;
        }
        if (distance <= 0) {
            throw new Error(`[BattleEffectSystem] 击退距离必须大于0: distance=${distance}`);
        }
        if (duration <= 0) {
            throw new Error(`[BattleEffectSystem] 击退时长必须大于0: duration=${duration}`);
        }

        /** 归一化后的击退方向 */
        const directionLength = direction.length();
        if (directionLength <= 0.0001) {
            throw new Error(`[BattleEffectSystem] 击退方向长度必须大于0: target=${targetNode.name}`);
        }
        if (this.isUnitIdSuperArmored(targetRuntime.unitId)) {
            return;
        }
        const knockbackEffectIndex = this.findKnockbackEffectIndex(targetRuntime.unitId);
        if (knockbackEffectIndex >= 0) {
            /** 已存在的击退效果实例 */
            const knockbackEffect = this._knockbackEffectList[knockbackEffectIndex];
            knockbackEffect.direction.set(direction);
            knockbackEffect.direction.multiplyScalar(1 / directionLength);
            knockbackEffect.remainingDistance = distance;
            knockbackEffect.speed = distance / duration;
            return;
        }

        /** 新建的击退效果实例 */
        const knockbackDirection = new Vec3();
        knockbackDirection.set(direction);
        knockbackDirection.multiplyScalar(1 / directionLength);
        this._knockbackEffectList.push({
            unitId: targetRuntime.unitId,
            direction: knockbackDirection,
            remainingDistance: distance,
            speed: distance / duration,
        });
        this._knockbackUnitIdSet.add(targetRuntime.unitId);
    }

    /** 清理指定来源施加的全部控制效果 */
    public clearControlEffectsBySource(sourceType: string, sourceId: number) {
        /** 需要刷新减速属性的目标集合 */
        const dirtyUnitIdSet: Set<number> = new Set();
        for (let i = this._controlEffectList.length - 1; i >= 0; i--) {
            /** 当前控制效果实例 */
            const controlEffect = this._controlEffectList[i];
            if (controlEffect.sourceType !== sourceType || controlEffect.sourceId !== sourceId) {
                continue;
            }
            if (controlEffect.effectKey === 'slow') {
                dirtyUnitIdSet.add(controlEffect.unitId);
            }
            this.removeControlEffectAt(i);
        }
        this.refreshTimedEffectModifiers(dirtyUnitIdSet);
    }

    /** 清理指定来源中不在保留集合内的同类控制效果 */
    public clearControlEffectsBySourceAndKeyExceptUnitIdSet(
        sourceType: string,
        sourceId: number,
        effectKey: 'slow' | 'stun' | 'freeze',
        retainedUnitIdSet: Set<number>,
    ) {
        /** 需要刷新减速属性的目标集合 */
        const dirtyUnitIdSet: Set<number> = new Set();
        for (let i = this._controlEffectList.length - 1; i >= 0; i--) {
            /** 当前控制效果实例 */
            const controlEffect = this._controlEffectList[i];
            if (controlEffect.sourceType !== sourceType || controlEffect.sourceId !== sourceId) {
                continue;
            }
            if (controlEffect.effectKey !== effectKey || retainedUnitIdSet.has(controlEffect.unitId)) {
                continue;
            }
            if (controlEffect.effectKey === 'slow') {
                dirtyUnitIdSet.add(controlEffect.unitId);
            }
            this.removeControlEffectAt(i);
        }
        this.refreshTimedEffectModifiers(dirtyUnitIdSet);
    }

    /** 单位死亡前清理全部战斗效果运行时状态 */
    public clearEffectsByUnitNode(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            throw new Error(`[BattleEffectSystem] 清理单位效果失败，目标未注册: targetNode=${targetNode.name}`);
        }
        const unitId = targetRuntime.unitId;
        this.clearTimedEffectsByUnitId(unitId);
        app.combatData.battleStatusVfxSystem.clearStatusVfxImmediatelyByUnitId(unitId);
        this.clearControlEffectsByUnitId(unitId);
        this.clearKnockbackEffectsByUnitId(unitId);
        this._superArmorSourceSetMap.delete(unitId);
    }

    /** 设置指定来源提供的霸体状态 */
    public setUnitSuperArmor(isEnabled: boolean, context: EffectApplyContext, targetNode: Node) {
        const targetRuntime = this.ensureTargetNode(targetNode);
        if (targetRuntime === null) {
            return;
        }
        const sourceKey = this.buildSuperArmorSourceKey(context);
        let sourceSet = this._superArmorSourceSetMap.get(targetRuntime.unitId);
        if (isEnabled) {
            if (sourceSet === undefined) {
                sourceSet = new Set();
                this._superArmorSourceSetMap.set(targetRuntime.unitId, sourceSet);
            }
            sourceSet.add(sourceKey);
            this.clearControlEffectsByUnitId(targetRuntime.unitId);
            this.clearKnockbackEffectsByUnitId(targetRuntime.unitId);
            return;
        }
        if (sourceSet === undefined) {
            return;
        }
        sourceSet.delete(sourceKey);
        if (sourceSet.size === 0) {
            this._superArmorSourceSetMap.delete(targetRuntime.unitId);
        }
    }

    /** 判断目标是否处于霸体状态 */
    public isUnitSuperArmored(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return false;
        }
        return this.isUnitIdSuperArmored(targetRuntime.unitId);
    }

    /** 判断目标是否处于眩晕状态 */
    public isUnitStunned(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return false;
        }
        if (this.isUnitIdSuperArmored(targetRuntime.unitId)) {
            return false;
        }
        /** 当前目标眩晕来源数量 */
        const stunSourceCount = this._stunSourceCountMap.get(targetRuntime.unitId);
        return stunSourceCount !== undefined && stunSourceCount > 0;
    }

    /** 判断目标是否处于眩晕或冻结硬控状态 */
    public isUnitHardControlled(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return false;
        }
        if (this.isUnitIdSuperArmored(targetRuntime.unitId)) {
            return false;
        }
        const stunSourceCount = this._stunSourceCountMap.get(targetRuntime.unitId);
        if (stunSourceCount !== undefined && stunSourceCount > 0) {
            return true;
        }
        const freezeSourceCount = this._freezeSourceCountMap.get(targetRuntime.unitId);
        return freezeSourceCount !== undefined && freezeSourceCount > 0;
    }

    /** 清理单位当前所有眩晕与冻结效果 */
    public clearHardControlEffects(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return;
        }
        for (let i = this._controlEffectList.length - 1; i >= 0; i--) {
            const controlEffect = this._controlEffectList[i];
            if (controlEffect.unitId !== targetRuntime.unitId) {
                continue;
            }
            if (controlEffect.effectKey !== 'stun' && controlEffect.effectKey !== 'freeze') {
                continue;
            }
            this.removeControlEffectAt(i);
        }
    }

    /** 判断目标是否处于击退状态 */
    public isUnitKnockedBack(targetNode: Node) {
        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (targetRuntime === null) {
            return false;
        }
        return !this.isUnitIdSuperArmored(targetRuntime.unitId)
            && this._knockbackUnitIdSet.has(targetRuntime.unitId);
    }

    /** 执行单条效果 */
    private applySingleEffect(
        effectRuntime: EffectRuntime,
        context: EffectApplyContext,
        targetNode: Node,
    ) {
        if (effectRuntime.effectKey === 'slow') {
            this.applyControlEffect('slow', effectRuntime.value, effectRuntime.duration, context, targetNode);
            return;
        }
        if (effectRuntime.duration > 0) {
            this.applyTimedEffect(effectRuntime, context, targetNode);
            return;
        }

        switch (effectRuntime.effectKey) {
            case 'addGold':
                this.battleEffect.applyAddGold(effectRuntime, targetNode, context);
                return;
            case 'addExp':
                this.battleEffect.applyAddExp(effectRuntime, targetNode, context);
                return;
            case 'addPhysical':
                this.battleEffect.applyAddPhysical(effectRuntime);
                return;
            case 'addHeal':
                this.battleEffect.applyAreaHeal(effectRuntime, targetNode, context);
                return;
            case 'addHealPect':
                this.battleEffect.applyHealPercent(effectRuntime, targetNode, context);
                return;
            case 'damage':
                this.battleEffect.applyDamage(effectRuntime, targetNode, context);
                return;
            case 'addAttack':
                this.battleEffect.applyAttack(effectRuntime, targetNode);
                return;
            case 'addCritRate':
                this.battleEffect.applyCritRate(effectRuntime, targetNode);
                return;
            case 'addCritDamage':
                this.battleEffect.applyCritDamage(effectRuntime, targetNode);
                return;
            case 'addMaxHp':
                this.battleEffect.applyMaxHp(effectRuntime, targetNode);
                return;
            case 'addArmor':
                this.battleEffect.applyArmor(effectRuntime, targetNode);
                return;
            case 'addDamageReduction':
                this.battleEffect.applyDamageReduction(effectRuntime, targetNode);
                return;
            case 'addMoveSpeed':
                this.battleEffect.applyMoveSpeed(effectRuntime, targetNode);
                return;
            case 'addAttackSpeed':
                this.battleEffect.applyAttackSpeed(effectRuntime, targetNode);
                return;
            case 'addAttackRange':
                this.battleEffect.applyAttackRange(effectRuntime, targetNode);
                return;
            case 'addSkillRange':
                this.battleEffect.applySkillRange(effectRuntime, targetNode);
                return;
            case 'addDuration':
                this.battleEffect.applyDuration(effectRuntime, targetNode);
                return;
            case 'addCooldownReduce':
                this.battleEffect.applyCooldownReduce(effectRuntime, targetNode);
                return;
            case 'addProjectileCount':
                this.battleEffect.applyProjectileCount(effectRuntime, targetNode);
                return;
            case 'addProjectileSpeed':
                this.battleEffect.applyProjectileSpeed(effectRuntime, targetNode);
                return;
            case 'addExpGain':
                this.battleEffect.applyExpGain(effectRuntime, targetNode);
                return;
            case 'addPickupRange':
                this.battleEffect.applyPickupRange(effectRuntime, targetNode);
                return;
            case 'addAttackPct':
                this.battleEffect.applyAttackPercent(effectRuntime, targetNode);
                return;
            case 'addCritRatePct':
                this.battleEffect.applyCritRatePercent(effectRuntime, targetNode);
                return;
            case 'addCritDamagePct':
                this.battleEffect.applyCritDamagePercent(effectRuntime, targetNode);
                return;
            case 'addMaxHpPct':
                this.battleEffect.applyMaxHpPercent(effectRuntime, targetNode);
                return;
            case 'addArmorPct':
                this.battleEffect.applyArmorPercent(effectRuntime, targetNode);
                return;
            case 'addMoveSpeedPct':
                this.battleEffect.applyMoveSpeedPercent(effectRuntime, targetNode);
                return;
            case 'addAttackSpeedPct':
                this.battleEffect.applyAttackSpeedPercent(effectRuntime, targetNode);
                return;
            case 'addAttackRangePct':
                this.battleEffect.applyAttackRangePercent(effectRuntime, targetNode);
                return;
            case 'addSkillRangePct':
                this.battleEffect.applySkillRangePercent(effectRuntime, targetNode);
                return;
            case 'addDurationPct':
                this.battleEffect.applyDurationPercent(effectRuntime, targetNode);
                return;
            case 'addCooldownReducePct':
                this.battleEffect.applyCooldownReducePercent(effectRuntime, targetNode);
                return;
            case 'addSkillCooldownPct':
                this.battleEffect.applySkillCooldownPercent(effectRuntime, targetNode);
                return;
            case 'addSkillDamagePct':
                this.battleEffect.applySkillDamagePercent(effectRuntime, targetNode);
                return;
            case 'addProjectileCountPct':
                this.battleEffect.applyProjectileCountPercent(effectRuntime, targetNode);
                return;
            case 'addProjectileSpeedPct':
                this.battleEffect.applyProjectileSpeedPercent(effectRuntime, targetNode);
                return;
            case 'addExpGainPct':
                this.battleEffect.applyExpGainPercent(effectRuntime, targetNode);
                return;
            case 'addGoldGainPct':
                this.battleEffect.applyGoldGainPercent(effectRuntime, targetNode);
                return;
            case 'addHealthRegenPct':
                this.battleEffect.applyHealthRegenPercent(effectRuntime, targetNode);
                return;
            case 'addHealthRegen':
                this.battleEffect.applyHealthRegen(effectRuntime, targetNode);
                return;
            case 'addPickupRangePct':
                this.battleEffect.applyPickupRangePercent(effectRuntime, targetNode);
                return;
        }

        throw new Error(`[BattleEffectSystem] 未处理的效果类型: effectKey=${effectRuntime.effectKey}, sourceType=${context.sourceType}, sourceId=${context.sourceId}`);
    }

    /** 执行持续效果 */
    private applyTimedEffect(
        effectRuntime: EffectRuntime,
        context: EffectApplyContext,
        targetNode: Node,
    ) {
        if (!this.isTimedStatEffect(effectRuntime.effectKey)) {
            throw new Error(`[BattleEffectSystem] 持续效果暂不支持该类型: effectKey=${effectRuntime.effectKey}, sourceType=${context.sourceType}, sourceId=${context.sourceId}`);
        }

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (!targetRuntime) {
            throw new Error(`[BattleEffectSystem] 持续效果目标未注册: effectKey=${effectRuntime.effectKey}, targetNode=${targetNode.name}`);
        }
        const attributeStats = this.getAttributeStats(targetRuntime.stats, `effectKey=${effectRuntime.effectKey}, targetNode=${targetNode.name}`);
        const finalDuration = effectRuntime.durationIsFinal === true
            ? effectRuntime.duration : attributeStats.buildTimedEffectDuration(effectRuntime.duration);
        if (finalDuration <= 0) {
            return;
        }

        /** 同一目标、来源和效果仅保留一份，重复领取重置持续时间 */
        const existingEffect = context.timedEffectSourceKey === undefined ? undefined
            : this._timedEffectList.find(effect => effect.unitId === targetRuntime.unitId
                && effect.sourceKey === context.timedEffectSourceKey && effect.effectKey === effectRuntime.effectKey);
        if (existingEffect !== undefined) {
            existingEffect.value = effectRuntime.value;
            existingEffect.remainingDuration = finalDuration;
        } else {
            this._timedEffectList.push({
                unitId: targetRuntime.unitId,
                effectKey: effectRuntime.effectKey,
                value: effectRuntime.value,
                remainingDuration: finalDuration,
                sourceKey: context.timedEffectSourceKey === undefined ? null : context.timedEffectSourceKey,
            });
        }

        const dirtyUnitIdSet: Set<number> = new Set();
        dirtyUnitIdSet.add(targetRuntime.unitId);
        this.refreshTimedEffectModifiers(dirtyUnitIdSet);
    }

    /** 检查生效目标节点 */
    private ensureTargetNode(targetNode: Node) {
        if (!targetNode) {
            throw new Error('[BattleEffectSystem] targetNode 为空');
        }
        if (!targetNode.isValid) {
            return null;
        }

        const targetRuntime = app.combatData.unitRegistrySystem.getUnitByNode(targetNode);
        if (!targetRuntime) {
            return null;
        }
        if (!(targetRuntime.stats instanceof BattleAttributeStats)) {
            return targetRuntime;
        }
        if (targetRuntime.stats.isDead) {
            return null;
        }
        return targetRuntime;
    }

    /** 是否为支持持续的属性效果 */
    private isTimedStatEffect(effectKey: string) {
        switch (effectKey) {
            case 'addDamageReduction':
            case 'addAttack':
            case 'addCritRate':
            case 'addCritDamage':
            case 'addMaxHp':
            case 'addArmor':
            case 'addMoveSpeed':
            case 'addAttackSpeed':
            case 'addAttackRange':
            case 'addSkillRange':
            case 'addDuration':
            case 'addCooldownReduce':
            case 'addProjectileCount':
            case 'addProjectileSpeed':
            case 'addExpGain':
            case 'addPickupRange':
            case 'addAttackPct':
            case 'addCritRatePct':
            case 'addCritDamagePct':
            case 'addMaxHpPct':
            case 'addArmorPct':
            case 'addMoveSpeedPct':
            case 'addAttackSpeedPct':
            case 'addAttackRangePct':
            case 'addSkillRangePct':
            case 'addDurationPct':
            case 'addCooldownReducePct':
            case 'addSkillCooldownPct':
            case 'addSkillDamagePct':
            case 'addProjectileCountPct':
            case 'addProjectileSpeedPct':
            case 'addExpGainPct':
            case 'addGoldGainPct':
            case 'addPickupRangePct':
                return true;
        }
        return false;
    }

    /** 刷新指定单位的持续效果汇总值 */
    private refreshTimedEffectModifiers(dirtyUnitIdSet: Set<number>) {
        const dirtyUnitIdList = Array.from(dirtyUnitIdSet.values());
        for (let i = 0; i < dirtyUnitIdList.length; i++) {
            const unitId = dirtyUnitIdList[i];
            const unitRuntime = app.combatData.unitRegistrySystem.getUnit(unitId);
            if (!unitRuntime) {
                continue;
            }

            const attributeStats = this.getAttributeStats(unitRuntime.stats, `unitId=${unitId}`);
            const modifiers = createEmptyTimedAttributeModifiers();
            for (let effectIndex = 0; effectIndex < this._timedEffectList.length; effectIndex++) {
                const timedEffect = this._timedEffectList[effectIndex];
                if (timedEffect.unitId !== unitId) {
                    continue;
                }
                this.accumulateTimedEffectModifier(modifiers, timedEffect);
            }
            for (let effectIndex = 0; effectIndex < this._controlEffectList.length; effectIndex++) {
                const controlEffect = this._controlEffectList[effectIndex];
                if (controlEffect.unitId !== unitId || controlEffect.effectKey !== 'slow') {
                    continue;
                }
                modifiers.speedAddPercent -= controlEffect.value;
            }

            attributeStats.setTimedEffectModifiers(modifiers);
        }
    }

    /** 推进全部击退效果 */
    private updateKnockbackEffects(dt: number) {
        for (let i = this._knockbackEffectList.length - 1; i >= 0; i--) {
            /** 当前击退效果实例 */
            const knockbackEffect = this._knockbackEffectList[i];
            /** 当前目标单位运行时 */
            const unitRuntime = app.combatData.unitRegistrySystem.getUnit(knockbackEffect.unitId);
            if (!unitRuntime) {
                this.removeKnockbackEffectAt(i);
                continue;
            }
            if (this.isUnitIdSuperArmored(knockbackEffect.unitId)) {
                this.removeKnockbackEffectAt(i);
                continue;
            }

            const frameDistance = Math.min(knockbackEffect.speed * dt, knockbackEffect.remainingDistance);
            if (!unitRuntime.move.moveByKnockback(knockbackEffect.direction, frameDistance)) {
                this.removeKnockbackEffectAt(i);
                continue;
            }
            knockbackEffect.remainingDistance -= frameDistance;
            if (knockbackEffect.remainingDistance <= 0) {
                this.removeKnockbackEffectAt(i);
            }
        }
    }

    /** 删除指定下标的击退效果实例 */
    private removeKnockbackEffectAt(knockbackEffectIndex: number) {
        /** 待删除的击退效果实例 */
        const knockbackEffect = this._knockbackEffectList[knockbackEffectIndex];
        this._knockbackEffectList.splice(knockbackEffectIndex, 1);
        this._knockbackUnitIdSet.delete(knockbackEffect.unitId);
    }

    /** 查询目标当前击退效果实例 */
    private findKnockbackEffectIndex(unitId: number) {
        for (let i = 0; i < this._knockbackEffectList.length; i++) {
            /** 当前击退效果实例 */
            const knockbackEffect = this._knockbackEffectList[i];
            if (knockbackEffect.unitId === unitId) {
                return i;
            }
        }
        return -1;
    }

    /** 清理指定单位的全部控制效果 */
    private clearControlEffectsByUnitId(unitId: number) {
        /** 需要刷新减速属性的目标集合 */
        const dirtyUnitIdSet: Set<number> = new Set();
        for (let i = this._controlEffectList.length - 1; i >= 0; i--) {
            /** 当前控制效果实例 */
            const controlEffect = this._controlEffectList[i];
            if (controlEffect.unitId !== unitId) {
                continue;
            }
            if (controlEffect.effectKey === 'slow') {
                dirtyUnitIdSet.add(unitId);
            }
            this.removeControlEffectAt(i);
        }
        this.refreshTimedEffectModifiers(dirtyUnitIdSet);
    }

    /** 清理指定单位的全部持续效果 */
    private clearTimedEffectsByUnitId(unitId: number) {
        for (let i = this._timedEffectList.length - 1; i >= 0; i--) {
            if (this._timedEffectList[i].unitId === unitId) {
                this._timedEffectList.splice(i, 1);
            }
        }
    }

    /** 清理指定单位的全部击退效果 */
    private clearKnockbackEffectsByUnitId(unitId: number) {
        for (let i = this._knockbackEffectList.length - 1; i >= 0; i--) {
            if (this._knockbackEffectList[i].unitId === unitId) {
                this.removeKnockbackEffectAt(i);
            }
        }
    }

    /** 判断单位编号是否处于霸体状态 */
    private isUnitIdSuperArmored(unitId: number) {
        const sourceSet = this._superArmorSourceSetMap.get(unitId);
        return sourceSet !== undefined && sourceSet.size > 0;
    }

    /** 构建霸体来源键 */
    private buildSuperArmorSourceKey(context: EffectApplyContext) {
        return `${context.sourceType}:${context.sourceId}`;
    }

    /** 查询相同来源的控制效果实例 */
    private findControlEffectIndex(
        unitId: number,
        sourceType: string,
        sourceId: number,
        effectKey: 'slow' | 'stun' | 'freeze',
    ) {
        for (let i = 0; i < this._controlEffectList.length; i++) {
            /** 当前控制效果实例 */
            const controlEffect = this._controlEffectList[i];
            if (controlEffect.unitId !== unitId) {
                continue;
            }
            if (controlEffect.sourceType !== sourceType || controlEffect.sourceId !== sourceId) {
                continue;
            }
            if (controlEffect.effectKey === effectKey) {
                return i;
            }
        }
        return -1;
    }

    /** 删除指定下标的控制效果实例 */
    private removeControlEffectAt(controlEffectIndex: number) {
        /** 待删除的控制效果实例 */
        const controlEffect = this._controlEffectList[controlEffectIndex];
        this._controlEffectList.splice(controlEffectIndex, 1);
        app.combatData.battleStatusVfxSystem.removeControlStatusVfx(
            controlEffect.effectKey,
            controlEffect.unitId,
            controlEffect,
        );
        if (controlEffect.effectKey === 'stun') {
            this.removeStunSourceCount(controlEffect.unitId);
        }
        if (controlEffect.effectKey === 'freeze') {
            this.removeFreezeSourceCount(controlEffect.unitId);
        }
    }

    /** 增加单位眩晕来源数量 */
    private addStunSourceCount(unitId: number) {
        /** 当前眩晕来源数量 */
        const currentCount = this._stunSourceCountMap.get(unitId);
        if (currentCount === undefined) {
            this._stunSourceCountMap.set(unitId, 1);
            return;
        }
        this._stunSourceCountMap.set(unitId, currentCount + 1);
    }

    /** 减少单位眩晕来源数量 */
    private removeStunSourceCount(unitId: number) {
        /** 当前眩晕来源数量 */
        const currentCount = this._stunSourceCountMap.get(unitId);
        if (currentCount === undefined || currentCount <= 1) {
            this._stunSourceCountMap.delete(unitId);
            return;
        }
        this._stunSourceCountMap.set(unitId, currentCount - 1);
    }

    /** 增加单位冻结来源数量 */
    private addFreezeSourceCount(unitId: number) {
        const currentCount = this._freezeSourceCountMap.get(unitId);
        if (currentCount === undefined) {
            this._freezeSourceCountMap.set(unitId, 1);
            return;
        }
        this._freezeSourceCountMap.set(unitId, currentCount + 1);
    }

    /** 减少单位冻结来源数量 */
    private removeFreezeSourceCount(unitId: number) {
        const currentCount = this._freezeSourceCountMap.get(unitId);
        if (currentCount === undefined || currentCount <= 1) {
            this._freezeSourceCountMap.delete(unitId);
            return;
        }
        this._freezeSourceCountMap.set(unitId, currentCount - 1);
    }

    /** 汇总单条持续效果 */
    private accumulateTimedEffectModifier(modifiers: TimedAttributeModifiers, timedEffect: TimedEffectInstance) {
        switch (timedEffect.effectKey) {
            case 'addDamageReduction':
                modifiers.damageReductionAddValue += timedEffect.value;
                return;
            case 'addAttack':
                modifiers.attackAddValue += timedEffect.value;
                return;
            case 'addCritRate':
                modifiers.critRateAddValue += timedEffect.value;
                return;
            case 'addCritDamage':
                modifiers.critDamageAddValue += timedEffect.value;
                return;
            case 'addMaxHp':
                modifiers.maxHealthAddValue += timedEffect.value;
                return;
            case 'addArmor':
                modifiers.armorAddValue += timedEffect.value;
                return;
            case 'addMoveSpeed':
                modifiers.speedAddValue += timedEffect.value;
                return;
            case 'addAttackSpeed':
                modifiers.attackIntervalAddValue -= timedEffect.value;
                return;
            case 'addAttackRange':
                modifiers.attackRangeAddValue += timedEffect.value;
                return;
            case 'addSkillRange':
                modifiers.skillRangeAddValue += timedEffect.value;
                return;
            case 'addDuration':
                modifiers.durationAddValue += timedEffect.value;
                return;
            case 'addCooldownReduce':
                modifiers.coolDownReduceAddValue += timedEffect.value;
                return;
            case 'addProjectileCount':
                modifiers.bulletNumAddValue += timedEffect.value;
                return;
            case 'addProjectileSpeed':
                modifiers.projectileSpeedAddValue += timedEffect.value;
                return;
            case 'addExpGain':
                modifiers.experienceAddValue += timedEffect.value;
                return;
            case 'addPickupRange':
                modifiers.pickupRadiusAddValue += timedEffect.value;
                return;
            case 'addAttackPct':
                modifiers.attackAddPercent += timedEffect.value;
                return;
            case 'addCritRatePct':
                modifiers.critRateAddPercent += timedEffect.value;
                return;
            case 'addCritDamagePct':
                modifiers.critDamageAddPercent += timedEffect.value;
                return;
            case 'addMaxHpPct':
                modifiers.maxHealthAddPercent += timedEffect.value;
                return;
            case 'addArmorPct':
                modifiers.armorAddPercent += timedEffect.value;
                return;
            case 'addMoveSpeedPct':
                modifiers.speedAddPercent += timedEffect.value;
                return;
            case 'addAttackSpeedPct':
                modifiers.attackIntervalAddPercent -= timedEffect.value;
                return;
            case 'addAttackRangePct':
                modifiers.attackRangeAddPercent += timedEffect.value;
                return;
            case 'addSkillRangePct':
                modifiers.skillRangeAddPercent += timedEffect.value;
                return;
            case 'addDurationPct':
                modifiers.durationAddPercent += timedEffect.value;
                return;
            case 'addCooldownReducePct':
                modifiers.coolDownReduceAddPercent += timedEffect.value;
                return;
            case 'addSkillCooldownPct':
                modifiers.skillCooldownAddPercent += timedEffect.value;
                return;
            case 'addSkillDamagePct':
                modifiers.skillDamageAddPercent += timedEffect.value;
                return;
            case 'addProjectileCountPct':
                modifiers.bulletNumAddPercent += timedEffect.value;
                return;
            case 'addProjectileSpeedPct':
                modifiers.projectileSpeedAddPercent += timedEffect.value;
                return;
            case 'addExpGainPct':
                modifiers.experienceAddPercent += timedEffect.value;
                return;
            case 'addGoldGainPct':
                modifiers.goldAddPercent += timedEffect.value;
                return;
            case 'addPickupRangePct':
                modifiers.pickupRadiusAddPercent += timedEffect.value;
                return;
        }
    }

    /** 获取可接收属性 buff 的数值脚本 */
    private getAttributeStats(stats: unknown, errorSuffix: string) {
        if (!(stats instanceof BattleAttributeStats)) {
            throw new Error(`[BattleEffectSystem] 持续效果目标不支持属性系统: ${errorSuffix}`);
        }
        return stats as BattleAttributeStats;
    }

}
