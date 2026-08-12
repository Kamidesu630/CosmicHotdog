import { _decorator, Vec3 } from 'cc';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { BattleSkillCastResult, BattleSkillSourceRuntime } from './baseSkillConfig';
import { PierceProjectile } from './pierceProjectile';

const { ccclass } = _decorator;

/** 狐爷冲击技能配置 */
@ccclass('FoxRush')
export class FoxRush extends PierceProjectile {
    /** 范围持续秒数 */
    private readonly _zoneDurationSeconds: number = 6;

    /** 主动技能冷却速度加成百分比 */
    private readonly _zoneSkillCooldownPercent: number = 20;

    /** 技能伤害加成百分比 */
    private readonly _zoneSkillDamagePercent: number = 20;

    /** 矩形范围起点世界坐标 */
    private _zoneStartWorldPosition: Vec3 = new Vec3();

    /** 矩形范围朝向 */
    private _zoneDirection: Vec3 = new Vec3();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 当前注册的技能来源 */
    private _skillSource: BattleSkillSourceRuntime | null = null;

    /** 当前范围已持续时间 */
    private _zoneElapsedSeconds: number = 0;

    /** 当前范围是否生效 */
    private _isZoneActive: boolean = false;

    /** 玩家是否处于当前范围内 */
    private _isHeroInsideZone: boolean = false;

    constructor() {
        super();
        this.configDesc = '每7秒，朝当前瞄准方向发射1枚贯穿弹，对路径上的敌人造成100点伤害，并生成持续6秒的冲击区域。身处区域时，主动技能冷却速度和技能伤害提升20%。';
        this.configAffectedAttrIdList = [1001];
        this.configAffectedEntryIdList = [107];
    }

    /** 释放贯穿弹并刷新本次冲击区域 */
    public async cast(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        await super.cast(skillSource, castResult);
        this.activateZone(skillSource, castResult);
    }

    /** 技能注册时缓存来源并预注册弹丸对象池 */
    public onSkillSourceRegistered(skillSource: BattleSkillSourceRuntime) {
        this._skillSource = skillSource;
        return super.onSkillSourceRegistered(skillSource);
    }

    /** 技能卸载时移除范围增益 */
    public onSkillSourceUnregistered(skillSource: BattleSkillSourceRuntime) {
        this.deactivateZone(skillSource);
        this._skillSource = null;
    }

    /** 逐帧检查存续区域与玩家位置 */
    public updateSkillWaitTask(deltaTime: number) {
        super.updateSkillWaitTask(deltaTime);
        if (!this._isZoneActive) {
            return;
        }
        this._zoneElapsedSeconds += deltaTime;
        const skillSource = this.getRegisteredSkillSource();
        if (this._zoneElapsedSeconds >= this._zoneDurationSeconds) {
            this.deactivateZone(skillSource);
            return;
        }
        this.refreshZoneBuffState(skillSource);
    }

    /** 激活新的固定矩形范围 */
    private activateZone(skillSource: BattleSkillSourceRuntime, castResult: BattleSkillCastResult) {
        this.deactivateZone(skillSource);
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(skillSource.casterNode, this._zoneStartWorldPosition);
        this._zoneDirection.set(castResult.castDirection);
        this._zoneElapsedSeconds = 0;
        this._isZoneActive = true;
        this.refreshZoneBuffState(skillSource);
    }

    /** 刷新玩家在范围内的增益状态 */
    private refreshZoneBuffState(skillSource: BattleSkillSourceRuntime) {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(skillSource.casterNode, this._heroWorldPosition);
        const isHeroInsideZone = this.isWorldPositionInsideZone(this._heroWorldPosition);
        if (isHeroInsideZone === this._isHeroInsideZone) {
            return;
        }
        this._isHeroInsideZone = isHeroInsideZone;
        if (isHeroInsideZone) {
            this.applyZoneBuff(skillSource);
            return;
        }
        app.combatData.battleEffectSystem.removeTimedEffectsBySource(skillSource.casterNode, this.buildZoneEffectSourceKey(skillSource));
    }

    /** 判断世界坐标是否位于固定矩形范围 */
    private isWorldPositionInsideZone(worldPosition: Vec3) {
        /** 坐标相对范围起点的横向偏移 */
        const offsetX = worldPosition.x - this._zoneStartWorldPosition.x;
        /** 坐标相对范围起点的纵向偏移 */
        const offsetY = worldPosition.y - this._zoneStartWorldPosition.y;
        /** 沿施法方向的投影长度 */
        const forwardDistance = offsetX * this._zoneDirection.x + offsetY * this._zoneDirection.y;
        if (forwardDistance < 0 || forwardDistance > this.configFlyDistance) {
            return false;
        }
        /** 相对施法方向的垂直距离 */
        const lateralDistance = Math.abs(offsetX * -this._zoneDirection.y + offsetY * this._zoneDirection.x);
        return lateralDistance <= this.configHitWidth * 0.5;
    }

    /** 施加区域内生效的临时增益 */
    private applyZoneBuff(skillSource: BattleSkillSourceRuntime) {
        const effectContext: EffectApplyContext = {
            sourceType: 'skill',
            sourceId: skillSource.skillId,
            casterNode: skillSource.casterNode,
            timedEffectSourceKey: this.buildZoneEffectSourceKey(skillSource),
        };
        const effectList: EffectRuntime[] = [
            {
                effectId: 0,
                name: 'foxRushSkillCooldown',
                effectKey: 'addSkillCooldownPct',
                value: this._zoneSkillCooldownPercent,
                duration: this._zoneDurationSeconds - this._zoneElapsedSeconds,
            },
            {
                effectId: 0,
                name: 'foxRushSkillDamage',
                effectKey: 'addSkillDamagePct',
                value: this._zoneSkillDamagePercent,
                duration: this._zoneDurationSeconds - this._zoneElapsedSeconds,
            },
        ];
        app.combatData.battleEffectSystem.applyEffectList(effectList, effectContext, skillSource.casterNode);
    }

    /** 关闭范围并移除仍存在的区域增益 */
    private deactivateZone(skillSource: BattleSkillSourceRuntime) {
        if (!this._isZoneActive && !this._isHeroInsideZone) {
            return;
        }
        app.combatData.battleEffectSystem.removeTimedEffectsBySource(skillSource.casterNode, this.buildZoneEffectSourceKey(skillSource));
        this._zoneElapsedSeconds = 0;
        this._isZoneActive = false;
        this._isHeroInsideZone = false;
    }

    /** 获取当前注册的技能来源 */
    private getRegisteredSkillSource() {
        const skillSource = this._skillSource;
        if (skillSource === null) {
            throw new Error('[FoxRush] 技能来源未注册');
        }
        return skillSource;
    }

    /** 构建当前区域的持续效果来源键 */
    private buildZoneEffectSourceKey(skillSource: BattleSkillSourceRuntime) {
        return `foxRushZone_${skillSource.casterNode.uuid}_${skillSource.skillId}`;
    }
}
