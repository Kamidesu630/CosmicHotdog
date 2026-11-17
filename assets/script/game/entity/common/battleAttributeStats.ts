import type { WeaponFeatureKey } from '../../../model/weaponEquipmentFeatures';
import type { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { CharacterAttributeState } from '../../battle/attribute/characterAttributeState';
import { MAX_DAMAGE_REDUCTION_PERCENT } from '../../battle/damage/damageContracts';
import type { AttributeKey } from '../../battle/attribute/attributeTypes';
import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { ShowNumber } from '../../battle/ui/showNumber';
import type { BattleSkillRuntimeConfig } from '../../battle/systems/battleSkillSystem/skill/baseSkillConfig';
import { hasSkillRuntimeAffectedAttrKey, hasSkillRuntimeAffectedEntryId } from '../../../cfg/skillRuntimeData';
import type { BattleAttributeEntryValueProvider } from './battleAttributeResolver';

const { ccclass } = _decorator;

/** 临时属性效果汇总值 */
export interface TimedAttributeModifiers {
    /** 经验固定加成 */
    experienceAddValue: number;
    /** 经验百分比加成 */
    experienceAddPercent: number;
    /** 金币获取百分比加成 */
    goldAddPercent: number;
    /** 攻击固定加成 */
    attackAddValue: number;
    /** 攻击百分比加成 */
    attackAddPercent: number;
    /** 暴击率固定加成 */
    critRateAddValue: number;
    /** 暴击率百分比加成 */
    critRateAddPercent: number;
    /** 暴击伤害固定加成 */
    critDamageAddValue: number;
    /** 暴击伤害百分比加成 */
    critDamageAddPercent: number;
    /** 最大生命值固定加成 */
    maxHealthAddValue: number;
    /** 最大生命值百分比加成 */
    maxHealthAddPercent: number;
    /** 护甲固定加成 */
    armorAddValue: number;
    /** 护甲百分比加成 */
    armorAddPercent: number;
    /** 独立免伤增加的百分点 */
    damageReductionAddValue: number;
    /** 速度固定加成 */
    speedAddValue: number;
    /** 速度百分比加成 */
    speedAddPercent: number;
    /** 攻击间隔固定修正 */
    attackIntervalAddValue: number;
    /** 攻击间隔百分比修正 */
    attackIntervalAddPercent: number;
    /** 攻击范围固定加成 */
    attackRangeAddValue: number;
    /** 攻击范围百分比加成 */
    attackRangeAddPercent: number;
    /** 技能范围固定加成 */
    skillRangeAddValue: number;
    /** 技能范围百分比加成 */
    skillRangeAddPercent: number;
    /** 持续时间固定加成 */
    durationAddValue: number;
    /** 持续时间百分比加成 */
    durationAddPercent: number;
    /** 冷却缩减固定加成 */
    coolDownReduceAddValue: number;
    /** 冷却缩减百分比加成 */
    coolDownReduceAddPercent: number;
    /** 主动技能冷却倒计时速度百分比加成 */
    skillCooldownAddPercent: number;
    /** 技能伤害百分比加成 */
    skillDamageAddPercent: number;
    /** 弹丸数量固定加成 */
    bulletNumAddValue: number;
    /** 弹丸数量百分比加成 */
    bulletNumAddPercent: number;
    /** 飞弹速度固定加成 */
    projectileSpeedAddValue: number;
    /** 飞弹速度百分比加成 */
    projectileSpeedAddPercent: number;
    /** 拾取范围固定加成 */
    pickupRadiusAddValue: number;
    /** 拾取范围百分比加成 */
    pickupRadiusAddPercent: number;
}

/** 创建空的临时属性效果汇总值 */
export function createEmptyTimedAttributeModifiers(): TimedAttributeModifiers {
    return {
        experienceAddValue: 0,
        experienceAddPercent: 0,
        goldAddPercent: 0,
        attackAddValue: 0,
        attackAddPercent: 0,
        critRateAddValue: 0,
        critRateAddPercent: 0,
        critDamageAddValue: 0,
        critDamageAddPercent: 0,
        maxHealthAddValue: 0,
        maxHealthAddPercent: 0,
        armorAddValue: 0,
        armorAddPercent: 0,
        damageReductionAddValue: 0,
        speedAddValue: 0,
        speedAddPercent: 0,
        attackIntervalAddValue: 0,
        attackIntervalAddPercent: 0,
        attackRangeAddValue: 0,
        attackRangeAddPercent: 0,
        skillRangeAddValue: 0,
        skillRangeAddPercent: 0,
        durationAddValue: 0,
        durationAddPercent: 0,
        coolDownReduceAddValue: 0,
        coolDownReduceAddPercent: 0,
        skillCooldownAddPercent: 0,
        skillDamageAddPercent: 0,
        bulletNumAddValue: 0,
        bulletNumAddPercent: 0,
        projectileSpeedAddValue: 0,
        projectileSpeedAddPercent: 0,
        pickupRadiusAddValue: 0,
        pickupRadiusAddPercent: 0,
    };
}

/**
 * BattleAttributeStats
 *
 * 用途
 * - 抽离敌我通用的战斗属性底层实现；
 * - 统一维护属性固定值、百分比修正与持续 buff 汇总；
 * - 统一提供最终属性读取与加成写入接口。
 */
@ccclass('BattleAttributeStats')
export abstract class BattleAttributeStats extends BaseWindow {
    /** 基础攻击 */
    protected _baseAttack: number = 0;

    /** 基础暴击率 */
    protected _baseCritRate: number = 0;

    /** 基础暴击伤害 */
    protected _baseCritDamage: number = 0;

    /** 基础护甲值 */
    protected _baseArmor: number = 0;

    /** 基础移动速度 */
    protected _baseSpeed: number = 0;

    /** 基础拾取范围 */
    protected _basePickupRadius: number = 0;

    /** 基础最大生命值 */
    protected _baseMaxHealth: number = 1;

    /** 基础攻击间隔 */
    protected _baseAttackInterval: number = 0;

    /** 基础攻击范围 */
    protected _baseAttackRange: number = 0;

    /** 基础技能范围 */
    protected _baseSkillRange: number = 0;

    /** 单位体积 */
    protected _size: number = 1;

    /** 当前生命值 */
    protected _currentHealth: number = 1;

    /** 经验固定加成 */
    protected _experienceAddValue: number = 0;

    /** 经验百分比加成 */
    protected _experienceAddPercent: number = 0;

    /** 金币获取百分比加成 */
    protected _goldAddPercent: number = 0;

    /** 护甲固定加成 */
    protected _armorAddValue: number = 0;

    /** 护甲百分比加成 */
    protected _armorPercent: number = 0;

    /** 护甲与战斗固定属性同步扩大十倍，保持原有减伤比例 */
    protected armorConstant = 1000;

    /** 永久效果累计的独立免伤百分点 */
    private _damageReductionAddValue = 0;

    /** 速度固定加成值 */
    protected _speedAddValue: number = 0;

    /** 速度百分比加成 */
    protected _speedAddPercent: number = 0;

    /** 攻击固定加成值 */
    protected _attackAddValue: number = 0;

    /** 攻击百分比加成 */
    protected _attackAddPercent: number = 0;

    /** 技能伤害百分比加成 */
    protected _skillDamageAddPercent: number = 0;

    /** 技能范围固定加成 */
    protected _skillRangeAddValue: number = 0;

    /** 技能范围百分比加成 */
    protected _skillRangeAddPercent: number = 0;

    /** 冷却缩减固定加成 */
    protected _coolDownReduce: number = 0;

    /** 冷却缩减百分比加成 */
    protected _coolDownReducePercent: number = 0;

    /** 主动技能冷却倒计时速度百分比加成 */
    protected _skillCooldownPercent: number = 0;

    /** 持续时间固定加成 */
    protected _durationAddValue: number = 0;

    /** 持续时间百分比加成 */
    protected _durationAddPercent: number = 0;

    /** 暴击率固定加成值 */
    protected _critRateAddValue: number = 0;

    /** 暴击率百分比加成 */
    protected _critRateAddPercent: number = 0;

    /** 暴击伤害固定加成值 */
    protected _critDamageAddValue: number = 0;

    /** 暴击伤害百分比加成 */
    protected _critDamageAddPercent: number = 0;

    /** 攻击间隔固定修正值，负数代表攻击更快 */
    protected _attackIntervalAddValue: number = 0;

    /** 攻击间隔百分比修正值，负数代表攻击更快 */
    protected _attackIntervalAddPercent: number = 0;

    /** 攻击范围固定加成值 */
    protected _attackRangeAddValue: number = 0;

    /** 攻击范围百分比加成 */
    protected _attackRangeAddPercent: number = 0;

    /** 弹丸数量固定加成值 */
    protected _bulletNumAddValue: number = 0;

    /** 弹丸数量百分比加成 */
    protected _bulletNumAddPercent: number = 0;

    /** 飞弹速度固定加成值 */
    protected _projectileSpeedAddValue: number = 0;

    /** 飞弹速度百分比加成 */
    protected _projectileSpeedAddPercent: number = 0;

    /** 最大生命值固定加成 */
    protected _maxHealthAddValue: number = 0;

    /** 最大生命值百分比加成 */
    protected _maxHealthAddPercent: number = 0;

    /** 拾取范围固定加成 */
    protected _pickupRadiusAddValue: number = 0;

    /** 拾取范围百分比加成 */
    protected _pickupRadiusAddPercent: number = 0;

    /** 临时效果汇总值 */
    protected _timedEffectModifiers: TimedAttributeModifiers = createEmptyTimedAttributeModifiers();

    /** 属性词条取值提供器缓存 */
    protected _attributeEntryValueProvider: BattleAttributeEntryValueProvider = {
        getEntryEffectValue: (entryId: number, effectKey: string) => this.getEntryEffectValue(entryId, effectKey),
        getOutGameEntryEffectValue: (entryId: number, effectKey: string) => this.getOutGameEntryEffectValue(entryId, effectKey),
        getEntryLevelValue: (entryId: number) => this.getEntryLevelValue(entryId),
        getOutGameEntryLevelValue: (entryId: number) => this.getOutGameEntryLevelValue(entryId),
    };

    /** 是否已经死亡 */
    public get isDead(): boolean {
        return this._currentHealth <= 0;
    }

    /** 设置当前生命值 */
    set currentHp(val: number) {
        this._currentHealth = Math.max(0, Math.min(val, this.maxHealth));
        if (this._currentHealth <= 0) {
            this.onCurrentHealthZero();
            return;
        }
        this.onCurrentHealthChanged();
    }

    /** 英雄统一属性状态；怪物维持现有属性实现。 */
    protected _characterAttributes: CharacterAttributeState | null = null;

    /** 当前来源事务深度 */
    private _attributeChangeDepth = 0;

    /** 外层事务开始时的最大生命值 */
    private _attributeChangeOldMaxHealth = 1;

    /** 通用单位使用原公式；英雄覆盖此方法读取统一属性缓存。 */
    protected readCharacterAttribute(key: AttributeKey, legacyValue: number) {
        return legacyValue;
    }

    /** 接收既有加属性入口的增量，旧字段暂供尚未迁移的技能辅助方法读取。 */
    protected recordCharacterAttribute(key: AttributeKey, operation: 'FLAT' | 'ADD_PERCENT', value: number) {
        if (this._characterAttributes !== null) this._characterAttributes.add(key, operation, value);
    }

    /** 开始角色来源事务，怪物不参与双层计算。 */
    public beginAttributeSource(sourceType: string, sourceId: number) {
        if (this._characterAttributes !== null) {
            if (this._attributeChangeDepth === 0) this._attributeChangeOldMaxHealth = this.maxHealth;
            this._attributeChangeDepth++;
            this._characterAttributes.begin(sourceType, sourceId);
        }
    }

    /** 完成外层事务后统一恢复生命比例。 */
    public endAttributeSource() {
        if (this._characterAttributes !== null) {
            this._characterAttributes.end();
            this._attributeChangeDepth--;
            if (this._attributeChangeDepth === 0 && this.maxHealth !== this._attributeChangeOldMaxHealth) {
                this._syncCurrentHealthByMaxHealthRatio(this._attributeChangeOldMaxHealth);
            }
        }
    }

    /** 经验拾取默认按通用单位公式结算，英雄覆盖为双层计算。 */
    public calculateExperienceGain(exp: number) {
        return this._applyIntegerPercentBonus(exp, this.experienceAddValue, this.experienceAddPercent);
    }

    /** 获取当前生命值 */
    public get currentHp(): number {
        return this._currentHealth;
    }

    /** 获取单位体积 */
    public get size(): number {
        return this._size;
    }

    /** 获取经验固定加成 */
    public get experienceAddValue(): number {
        return this._experienceAddValue + this._timedEffectModifiers.experienceAddValue;
    }

    /** 获取经验百分比加成 */
    public get experienceAddPercent(): number {
        return this._experienceAddPercent + this._timedEffectModifiers.experienceAddPercent;
    }

    /** 获取金币百分比加成 */
    public get goldAddPercent(): number {
        return this._goldAddPercent + this._timedEffectModifiers.goldAddPercent;
    }

    /** 计算应用百分比加成后的金币获取量 */
    public calculateGoldGain(gold: number) {
        return this._applyIntegerPercentBonus(gold, 0, this.goldAddPercent);
    }

    /** 获取移动速度 */
    public get speed(): number {
        return this.readCharacterAttribute('moveSpeed', this._applyPercentBonus(
            this._baseSpeed,
            this._speedAddValue + this._timedEffectModifiers.speedAddValue,
            this._speedAddPercent + this._timedEffectModifiers.speedAddPercent,
        ));
    }

    /** 获取基础移动速度 */
    public get baseSpeed(): number {
        return this._baseSpeed;
    }

    /** 获取最大生命值 */
    public get maxHealth(): number {
        return this.readCharacterAttribute('maxHp', this._applyPercentBonus(
            this._baseMaxHealth,
            this._maxHealthAddValue + this._timedEffectModifiers.maxHealthAddValue,
            this._maxHealthAddPercent + this._timedEffectModifiers.maxHealthAddPercent,
        ));
    }

    /** 获取最大血量 */
    public get maxHp(): number {
        return this.maxHealth;
    }

    /** 获取拾取半径 */
    public get pickupRadius(): number {
        return this.readCharacterAttribute('pickupRange', this._applyPercentBonus(
            this._basePickupRadius,
            this._pickupRadiusAddValue + this._timedEffectModifiers.pickupRadiusAddValue,
            this._pickupRadiusAddPercent + this._timedEffectModifiers.pickupRadiusAddPercent,
        ));
    }

    /** 获取当前最终护甲值 */
    public get armor(): number {
        return this.readCharacterAttribute('armor', (this._baseArmor + this._armorAddValue + this._timedEffectModifiers.armorAddValue)
            * (1 + (this._armorPercent + this._timedEffectModifiers.armorAddPercent) / 100));
    }

    /** 获取当前攻击力 */
    public get currentAttack(): number {
        return this.readCharacterAttribute('attack', this._applyPercentBonus(
            this._baseAttack,
            this._attackAddValue + this._timedEffectModifiers.attackAddValue,
            this._attackAddPercent + this._timedEffectModifiers.attackAddPercent,
        ));
    }

    /** 获取攻击力 */
    public get attack(): number {
        return this.currentAttack;
    }

    /** 获取当前暴击率 */
    public get currentCritRate(): number {
        return this.readCharacterAttribute('critRate', this._applyPercentBonus(
            this._baseCritRate,
            this._critRateAddValue + this._timedEffectModifiers.critRateAddValue,
            this._critRateAddPercent + this._timedEffectModifiers.critRateAddPercent,
        ));
    }

    /** 获取当前暴击伤害 */
    public get currentCritDamage(): number {
        return this.readCharacterAttribute('critDamage', this._applyPercentBonus(
            this._baseCritDamage,
            this._critDamageAddValue + this._timedEffectModifiers.critDamageAddValue,
            this._critDamageAddPercent + this._timedEffectModifiers.critDamageAddPercent,
        ));
    }

    /** 获取当前攻击间隔修正值 */
    public get currentAttackInterval(): number {
        return this._attackIntervalAddValue + this._timedEffectModifiers.attackIntervalAddValue;
    }

    /** 获取当前攻击间隔百分比修正值 */
    public get currentAttackIntervalPercent(): number {
        return this._attackIntervalAddPercent + this._timedEffectModifiers.attackIntervalAddPercent;
    }

    /** 获取最终攻击间隔 */
    public get attackInterval(): number {
        const finalAttackInterval = this._baseAttackInterval
            + this.currentAttackInterval
            + this._baseAttackInterval * this.currentAttackIntervalPercent / 100;
        return this.readCharacterAttribute('attackInterval', Math.max(0, finalAttackInterval));
    }

    /** 获取当前攻击范围修正值 */
    public get currentAttackRange(): number {
        return this._applyPercentBonus(
            0,
            this._attackRangeAddValue + this._timedEffectModifiers.attackRangeAddValue,
            this._attackRangeAddPercent + this._timedEffectModifiers.attackRangeAddPercent,
        );
    }

    /** 获取最终攻击范围 */
    public get attackRange(): number {
        return this.readCharacterAttribute('attackRange', this._applyPercentBonus(
            this._baseAttackRange,
            this._attackRangeAddValue + this._timedEffectModifiers.attackRangeAddValue,
            this._attackRangeAddPercent + this._timedEffectModifiers.attackRangeAddPercent,
        ));
    }

    /** 获取当前弹丸数量最终修正值 */
    public get currentBulletNum(): number {
        return this.readCharacterAttribute('projectileCount', this._applyIntegerPercentBonus(
            0,
            this._bulletNumAddValue + this._timedEffectModifiers.bulletNumAddValue,
            this._bulletNumAddPercent + this._timedEffectModifiers.bulletNumAddPercent,
        ));
    }

    /** 获取当前飞弹速度最终修正值 */
    public get projectileSpeed(): number {
        return this.readCharacterAttribute('projectileSpeed', this._applyPercentBonus(
            0,
            this._projectileSpeedAddValue + this._timedEffectModifiers.projectileSpeedAddValue,
            this._projectileSpeedAddPercent + this._timedEffectModifiers.projectileSpeedAddPercent,
        ));
    }

    /** 获取当前技能范围最终修正值 */
    public get skillRange(): number {
        return this.readCharacterAttribute('skillRange', this._applyPercentBonus(
            this._baseSkillRange,
            this._skillRangeAddValue + this._timedEffectModifiers.skillRangeAddValue,
            this._skillRangeAddPercent + this._timedEffectModifiers.skillRangeAddPercent,
        ));
    }

    /** 获取当前冷却缩减最终修正值 */
    public get coolDownReduce(): number {
        return this.readCharacterAttribute('cooldownReduction', this._applyPercentBonus(
            0,
            this._coolDownReduce + this._timedEffectModifiers.coolDownReduceAddValue,
            this._coolDownReducePercent + this._timedEffectModifiers.coolDownReduceAddPercent,
        ));
    }

    /** 获取当前持续时间最终修正值 */
    public get duration(): number {
        return this.readCharacterAttribute('duration', this._applyPercentBonus(
            0,
            this._durationAddValue + this._timedEffectModifiers.durationAddValue,
            this._durationAddPercent + this._timedEffectModifiers.durationAddPercent,
        ));
    }

    /** 获取当前主动技能冷却倒计时速度百分比修正值 */
    public get skillCooldownPercent(): number {
        return this._skillCooldownPercent + this._timedEffectModifiers.skillCooldownAddPercent;
    }

    /** 获取独立免伤百分点，各来源加算后统一限制为零至八成 */
    public get damageReductionPercent() {
        return this.readCharacterAttribute('damageReduction', Math.min(MAX_DAMAGE_REDUCTION_PERCENT,
            Math.max(0, this._damageReductionAddValue + this._timedEffectModifiers.damageReductionAddValue)));
    }

    /** 读取命中时的目标条件增伤，通用单位没有附加条件 */
    public getIncomingDamageBonusPercent(casterNode: Node | undefined) {
        return 0;
    }

    /** 护甲与独立免伤分别相乘，护盾和扣血共用同一次承伤结果 */
    protected calculateTakenDamage(damage: number) {
        return Math.max(0, damage) * this.armorConstant / (this.armor + this.armorConstant)
            * (1 - this.damageReductionPercent / 100);
    }

    /** 普通伤害入口；后两个参数供单位子类区分套装触发伤害及已合并的目标条件增伤 */
    public takeDamage(damage: number, casterNode?: Node, isCritical: boolean = false, sourceId: number = 0,
        isEquipmentSetDamage = false, targetBonusesApplied = false, damageType: 'MELEE' | 'RANGED' = 'RANGED') {
        return this.applyHealthDamage(this.calculateTakenDamage(damage), isCritical);
    }

    /** 以已减免的伤害扣血，禁止再次计算护甲或免伤 */
    protected applyHealthDamage(finalDamage: number, isCritical: boolean) {
        ShowNumber.showDamage(this.node, finalDamage, isCritical);
        this.currentHp = Math.max(this.getMinimumHealthAfterDamage(), this._currentHealth - finalDamage);
        return finalDamage;
    }

    /** 获取受击结算后的最低生命值 */
    protected getMinimumHealthAfterDamage() {
        return 0;
    }

    /** 回复生命值 */
    public heal(amount: number) {
        const newHp = this._currentHealth + amount;
        this.currentHp = Math.min(newHp, this.maxHealth);
    }

    /** 覆盖当前临时效果汇总值 */
    public setTimedEffectModifiers(modifiers: TimedAttributeModifiers) {
        const oldMaxHealth = this.maxHealth;
        if (this._characterAttributes !== null) this._characterAttributes.setTimed([
            { key: 'expGain', operation: 'FLAT', value: modifiers.experienceAddValue },
            { key: 'expGain', operation: 'ADD_PERCENT', value: modifiers.experienceAddPercent },
            { key: 'goldGain', operation: 'ADD_PERCENT', value: modifiers.goldAddPercent },
            { key: 'moveSpeed', operation: 'FLAT', value: modifiers.speedAddValue },
            { key: 'moveSpeed', operation: 'ADD_PERCENT', value: modifiers.speedAddPercent },
            { key: 'armor', operation: 'FLAT', value: modifiers.armorAddValue },
            { key: 'armor', operation: 'ADD_PERCENT', value: modifiers.armorAddPercent },
            { key: 'damageReduction', operation: 'FLAT', value: modifiers.damageReductionAddValue },
            { key: 'attack', operation: 'FLAT', value: modifiers.attackAddValue },
            { key: 'attack', operation: 'ADD_PERCENT', value: modifiers.attackAddPercent },
            { key: 'skillDamageBonus', operation: 'ADD_PERCENT', value: modifiers.skillDamageAddPercent },
            { key: 'skillRange', operation: 'FLAT', value: modifiers.skillRangeAddValue },
            { key: 'skillRange', operation: 'ADD_PERCENT', value: modifiers.skillRangeAddPercent },
            { key: 'cooldownReduction', operation: 'FLAT', value: modifiers.coolDownReduceAddValue },
            { key: 'cooldownReduction', operation: 'ADD_PERCENT', value: modifiers.coolDownReduceAddPercent },
            { key: 'cooldownSpeed', operation: 'ADD_PERCENT', value: modifiers.coolDownReduceAddPercent },
            { key: 'activeCooldownSpeed', operation: 'ADD_PERCENT', value: modifiers.skillCooldownAddPercent },
            { key: 'duration', operation: 'FLAT', value: modifiers.durationAddValue },
            { key: 'duration', operation: 'ADD_PERCENT', value: modifiers.durationAddPercent },
            { key: 'critRate', operation: 'FLAT', value: modifiers.critRateAddValue },
            { key: 'critRate', operation: 'ADD_PERCENT', value: modifiers.critRateAddPercent },
            { key: 'critDamage', operation: 'FLAT', value: modifiers.critDamageAddValue },
            { key: 'critDamage', operation: 'ADD_PERCENT', value: modifiers.critDamageAddPercent },
            { key: 'attackInterval', operation: 'FLAT', value: modifiers.attackIntervalAddValue },
            { key: 'attackInterval', operation: 'ADD_PERCENT', value: modifiers.attackIntervalAddPercent },
            { key: 'attackRange', operation: 'FLAT', value: modifiers.attackRangeAddValue },
            { key: 'attackRange', operation: 'ADD_PERCENT', value: modifiers.attackRangeAddPercent },
            { key: 'projectileCount', operation: 'FLAT', value: modifiers.bulletNumAddValue },
            { key: 'projectileCount', operation: 'ADD_PERCENT', value: modifiers.bulletNumAddPercent },
            { key: 'projectileSpeed', operation: 'FLAT', value: modifiers.projectileSpeedAddValue },
            { key: 'projectileSpeed', operation: 'ADD_PERCENT', value: modifiers.projectileSpeedAddPercent },
            { key: 'maxHp', operation: 'FLAT', value: modifiers.maxHealthAddValue },
            { key: 'maxHp', operation: 'ADD_PERCENT', value: modifiers.maxHealthAddPercent },
            { key: 'pickupRange', operation: 'FLAT', value: modifiers.pickupRadiusAddValue },
            { key: 'pickupRange', operation: 'ADD_PERCENT', value: modifiers.pickupRadiusAddPercent }
        ]);
        this._timedEffectModifiers = modifiers;
        const newMaxHealth = this.maxHealth;
        if (oldMaxHealth !== newMaxHealth) {
            this._syncCurrentHealthByMaxHealthRatio(oldMaxHealth);
        }
    }

    /** 计算持续效果最终持续时间 */
    public buildTimedEffectDuration(baseDuration: number) {
        return Math.max(
            0,
            this._applyPercentBonus(
                baseDuration,
                this._durationAddValue + this._timedEffectModifiers.durationAddValue,
                this._durationAddPercent + this._timedEffectModifiers.durationAddPercent,
            ),
        );
    }

    /** 装备变更批次，持续型武器据此重建施法快照 */
    public weaponEquipmentVersion = 0;

    /** 非英雄单位没有装备特性，英雄通过只读索引提供定向效果 */
    public readWeaponEquipmentEffect(_skillId: number, _key: WeaponFeatureKey) {
        return 0;
    }

    /** 计算技能范围最终数值 */
    public buildSkillRangeValue(baseValue: number, skillRuntimeConfig?: BattleSkillRuntimeConfig) {
        /** 经过继承开关筛选的各来源范围百分比 */
        const modifiers = this.readSkillModifiers('skillRange', 'skillRange', 106, skillRuntimeConfig);
        if (modifiers.flat !== 0) throw new Error('[技能属性] 固定范围加成需先迁移为百分比');
        /** 全部来源合并后只处理一次软上限 */
        const effectivePercent = modifiers.percent <= 60 ? modifiers.percent : 60 + (modifiers.percent - 60) * 0.5;
        /** 基础范围系数不缩放百分比池 */
        const coefficient = skillRuntimeConfig === undefined ? 1 : this.readSkillCoefficient(skillRuntimeConfig, 'rangeCoefficient');
        return Math.max(0, (baseValue * coefficient * (1 + effectivePercent / 100)));
    }

    /** 计算主动技能最终冷却时间 */
    public buildActiveSkillCooldown(baseCooldown: number, skillRuntimeConfig?: BattleSkillRuntimeConfig) {
        if (baseCooldown === 0) return 0;
        /** 冷却速度百分比和固定减秒分别加算 */
        const speed = this.readSkillModifiers('cooldownSpeed', 'cooldownReduce', 108, skillRuntimeConfig);
        const reduction = this.readSkillModifiers('cooldownReduction', 'cooldownReduce', 108, skillRuntimeConfig);
        /** 更漏按词条描述直接缩短攻击间隔，其他来源继续提高冷却速度 */
        const entryReduction = skillRuntimeConfig === undefined || hasSkillRuntimeAffectedEntryId(skillRuntimeConfig, 108)
            ? this.getEntryEffectValue(108, 'addCooldownReducePct') : 0;
        const speedPercent = speed.percent - entryReduction;
        if (speedPercent <= -100) throw new Error('[技能属性] 冷却速度必须大于-100%');
        /** 普通技能最低冷却，连续技能零冷却在入口豁免 */
        const minimum = skillRuntimeConfig === undefined ? 0.2 : this.readSkillCoefficient(skillRuntimeConfig, 'minCooldownSeconds');
        return Math.max(minimum, (baseCooldown / (1 + speedPercent / 100) * Math.max(0, 1 - (entryReduction + (skillRuntimeConfig === undefined ? 0 : this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'cooldown'))) / 100) - reduction.flat));
    }

    /** 计算技能最终暴击率，按局外基础池与局内词条分层结算 */
    public buildSkillCritRate(skillRuntimeConfig?: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig === undefined) {
            return this.currentCritRate;
        }
        const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillRuntimeConfig, 'critRate');
        const isAffectedByEntry = hasSkillRuntimeAffectedEntryId(skillRuntimeConfig, 103);
        if (!isAffectedByBaseAttr) {
            if (!isAffectedByEntry) {
                return 0;
            }
        }

        let critRateBasePool = 0;
        if (isAffectedByBaseAttr) {
            critRateBasePool = this.buildBaseOnlyPercentBonusValue(this._baseCritRate, 103, 'addCritRate', 'addCritRatePct');
        } else if (isAffectedByEntry) {
            critRateBasePool = this._baseCritRate;
        }

        if (isAffectedByEntry) {
            return Math.floor(this.buildEntryOnlyPercentBonusValue(critRateBasePool, 103, 'addCritRate', 'addCritRatePct'));
        }
        return Math.floor(critRateBasePool);
    }

    /** 计算技能最终暴击伤害 */
    public buildSkillCritDamage(skillRuntimeConfig?: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig === undefined) {
            return this.currentCritDamage;
        }
        const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillRuntimeConfig, 'critDamage');
        const isAffectedByEntry = hasSkillRuntimeAffectedEntryId(skillRuntimeConfig, 103);
        if (!isAffectedByBaseAttr) {
            if (!isAffectedByEntry) {
                return 0;
            }
        }

        let critDamageBasePool = 0;
        if (isAffectedByBaseAttr) {
            critDamageBasePool = this.buildBaseOnlyPercentBonusValue(this._baseCritDamage, 103, 'addCritDamage', 'addCritDamagePct');
        } else if (isAffectedByEntry) {
            critDamageBasePool = this._baseCritDamage;
        }

        if (isAffectedByEntry) {
            return Math.floor(this.buildEntryOnlyPercentBonusValue(critDamageBasePool, 103, 'addCritDamage', 'addCritDamagePct'));
        }
        return Math.floor(critDamageBasePool);
    }

    /** 构建一次施法的伤害效果，等级系数与进攻属性不在命中时重读。 */
    public buildSkillDamageEffect(skillRuntimeConfig: BattleSkillRuntimeConfig, damagePercent: number): EffectRuntime {
        if (damagePercent < 0) {
            throw new Error('[技能属性] 伤害系数不能为负');
        }
        /** 普通技能增伤按来源直接加算 */
        const bonusPercent = this._characterAttributes === null
            ? this._skillDamageAddPercent + this._timedEffectModifiers.skillDamageAddPercent
            : this._characterAttributes.getSkillModifiers('skillDamageBonus', true, [], true).percent
                + (skillRuntimeConfig.castMode === 'auto'
                    ? this._characterAttributes.getSkillModifiers('weaponDamageBonus', true, [], true).percent : 0);
        return { effectId: 0, name: 'skillDamage', effectKey: 'damage', value: damagePercent, duration: 0,
            skillDamageSnapshot: Object.freeze({ attack: this.attack,
                bonusPercent: bonusPercent,
                critRate: Math.max(0, this.buildSkillCritRate(skillRuntimeConfig) + this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'critRate')),
                critDamage: Math.max(0, this.buildSkillCritDamage(skillRuntimeConfig) + this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'critDamage')),
                rangeScale: this.buildSkillRangeValue(1, skillRuntimeConfig) }) };
    }

    /** 按真实来源筛选功能加成，怪物保持其现有属性来源。 */
    protected readSkillModifiers(key: AttributeKey, attrKey: string, entryId: number, config?: BattleSkillRuntimeConfig) {
        /** 局外及临时属性是否允许继承 */
        const inheritBase = config === undefined || this.isSkillAffectedByBaseAttr(config, attrKey);
        /** 此类局内词条是否允许继承 */
        const inheritEntry = config === undefined || hasSkillRuntimeAffectedEntryId(config, entryId);
        if (this._characterAttributes !== null) {
            return this._characterAttributes.getSkillModifiers(key, inheritBase, inheritEntry ? [entryId] : [], config === undefined);
        }
        if (!inheritBase) return { percent: 0, flat: 0 };
        switch (key) {
            case 'skillRange': return { percent: this._skillRangeAddPercent + this._timedEffectModifiers.skillRangeAddPercent,
                flat: this._skillRangeAddValue + this._timedEffectModifiers.skillRangeAddValue };
            case 'duration': return { percent: this._durationAddPercent + this._timedEffectModifiers.durationAddPercent,
                flat: this._durationAddValue + this._timedEffectModifiers.durationAddValue };
            case 'cooldownSpeed': return { percent: this._coolDownReducePercent + this._timedEffectModifiers.coolDownReduceAddPercent, flat: 0 };
            case 'cooldownReduction': return { percent: 0, flat: this._coolDownReduce + this._timedEffectModifiers.coolDownReduceAddValue };
            case 'projectileCount': return { percent: this._bulletNumAddPercent + this._timedEffectModifiers.bulletNumAddPercent,
                flat: this._bulletNumAddValue + this._timedEffectModifiers.bulletNumAddValue };
            default: throw new Error('[技能属性] 未定义的功能属性: ' + key);
        }
    }

    /** 读取配置构建入口提供的公共系数。 */
    private readSkillCoefficient(config: BattleSkillRuntimeConfig, key: string) {
        /** 配置系数 */
        const value = config[key] as number;
        if (value === undefined) throw new Error(`[技能属性] 配置系数缺失: ${key}`);
        if (value < 0) throw new Error('[技能属性] 系数不能为负: ' + key);
        return value;
    }

    /** 计算技能数量型字段最终值，按技能绑定的弹道数量词条追加固定值 */
    public buildSkillCountValue(skillRuntimeConfig: BattleSkillRuntimeConfig, baseValue: number) {
        if (baseValue <= 0) return baseValue;
        /** 数量保留固定追加，百分比跨层加算，最终一次取整 */
        const modifiers = this.readSkillModifiers('projectileCount', 'projectileCount', 109, skillRuntimeConfig);
        return Math.max(0, Math.floor((baseValue + modifiers.flat)
            * (1 + (modifiers.percent + this.readWeaponEquipmentEffect(skillRuntimeConfig.skillId, 'missileCount')) / 100)));
    }

    /** 计算技能持续时间最终值，按局外基础池与局内词条分层结算 */
    public buildSkillDurationValue(skillRuntimeConfig: BattleSkillRuntimeConfig, baseDuration: number) {
        if (baseDuration <= 0) return baseDuration;
        /** 可继承来源的持续百分比 */
        const modifiers = this.readSkillModifiers('duration', 'duration', 107, skillRuntimeConfig);
        if (modifiers.flat !== 0) throw new Error('[技能属性] 固定持续秒数需先迁移为百分比');
        return Math.max(0, (baseDuration * this.readSkillCoefficient(skillRuntimeConfig, 'durationCoefficient')
            * (1 + modifiers.percent / 100)));
    }

    /** 重置通用属性修正状态 */
    protected _resetBattleAttributeState() {
        this._resetBattleAttributeModifiers();
        this._timedEffectModifiers = createEmptyTimedAttributeModifiers();
    }

    /** 重置全部战斗属性修正值 */
    protected _resetBattleAttributeModifiers() {
        this._experienceAddValue = 0;
        this._experienceAddPercent = 0;
        this._goldAddPercent = 0;
        this._speedAddValue = 0;
        this._speedAddPercent = 0;
        this._armorAddValue = 0;
        this._armorPercent = 0;
        this._damageReductionAddValue = 0;
        this._attackAddValue = 0;
        this._attackAddPercent = 0;
        this._skillDamageAddPercent = 0;
        this._skillRangeAddValue = 0;
        this._skillRangeAddPercent = 0;
        this._coolDownReduce = 0;
        this._coolDownReducePercent = 0;
        this._skillCooldownPercent = 0;
        this._durationAddValue = 0;
        this._durationAddPercent = 0;
        this._critRateAddValue = 0;
        this._critRateAddPercent = 0;
        this._critDamageAddValue = 0;
        this._critDamageAddPercent = 0;
        this._attackIntervalAddValue = 0;
        this._attackIntervalAddPercent = 0;
        this._attackRangeAddValue = 0;
        this._attackRangeAddPercent = 0;
        this._bulletNumAddValue = 0;
        this._bulletNumAddPercent = 0;
        this._projectileSpeedAddValue = 0;
        this._projectileSpeedAddPercent = 0;
        this._maxHealthAddValue = 0;
        this._maxHealthAddPercent = 0;
        this._pickupRadiusAddValue = 0;
        this._pickupRadiusAddPercent = 0;
    }

    /** 叠加经验固定值 */
    public addExperience(addValue: number) {
        this.recordCharacterAttribute('expGain', 'FLAT', addValue);
        this._experienceAddValue += addValue;
    }

    /** 叠加经验百分比 */
    public addExperiencePercent(addPercent: number) {
        this.recordCharacterAttribute('expGain', 'ADD_PERCENT', addPercent);
        this._experienceAddPercent += addPercent;
    }

    /** 叠加金币获取百分比 */
    public addGoldPercent(addPercent: number) {
        this.recordCharacterAttribute('goldGain', 'ADD_PERCENT', addPercent);
        this._goldAddPercent += addPercent;
    }

    /** 叠加速度固定值 */
    public addSpeed(addValue: number) {
        this.recordCharacterAttribute('moveSpeed', 'FLAT', addValue);
        this._speedAddValue += addValue;
    }

    /** 叠加速度百分比 */
    public addSpeedPercent(addPercent: number) {
        this.recordCharacterAttribute('moveSpeed', 'ADD_PERCENT', addPercent);
        this._speedAddPercent += addPercent;
    }

    /** 叠加护甲固定值 */
    public addArmor(addValue: number) {
        this.recordCharacterAttribute('armor', 'FLAT', addValue);
        this._armorAddValue += addValue;
    }

    /** 叠加护甲百分比 */
    public addArmorPercent(addPercent: number) {
        this.recordCharacterAttribute('armor', 'ADD_PERCENT', addPercent);
        this._armorPercent += addPercent;
    }

    /** 叠加独立免伤百分点，撤销及到期后从原始累计值重新计算上限 */
    public addDamageReduction(addValue: number) {
        this.recordCharacterAttribute('damageReduction', 'FLAT', addValue);
        this._damageReductionAddValue += addValue;
    }

    /** 叠加攻击固定值 */
    public addAttack(addValue: number) {
        this.recordCharacterAttribute('attack', 'FLAT', addValue);
        this._attackAddValue += addValue;
    }

    /** 叠加攻击百分比 */
    public addAttackPercent(addPercent: number) {
        this.recordCharacterAttribute('attack', 'ADD_PERCENT', addPercent);
        this._attackAddPercent += addPercent;
    }

    /** 叠加技能伤害百分比 */
    public addSkillDamagePercent(addPercent: number) {
        this.recordCharacterAttribute('skillDamageBonus', 'ADD_PERCENT', addPercent);
        this._skillDamageAddPercent += addPercent;
    }

    /** 叠加技能范围固定值 */
    public addSkillRange(addValue: number) {
        this.recordCharacterAttribute('skillRange', 'FLAT', addValue);
        this._skillRangeAddValue += addValue;
    }

    /** 叠加技能范围百分比 */
    public addSkillRangePercent(addPercent: number) {
        this.recordCharacterAttribute('skillRange', 'ADD_PERCENT', addPercent);
        this._skillRangeAddPercent += addPercent;
    }

    /** 叠加冷却缩减固定值 */
    public addCoolDownReduce(addValue: number) {
        this.recordCharacterAttribute('cooldownReduction', 'FLAT', addValue);
        this._coolDownReduce += addValue;
    }

    /** 叠加冷却缩减百分比 */
    public addCoolDownReducePercent(addPercent: number) {
        this.recordCharacterAttribute('cooldownReduction', 'ADD_PERCENT', addPercent);
        this.recordCharacterAttribute('cooldownSpeed', 'ADD_PERCENT', addPercent);
        this._coolDownReducePercent += addPercent;
    }

    /** 叠加主动技能冷却倒计时速度百分比 */
    public addSkillCooldownPercent(addPercent: number) {
        this.recordCharacterAttribute('activeCooldownSpeed', 'ADD_PERCENT', addPercent);
        this._skillCooldownPercent += addPercent;
    }

    /** 叠加持续时间固定值 */
    public addDuration(addValue: number) {
        this.recordCharacterAttribute('duration', 'FLAT', addValue);
        this._durationAddValue += addValue;
    }

    /** 叠加持续时间百分比 */
    public addDurationPercent(addPercent: number) {
        this.recordCharacterAttribute('duration', 'ADD_PERCENT', addPercent);
        this._durationAddPercent += addPercent;
    }

    /** 叠加暴击率固定值 */
    public addCritRate(addValue: number) {
        this.recordCharacterAttribute('critRate', 'FLAT', addValue);
        this._critRateAddValue += addValue;
    }

    /** 叠加暴击率百分比 */
    public addCritRatePercent(addPercent: number) {
        this.recordCharacterAttribute('critRate', 'ADD_PERCENT', addPercent);
        this._critRateAddPercent += addPercent;
    }

    /** 叠加暴击伤害固定值 */
    public addCritDamage(addValue: number) {
        this.recordCharacterAttribute('critDamage', 'FLAT', addValue);
        this._critDamageAddValue += addValue;
    }

    /** 叠加暴击伤害百分比 */
    public addCritDamagePercent(addPercent: number) {
        this.recordCharacterAttribute('critDamage', 'ADD_PERCENT', addPercent);
        this._critDamageAddPercent += addPercent;
    }

    /** 叠加攻击间隔固定值 */
    public addAttackInterval(addValue: number) {
        this.recordCharacterAttribute('attackInterval', 'FLAT', addValue);
        this._attackIntervalAddValue += addValue;
    }

    /** 叠加攻击间隔百分比 */
    public addAttackIntervalPercent(addPercent: number) {
        this.recordCharacterAttribute('attackInterval', 'ADD_PERCENT', addPercent);
        this._attackIntervalAddPercent += addPercent;
    }

    /** 叠加攻击范围固定值 */
    public addAttackRange(addValue: number) {
        this.recordCharacterAttribute('attackRange', 'FLAT', addValue);
        this._attackRangeAddValue += addValue;
    }

    /** 叠加攻击范围百分比 */
    public addAttackRangePercent(addPercent: number) {
        this.recordCharacterAttribute('attackRange', 'ADD_PERCENT', addPercent);
        this._attackRangeAddPercent += addPercent;
    }

    /** 叠加弹丸数量固定值 */
    public addBulletNum(addValue: number) {
        this.recordCharacterAttribute('projectileCount', 'FLAT', addValue);
        this._bulletNumAddValue += addValue;
    }

    /** 叠加弹丸数量百分比 */
    public addBulletNumPercent(addPercent: number) {
        this.recordCharacterAttribute('projectileCount', 'ADD_PERCENT', addPercent);
        this._bulletNumAddPercent += addPercent;
    }

    /** 叠加飞弹速度固定值 */
    public addProjectileSpeed(addValue: number) {
        this.recordCharacterAttribute('projectileSpeed', 'FLAT', addValue);
        this._projectileSpeedAddValue += addValue;
    }

    /** 叠加飞弹速度百分比 */
    public addProjectileSpeedPercent(addPercent: number) {
        this.recordCharacterAttribute('projectileSpeed', 'ADD_PERCENT', addPercent);
        this._projectileSpeedAddPercent += addPercent;
    }

    /** 叠加最大生命值固定值，并按当前血量比例同步生命值 */
    public addMaxHealth(addValue: number) {
        const oldMaxHealth = this.maxHealth;
        this.recordCharacterAttribute('maxHp', 'FLAT', addValue);
        this._maxHealthAddValue += addValue;
        this._syncCurrentHealthByMaxHealthRatio(oldMaxHealth);
    }

    /** 叠加最大生命值百分比，并按当前血量比例同步生命值 */
    public addMaxHealthPercent(addPercent: number) {
        const oldMaxHealth = this.maxHealth;
        this.recordCharacterAttribute('maxHp', 'ADD_PERCENT', addPercent);
        this._maxHealthAddPercent += addPercent;
        this._syncCurrentHealthByMaxHealthRatio(oldMaxHealth);
    }

    /** 叠加拾取范围固定值 */
    public addPickupRadius(addValue: number) {
        this.recordCharacterAttribute('pickupRange', 'FLAT', addValue);
        this._pickupRadiusAddValue += addValue;
    }

    /** 叠加拾取范围百分比 */
    public addPickupRadiusPercent(addPercent: number) {
        this.recordCharacterAttribute('pickupRange', 'ADD_PERCENT', addPercent);
        this._pickupRadiusAddPercent += addPercent;
    }

    /** 血量变化后的钩子 */
    protected onCurrentHealthChanged() {}

    /** 血量归零后的钩子 */
    protected onCurrentHealthZero() {
        this.onCurrentHealthChanged();
    }

    /** 按百分比计算浮点型最终值 */
    protected _applyPercentBonus(baseValue: number, addValue: number, addPercent: number) {
        return (baseValue + addValue) * (100 + addPercent) / 100;
    }

    /** 按百分比计算整型最终值 */
    protected _applyIntegerPercentBonus(baseValue: number, addValue: number, addPercent: number) {
        return Math.floor((baseValue + addValue) * (100 + addPercent) / 100);
    }

    /** 按百分比与比例基数计算最终值，仅放大百分比部分 */
    protected _applyPercentBonusWithPercentScale(baseValue: number, addValue: number, addPercent: number, percentScaleBase: number) {
        return (baseValue + addValue) * (100 + addPercent * percentScaleBase) / 100;
    }

    /** 最大生命值变化后，按原生命比例同步当前生命值 */
    protected _syncCurrentHealthByMaxHealthRatio(oldMaxHealth: number) {
        // 来源事务内不发布中间血量，结束时只同步一次。
        if (this._attributeChangeDepth > 0) return;
        if (oldMaxHealth <= 0) {
            this.currentHp = this.maxHealth;
            return;
        }
        const currentHealthRatio = this._currentHealth / oldMaxHealth;
        this.currentHp = this.maxHealth * currentHealthRatio;
    }

    /** 读取指定词条当前效果值，默认无词条系统时返回 0 */
    protected getEntryEffectValue(entryId: number, effectKey: string) {
        return 0;
    }

    /** 读取指定局外等效词条当前效果值，默认无局外等效词条时返回 0 */
    protected getOutGameEntryEffectValue(entryId: number, effectKey: string) {
        return 0;
    }

    /** 读取指定词条当前等级主数值，默认无词条系统时返回 0 */
    protected getEntryLevelValue(entryId: number) {
        return 0;
    }

    /** 读取指定局外等效词条当前等级主数值，默认无局外等效词条时返回 0 */
    protected getOutGameEntryLevelValue(entryId: number) {
        return 0;
    }

    /** 读取技能可用的总词条效果值 */
    protected getTotalSkillEntryEffectValue(entryId: number, effectKey: string) {
        return this.getEntryEffectValue(entryId, effectKey) + this.getOutGameEntryEffectValue(entryId, effectKey);
    }

    /** 对外读取技能可用的总词条效果值 */
    public readTotalSkillEntryEffectValue(entryId: number, effectKey: string) {
        return this.getTotalSkillEntryEffectValue(entryId, effectKey);
    }

    /** 读取技能可用的总词条等级主数值 */
    protected getTotalSkillEntryLevelValue(entryId: number) {
        return this.getEntryLevelValue(entryId) + this.getOutGameEntryLevelValue(entryId);
    }

    /** 构建属性词条取值提供器 */
    protected buildAttributeEntryValueProvider(): BattleAttributeEntryValueProvider {
        return this._attributeEntryValueProvider;
    }

    /** 判断技能是否受指定基础属性影响 */
    protected isSkillAffectedByBaseAttr(skillRuntimeConfig: BattleSkillRuntimeConfig, statsKey: string) {
        return hasSkillRuntimeAffectedAttrKey(skillRuntimeConfig, statsKey);
    }

    /** 计算排除局内词条后的基础属性最终值 */
    protected buildBaseOnlyPercentBonusValue(baseValue: number, entryId: number, addEffectKey: string, addPercentEffectKey: string) {
        const totalAddValue = this.getTotalSkillEntryIndependentAddValue(addEffectKey);
        const totalAddPercent = this.getTotalSkillEntryIndependentAddPercent(addPercentEffectKey);
        const entryAddValue = this.getEntryEffectValue(entryId, addEffectKey);
        const entryAddPercent = this.getEntryEffectValue(entryId, addPercentEffectKey);
        return this._applyPercentBonus(
            baseValue,
            totalAddValue - entryAddValue,
            totalAddPercent - entryAddPercent,
        );
    }

    /** 计算仅由局内词条提供的百分比加成值 */
    protected buildEntryOnlyPercentBonusValue(baseValue: number, entryId: number, addEffectKey: string, addPercentEffectKey: string) {
        return this._applyPercentBonus(
            baseValue,
            this.getEntryEffectValue(entryId, addEffectKey),
            this.getEntryEffectValue(entryId, addPercentEffectKey),
        );
    }

    /** 按冷却速度计算最终冷却，100%冷却速度对应基础冷却减半 */
    protected buildCooldownSpeedFinalValue(baseCooldown: number, totalFlatReduceValue: number, totalCooldownSpeedPercent: number) {
        if (totalCooldownSpeedPercent <= -100) {
            throw new Error(`[BattleAttributeStats] 总冷却速度百分比必须大于-100: percent=${totalCooldownSpeedPercent}`);
        }
        const finalCooldown = baseCooldown * 100 / (100 + totalCooldownSpeedPercent) - totalFlatReduceValue;
        return Math.max(0, finalCooldown);
    }

    /** 读取技能字段总固定加成值 */
    protected getTotalSkillEntryIndependentAddValue(effectKey: string) {
        switch (effectKey) {
            case 'addAttack':
                return this._attackAddValue + this._timedEffectModifiers.attackAddValue;
            case 'addCritRate':
                return this._critRateAddValue + this._timedEffectModifiers.critRateAddValue;
            case 'addCritDamage':
                return this._critDamageAddValue + this._timedEffectModifiers.critDamageAddValue;
            case 'addSkillRange':
                return this._skillRangeAddValue + this._timedEffectModifiers.skillRangeAddValue;
            case 'addDuration':
                return this._durationAddValue + this._timedEffectModifiers.durationAddValue;
            case 'addProjectileCount':
                return this._bulletNumAddValue + this._timedEffectModifiers.bulletNumAddValue;
        }
        throw new Error(`[BattleAttributeStats] 未处理的技能固定加成字段: effectKey=${effectKey}`);
    }

    /** 读取技能字段总百分比加成值 */
    protected getTotalSkillEntryIndependentAddPercent(effectKey: string) {
        switch (effectKey) {
            case 'addAttackPct':
                return this._attackAddPercent + this._timedEffectModifiers.attackAddPercent;
            case 'addCritRatePct':
                return this._critRateAddPercent + this._timedEffectModifiers.critRateAddPercent;
            case 'addCritDamagePct':
                return this._critDamageAddPercent + this._timedEffectModifiers.critDamageAddPercent;
            case 'addSkillRangePct':
                return this._skillRangeAddPercent + this._timedEffectModifiers.skillRangeAddPercent;
            case 'addDurationPct':
                return this._durationAddPercent + this._timedEffectModifiers.durationAddPercent;
            case 'addProjectileCountPct':
                return this._bulletNumAddPercent + this._timedEffectModifiers.bulletNumAddPercent;
        }
        throw new Error(`[BattleAttributeStats] 未处理的技能百分比加成字段: effectKey=${effectKey}`);
    }

}
