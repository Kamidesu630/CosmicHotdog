import { _decorator, Component, CCFloat, CCInteger, Node, Animation, instantiate, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HpBar, HpBarType } from '../../battle/ui/hpBar';
import { HeroLevelRuntime, HeroRuntime } from '../../../cfg/heroRuntimeData';
import { AppEventType } from '../../../appEventType';


const { ccclass, property } = _decorator;

/** 英雄临时效果汇总值 */
export interface TimedHeroEffectModifiers {
    /** 经验固定加成 */
    experienceAddValue: number;
    /** 经验百分比加成 */
    experienceAddPercent: number;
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

/**
 * HeroStats - 英雄数值/状态
 *
 * 用途
 * - 维护英雄的生命、移动速度等基础参数；
 * - 通过事件系统通知 UI 层更新血量显示；
 * - 管理护盾系统和受击反馈。
 *
 * 重要说明
 * - 武器配置仍由 WeaponConfig 提供；
 * - 角色当前战斗属性（攻击、暴击、攻击间隔修正、攻击范围修正、弹丸数量修正）统一从本脚本读取；
 * - 武器发射时再把角色当前属性与武器配置合并，避免初始化快照过期。
 */
@ccclass('HeroStats')
export class HeroStats extends BaseWindow {
    /**英雄数据*/
    heroData:HeroRuntime;

    /**英雄当前经验*/
    private experience: number = 0;

    /**升级下一级经验*/
    private nextLevelExp: number = 0;

    /**经验固定加成*/
    private _experienceAddValue: number = 0;

    /**经验百分比加成*/
    private _experienceAddPercent: number = 0;

    /**当前等级*/
    private level: number = 1;

    /**单位体积*/
    private _size: number = 1;

    /**使用的经验组*/
    private expGroupList: HeroLevelRuntime[] = [];

    /**基础攻击*/
    private _baseAttack: number = 1;
    /**基础暴击率*/
    private _baseCritRate: number = 1;
    /**基础暴击伤害*/
    private _baseCritDamage: number = 1;
    /**基础护甲值*/
    private _baseArmor: number = 0;
    /**基础移动速度*/
    private _baseSpeed: number = 1;
    /**基础拾取半径*/
    private _basePickupRadius: number = 0;
    /**基础最大生命值*/
    private _baseMaxHealth: number = 1;

    /**护甲固定加成*/
    private _armorAddValue: number = 0;

    /**护甲百分比加成*/
    private _armorPercent: number = 0;

    /**护甲常数*/
    private armorConstant: number = 100;

    /**速度固定加成值*/
    private _speedAddValue: number = 0;

    /**速度百分比加成*/
    private _speedAddPercent: number = 0;

    /**攻击固定加成值*/
    private _attackAddValue: number = 0;

    /**攻击百分比加成*/
    private _attackAddPercent: number = 0;

    /**技能范围固定加成*/
    private _skillRangeAddValue: number = 0;
    /**技能范围百分比加成*/
    private _skillRangeAddPercent: number = 0;

    /**冷却缩减固定加成*/
    private _coolDownReduce: number = 0;
    /**冷却缩减百分比加成*/
    private _coolDownReducePercent: number = 0;

    /**持续时间固定加成*/
    private _durationAddValue: number = 0;
    /**持续时间百分比加成*/
    private _durationAddPercent: number = 0;

    /**暴击率固定加成值*/
    private _critRateAddValue: number = 0;

    /**暴击率百分比加成*/
    private _critRateAddPercent: number = 0;

    /**暴击伤害固定加成值*/
    private _critDamageAddValue: number = 0;

    /**暴击伤害百分比加成*/
    private _critDamageAddPercent: number = 0;

    /**攻击间隔固定修正值，负数代表攻击更快*/
    private _attackIntervalAddValue: number = 0;

    /**攻击间隔百分比修正值，负数代表攻击更快*/
    private _attackIntervalAddPercent: number = 0;

    /**攻击范围固定加成值*/
    private _attackRangeAddValue: number = 0;

    /**攻击范围百分比加成*/
    private _attackRangeAddPercent: number = 0;

    /**弹丸数量固定加成值*/
    private _bulletNumAddValue: number = 0;

    /**弹丸数量百分比加成*/
    private _bulletNumAddPercent: number = 0;

    /**飞弹速度固定加成值*/
    private _projectileSpeedAddValue: number = 0;

    /**飞弹速度百分比加成*/
    private _projectileSpeedAddPercent: number = 0;

    /**最大生命值固定加成*/
    private _maxHealthAddValue: number = 0;

    /**最大生命值百分比加成*/
    private _maxHealthAddPercent: number = 0;

    /**当前生命值*/
    private _currentHealth: number = 1;

    /**拾取范围固定加成*/
    private _pickupRadiusAddValue: number = 0;
    /**拾取范围百分比加成*/
    private _pickupRadiusAddPercent: number = 0;

    /**是否触发过死亡事件*/
    private _isDeathEvent: boolean = false;

    /**受击闪红动画*/
    private _flashRed: Animation = null;

    /**血条激活节点*/
    public hpUiNode: {node: Node, script: any} = null;

    /** 临时效果汇总值 */
    private _timedEffectModifiers: TimedHeroEffectModifiers = HeroStats.createEmptyTimedEffectModifiers();

    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        this.initHeroAttribute();
    }

    /**初始化英雄属性*/
    public initHeroAttribute(){ 
        this._baseAttack = this.heroData.baseAttack;
        this._baseCritRate = this.heroData.baseCritRate;
        this._baseCritDamage = this.heroData.baseCritDamage;
        this._size = this.heroData.size;
        this._baseArmor = this.heroData.armor;
        this._resetBattleAttributeModifiers();
        this._baseSpeed = this.heroData.speed;
        this._baseMaxHealth = this.heroData.health;
        this._basePickupRadius = this.heroData.pickupRadius;

        // 初始化生命值
        this._currentHealth = this.maxHealth;

        this.expGroupList = app.heroRuntimeData.getHeroLevelRuntimeList(this.heroData.expGroupId);
        this.level = 1;
        this.nextLevelExp = this.expGroupList[this.level - 1].needExp;
        this.updateExperience(0);
    }


    /**判断玩家是否升级*/
    public checkLevelUp(){
        if(this.experience >= this.nextLevelExp){
            const expGroup = this.expGroupList[this.level];
            this.level++;
            this.experience -= this.nextLevelExp;
            this.nextLevelExp = expGroup.needExp;
            app.notification.emit(AppEventType.UPDATE_EXP_EVENT,this.experience,this.nextLevelExp,this.level);
        }
    }

    /**更新经验值*/
    public updateExperience(exp: number) {
        const finalExp = exp > 0 ? this._applyIntegerPercentBonus(exp, this.experienceAddValue, this.experienceAddPercent) : exp;
        this.experience += finalExp;
        app.notification.emit(AppEventType.UPDATE_EXP_EVENT,this.experience,this.nextLevelExp,this.level);
        this.checkLevelUp();
    }


    /** 是否已经死亡 */
    public get isDead(): boolean {
        return this._currentHealth <= 0;
    }

    /**
     * 造成伤害
     * @param damage 被伤害的数值
     */
    public async takeDamage(damage: number){
        
        //计算护甲值（基础护甲+护甲加成 + 百分比护甲值）
        const finalArmor = this.armor;
        const damageReduction = finalArmor / (finalArmor + this.armorConstant);
        const finalDamage = damage * (1 - damageReduction);

        this.currentHp = this._currentHealth - finalDamage;
        // this.hitFlashRed(); // 播放受击闪红动画
        
        if (this._currentHealth <= 0) {
            // this.currentHp = 0;
            // this.onDeath();
        }
    }
    
    /**显示血条*/
    private async showHpUi() { 
        if(!this.hpUiNode){
            const data = {
            target: this.node,
            ownerStats: this,
            type: HpBarType.PLAYER,
            maxHp: this.maxHealth,
            curHp: this.currentHp,
            }
            const hpUiNode = await app.objectPoolManager.spawnAndInit('hpBar',data,app.combatData.worldRoot.uiRoot);
            this.hpUiNode = {
                node: hpUiNode,
                script: hpUiNode.getComponent(HpBar),
            };
        }
        else{
            this.hpUiNode.script.refreshHp(this.currentHp, this.maxHealth);
            this.hpUiNode.script.updateHideTime();
        }
    }

    /**
     * 回血（不能超过最大生命值）
     * @param amount 回复的血量
     */
    public heal(amount: number){
        const newHp = this._currentHealth + amount;
        this.currentHp = Math.min(newHp, this.maxHealth);
    }

    /**
     * 角色死亡逻辑
     */
    private onDeath(){
        if(this._isDeathEvent) return;
        this._isDeathEvent = true;
    }

    /**
     * 重置英雄状态
     */
    public resetStats() {
        this.currentHp = this.maxHealth;
    }

    /** 覆盖当前临时效果汇总值 */
    public setTimedEffectModifiers(modifiers: TimedHeroEffectModifiers) {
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
    public buildSkillRangeValue(baseValue: number) {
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
    public buildActiveSkillCooldown(baseCooldown: number) {
        const finalCooldown = baseCooldown
            - this._coolDownReduce
            - this._timedEffectModifiers.coolDownReduceAddValue
            - baseCooldown * (this._coolDownReducePercent + this._timedEffectModifiers.coolDownReduceAddPercent) / 100;
        return Math.max(0, finalCooldown);
    }

    /**
     * 更新血量（发出血量更新事件通知 UI 层）
     */
    set currentHp(val: number) {
        this._currentHealth = Math.max(0, Math.min(val, this.maxHealth));
        this.showHpUi();
    }

    /**获得角色体积*/
    public get size(): number {
        return this._size;
    }

    /** 获取当前经验 */
    public get currentExperience(): number {
        return this.experience;
    }

    /** 获取下一级升级所需经验 */
    public get currentNextLevelExp(): number {
        return this.nextLevelExp;
    }

    /** 获取当前等级 */
    public get currentLevel(): number {
        return this.level;
    }

    /** 获取经验固定加成 */
    public get experienceAddValue(): number {
        return this._experienceAddValue + this._timedEffectModifiers.experienceAddValue;
    }

    /** 获取经验百分比加成 */
    public get experienceAddPercent(): number {
        return this._experienceAddPercent + this._timedEffectModifiers.experienceAddPercent;
    }

    /**获得角色移动速度*/
    public get speed(): number {
        return this._applyPercentBonus(
            this._baseSpeed,
            this._speedAddValue + this._timedEffectModifiers.speedAddValue,
            this._speedAddPercent + this._timedEffectModifiers.speedAddPercent,
        );
    }

    /**获得血量*/
    public get currentHp(): number {
        return this._currentHealth;
    }

    /**获得最大血量*/
    public get maxHealth(): number {
        return this._applyPercentBonus(
            this._baseMaxHealth,
            this._maxHealthAddValue + this._timedEffectModifiers.maxHealthAddValue,
            this._maxHealthAddPercent + this._timedEffectModifiers.maxHealthAddPercent,
        );
    }

    /**获取拾取半径*/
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

    /** 获取当前攻击范围最终值 */
    public get currentAttackRange(): number {
        return this._applyPercentBonus(
            0,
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

    /** 获取攻击固定加成值 */
    public get attackAddValue(): number {
        return this._attackAddValue;
    }

    /** 获取攻击百分比加成 */
    public get attackAddPercent(): number {
        return this._attackAddPercent;
    }

    /** 获取当前技能范围最终修正值 */
    public get skillRange(): number {
        return this._applyPercentBonus(
            0,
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

    /** 获取暴击率固定加成值 */
    public get critRateAddValue(): number {
        return this._critRateAddValue;
    }

    /** 获取暴击率百分比加成 */
    public get critRateAddPercent(): number {
        return this._critRateAddPercent;
    }

    /** 获取暴击伤害固定加成值 */
    public get critDamageAddValue(): number {
        return this._critDamageAddValue;
    }

    /** 获取暴击伤害百分比加成 */
    public get critDamageAddPercent(): number {
        return this._critDamageAddPercent;
    }

    /** 获取攻击间隔固定修正值 */
    public get attackIntervalAddValue(): number {
        return this._attackIntervalAddValue;
    }

    /** 获取攻击间隔百分比修正值 */
    public get attackIntervalAddPercent(): number {
        return this._attackIntervalAddPercent;
    }

    /** 获取攻击范围固定加成值 */
    public get attackRangeAddValue(): number {
        return this._attackRangeAddValue;
    }

    /** 获取攻击范围百分比加成 */
    public get attackRangeAddPercent(): number {
        return this._attackRangeAddPercent;
    }

    /** 获取弹丸数量固定加成值 */
    public get bulletNumAddValue(): number {
        return this._bulletNumAddValue;
    }

    /** 获取弹丸数量百分比加成 */
    public get bulletNumAddPercent(): number {
        return this._bulletNumAddPercent;
    }

    /** 获取飞弹速度固定加成值 */
    public get projectileSpeedAddValue(): number {
        return this._projectileSpeedAddValue;
    }

    /** 获取飞弹速度百分比加成 */
    public get projectileSpeedAddPercent(): number {
        return this._projectileSpeedAddPercent;
    }

    /** 获取最大生命值固定加成 */
    public get maxHealthAddValue(): number {
        return this._maxHealthAddValue;
    }

    /** 获取最大生命值百分比加成 */
    public get maxHealthAddPercent(): number {
        return this._maxHealthAddPercent;
    }
    /**受击闪红*/
    public hitFlashRed() {
        if(this._flashRed){
            this._flashRed.play();
        }
    }

    /** 重置全部战斗属性修正值 */
    private _resetBattleAttributeModifiers() {
        this._experienceAddValue = 0;
        this._experienceAddPercent = 0;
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

    /** 按百分比计算浮点型最终值 */
    private _applyPercentBonus(baseValue: number, addValue: number, addPercent: number) {
        return (baseValue + addValue) * (100 + addPercent) / 100;
    }

    /** 按百分比计算整型最终值 */
    private _applyIntegerPercentBonus(baseValue: number, addValue: number, addPercent: number) {
        return Math.floor((baseValue + addValue) * (100 + addPercent) / 100);
    }

    /** 最大生命值变化后，按原生命比例同步当前生命值 */
    private _syncCurrentHealthByMaxHealthRatio(oldMaxHealth: number) {
        if (oldMaxHealth <= 0) {
            this.currentHp = this.maxHealth;
            return;
        }
        const currentHealthRatio = this._currentHealth / oldMaxHealth;
        this.currentHp = this.maxHealth * currentHealthRatio;
    }

    /** 创建空的临时效果汇总值 */
    public static createEmptyTimedEffectModifiers(): TimedHeroEffectModifiers {
        return {
            experienceAddValue: 0,
            experienceAddPercent: 0,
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
            bulletNumAddValue: 0,
            bulletNumAddPercent: 0,
            projectileSpeedAddValue: 0,
            projectileSpeedAddPercent: 0,
            pickupRadiusAddValue: 0,
            pickupRadiusAddPercent: 0,
        };
    }
}
