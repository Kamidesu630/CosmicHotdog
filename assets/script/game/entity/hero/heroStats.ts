import type { WeaponFeatureKey } from '../../../model/weaponEquipmentFeatures';
import type { UnitController } from '../unit/unitController';
import { CharacterAttributeState } from '../../battle/attribute/characterAttributeState';
import type { AttributeKey } from '../../battle/attribute/attributeTypes';
import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { EntryLevelRuntime } from '../../../cfg/entryRuntimeData';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { HeroLevelRuntime, HeroRuntime } from '../../../cfg/heroRuntimeData';
import { GameOverReason } from '../../../model/combatData';
import { WeaponEntryLevelRuntime } from '../../../cfg/weaponEntryRuntimeData';
import { EffectApplyContext } from '../../battle/systems/battleEffectSystem/battleEffectSystem';
import { HeroHpBar } from '../../battle/ui/heroHpBar';
import { BattleAttributeStats } from '../common/battleAttributeStats';
import { buildShopUpgradeConfigList, getShopUpgradeLevelConfigByLevel, ShopUpgradeConfig } from '../../../cfg/shopUpgradeConfig';
import { BATTLE_ENTRY_SLOT_CAPACITY, BATTLE_WEAPON_SLOT_CAPACITY } from '../../battle/config/gameRulesConfig';
import { HeroController } from './heroController';
import { BattlePauseReason } from '../../battle/systems/battlePauseSystem';
import type { CityEntrySession } from '../../battle/ui/EntrySelect/cityEntrySession';
import { HeroWeapon } from './heroWeapon';
import type { BattleSkillRuntimeConfig } from '../../battle/systems/battleSkillSystem/skill/baseSkillConfig';
import { ColorAffixRuntime } from '../../../cfg/colorAffixRuntimeData';
import { ColorAffixController } from './colorAffixController';
import { EquipmentSetController } from './equipmentSetController';
import { getEquipmentSetAttributeEffects, resolveEquipmentSets } from '../../../model/equipmentSetRuntime';
import type { EquipmentSetRow } from '../../../model/equipmentData';

const { ccclass } = _decorator;

/** 等级升级弹窗延迟秒数 */
const LEVEL_UP_REWARD_WINDOW_DELAY_SECONDS = 0.5;

/** 直玩模式最低生命百分比 */
const DIRECT_PLAY_MIN_HEALTH_RATIO = 0.5;

/** 城市通用词条每级成长暂定。生命、速度、拾取为比例，护甲为固定值，暴击与暴伤为百分点。 */
const CITY_ATTRIBUTE_GROWTH = {
    maxHp: 0.1, armor: 10, moveSpeed: 0.05, critRate: 3, critDamage: 10, pickupRange: 0.1,
} as const;

/** 无敌受伤拦截器键 */
const INVINCIBLE_DAMAGE_BLOCKER_KEY = 'invincible';

/** 英雄回血反馈类型 */
enum HeroHealFeedbackType {
    /** 普通回血，仅显示血条 */
    NORMAL = 'normal',
    /** 自然回血，仅更新生命数值与低血量状态 */
    NATURAL = 'natural',
    /** 拾取生命回复道具，显示血条并播放回复特效 */
    HEAL_ITEM_PICKUP = 'healItemPickup',
}

/** 英雄受伤拦截器 */
export type HeroDamageBlocker = (
    damage: number,
    casterNode: Node | null,
    isCritical: boolean,
) => boolean;

/** 英雄数值护盾状态监听 */
export type HeroDamageShieldStateListener = (shieldValue: number) => void;

/**
 * HeroStats - 英雄数值/状态
 *
 * 用途
 * - 维护英雄经验、等级与基础战斗属性；
 * - 负责英雄血条显示与受击反馈；
 * - 继承通用属性底层，实现与怪物一致的 buff 结算。
 */
@ccclass('HeroStats')
export class HeroStats extends BattleAttributeStats {
    /** 当前战斗套装效果，仅在初始化装备快照时创建 */
    public equipmentSetEffects: EquipmentSetController;
    /** 当前已应用的套装常驻属性，用于换装时撤销旧贡献 */
    private _equipmentSetAttributes: ReturnType<typeof getEquipmentSetAttributeEffects> = [];
    /** 巡夜套装独立护盾，不覆盖技能限时护盾 */
    private _equipmentSetShield = 0;
    /** 本局锁定的普通怪物固定增伤 */
    private _talentMonsterDamageBonus = 0;
    /** 本局锁定的首领固定增伤 */
    private _talentBossDamageBonus = 0;
    /** 本局锁定的普通怪物固定减伤 */
    private _talentMonsterDamageReduction = 0;
    /** 本局锁定的首领固定减伤 */
    private _talentBossDamageReduction = 0;

    /** 根据目标种类取得本局天赋固定增伤 */
    public getTalentDamageBonus(isBoss: boolean) {
        return isBoss ? this._talentBossDamageBonus : this._talentMonsterDamageBonus;
    }

    /** 每局初始化一次天赋来源，不在命中时遍历配置 */
    private applyTalentAttributes() {
        /** 当前账号已进化的累计天赋 */
        const training = app.combatData.cityTraining;
        // 新训练与旧天赋互斥，暴击已换算为百分点。
        const values = app.combatData.useCityRifle && training ? training.totals : app.userModel.talent.totals;
        this._characterAttributes.begin('outGameUpgrade', -1000001);
        for (const key of ['attack', 'armor', 'maxHp', 'moveSpeed', 'critRate', 'critDamage'] as const) {
            this._characterAttributes.add(key, 'FLAT', values[key]);
        }
        this._characterAttributes.add('hpRegen', 'FLAT', values.healthRegen);
        this._characterAttributes.end();
        this._talentMonsterDamageBonus = values.monsterDamageBonus;
        this._talentBossDamageBonus = values.bossDamageBonus;
        this._talentMonsterDamageReduction = values.monsterDamageReduction;
        this._talentBossDamageReduction = values.bossDamageReduction;
    }

    /** 应用彩词条的立即生效属性 */
    public applyColorAffix(colorAffixRuntime: ColorAffixRuntime) {
        const effectList: EffectRuntime[] = [];
        const paramList = colorAffixRuntime.paramList;
        if (colorAffixRuntime.effectKey === 'glassCannon') {
            effectList.push(this.buildColorAffixEffect('addMaxHpPct', paramList[1]));
        }
        else if (colorAffixRuntime.effectKey === 'dionysusGene') {
            effectList.push(this.buildColorAffixEffect('addMaxHpPct', paramList[1]));
        }
        else if (colorAffixRuntime.effectKey === 'marathonChampion') {
            effectList.push(this.buildColorAffixEffect('addMoveSpeedPct', paramList[0]));
        }
        else if (colorAffixRuntime.effectKey === 'tapDance') {
            effectList.push(this.buildColorAffixEffect('addMaxHpPct', paramList[1]));
            effectList.push(this.buildColorAffixEffect('addMoveSpeedPct', paramList[2]));
            effectList.push(this.buildColorAffixEffect('addCooldownReducePct', paramList[3]));
            const scaleRatio = 1 + paramList[0] / 100;
            this.node.setScale(this.node.scale.x * scaleRatio, this.node.scale.y * scaleRatio, this.node.scale.z);
        }
        else if (colorAffixRuntime.effectKey === 'ultimateAcceleration') {
            effectList.push(this.buildColorAffixEffect('addCooldownReducePct', paramList[0]));
        }
        else if (colorAffixRuntime.effectKey === 'heavyHitter') {
            effectList.push(this.buildColorAffixEffect('addCooldownReducePct', paramList[1]));
        }
        if (effectList.length > 0) {
            app.combatData.battleEffectSystem.applyEffectList(effectList, {
                sourceType: 'colorAffix',
                sourceId: colorAffixRuntime.affixId,
                casterNode: this.node,
            }, this.node);
        }
        const colorAffixController = this.node.addComponent(ColorAffixController);
        colorAffixController.activate(colorAffixRuntime);
    }

    /** 构建彩词条属性效果 */
    private buildColorAffixEffect(effectKey: string, value: number): EffectRuntime {
        return { effectId: 0, name: '彩词条属性', effectKey: effectKey, value: value, duration: 0 };
    }
    /** 词条槽固定总上限 */
    public static readonly MAX_ENTRY_TYPE_COUNT: number = BATTLE_ENTRY_SLOT_CAPACITY;

    /** 武器槽固定总上限 */
    public static readonly MAX_WEAPON_TYPE_COUNT: number = BATTLE_WEAPON_SLOT_CAPACITY;

    /** 英雄数据 */
    heroData: HeroRuntime;

    /** 轻装上阵对结算后移速生效，读档和换装均不累乘。 */
    public get speed() {
        return app.combatData.cityHeroId === 1 ? super.speed * 1.15 : super.speed;
    }

    /** 当前穿戴武器的定向技能增伤索引，局内换装原地更新 */
    private _weaponSkillDamageBonuses: ReadonlyMap<number, number> = new Map();

    /** 武器专属随机效果索引，换装时由武器服务原地更新 */
    private _weaponEquipmentEffects: ReadonlyMap<number, Readonly<Partial<Record<WeaponFeatureKey, number>>>> = new Map();

    /** 当前技能没有穿戴武器效果时正常返回零 */
    public readWeaponEquipmentEffect(skillId: number, key: WeaponFeatureKey) {
        /** 技能对应的专属效果 */
        const effects = this._weaponEquipmentEffects.get(skillId);
        if (effects === undefined) return 0;
        /** 该种特性未被抽中时没有加成 */
        const value = effects[key];
        return value === undefined ? 0 : value;
    }

    /** 在施法快照中合并装备增伤，命中时不重复计算 */
    public buildSkillDamageEffect(skillRuntimeConfig: BattleSkillRuntimeConfig, damagePercent: number) {
        /** 原有攻击、暴击及普通增伤快照 */
        const effect = super.buildSkillDamageEffect(skillRuntimeConfig, damagePercent);
        /** 当前技能专属的装备增伤 */
        const bonus = this._weaponSkillDamageBonuses.get(skillRuntimeConfig.skillId);
        /** 旧技能暴击按来源单独计算，不经过角色属性读取入口，城市加成在发射时合入一次。 */
        const entries = app.combatData.cityEntries;
        /** 技能暴击使用独立基础池，和角色面板各读一次同一局的百分点。 */
        const training = app.combatData.useCityRifle && app.combatData.cityTraining;
        if (!training && !entries && (bonus === undefined || bonus === 0)) return effect;
        effect.skillDamageSnapshot = Object.freeze({ ...effect.skillDamageSnapshot,
            bonusPercent: effect.skillDamageSnapshot.bonusPercent + (bonus ?? 0),
            critRate: effect.skillDamageSnapshot.critRate + (training ? training.totals.critRate : 0)
                + (entries ? CITY_ATTRIBUTE_GROWTH.critRate * entries.level('common-04') : 0),
            critDamage: effect.skillDamageSnapshot.critDamage + (training ? training.totals.critDamage : 0)
                + (entries ? CITY_ATTRIBUTE_GROWTH.critDamage * entries.level('common-05') : 0),
        });
        return effect;
    }

    /** 英雄当前经验 */
    private experience: number = 0;

    /** 本局累计获得经验总数 */
    private totalBattleExperience: number = 0;

    /** 升级下一级经验 */
    private nextLevelExp: number = 0;

    /** 当前等级 */
    private level: number = 1;

    /** 当前经验组最大等级 */
    private maxLevel: number = 1;

    /** 本局可获得的词条组上限 */
    public entryTypeLimit: number = 6;

    /** 本局可获得的武器词条组上限 */
    public weaponEntryTypeLimit: number = 5;

    /** 词条栏固定总槽位数 */
    public entryTypeCapacity: number = HeroStats.MAX_ENTRY_TYPE_COUNT;

    /** 武器栏固定总槽位数 */
    public weaponEntryTypeCapacity: number = HeroStats.MAX_WEAPON_TYPE_COUNT;

    /** 使用的经验组 */
    private expGroupList: HeroLevelRuntime[] = [];

    /** 受击闪红动画 */
    private _flashRed: Animation = null;

    /** 血条激活节点 */
    public hpUiNode: { node: Node, script: HeroHpBar } = null;

    /** 玩家血条是否正在从对象池创建 */
    private _isCreatingHpUi: boolean = false;

    /** 血条定位挂点缓存 */
    private _hpPosNode: Node = null;

    /** 是否已经处理过死亡 */
    private _isDead: boolean = false;

    /** 是否正在初始化英雄属性，初始化期间不触发血量表现 */
    private _isInitializingHeroAttribute: boolean = false;

    /** 当前回血是否隐藏血条反馈 */
    private _isHpFeedbackHidden: boolean = false;

    /** 每秒自然生命回复值 */
    private _naturalHpRegen: number = 0;

    /** 上次完成自然回复结算的战斗整秒数 */
    private _lastNaturalHpRegenSecond: number = 0;

    /** 英雄已拥有词条等级索引 */
    private _entryLevelMap: Map<number, number> = new Map();

    /** 英雄词条状态位索引 */
    private _entryStatusSlotMap: Map<number, number> = new Map();

    /** 状态位对应词条索引 */
    private _statusSlotEntryMap: Map<number, number> = new Map();

    /** 词条效果键值缓存 */
    private _entryEffectValueMap: Map<number, Map<string, number>> = new Map();

    /** 词条主数值缓存 */
    private _entryLevelValueMap: Map<number, number> = new Map();

    /** 局外等效词条效果缓存 */
    private _outGameEntryEffectValueMap: Map<number, Map<string, number>> = new Map();

    /** 局外等效词条主数值缓存 */
    private _outGameEntryLevelValueMap: Map<number, number> = new Map();

    /** 玩家死亡世界坐标缓存 */
    private _heroDeathWorldPosition: Vec3 = new Vec3();

    /** 最近一次伤害的施法者节点 */
    private _lastDamageCasterNode: Node = null;

    /** 最近一次伤害的技能来源编号 */
    private _lastDamageSourceId: number = 0;

    /** 受伤拦截器映射 */
    private _damageBlockerMap: Map<string, HeroDamageBlocker> = new Map();

    /** 无敌剩余秒数 */
    private _invincibleRemainSeconds: number = 0;

    /** 当前数值护盾剩余吸收值 */
    private _damageShieldRemainValue: number = 0;

    /** 当前数值护盾剩余秒数，-1 表示无限持续 */
    private _damageShieldRemainSeconds: number = 0;

    /** 数值护盾状态监听映射 */
    private _damageShieldStateListenerMap: Map<string, HeroDamageShieldStateListener> = new Map();


    constructor() {
        super();
        this.views['hpPos'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    /** 初始化各项脚本 */
    public addListener() {
        this.initHeroAttribute();
    }

    /** 英雄必须完成属性初始化，缺失状态直接暴露结构错误。 */
    protected readCharacterAttribute(key: AttributeKey, legacyValue: number) {
        /** 每次从原角色结算值派生，换装与恢复不再逐级累加。 */
        const value = this.requireCharacterAttributes().get(key);
        /** 非城市局没有新词条池。 */
        const entries = app.combatData.cityEntries;
        if (!entries) return value;
        switch (key) {
            case 'maxHp': return value * (1 + CITY_ATTRIBUTE_GROWTH.maxHp * entries.level('common-01'));
            case 'armor': return value + CITY_ATTRIBUTE_GROWTH.armor * entries.level('common-02');
            case 'moveSpeed': return value * (1 + CITY_ATTRIBUTE_GROWTH.moveSpeed * entries.level('common-03'));
            case 'critRate': return value + CITY_ATTRIBUTE_GROWTH.critRate * entries.level('common-04');
            case 'critDamage': return value + CITY_ATTRIBUTE_GROWTH.critDamage * entries.level('common-05');
            case 'pickupRange': return value * (1 + CITY_ATTRIBUTE_GROWTH.pickupRange * entries.level('common-06'));
            default: return value;
        }
    }

    /** 生命强化仅提高上限并刷新血条，不治疗或改变存档的当前生命。 */
    public refreshCityEntry(id: string) {
        if (id === 'common-01') this.onCurrentHealthChanged();
        if (id === 'SG-02' || id === 'SMG-01' || id === 'MG-01') this.getHeroWeapon().magazine.refreshCityCapacity();
    }

    /** 返回独立的待选快照，读取时不重抽，也不暴露可修改的局内对象。 */
    public get cityEntryState() {
        /** 当前对局的成长记录。 */
        const entries = app.combatData.cityEntries;
        return entries ? { ...entries.snapshot(), revision: entries.revision, rerollsLeft: entries.rerollsLeft } : null;
    }

    /** 运行中单选和选牌窗口共用本局身份、手牌及暂停校验。 */
    public canSelectCityEntry(revision: number, handSession?: CityEntrySession) {
        /** 仅允许当前战斗的英雄提交已发出的选项。 */
        const data = app.combatData;
        if (handSession ? handSession !== data.cityEntries || !data.battlePauseSystem.hasOnlyReason(BattlePauseReason.CITY_ENTRY)
            : !app.commonModel.gameStatus) return false;
        return data.useCityRifle && !!data.cityEntries && data.heroData.stats === this && data.isBattleFlowActive
            && !this._isDead && this.currentHp > 0 && data.gameOverReason === GameOverReason.NONE
            && !data.isBattleTransitionPlaying && !app.battleSaveSystem.hasPendingResume
            && revision === data.cityEntries.revision;
    }

    /** 刷新和提交都令旧牌失效，不能用已得等级总数标识轮次。 */
    public selectCityEntry(id: string, revision: number, handSession?: CityEntrySession) {
        if (!this.canSelectCityEntry(revision, handSession) || !app.combatData.cityEntries.choose(id, revision)) return false;
        this.refreshCityEntry(id);
        return true;
    }

    /** 获取已初始化的英雄属性计算状态。 */
    private requireCharacterAttributes() {
        if (this._characterAttributes === null) throw new Error('[HeroStats] 统一属性尚未初始化');
        return this._characterAttributes;
    }

    /** 英雄经验按局外、局内两层计算，最终一次取整。 */
    public calculateExperienceGain(exp: number) {
        return this.requireCharacterAttributes().calculateGain('expGain', exp);
    }

    /** 英雄金币按局外、局内两层计算，最终一次取整。 */
    public calculateGoldGain(gold: number) {
        return this.requireCharacterAttributes().calculateGain('goldGain', gold);
    }

    /** 临时效果持续时间由目标当前百分比总和修正，沿用既有采样时机。 */
    public buildTimedEffectDuration(baseDuration: number) {
        if (baseDuration <= 0) return baseDuration;
        /** 目标持续百分比直接加算，不再次分层乘算 */
        const modifiers = this.requireCharacterAttributes().getSkillModifiers('duration', true, [], true);
        if (modifiers.flat !== 0) throw new Error('[技能属性] 固定持续秒数需先迁移为百分比');
        return Math.max(0, baseDuration * (1 + modifiers.percent / 100));
    }

    /** 主动技能倒计时速度读取各来源直接加算的百分比。 */
    public get skillCooldownPercent() {
        return this.requireCharacterAttributes().getSkillModifiers('activeCooldownSpeed', true, [], true).percent;
    }

    /** 初始化英雄属性 */
    public initHeroAttribute() {
        this._isInitializingHeroAttribute = true;
        this._characterAttributes = null;
        this.cacheHpPosNode();
        this._isDead = false;
        this.syncBattleSlotLimit();
        this._baseAttack = this.heroData.baseAttack;
        this._baseCritRate = this.heroData.baseCritRate;
        this._baseCritDamage = this.heroData.baseCritDamage;
        this._size = this.heroData.size;
        this._baseArmor = this.heroData.armor;
        this._baseSpeed = this.heroData.speed;
        this._baseMaxHealth = this.heroData.health;
        this._basePickupRadius = this.heroData.pickupRadius;
        this._naturalHpRegen = this.heroData.hpRegen;
        this._lastNaturalHpRegenSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        this._resetBattleAttributeState();
        /** 英雄配置基础值不混入装备与养成，按来源进入独立计算器。 */
        this._characterAttributes = new CharacterAttributeState({
            attack: this._baseAttack, critRate: this._baseCritRate, critDamage: this._baseCritDamage,
            armor: this._baseArmor, moveSpeed: this._baseSpeed, maxHp: this._baseMaxHealth,
            pickupRange: this._basePickupRadius, hpRegen: this._naturalHpRegen,
            attackInterval: this._baseAttackInterval, attackRange: this._baseAttackRange, skillRange: this._baseSkillRange,
        });
        /** 当前出战角色的装备基础加成，重置后只应用一次 */
        const equipment = app.combatData.battleEquipment.getHeroAttributes(app.userModel.useHeroId);
        this._characterAttributes.setEquipment(equipment);
        /** 当前装备激活的套装快照 */
        const sets = resolveEquipmentSets(app.combatData.battleEquipment, app.userModel.useHeroId,
            app.dataConfig.getTable<Record<string, EquipmentSetRow>>('equipmentSetData'));
        this.equipmentSetEffects = new EquipmentSetController(this, sets);
        this._equipmentSetAttributes = [];
        this.applyEquipmentSetAttributes(getEquipmentSetAttributeEffects(sets));
        this._equipmentSetShield = 0;
        this.applyTalentAttributes();
        this._baseAttack += equipment.attack;
        this._baseArmor += equipment.armor;
        this._baseMaxHealth += equipment.maxHp;
        this._baseSpeed += equipment.moveSpeed;
        this._baseCritRate += equipment.critRate;
        this._baseCritDamage += equipment.critDamage;
        this._outGameEntryEffectValueMap.clear();
        this._outGameEntryLevelValueMap.clear();
        this._currentHealth = this.maxHealth;
        this.applyOutGameAttributeUpgrade();
        this._currentHealth = this.maxHealth;

        this.expGroupList = app.heroRuntimeData.getHeroLevelRuntimeList(this.heroData.expGroupId);
        this.level = 1;
        this.experience = 0;
        this.totalBattleExperience = 0;
        this.maxLevel = this.expGroupList[this.expGroupList.length - 1].level;
        this.nextLevelExp = this.expGroupList[this.level - 1].needExp;
        this._entryLevelMap.clear();
        this._entryStatusSlotMap.clear();
        this._statusSlotEntryMap.clear();
        this._entryEffectValueMap.clear();
        this._entryLevelValueMap.clear();
        this._damageBlockerMap.clear();
        this._damageShieldStateListenerMap.clear();
        this._invincibleRemainSeconds = 0;
        this._damageShieldRemainValue = 0;
        this._damageShieldRemainSeconds = 0;
        this._isInitializingHeroAttribute = false;
        this.initializeHeroWeapon();
        this.updateExperience(0);
    }

    /** 同步本局槽位上限 */
    private syncBattleSlotLimit() {
        /** 当前玩家解锁词条槽数量 */
        const unlockedAttributeSlot = app.userModel.unlockedAttributeSlot;
        /** 当前玩家解锁武器槽数量 */
        const unlockedWeaponSlot = app.userModel.unlockedWeaponSlot;
        this.entryTypeLimit = Math.max(0, Math.min(this.entryTypeCapacity, unlockedAttributeSlot | 0));
        this.weaponEntryTypeLimit = Math.max(0, Math.min(this.weaponEntryTypeCapacity, unlockedWeaponSlot | 0));
    }

    /** 只替换装备及套装来源，保留局内等级、技能、词条和当前生命，不因换装回血 */
    public refreshEquipmentAttributes() {
        /** 换装前实际生命值，卸下生命装备时限制到新的上限 */
        const health = this._currentHealth;
        /** 当前穿戴的全部基础属性 */
        const equipment = app.combatData.battleEquipment.getHeroAttributes(app.userModel.useHeroId);
        this.requireCharacterAttributes().setEquipment(equipment);
        /** 当前实际激活的套装组合 */
        const sets = resolveEquipmentSets(app.combatData.battleEquipment, app.userModel.useHeroId,
            app.dataConfig.getTable<Record<string, EquipmentSetRow>>('equipmentSetData'));
        this.applyEquipmentSetAttributes(getEquipmentSetAttributeEffects(sets));
        if (this.equipmentSetEffects.replaceSets(sets)) this._equipmentSetShield = 0;
        this._baseAttack = this.heroData.baseAttack + equipment.attack;
        this._baseArmor = this.heroData.armor + equipment.armor;
        this._baseMaxHealth = this.heroData.health + equipment.maxHp;
        this._baseSpeed = this.heroData.speed + equipment.moveSpeed;
        this._baseCritRate = this.heroData.baseCritRate + equipment.critRate;
        this._baseCritDamage = this.heroData.baseCritDamage + equipment.critDamage;
        this.getHeroWeapon().setEquipmentLoadout(app.combatData.battleEquipment.getWeaponLoadout(app.userModel.useHeroId));
        this.weaponEquipmentVersion += 1;
        this._currentHealth = Math.min(health, this.maxHealth);
        this.onCurrentHealthChanged();
    }

    /** 在同一来源事务中撤销旧套装并应用新套装，同时维护既有技能快照字段 */
    private applyEquipmentSetAttributes(effects: ReturnType<typeof getEquipmentSetAttributeEffects>) {
        /** 新旧套装共用现有属性接口，暴击等旧技能字段同步更新 */
        const apply = (effect: { key: string; value: number }, direction: number) => {
            /** 本次增量，撤销时为负数 */
            const value = effect.value * direction;
            switch (effect.key) {
                case 'addArmorPct': this.addArmorPercent(value); break;
                case 'addAttackPct': this.addAttackPercent(value); break;
                case 'addHealthRegenPct': this.addNaturalHpRegenPercent(value); break;
                case 'addMaxHpPct': this._characterAttributes.add('maxHp', 'ADD_PERCENT', value); break;
                case 'addCritRate': this.addCritRate(value); break;
                case 'addCritDamage': this.addCritDamage(value); break;
                default: throw new Error(`[HeroStats] 未支持的套装常驻属性: ${effect.key}`);
            }
        };
        this._characterAttributes.begin('outGameUpgrade', -1000002);
        for (const effect of this._equipmentSetAttributes) apply(effect, -1);
        for (const effect of effects) apply(effect, 1);
        this._characterAttributes.end();
        this._equipmentSetAttributes = effects;
    }

    /**应用局外属性购买加成*/
    private applyOutGameAttributeUpgrade() {
        /** 当前角色累计进阶效果，与局外预览共用数值 */
        const starEffects = app.heroDataSystem.getHeroStarEffects(app.userModel.useHeroId);
        app.combatData.battleEffectSystem.applyEffectList(starEffects.map(effect => ({
            effectId: 0, name: '角色进阶', effectKey: effect.key, value: effect.value, duration: 0,
        })), { sourceType: 'outGameUpgrade', sourceId: -app.userModel.useHeroId, casterNode: this.node }, this.node);
        /**属性商店完整配置列表*/
        const shopUpgradeConfigList = buildShopUpgradeConfigList(app.dataConfig);

        for (let i = 0; i < shopUpgradeConfigList.length; i++) {
            /**当前属性商店配置*/
            const config = shopUpgradeConfigList[i];
            if (!app.heroDataSystem.hasAvailableShopUpgradeEntryKey(config.entryKey)) {
                continue;
            }
            /**当前英雄该属性已购买等级*/
            const currentLevel = app.heroDataSystem.getCurrentHeroAttributeUpgradeLevel(config.entryKey);
            if (currentLevel <= 0) {
                continue;
            }

            /**当前等级总加成值*/
            const finalValue = getShopUpgradeLevelConfigByLevel(config, currentLevel).value;
            const outGameEffectList = this.buildOutGameEffectRuntimeList(config, finalValue);
            for (let effectIndex = 0; effectIndex < outGameEffectList.length; effectIndex++) {
                /** 当前局外效果 */
                const outGameEffect = outGameEffectList[effectIndex];
                this.collectOutGameEntryEquivalentValue(config.configId, outGameEffect);
            }
            /** 当前养成项的局外来源上下文 */
            const effectContext: EffectApplyContext = {
                sourceType: 'outGameUpgrade', sourceId: config.configId, casterNode: this.node,
            };
            app.combatData.battleEffectSystem.applyEffectList(outGameEffectList, effectContext, this.node);
        }
    }

    /**收集局外加成对应的词条等效数值*/
    private collectOutGameEntryEquivalentValue(entryId: number, effectRuntime: EffectRuntime) {
        /** 局外词条编号 */
        const safeEntryId = entryId;
        if (safeEntryId === 9) {
            this._outGameEntryLevelValueMap.set(safeEntryId, Math.floor(effectRuntime.value));
            return;
        }

        let effectValueMap = this._outGameEntryEffectValueMap.get(safeEntryId);
        if (effectValueMap === undefined) {
            effectValueMap = new Map<string, number>();
            this._outGameEntryEffectValueMap.set(safeEntryId, effectValueMap);
        }
        effectValueMap.set(effectRuntime.effectKey, effectRuntime.value);
    }

    /** 构建单项局外加成对应的效果运行时数据列表 */
    private buildOutGameEffectRuntimeList(config: ShopUpgradeConfig, value: number) {
        /** 效果编号列表 */
        const effectIdList = Array.isArray(config.effectId) ? config.effectId : [config.effectId];
        if (effectIdList.length <= 0) {
            throw new Error(`[HeroStats] 局外属性未配置效果编号: entryKey=${config.entryKey}`);
        }

        /** 局外效果运行时数据列表 */
        const effectRuntimeList: EffectRuntime[] = [];
        for (let i = 0; i < effectIdList.length; i++) {
            /** 当前效果编号 */
            const effectId = effectIdList[i];
            /** 当前局外效果模板 */
            const effectTemplate = app.effectRuntimeData.getEffectRuntime(effectId);
            effectRuntimeList.push({
                effectId: effectTemplate.effectId,
                name: effectTemplate.name,
                effectKey: effectTemplate.effectKey,
                value: value,
                duration: effectTemplate.duration,
            });
        }
        return effectRuntimeList;
    }

    /** 判断玩家是否升级 */
    public checkLevelUp() {
        if (!app.combatData.isEndlessMode && this.level >= this.maxLevel) {
            this.experience = 0;
            this.nextLevelExp = 0;
            app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
            return;
        }
        if (this.experience < this.nextLevelExp) {
            return;
        }
        // 无尽超过经验表末级后继续使用末档经验需求，保留持续升级选词条入口。
        const expGroup = this.expGroupList[app.combatData.isEndlessMode ? Math.min(this.level, this.maxLevel - 1) : this.level];
        this.level += 1;
        this.experience -= this.nextLevelExp;
        if (!app.combatData.isEndlessMode && this.level >= this.maxLevel) {
            this.experience = 0;
            this.nextLevelExp = 0;
        }
        else {
            this.nextLevelExp = expGroup.needExp;
        }
        app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
        // 先保留待选机会，后续监听者读取时已与等级一致，不触发旧奖励暂停。
        if (app.combatData.cityEntries) app.combatData.cityEntries.onLevelUp(this.level);
        app.notification.emit(AppEventType.HERO_LEVEL_UP_EVENT, this.level);
        app.audioMgr.playHeroLevelUpClip();
        app.taskSystem.recordTaskProgressByMax('heroLevel', this.heroData.key, this.level);
        // 教程和城市试验局正常升级，不为旧奖励窗口暂停战斗。
        if (app.combatData.mapId !== 0 && !app.combatData.useCityRifle) {
            this.scheduleOnce(() => {
                app.combatData.battlePauseSystem.pause(BattlePauseReason.REWARD);
                app.notification.emit(AppEventType.TRIGGER_REWARD_THREE_EVENT, '等级升级奖励');
            }, LEVEL_UP_REWARD_WINDOW_DELAY_SECONDS);
        }
    }

    /** 更新经验值 */
    public updateExperience(exp: number, count = 1) {
        if (!app.combatData.isEndlessMode && this.level >= this.maxLevel) {
            this.experience = 0;
            this.nextLevelExp = 0;
            app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
            return;
        }
        /** 逐件取整后合计的经验，保持原有收益语义。 */
        const finalExp = (exp > 0 ? this.calculateExperienceGain(exp) : exp) * count;
        this.experience += finalExp;
        if (finalExp > 0) {
            this.totalBattleExperience += finalExp;
        }
        app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
        this.checkLevelUp();
        // 城市聚合拾取可能一次跨多级。逐级入队，避免存档恢复时截掉超出本级的经验。
        while (this.nextLevelExp > 0 && this.experience >= this.nextLevelExp
            && this.level < this.maxLevel && app.combatData.cityEntries) {
            this.checkLevelUp();
        }
    }

    /** 续局生命值已包含此前的自然回复，不能重算存档前的整秒。 */
    public restoreBattleHealth(hp: number, elapsedSeconds: number) {
        this.currentHp = hp;
        this._lastNaturalHpRegenSecond = Math.floor(elapsedSeconds);
    }

    /** 恢复局内存档的等级与经验，不触发升级奖励 */
    public restoreBattleExperience(level: number, experience: number, totalBattleExperience: number) {
        const safeLevel = level | 0;
        if (safeLevel <= 0 || (!app.combatData.isEndlessMode && safeLevel > this.maxLevel)) {
            throw new Error(`[HeroStats] 恢复等级非法: level=${level}`);
        }
        if (!Number.isFinite(experience) || experience < 0) {
            throw new Error(`[HeroStats] 恢复经验非法: experience=${experience}`);
        }
        if (!Number.isFinite(totalBattleExperience) || totalBattleExperience < 0) {
            throw new Error(`[HeroStats] 恢复累计经验非法: totalBattleExperience=${totalBattleExperience}`);
        }

        this.level = safeLevel;
        this.totalBattleExperience = totalBattleExperience;
        if (!app.combatData.isEndlessMode && this.level >= this.maxLevel) {
            this.experience = 0;
            this.nextLevelExp = 0;
        }
        else {
            const nextLevelExp = this.expGroupList[app.combatData.isEndlessMode
                ? Math.min(this.level - 1, this.maxLevel - 1) : this.level - 1].needExp;
            if (experience >= nextLevelExp) {
                throw new Error(`[HeroStats] 恢复经验超过当前等级上限: level=${this.level}, experience=${experience}`);
            }
            this.experience = experience;
            this.nextLevelExp = nextLevelExp;
        }
        app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
    }

    /** 重置英雄状态 */
    public resetStats() {
        this.currentHp = this.maxHealth;
        this._isDead = false;
        this._invincibleRemainSeconds = 0;
        this._damageShieldRemainValue = 0;
        this._equipmentSetShield = 0;
        this._damageShieldRemainSeconds = 0;
        this.notifyDamageShieldStateChanged();
        this.refreshDamageShieldUi();
        this._lastNaturalHpRegenSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        this.unregisterDamageBlocker(INVINCIBLE_DAMAGE_BLOCKER_KEY);
        const heroController = this.node.getComponent(HeroController);
        heroController.resetAfterRevive();
    }

    /** 开启无敌，重复触发时保留更长的剩余时间 */
    public startInvincible(durationSeconds: number) {
        if (!Number.isFinite(durationSeconds)) {
            throw new Error(`[HeroStats] 无敌时长非法: durationSeconds=${durationSeconds}`);
        }
        if (durationSeconds <= 0) {
            throw new Error(`[HeroStats] 无敌时长必须大于0: durationSeconds=${durationSeconds}`);
        }
        this._invincibleRemainSeconds = Math.max(this._invincibleRemainSeconds, durationSeconds);
        this.registerDamageBlocker(
            INVINCIBLE_DAMAGE_BLOCKER_KEY,
            this.blockInvincibleDamage.bind(this),
        );
    }

    /** 覆盖当前数值护盾 */
    public applyDamageShield(shieldValue: number, durationSeconds: number) {
        if (!Number.isFinite(shieldValue) || shieldValue < 0) {
            throw new Error(`[HeroStats] 护盾值非法: shieldValue=${shieldValue}`);
        }
        if (!Number.isFinite(durationSeconds) || durationSeconds < -1 || durationSeconds === 0) {
            throw new Error(`[HeroStats] 护盾持续时间非法: durationSeconds=${durationSeconds}`);
        }
        this._damageShieldRemainValue = shieldValue;
        this._damageShieldRemainSeconds = durationSeconds;
        this.notifyDamageShieldStateChanged();
        this.refreshDamageShieldUi();
    }

    /** 获取当前数值护盾值 */
    public get damageShieldRemainValue() {
        return this._damageShieldRemainValue;
    }

    /** 叠加套装永久护盾，达到上限后不影响其他来源护盾 */
    public addEquipmentSetShield(value: number, cap: number) {
        this._equipmentSetShield = Math.min(cap, this._equipmentSetShield + value);
        this.refreshDamageShieldUi();
    }

    /** 血条显示技能护盾与套装护盾之和 */
    private get totalDamageShield() {
        return this._damageShieldRemainValue + this._equipmentSetShield;
    }

    /** 注册数值护盾状态监听 */
    public registerDamageShieldStateListener(listenerKey: string, listener: HeroDamageShieldStateListener) {
        if (listenerKey.trim().length <= 0) {
            throw new Error('[HeroStats] 数值护盾状态监听键不能为空');
        }
        this._damageShieldStateListenerMap.set(listenerKey, listener);
    }

    /** 注销数值护盾状态监听 */
    public unregisterDamageShieldStateListener(listenerKey: string) {
        this._damageShieldStateListenerMap.delete(listenerKey);
    }

    /** 受到伤害 */
    public takeDamage(damage: number, casterNode?: Node, isCritical: boolean = false, sourceId: number = 0) {
        /** 原始正伤害先记录，天赋减伤到零后仍可执行最低伤害规则。 */
        const hasEffectiveHit = damage > 0;
        if (this._isDead) {
            return 0;
        }
        if (app.combatData.isEnemyRetreating || this.isInvincibleActive()) {
            return 0;
        }
        if (damage > 0 && casterNode !== undefined && casterNode !== null) {
            this.equipmentSetEffects.onAttacked(casterNode);
        }
        /** 无施法者的环境伤害不参与怪物天赋减伤 */
        if (casterNode !== undefined && casterNode !== null) {
            /** 伤害来源可能已随跨帧弹丸销毁，只处理仍在注册表中的敌方单位 */
            const source = app.combatData.unitRegistrySystem.getUnitByNode(casterNode);
            if (source !== null && source.campId === 2) {
                damage = Math.max(0, damage - ((source.controller as UnitController).unitType === 'boss'
                    ? this._talentBossDamageReduction : this._talentMonsterDamageReduction));
            }
        }
        /** 固定减伤后依次结算护甲、独立免伤，护盾吸收的是实际伤害 */
        /** 金刚符箓只进入一次减伤，护盾在最低伤害之后吸收。 */
        const takenDamage = this.calculateTakenDamage(damage) * (app.combatData.battleBuffs.includes(20011) ? 0.8 : 1);
        /** 最低有效伤害由一换算为十，护盾吸收的是同一次结算后的实际伤害。 */
        const shieldDamage = this.consumeDamageShield(hasEffectiveHit ? Math.max(10, takenDamage) : takenDamage);
        if (shieldDamage <= 0) {
            return 0;
        }
        const damageBlockerList = Array.from(this._damageBlockerMap.values());
        for (let i = 0; i < damageBlockerList.length; i++) {
            const hasBlockedDamage = damageBlockerList[i](shieldDamage, casterNode || null, isCritical);
            if (hasBlockedDamage) {
                return 0;
            }
        }
        this._lastDamageCasterNode = casterNode || null;
        this._lastDamageSourceId = sourceId;
        /** 护盾和阻挡后直接扣血，不重复应用护甲与免伤 */
        const finalDamage = this.applyHealthDamage(shieldDamage, isCritical);
        if (finalDamage > 0) {
            app.notification.emit(AppEventType.HERO_HIT_FLASH_RED_EVENT);
            this.playHeroHurtAudio(casterNode);
        }
        return finalDamage;
    }

    /** 获取受击结算后的最低生命值 */
    protected getMinimumHealthAfterDamage() {
        if (app.directPlayMgr.isActive) {
            return this.maxHealth * DIRECT_PLAY_MIN_HEALTH_RATIO;
        }
        return 0;
    }

    /** 敌方单位造成实际伤害时播放角色受击音效。 */
    private playHeroHurtAudio(casterNode: Node | undefined) {
        if (casterNode !== undefined) {
            /** 当前伤害来源单位运行时数据。 */
            const casterRuntime = app.combatData.unitRegistrySystem.getUnitByNode(casterNode);
            if (casterRuntime !== null && casterRuntime.campId === 2) {
                app.audioMgr.playHeroHurtClip();
            }
        }
    }

    /** 按敌方技能效果直接处决英雄，并记录致死来源 */
    public executeByEnemySkill(casterNode: Node, sourceId: number) {
        this._lastDamageCasterNode = casterNode;
        this._lastDamageSourceId = sourceId;
        this.currentHp = 0;
    }

    /** 回复生命值 */
    public heal(amount: number, healFeedbackType: HeroHealFeedbackType = HeroHealFeedbackType.NORMAL) {
        if (this._isDead) {
            return;
        }
        /** 回复前生命值 */
        const previousHp = this.currentHp;
        this._isHpFeedbackHidden = healFeedbackType === HeroHealFeedbackType.NATURAL;
        try {
            super.heal(amount);
        }
        finally {
            this._isHpFeedbackHidden = false;
        }
        /** 本次实际回复生命值 */
        const actualHeal = this.currentHp - previousHp;
        if (healFeedbackType !== HeroHealFeedbackType.HEAL_ITEM_PICKUP) {
            return;
        }
        app.notification.emit(AppEventType.HERO_HEAL_EVENT, actualHeal);
    }

    /** 拾取生命回复道具时回复生命值 */
    public healByHealItemPickup(amount: number) {
        this.heal(amount, HeroHealFeedbackType.HEAL_ITEM_PICKUP);
    }

    /** 获取每秒自然生命回复值 */
    public get naturalHpRegen(): number {
        return this.readCharacterAttribute('hpRegen', 0);
    }

    /** 叠加每秒自然生命回复固定值 */
    public addNaturalHpRegen(addValue: number) {
        this.recordCharacterAttribute('hpRegen', 'FLAT', addValue);
    }

    /** 叠加自然生命回复百分比 */
    public addNaturalHpRegenPercent(addPercent: number) {
        this.recordCharacterAttribute('hpRegen', 'ADD_PERCENT', addPercent);
    }

    /** 根据战斗逻辑时间结算自然生命回复 */
    private updateNaturalHpRegen() {
        /** 当前战斗整秒数 */
        const currentBattleSecond = Math.floor(app.combatData.battleTimeSystem.elapsedSeconds);
        /** 自上次结算以来经过的完整秒数 */
        const elapsedRegenSeconds = currentBattleSecond - this._lastNaturalHpRegenSecond;
        if (elapsedRegenSeconds <= 0) {
            return;
        }
        this._lastNaturalHpRegenSecond = currentBattleSecond;
        const naturalHpRegen = this.naturalHpRegen;
        if (this._isDead || naturalHpRegen <= 0) {
            return;
        }
        this.heal(naturalHpRegen * elapsedRegenSeconds, HeroHealFeedbackType.NATURAL);
    }

    /** 获取当前经验 */
    public get currentExperience(): number {
        return this.experience;
    }

    /** 获取本局累计获得经验总数 */
    public get currentTotalBattleExperience(): number {
        return this.totalBattleExperience;
    }

    /** 获取下一级升级所需经验 */
    public get currentNextLevelExp(): number {
        return this.nextLevelExp;
    }

    /** 获取当前等级 */
    public get currentLevel(): number {
        return this.level;
    }

    /** 注册受伤拦截器 */
    public registerDamageBlocker(blockerKey: string, blocker: HeroDamageBlocker) {
        const safeBlockerKey = String(blockerKey).trim();
        if (safeBlockerKey.length <= 0) {
            throw new Error('[HeroStats] 受伤拦截器键不能为空');
        }
        this._damageBlockerMap.set(safeBlockerKey, blocker);
    }

    /** 注销受伤拦截器 */
    public unregisterDamageBlocker(blockerKey: string) {
        const safeBlockerKey = String(blockerKey).trim();
        if (safeBlockerKey.length <= 0) {
            throw new Error('[HeroStats] 受伤拦截器键不能为空');
        }
        this._damageBlockerMap.delete(safeBlockerKey);
    }

    protected update(dt: number) {
        if (dt <= 0) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }
        this.updateNaturalHpRegen();
        this.updateInvincible(dt);
        this.updateDamageShield(dt);
        this.equipmentSetEffects.tick(app.combatData.battleTimeSystem.deltaSeconds);
    }

    /** 获取基础攻击动画时长 */
    public get baseAttackAnim(): number {
        return this.heroData.baseAttackAnim;
    }

    /** 获取指定词条当前等级 */
    public getEntryLevel(entryId: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前词条等级 */
        const currentLevel = this._entryLevelMap.get(safeEntryId);
        if (currentLevel === undefined) {
            return 0;
        }
        return currentLevel;
    }

    /** 获取词条等级索引 */
    public get entryLevelMap() {
        return this._entryLevelMap;
    }

    /** 获取当前已拥有词条组数量 */
    public get entryTypeCount() {
        return this._entryLevelMap.size;
    }

    /** 获取武器技能等级索引 */
    public get weaponSkillLevelMap() {
        return this.getHeroWeapon().weaponSkillLevelMap;
    }

    /** 获取当前已拥有武器词条组数量 */
    public get weaponEntryTypeCount() {
        return this.getHeroWeapon().weaponEntryTypeCount;
    }

    /** 获取指定武器技能当前等级 */
    public getWeaponSkillLevel(skillId: number) {
        return this.getHeroWeapon().getWeaponSkillLevel(skillId);
    }

    /** 获取词条状态位索引 */
    public get entryStatusSlotMap() {
        return this._entryStatusSlotMap;
    }

    /** 获取状态位词条索引 */
    public get statusSlotEntryMap() {
        return this._statusSlotEntryMap;
    }

    /** 应用词条奖励 */
    public applyEntryLevelReward(entryLevelRuntime: EntryLevelRuntime) {
        if (entryLevelRuntime.isInstant) {
            app.combatData.battleEffectSystem.applyEffectList(entryLevelRuntime.effectList, {
                sourceType: 'entry',
                sourceId: entryLevelRuntime.entryId,
                casterNode: this.node,
                timedEffectSourceKey: `instantEntry:${entryLevelRuntime.entryId}`,
            }, this.node);
            return;
        }
        /** 词条编号 */
        const entryId = entryLevelRuntime.entryId | 0;
        /** 当前词条等级 */
        const currentLevel = this.getEntryLevel(entryId);
        /** 目标等级 */
        const targetLevel = entryLevelRuntime.level | 0;
        /** 期望等级 */
        const expectedLevel = currentLevel + 1;
        if (targetLevel !== expectedLevel) {
            throw new Error(`[HeroStats] 词条升级等级非法: entryId=${entryId}, currentLevel=${currentLevel}, targetLevel=${targetLevel}, expectedLevel=${expectedLevel}`);
        }
        this.beginAttributeSource('entry', entryId);
        try {
            this.allocateEntryStatusSlot(entryId);
            if (currentLevel > 0) {
                /** 当前等级运行时数据 */
                const currentEntryLevelRuntime = app.combatData.isEndlessMode
                    ? app.entryRuntimeData.getEntryLevelRuntime(entryId, currentLevel, true)
                    : app.entryRuntimeData.getEntryRuntime(entryId).levelMap.get(currentLevel);
                app.combatData.battleEffectSystem.applyEffectList(
                    this.buildNegativeEffectList(currentEntryLevelRuntime.effectList),
                    {
                        sourceType: 'entry',
                        sourceId: entryId,
                        casterNode: this.node,
                    },
                    this.node,
                );
            }

            this._entryLevelMap.set(entryId, targetLevel);
            this.refreshEntryEffectCache(entryId);
            app.combatData.battleEffectSystem.applyEffectList(
                entryLevelRuntime.effectList,
                {
                    sourceType: 'entry',
                    sourceId: entryId,
                    casterNode: this.node,
                },
                this.node,
            );
        } finally {
            this.endAttributeSource();
        }
        app.taskSystem.recordTaskProgressByMax('entryTypeCount', 'all', this.entryTypeCount);
        app.taskSystem.recordTaskProgressByMax('heroMaxHealth', 'all', Math.floor(this.maxHealth));
        app.notification.emit(AppEventType.UPDATE_ENTRY_STATUS_EVENT);
    }

    /** 应用武器词条奖励 */
    public applyWeaponEntryReward(weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        this.getHeroWeapon().applyWeaponEntryReward(weaponEntryLevelRuntime);
    }

    /** 应用武器进化奖励 */
    public applyWeaponAdvanceReward(sourceWeaponSkillId: number, weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        this.getHeroWeapon().applyWeaponAdvanceReward(sourceWeaponSkillId, weaponEntryLevelRuntime);
    }

    /** 无条件应用武器进化奖励 */
    public applyUnconditionalWeaponAdvanceReward(sourceWeaponSkillId: number, weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        this.getHeroWeapon().applyUnconditionalWeaponAdvanceReward(sourceWeaponSkillId, weaponEntryLevelRuntime);
    }

    /** GM 直接设置属性词条 */
    public applyEntryLevelByGm(entryLevelRuntime: EntryLevelRuntime, slotIndex?: number) {
        /** 目标词条编号 */
        const entryId = entryLevelRuntime.entryId | 0;
        /** 目标等级 */
        const targetLevel = entryLevelRuntime.level | 0;
        if (targetLevel <= 0) {
            return false;
        }

        if (slotIndex === undefined) {
            const currentStatusSlotId = this._entryStatusSlotMap.get(entryId);
            if (currentStatusSlotId !== undefined) {
                this.updateEntryLevelDirect(entryId, targetLevel);
                app.notification.emit(AppEventType.UPDATE_ENTRY_STATUS_EVENT);
                return true;
            }

            const emptySlotIndex = this.findFirstEmptyEntrySlot();
            if (emptySlotIndex <= 0) {
                return false;
            }

            this.setEntrySlotDirect(entryId, targetLevel, emptySlotIndex);
            app.notification.emit(AppEventType.UPDATE_ENTRY_STATUS_EVENT);
            return true;
        }

        const safeSlotIndex = slotIndex | 0;
        if (safeSlotIndex <= 0 || safeSlotIndex > this.entryTypeLimit) {
            return false;
        }

        this.setEntrySlotDirect(entryId, targetLevel, safeSlotIndex);
        app.notification.emit(AppEventType.UPDATE_ENTRY_STATUS_EVENT);
        return true;
    }

    /** 读取指定词条当前效果值 */
    protected getEntryEffectValue(entryId: number, effectKey: string) {
        const safeEntryId = entryId | 0;
        const effectValueMap = this._entryEffectValueMap.get(safeEntryId);
        if (effectValueMap === undefined) {
            return 0;
        }
        const effectValue = effectValueMap.get(effectKey);
        if (effectValue === undefined) {
            return 0;
        }
        return effectValue;
    }

    /** 读取指定局外等效词条当前效果值 */
    protected getOutGameEntryEffectValue(entryId: number, effectKey: string) {
        const safeEntryId = entryId | 0;
        const effectValueMap = this._outGameEntryEffectValueMap.get(safeEntryId);
        if (effectValueMap === undefined) {
            return 0;
        }
        const effectValue = effectValueMap.get(effectKey);
        if (effectValue === undefined) {
            return 0;
        }
        return effectValue;
    }

    /** 读取指定词条当前等级主数值 */
    protected getEntryLevelValue(entryId: number) {
        const safeEntryId = entryId | 0;
        const effectValue = this._entryLevelValueMap.get(safeEntryId);
        if (effectValue === undefined) {
            return 0;
        }
        return effectValue;
    }

    /** 读取指定局外等效词条当前等级主数值 */
    protected getOutGameEntryLevelValue(entryId: number) {
        const safeEntryId = entryId | 0;
        const effectValue = this._outGameEntryLevelValueMap.get(safeEntryId);
        if (effectValue === undefined) {
            return 0;
        }
        return effectValue;
    }

    /** 构建词条反向效果列表 */
    private buildNegativeEffectList(effectList: EffectRuntime[]) {
        /** 反向效果列表 */
        const negativeEffectList: EffectRuntime[] = [];
        for (let i = 0; i < effectList.length; i++) {
            /** 当前效果 */
            const effectRuntime = effectList[i];
            negativeEffectList.push({
                effectId: effectRuntime.effectId,
                name: effectRuntime.name,
                effectKey: effectRuntime.effectKey,
                value: -effectRuntime.value,
                duration: effectRuntime.duration,
            });
        }
        return negativeEffectList;
    }

    /** 刷新指定词条缓存值 */
    private refreshEntryEffectCache(entryId: number) {
        const safeEntryId = entryId | 0;
        const currentLevel = this.getEntryLevel(safeEntryId);
        if (currentLevel <= 0) {
            this._entryEffectValueMap.delete(safeEntryId);
            this._entryLevelValueMap.delete(safeEntryId);
            return;
        }

        const entryRuntime = app.entryRuntimeData.getEntryRuntime(safeEntryId);
        const entryLevelRuntime = app.combatData.isEndlessMode
            ? app.entryRuntimeData.getEntryLevelRuntime(safeEntryId, currentLevel, true) : entryRuntime.levelMap.get(currentLevel);
        if (entryLevelRuntime === undefined) {
            throw new Error(`[HeroStats] 词条等级配置不存在: entryId=${safeEntryId}, level=${currentLevel}`);
        }

        const effectValueMap: Map<string, number> = new Map();
        for (let i = 0; i < entryLevelRuntime.effectList.length; i++) {
            const effectRuntime = entryLevelRuntime.effectList[i];
            const currentValue = effectValueMap.get(effectRuntime.effectKey);
            if (currentValue === undefined) {
                effectValueMap.set(effectRuntime.effectKey, effectRuntime.value);
                continue;
            }
            effectValueMap.set(effectRuntime.effectKey, currentValue + effectRuntime.value);
        }

        this._entryEffectValueMap.set(safeEntryId, effectValueMap);
        this._entryLevelValueMap.set(safeEntryId, entryLevelRuntime.effectValue);
    }

    /** 为词条组分配状态栏槽位 */
    private allocateEntryStatusSlot(entryId: number) {
        const currentStatusSlotId = this._entryStatusSlotMap.get(entryId);
        if (currentStatusSlotId !== undefined) {
            return;
        }

        for (let i = 1; i <= this.entryTypeLimit; i++) {
            const bindEntryId = this._statusSlotEntryMap.get(i);
            if (bindEntryId !== undefined) {
                continue;
            }
            this._entryStatusSlotMap.set(entryId, i);
            this._statusSlotEntryMap.set(i, entryId);
            return;
        }

        throw new Error(`[HeroStats] 词条组状态栏槽位不足: entryId=${entryId}, entryTypeLimit=${this.entryTypeLimit}`);
    }

    /** 直接更新指定词条等级 */
    private updateEntryLevelDirect(entryId: number, targetLevel: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 安全目标等级 */
        const safeTargetLevel = targetLevel | 0;
        /** 当前词条等级 */
        const currentLevel = this.getEntryLevel(safeEntryId);
        /** 先确认目标等级存在，禁止撤销旧等级后才报配置错误 */
        const targetEntryLevelRuntime = app.combatData.isEndlessMode
            ? app.entryRuntimeData.getEntryLevelRuntime(safeEntryId, safeTargetLevel, true)
            : app.entryRuntimeData.getEntryRuntime(safeEntryId).levelMap.get(safeTargetLevel);
        if (targetEntryLevelRuntime === undefined) {
            throw new Error(`[HeroStats] 目标词条等级配置不存在: entryId=${safeEntryId}, level=${safeTargetLevel}`);
        }
        /** 当前已生效的等级配置，未持有该词条时明确为 null */
        const currentEntryLevelRuntime = currentLevel > 0
            ? app.combatData.isEndlessMode ? app.entryRuntimeData.getEntryLevelRuntime(safeEntryId, currentLevel, true)
                : app.entryRuntimeData.getEntryRuntime(safeEntryId).levelMap.get(currentLevel) : null;
        if (currentEntryLevelRuntime === undefined) {
            throw new Error(`[HeroStats] 当前词条等级配置不存在: entryId=${safeEntryId}, level=${currentLevel}`);
        }
        this.beginAttributeSource('entry', safeEntryId);
        try {
            if (currentEntryLevelRuntime !== null) {
                app.combatData.battleEffectSystem.applyEffectList(
                    this.buildNegativeEffectList(currentEntryLevelRuntime.effectList),
                    {
                        sourceType: 'entry',
                        sourceId: safeEntryId,
                        casterNode: this.node,
                    },
                    this.node,
                );
            }

            this._entryLevelMap.set(safeEntryId, safeTargetLevel);
            this.refreshEntryEffectCache(safeEntryId);
            app.combatData.battleEffectSystem.applyEffectList(
                targetEntryLevelRuntime.effectList,
                {
                    sourceType: 'entry',
                    sourceId: safeEntryId,
                    casterNode: this.node,
                },
                this.node,
            );
        } finally {
            this.endAttributeSource();
        }
    }

    /** 直接把词条设置到指定槽位 */
    private setEntrySlotDirect(entryId: number, targetLevel: number, slotIndex: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 安全槽位编号 */
        const safeSlotIndex = slotIndex | 0;
        /** 当前已有槽位 */
        const currentSlotIndex = this._entryStatusSlotMap.get(safeEntryId);
        if (currentSlotIndex !== undefined && currentSlotIndex !== safeSlotIndex) {
            this._statusSlotEntryMap.delete(currentSlotIndex);
        }

        /** 目标槽位原词条编号 */
        const targetEntryId = this._statusSlotEntryMap.get(safeSlotIndex);
        if (targetEntryId !== undefined && targetEntryId !== safeEntryId) {
            this.removeEntryDirect(targetEntryId);
        }

        this._entryStatusSlotMap.set(safeEntryId, safeSlotIndex);
        this._statusSlotEntryMap.set(safeSlotIndex, safeEntryId);
        this.updateEntryLevelDirect(safeEntryId, targetLevel);
    }

    /** 直接移除指定词条 */
    private removeEntryDirect(entryId: number) {
        this.beginAttributeSource('entry', entryId);
        try {
            /** 安全词条编号 */
            const safeEntryId = entryId | 0;
            /** 当前词条等级 */
            const currentLevel = this.getEntryLevel(safeEntryId);
            if (currentLevel > 0) {
                const currentEntryLevelRuntime = app.combatData.isEndlessMode
                    ? app.entryRuntimeData.getEntryLevelRuntime(safeEntryId, currentLevel, true)
                    : app.entryRuntimeData.getEntryRuntime(safeEntryId).levelMap.get(currentLevel);
                if (currentEntryLevelRuntime === undefined) {
                    throw new Error(`[HeroStats] 移除词条时缺少等级配置: entryId=${safeEntryId}, level=${currentLevel}`);
                }
                app.combatData.battleEffectSystem.applyEffectList(
                    this.buildNegativeEffectList(currentEntryLevelRuntime.effectList),
                    {
                        sourceType: 'entry',
                        sourceId: safeEntryId,
                        casterNode: this.node,
                    },
                    this.node,
                );
            }

            const currentSlotIndex = this._entryStatusSlotMap.get(safeEntryId);
            if (currentSlotIndex !== undefined) {
                this._entryStatusSlotMap.delete(safeEntryId);
                this._statusSlotEntryMap.delete(currentSlotIndex);
            }
            this._entryLevelMap.delete(safeEntryId);
            this._entryEffectValueMap.delete(safeEntryId);
            this._entryLevelValueMap.delete(safeEntryId);
        } finally {
            this.endAttributeSource();
        }
    }

    /** 查找第一个空属性槽 */
    private findFirstEmptyEntrySlot() {
        for (let i = 1; i <= this.entryTypeLimit; i++) {
            if (this._statusSlotEntryMap.has(i)) {
                continue;
            }
            return i;
        }
        return 0;
    }

    /** 受击闪红 */
    public hitFlashRed() {
        if (this._flashRed) {
            this._flashRed.play();
        }
    }

    /** 血量变化后刷新血条 */
    protected onCurrentHealthChanged() {
        if (this._isInitializingHeroAttribute) {
            return;
        }
        if (this._isHpFeedbackHidden) {
            return;
        }
        this.showHpUi();
    }

    /** 显示血条 */
    private async showHpUi() {
        if (!this.hpUiNode) {
            if (this._isCreatingHpUi) {
                return;
            }
            this._isCreatingHpUi = true;
            const data = {
                target: this._hpPosNode,
                ownerStats: this,
                maxHp: this.maxHealth,
                curHp: this.currentHp,
                shieldValue: this.totalDamageShield,
            };
            try {
                const hpUiNode = await app.objectPoolManager.spawnAndInit('heroHpBar', data, app.combatData.worldRoot.uiRoot);
                /** 当前血条脚本 */
                const hpBar = app.objectPoolManager.getCachedScript<HeroHpBar>(hpUiNode);
                if (this._isDead) {
                    hpBar.recycleSelf();
                    return;
                }
                this.hpUiNode = {
                    node: hpUiNode,
                    script: hpBar,
                };
                hpBar.refreshHp(this.currentHp, this.maxHealth);
                hpBar.refreshShield(this.totalDamageShield);
            }
            finally {
                this._isCreatingHpUi = false;
            }
            return;
        }

        this.hpUiNode.script.refreshHp(this.currentHp, this.maxHealth);
    }

    /** 刷新护盾血条表现 */
    private refreshDamageShieldUi() {
        if (this.hpUiNode === null) {
            if (this.totalDamageShield > 0) {
                this.showHpUi();
            }
            return;
        }
        this.hpUiNode.script.refreshShield(this.totalDamageShield);
    }

    /** 通知数值护盾状态变更 */
    private notifyDamageShieldStateChanged() {
        /** 当前护盾监听列表快照 */
        const listenerList = Array.from(this._damageShieldStateListenerMap.values());
        for (let i = 0; i < listenerList.length; i++) {
            listenerList[i](this._damageShieldRemainValue);
        }
    }

    /** 缓存血条定位挂点 */
    private cacheHpPosNode() {
        this._hpPosNode = this.views['hpPos'];
    }

    /** 血量归零后执行玩家死亡链路 */
    protected onCurrentHealthZero() {
        if (this._isDead) {
            return;
        }
        this._isDead = true;
        if (this.hpUiNode) {
            const hpUiNode = this.hpUiNode;
            this.hpUiNode = null;
            hpUiNode.script.recycleSelf();
        }
        app.notification.emit(AppEventType.HERO_DEAD_EVENT, {
            casterNode: this._lastDamageCasterNode,
            sourceId: this._lastDamageSourceId,
        });
        this.node.getWorldPosition(this._heroDeathWorldPosition);
        app.combatData.heroDeathWorldPosition = this._heroDeathWorldPosition;
        app.combatData.gameOverReason = GameOverReason.HERO_DEAD;
        app.combatData.battleCameraSystem.playDeathGrayTransition();
        const heroController = this.node.getComponent(HeroController);
        heroController.enterDeadState();
        app.combatData.battlePauseSystem.pause(BattlePauseReason.GAME_OVER);
    }

    /** 初始化英雄武器根源数据 */
    private initializeHeroWeapon() {
        this.getHeroWeapon().initializeOwnedWeaponList();
        this.getHeroWeapon().setEquipmentLoadout(app.combatData.battleEquipment.getWeaponLoadout(app.userModel.useHeroId));
        this.weaponEquipmentVersion += 1;
        this._weaponSkillDamageBonuses = this.getHeroWeapon().skillDamageBonuses;
        this._weaponEquipmentEffects = this.getHeroWeapon().equipmentEffects;
    }

    /** 获取英雄武器根源数据 */
    private getHeroWeapon() {
        const heroWeapon = app.combatData.heroData.weapon;
        if (!(heroWeapon instanceof HeroWeapon)) {
            throw new Error('[HeroStats] 当前英雄武器根源数据不存在');
        }
        return heroWeapon;
    }

    /** 无敌是否仍在生效 */
    private isInvincibleActive() {
        return this._invincibleRemainSeconds > 0;
    }

    /** 拦截无敌期间的伤害 */
    private blockInvincibleDamage(
        damage: number,
        casterNode: Node | null,
        isCritical: boolean,
    ) {
        return this.isInvincibleActive();
    }

    /** 更新无敌剩余时间 */
    private updateInvincible(dt: number) {
        if (!this.isInvincibleActive()) {
            return;
        }
        this._invincibleRemainSeconds -= dt;
        if (this._invincibleRemainSeconds > 0) {
            return;
        }
        this._invincibleRemainSeconds = 0;
        this.unregisterDamageBlocker(INVINCIBLE_DAMAGE_BLOCKER_KEY);
    }

    /** 更新数值护盾剩余时间 */
    private updateDamageShield(dt: number) {
        if (this._damageShieldRemainValue <= 0) {
            return;
        }
        if (this._damageShieldRemainSeconds < 0) {
            return;
        }
        this._damageShieldRemainSeconds -= dt;
        if (this._damageShieldRemainSeconds > 0) {
            return;
        }
        this._damageShieldRemainValue = 0;
        this._damageShieldRemainSeconds = 0;
        this.notifyDamageShieldStateChanged();
        this.refreshDamageShieldUi();
    }

    /** 吸收已结算护甲与免伤的实际伤害，返回仍需扣除的生命值 */
    private consumeDamageShield(actualDamage: number) {
        if (this.totalDamageShield <= 0) {
            return actualDamage;
        }
        /** 套装护盾先吸收，技能护盾保留原来的到期和耗尽通知 */
        const setAbsorb = Math.min(this._equipmentSetShield, actualDamage);
        this._equipmentSetShield -= setAbsorb;
        /** 技能护盾承担的伤害 */
        const skillAbsorb = Math.min(this._damageShieldRemainValue, actualDamage - setAbsorb);
        this._damageShieldRemainValue -= skillAbsorb;
        /** 两类护盾吸收后的剩余实际伤害 */
        const remainActualDamage = actualDamage - setAbsorb - skillAbsorb;
        if (skillAbsorb > 0) this.notifyDamageShieldStateChanged();
        this.refreshDamageShieldUi();
        return remainActualDamage;
    }
}

