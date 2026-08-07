import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { ShowNumber } from '../../battle/ui/showNumber';
import type { BattleSkillPrefabConfigPreview } from '../../battle/systems/battleSkillSystem/skill/baseSkillConfig';
import { hasPreviewAffectedAttrKey, hasPreviewAffectedEntryId, readSkillCastMode, readSkillEffectiveDamageRangeScaleBase } from '../../../cfg/prefabSkillRuntimeData';
import type { BattleAttributeEntryValueProvider } from './battleAttributeResolver';

const { ccclass } = _decorator;

/** 冷却缩减百分比上限 */
const MAX_COOLDOWN_REDUCE_PERCENT = 99;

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
    /** 主动技能冷却百分比加成 */
    skillCooldownAddPercent: number;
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

    /** 护甲常数 */
    protected armorConstant: number = 100;

    /** 速度固定加成值 */
    protected _speedAddValue: number = 0;

    /** 速度百分比加成 */
    protected _speedAddPercent: number = 0;

    /** 攻击固定加成值 */
    protected _attackAddValue: number = 0;

    /** 攻击百分比加成 */
    protected _attackAddPercent: number = 0;

    /** 技能范围固定加成 */
    protected _skillRangeAddValue: number = 0;

    /** 技能范围百分比加成 */
    protected _skillRangeAddPercent: number = 0;

    /** 冷却缩减固定加成 */
    protected _coolDownReduce: number = 0;

    /** 冷却缩减百分比加成 */
    protected _coolDownReducePercent: number = 0;

    /** 主动技能冷却百分比加成 */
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
        return this._applyPercentBonus(
            this._baseSpeed,
            this._speedAddValue + this._timedEffectModifiers.speedAddValue,
            this._speedAddPercent + this._timedEffectModifiers.speedAddPercent,
        );
    }

    /** 获取基础移动速度 */
    public get baseSpeed(): number {
        return this._baseSpeed;
    }

    /** 获取最大生命值 */
    public get maxHealth(): number {
        return this._applyPercentBonus(
            this._baseMaxHealth,
            this._maxHealthAddValue + this._timedEffectModifiers.maxHealthAddValue,
            this._maxHealthAddPercent + this._timedEffectModifiers.maxHealthAddPercent,
        );
    }

    /** 获取最大血量 */
    public get maxHp(): number {
        return this.maxHealth;
    }

    /** 获取拾取半径 */
    public get pickupRadius(): number {
        return this._applyPercentBonus(
            this._basePickupRadius,
            this._pickupRadiusAddValue + this._timedEffectModifiers.pickupRadiusAddValue,
            this._pickupRadiusAddPercent + this._timedEffectModifiers.pickupRadiusAddPercent,
        );
    }

    /** 获取当前最终护甲值 */
    public get armor(): number {
        return (this._baseArmor + this._armorAddValue + this._timedEffectModifiers.armorAddValue)
            * (1 + (this._armorPercent + this._timedEffectModifiers.armorAddPercent) / 100);
    }

    /** 获取当前攻击力 */
    public get currentAttack(): number {
        return this._applyPercentBonus(
            this._baseAttack,
            this._attackAddValue + this._timedEffectModifiers.attackAddValue,
            this._attackAddPercent + this._timedEffectModifiers.attackAddPercent,
        );
    }

    /** 获取攻击力 */
    public get attack(): number {
        return this.currentAttack;
    }

    /** 获取当前暴击率 */
    public get currentCritRate(): number {
        return this._applyPercentBonus(
            this._baseCritRate,
            this._critRateAddValue + this._timedEffectModifiers.critRateAddValue,
            this._critRateAddPercent + this._timedEffectModifiers.critRateAddPercent,
        );
    }

    /** 获取当前暴击伤害 */
    public get currentCritDamage(): number {
        return this._applyPercentBonus(
            this._baseCritDamage,
            this._critDamageAddValue + this._timedEffectModifiers.critDamageAddValue,
            this._critDamageAddPercent + this._timedEffectModifiers.critDamageAddPercent,
        );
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
        return Math.max(0, finalAttackInterval);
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
        return this._applyPercentBonus(
            this._baseAttackRange,
            this._attackRangeAddValue + this._timedEffectModifiers.attackRangeAddValue,
            this._attackRangeAddPercent + this._timedEffectModifiers.attackRangeAddPercent,
        );
    }

    /** 获取当前弹丸数量最终修正值 */
    public get currentBulletNum(): number {
        return this._applyIntegerPercentBonus(
            0,
            this._bulletNumAddValue + this._timedEffectModifiers.bulletNumAddValue,
            this._bulletNumAddPercent + this._timedEffectModifiers.bulletNumAddPercent,
        );
    }

    /** 获取当前飞弹速度最终修正值 */
    public get projectileSpeed(): number {
        return this._applyPercentBonus(
            0,
            this._projectileSpeedAddValue + this._timedEffectModifiers.projectileSpeedAddValue,
            this._projectileSpeedAddPercent + this._timedEffectModifiers.projectileSpeedAddPercent,
        );
    }

    /** 获取当前技能范围最终修正值 */
    public get skillRange(): number {
        return this._applyPercentBonus(
            this._baseSkillRange,
            this._skillRangeAddValue + this._timedEffectModifiers.skillRangeAddValue,
            this._skillRangeAddPercent + this._timedEffectModifiers.skillRangeAddPercent,
        );
    }

    /** 获取当前冷却缩减最终修正值 */
    public get coolDownReduce(): number {
        return this._applyPercentBonus(
            0,
            this._coolDownReduce + this._timedEffectModifiers.coolDownReduceAddValue,
            this._coolDownReducePercent + this._timedEffectModifiers.coolDownReduceAddPercent,
        );
    }

    /** 获取当前持续时间最终修正值 */
    public get duration(): number {
        return this._applyPercentBonus(
            0,
            this._durationAddValue + this._timedEffectModifiers.durationAddValue,
            this._durationAddPercent + this._timedEffectModifiers.durationAddPercent,
        );
    }

    /** 获取当前主动技能冷却百分比修正值 */
    public get skillCooldownPercent(): number {
        return this._skillCooldownPercent + this._timedEffectModifiers.skillCooldownAddPercent;
    }

    /** 造成伤害 */
    public takeDamage(damage: number, casterNode?: Node, isCritical: boolean = false, sourceId: number = 0) {
        const finalArmor = this.armor;
        const damageReduction = finalArmor / (finalArmor + this.armorConstant);
        const finalDamage = damage * (1 - damageReduction);
        ShowNumber.showDamage(this.node, finalDamage, isCritical);
        this.currentHp = this._currentHealth - finalDamage;
        return finalDamage;
    }

    /** 回复生命值 */
    public heal(amount: number) {
        const newHp = this._currentHealth + amount;
        this.currentHp = Math.min(newHp, this.maxHealth);
    }

    /** 覆盖当前临时效果汇总值 */
    public setTimedEffectModifiers(modifiers: TimedAttributeModifiers) {
        const oldMaxHealth = this.maxHealth;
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

    /** 计算技能范围最终数值 */
    public buildSkillRangeValue(baseValue: number, skillPreview?: BattleSkillPrefabConfigPreview) {
        if (skillPreview !== undefined) {
            const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillPreview, 'skillRange');
            const isAffectedByEntry = hasPreviewAffectedEntryId(skillPreview, 6);
            if (!isAffectedByBaseAttr) {
                if (!isAffectedByEntry) {
                    return Math.max(0, baseValue);
                }
            }

            let finalValue = baseValue;
            const rangeScaleBase = readSkillEffectiveDamageRangeScaleBase(skillPreview);
            if (isAffectedByBaseAttr) {
                finalValue = this.buildBaseOnlyPercentScaleValueWithPercentScale(
                    baseValue,
                    6,
                    'addSkillRange',
                    'addSkillRangePct',
                    rangeScaleBase,
                );
            }
            if (isAffectedByEntry) {
                finalValue = this.buildEntryOnlyPercentScaleValueWithPercentScale(
                    finalValue,
                    6,
                    'addSkillRange',
                    'addSkillRangePct',
                    rangeScaleBase,
                );
            }
            return Math.max(0, finalValue);
        }
        return Math.max(
            0,
            this._applyPercentBonus(
                baseValue,
                this._skillRangeAddValue + this._timedEffectModifiers.skillRangeAddValue,
                this._skillRangeAddPercent + this._timedEffectModifiers.skillRangeAddPercent,
            ),
        );
    }

    /** 计算主动技能最终冷却时间 */
    public buildActiveSkillCooldown(baseCooldown: number, skillPreview?: BattleSkillPrefabConfigPreview) {
        if (skillPreview !== undefined) {
            const isAffectedByBaseCooldownReduce = this.isSkillAffectedByBaseAttr(skillPreview, 'cooldownReduce');
            let isAffectedByBaseSkillCooldown = false;
            if (readSkillCastMode(skillPreview) === 'manual') {
                isAffectedByBaseSkillCooldown = this.isSkillAffectedByBaseAttr(skillPreview, 'skillCooldown');
            }
            const isAffectedByEntry = hasPreviewAffectedEntryId(skillPreview, 8);
            if (!isAffectedByBaseCooldownReduce) {
                if (!isAffectedByBaseSkillCooldown) {
                    if (!isAffectedByEntry) {
                        return Math.max(0, baseCooldown);
                    }
                }
            }

            let finalCooldown = baseCooldown;
            if (isAffectedByBaseCooldownReduce || isAffectedByBaseSkillCooldown) {
                finalCooldown = this.buildBaseOnlyCooldownScaleValue(
                    finalCooldown,
                    8,
                    isAffectedByBaseCooldownReduce,
                    isAffectedByBaseSkillCooldown,
                );
            }
            if (isAffectedByEntry) {
                finalCooldown = this.buildEntryOnlyCooldownScaleValue(finalCooldown, 8);
            }
            return this._applyCooldownReduceLimit(baseCooldown, finalCooldown);
        }
        const finalCooldown = baseCooldown
            - this._coolDownReduce
            - this._timedEffectModifiers.coolDownReduceAddValue
            - baseCooldown * (this._coolDownReducePercent + this._timedEffectModifiers.coolDownReduceAddPercent) / 100;
        return this._applyCooldownReduceLimit(baseCooldown, finalCooldown);
    }

    /** 计算技能最终暴击率，按局外基础池与局内词条分层结算 */
    public buildSkillCritRate(skillPreview?: BattleSkillPrefabConfigPreview) {
        if (skillPreview === undefined) {
            return this.currentCritRate;
        }
        const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillPreview, 'critRate');
        const isAffectedByEntry = hasPreviewAffectedEntryId(skillPreview, 3);
        if (!isAffectedByBaseAttr) {
            if (!isAffectedByEntry) {
                return 0;
            }
        }

        let critRateBasePool = 0;
        if (isAffectedByBaseAttr) {
            critRateBasePool = this.buildBaseOnlyPercentBonusValue(this._baseCritRate, 3, 'addCritRate', 'addCritRatePct');
        } else if (isAffectedByEntry) {
            critRateBasePool = this._baseCritRate;
        }

        if (isAffectedByEntry) {
            return this.buildEntryOnlyPercentBonusValue(critRateBasePool, 3, 'addCritRate', 'addCritRatePct');
        }
        return critRateBasePool;
    }

    /** 计算技能最终暴击伤害 */
    public buildSkillCritDamage(skillPreview?: BattleSkillPrefabConfigPreview) {
        if (skillPreview === undefined) {
            return this.currentCritDamage;
        }
        const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillPreview, 'critDamage');
        const isAffectedByEntry = hasPreviewAffectedEntryId(skillPreview, 3);
        if (!isAffectedByBaseAttr) {
            if (!isAffectedByEntry) {
                return 0;
            }
        }

        let critDamageBasePool = 0;
        if (isAffectedByBaseAttr) {
            critDamageBasePool = this.buildBaseOnlyPercentBonusValue(this._baseCritDamage, 3, 'addCritDamage', 'addCritDamagePct');
        } else if (isAffectedByEntry) {
            critDamageBasePool = this._baseCritDamage;
        }

        if (isAffectedByEntry) {
            return this.buildEntryOnlyPercentBonusValue(critDamageBasePool, 3, 'addCritDamage', 'addCritDamagePct');
        }
        return critDamageBasePool;
    }

    /** 计算技能最终伤害，按局外基础池与局内词条分层结算 */
    public buildSkillFinalDamage(skillPreview: BattleSkillPrefabConfigPreview, baseDamage: number) {
        const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillPreview, 'attack');
        const isAffectedByEntry = hasPreviewAffectedEntryId(skillPreview, 1);
        if (!isAffectedByBaseAttr) {
            if (!isAffectedByEntry) {
                return baseDamage;
            }
        }

        let attackBasePool = 0;
        if (isAffectedByBaseAttr) {
            attackBasePool = this.buildBaseOnlyPercentBonusValue(this._baseAttack, 1, 'addAttack', 'addAttackPct');
        } else if (isAffectedByEntry) {
            attackBasePool = this._baseAttack;
        }

        if (isAffectedByEntry) {
            return baseDamage + this.buildEntryOnlyPercentBonusValue(attackBasePool, 1, 'addAttack', 'addAttackPct');
        }
        return baseDamage + attackBasePool;
    }

    /** 计算技能数量型字段最终值，按技能绑定的弹道数量词条追加固定值 */
    public buildSkillCountValue(skillPreview: BattleSkillPrefabConfigPreview, baseValue: number) {
        if (baseValue <= 0) {
            return baseValue;
        }
        const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillPreview, 'projectileCount');
        const isAffectedByEntry = hasPreviewAffectedEntryId(skillPreview, 9);
        if (!isAffectedByBaseAttr) {
            if (!isAffectedByEntry) {
                return baseValue;
            }
        }

        let finalValue = baseValue;
        if (isAffectedByBaseAttr) {
            finalValue = this.buildBaseOnlyFlatCountValue(baseValue, 9, 'addProjectileCount', 'addProjectileCountPct');
        }
        if (isAffectedByEntry) {
            finalValue = this.buildEntryOnlyFlatCountValue(finalValue, 9);
        }
        return finalValue;
    }

    /** 计算技能持续时间最终值，按局外基础池与局内词条分层结算 */
    public buildSkillDurationValue(skillPreview: BattleSkillPrefabConfigPreview, baseDuration: number) {
        if (baseDuration <= 0) {
            return baseDuration;
        }
        const isAffectedByBaseAttr = this.isSkillAffectedByBaseAttr(skillPreview, 'duration');
        const isAffectedByEntry = hasPreviewAffectedEntryId(skillPreview, 7);
        if (!isAffectedByBaseAttr) {
            if (!isAffectedByEntry) {
                return baseDuration;
            }
        }

        let finalDuration = baseDuration;
        if (isAffectedByBaseAttr) {
            finalDuration = this.buildBaseOnlyPercentScaleValue(baseDuration, 7, 'addDuration', 'addDurationPct');
        }
        if (isAffectedByEntry) {
            finalDuration = this.buildEntryOnlyPercentScaleValue(finalDuration, 7, 'addDuration', 'addDurationPct');
        }
        return Math.max(0, finalDuration);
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
        this._attackAddValue = 0;
        this._attackAddPercent = 0;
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
        this._experienceAddValue += addValue;
    }

    /** 叠加经验百分比 */
    public addExperiencePercent(addPercent: number) {
        this._experienceAddPercent += addPercent;
    }

    /** 叠加金币获取百分比 */
    public addGoldPercent(addPercent: number) {
        this._goldAddPercent += addPercent;
    }

    /** 叠加速度固定值 */
    public addSpeed(addValue: number) {
        this._speedAddValue += addValue;
    }

    /** 叠加速度百分比 */
    public addSpeedPercent(addPercent: number) {
        this._speedAddPercent += addPercent;
    }

    /** 叠加护甲固定值 */
    public addArmor(addValue: number) {
        this._armorAddValue += addValue;
    }

    /** 叠加护甲百分比 */
    public addArmorPercent(addPercent: number) {
        this._armorPercent += addPercent;
    }

    /** 叠加攻击固定值 */
    public addAttack(addValue: number) {
        this._attackAddValue += addValue;
    }

    /** 叠加攻击百分比 */
    public addAttackPercent(addPercent: number) {
        this._attackAddPercent += addPercent;
    }

    /** 叠加技能范围固定值 */
    public addSkillRange(addValue: number) {
        this._skillRangeAddValue += addValue;
    }

    /** 叠加技能范围百分比 */
    public addSkillRangePercent(addPercent: number) {
        this._skillRangeAddPercent += addPercent;
    }

    /** 叠加冷却缩减固定值 */
    public addCoolDownReduce(addValue: number) {
        this._coolDownReduce += addValue;
    }

    /** 叠加冷却缩减百分比 */
    public addCoolDownReducePercent(addPercent: number) {
        this._coolDownReducePercent += addPercent;
    }

    /** 叠加主动技能冷却百分比 */
    public addSkillCooldownPercent(addPercent: number) {
        this._skillCooldownPercent += addPercent;
    }

    /** 叠加持续时间固定值 */
    public addDuration(addValue: number) {
        this._durationAddValue += addValue;
    }

    /** 叠加持续时间百分比 */
    public addDurationPercent(addPercent: number) {
        this._durationAddPercent += addPercent;
    }

    /** 叠加暴击率固定值 */
    public addCritRate(addValue: number) {
        this._critRateAddValue += addValue;
    }

    /** 叠加暴击率百分比 */
    public addCritRatePercent(addPercent: number) {
        this._critRateAddPercent += addPercent;
    }

    /** 叠加暴击伤害固定值 */
    public addCritDamage(addValue: number) {
        this._critDamageAddValue += addValue;
    }

    /** 叠加暴击伤害百分比 */
    public addCritDamagePercent(addPercent: number) {
        this._critDamageAddPercent += addPercent;
    }

    /** 叠加攻击间隔固定值 */
    public addAttackInterval(addValue: number) {
        this._attackIntervalAddValue += addValue;
    }

    /** 叠加攻击间隔百分比 */
    public addAttackIntervalPercent(addPercent: number) {
        this._attackIntervalAddPercent += addPercent;
    }

    /** 叠加攻击范围固定值 */
    public addAttackRange(addValue: number) {
        this._attackRangeAddValue += addValue;
    }

    /** 叠加攻击范围百分比 */
    public addAttackRangePercent(addPercent: number) {
        this._attackRangeAddPercent += addPercent;
    }

    /** 叠加弹丸数量固定值 */
    public addBulletNum(addValue: number) {
        this._bulletNumAddValue += addValue;
    }

    /** 叠加弹丸数量百分比 */
    public addBulletNumPercent(addPercent: number) {
        this._bulletNumAddPercent += addPercent;
    }

    /** 叠加飞弹速度固定值 */
    public addProjectileSpeed(addValue: number) {
        this._projectileSpeedAddValue += addValue;
    }

    /** 叠加飞弹速度百分比 */
    public addProjectileSpeedPercent(addPercent: number) {
        this._projectileSpeedAddPercent += addPercent;
    }

    /** 叠加最大生命值固定值，并按当前血量比例同步生命值 */
    public addMaxHealth(addValue: number) {
        const oldMaxHealth = this.maxHealth;
        this._maxHealthAddValue += addValue;
        this._syncCurrentHealthByMaxHealthRatio(oldMaxHealth);
    }

    /** 叠加最大生命值百分比，并按当前血量比例同步生命值 */
    public addMaxHealthPercent(addPercent: number) {
        const oldMaxHealth = this.maxHealth;
        this._maxHealthAddPercent += addPercent;
        this._syncCurrentHealthByMaxHealthRatio(oldMaxHealth);
    }

    /** 叠加拾取范围固定值 */
    public addPickupRadius(addValue: number) {
        this._pickupRadiusAddValue += addValue;
    }

    /** 叠加拾取范围百分比 */
    public addPickupRadiusPercent(addPercent: number) {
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
    protected isSkillAffectedByBaseAttr(skillPreview: BattleSkillPrefabConfigPreview, statsKey: string) {
        return hasPreviewAffectedAttrKey(skillPreview, statsKey);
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

    /** 计算排除局内词条后的目标值百分比修正结果 */
    protected buildBaseOnlyPercentScaleValue(baseValue: number, entryId: number, addEffectKey: string, addPercentEffectKey: string) {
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

    /** 计算仅由局内词条提供的目标值百分比修正结果 */
    protected buildEntryOnlyPercentScaleValue(baseValue: number, entryId: number, addEffectKey: string, addPercentEffectKey: string) {
        return this._applyPercentBonus(
            baseValue,
            this.getEntryEffectValue(entryId, addEffectKey),
            this.getEntryEffectValue(entryId, addPercentEffectKey),
        );
    }

    /** 计算排除局内词条后的目标值百分比修正结果，仅放大百分比部分 */
    protected buildBaseOnlyPercentScaleValueWithPercentScale(
        baseValue: number,
        entryId: number,
        addEffectKey: string,
        addPercentEffectKey: string,
        percentScaleBase: number,
    ) {
        const totalAddValue = this.getTotalSkillEntryIndependentAddValue(addEffectKey);
        const totalAddPercent = this.getTotalSkillEntryIndependentAddPercent(addPercentEffectKey);
        const entryAddValue = this.getEntryEffectValue(entryId, addEffectKey);
        const entryAddPercent = this.getEntryEffectValue(entryId, addPercentEffectKey);
        return this._applyPercentBonusWithPercentScale(
            baseValue,
            totalAddValue - entryAddValue,
            totalAddPercent - entryAddPercent,
            percentScaleBase,
        );
    }

    /** 计算仅由局内词条提供的目标值百分比修正结果，仅放大百分比部分 */
    protected buildEntryOnlyPercentScaleValueWithPercentScale(
        baseValue: number,
        entryId: number,
        addEffectKey: string,
        addPercentEffectKey: string,
        percentScaleBase: number,
    ) {
        return this._applyPercentBonusWithPercentScale(
            baseValue,
            this.getEntryEffectValue(entryId, addEffectKey),
            this.getEntryEffectValue(entryId, addPercentEffectKey),
            percentScaleBase,
        );
    }

    /** 计算排除局内词条后的冷却缩减结果 */
    protected buildBaseOnlyCooldownScaleValue(
        baseCooldown: number,
        entryId: number,
        includeCooldownReduce: boolean,
        includeSkillCooldown: boolean,
    ) {
        let baseReducePercent = 0;
        let baseFlatReduceValue = 0;
        if (includeCooldownReduce) {
            const entryReduceValue = this.getEntryEffectValue(entryId, 'addCooldownReduce');
            const entryReducePercent = this.getEntryEffectValue(entryId, 'addCooldownReducePct');
            baseReducePercent += this._coolDownReducePercent
                + this._timedEffectModifiers.coolDownReduceAddPercent
                - entryReducePercent;
            baseFlatReduceValue += this._coolDownReduce
                + this._timedEffectModifiers.coolDownReduceAddValue
                - entryReduceValue;
        }
        if (includeSkillCooldown) {
            baseReducePercent += this.skillCooldownPercent;
        }
        return baseCooldown
            - baseFlatReduceValue
            - baseCooldown * baseReducePercent / 100;
    }

    /** 计算仅由局内词条提供的冷却缩减结果 */
    protected buildEntryOnlyCooldownScaleValue(baseCooldown: number, entryId: number) {
        const reduceValue = this.getEntryEffectValue(entryId, 'addCooldownReduce');
        const reducePercent = this.getEntryEffectValue(entryId, 'addCooldownReducePct');
        return baseCooldown
            - reduceValue
            - baseCooldown * reducePercent / 100;
    }

    /** 应用冷却缩减上限，保留基础冷却的最小 1% */
    protected _applyCooldownReduceLimit(baseCooldown: number, finalCooldown: number) {
        const minimumCooldown = baseCooldown * (100 - MAX_COOLDOWN_REDUCE_PERCENT) / 100;
        return Math.max(minimumCooldown, finalCooldown);
    }

    /** 计算排除局内词条后的数量型最终值 */
    protected buildBaseOnlyFlatCountValue(baseValue: number, entryId: number, addEffectKey: string, addPercentEffectKey: string) {
        const totalAddValue = this.getTotalSkillEntryIndependentAddValue(addEffectKey);
        const totalAddPercent = this.getTotalSkillEntryIndependentAddPercent(addPercentEffectKey);
        const entryAddValue = this.getEntryEffectValue(entryId, addEffectKey);
        const entryAddPercent = this.getEntryEffectValue(entryId, addPercentEffectKey);
        return this._applyIntegerPercentBonus(
            baseValue,
            totalAddValue - entryAddValue,
            totalAddPercent - entryAddPercent,
        );
    }

    /** 计算仅由局内词条提供的数量型最终值 */
    protected buildEntryOnlyFlatCountValue(baseValue: number, entryId: number) {
        const entryLevelValue = this.getEntryLevelValue(entryId);
        if (entryLevelValue <= 0) {
            return baseValue;
        }
        return baseValue + Math.floor(entryLevelValue);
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
