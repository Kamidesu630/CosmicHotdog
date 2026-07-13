import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { EntryLevelRuntime } from '../../../cfg/entryRuntimeData';
import { EffectRuntime } from '../../../cfg/effectRuntimeData';
import { HeroLevelRuntime, HeroRuntime } from '../../../cfg/heroRuntimeData';
import { GameOverReason } from '../../../model/combatData';
import { WeaponEntryLevelRuntime } from '../../../cfg/weaponEntryRuntimeData';
import { EffectApplyContext } from '../../battle/systems/battleEffectSystem/battleEffectSystem';
import { HpBar, HpBarType } from '../../battle/ui/hpBar';
import { BattleAttributeStats } from '../common/battleAttributeStats';
import { buildShopUpgradeConfigList, getShopUpgradeLevelConfigByLevel, ShopUpgradeConfig } from '../../../cfg/shopUpgradeConfig';
import { BATTLE_ENTRY_SLOT_CAPACITY, BATTLE_WEAPON_SLOT_CAPACITY } from '../../battle/config/battleRuleConfig';
import { HeroController } from './heroController';
import { BattlePauseReason } from '../../battle/systems/battlePauseSystem';

const { ccclass } = _decorator;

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
    /** 词条槽固定总上限 */
    public static readonly MAX_ENTRY_TYPE_COUNT: number = BATTLE_ENTRY_SLOT_CAPACITY;

    /** 武器槽固定总上限 */
    public static readonly MAX_WEAPON_TYPE_COUNT: number = BATTLE_WEAPON_SLOT_CAPACITY;

    /** 英雄数据 */
    heroData: HeroRuntime;

    /** 英雄当前经验 */
    private experience: number = 0;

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
    public hpUiNode: { node: Node, script: HpBar } = null;

    /** 是否已经处理过死亡 */
    private _isDead: boolean = false;

    /** 当前是否处于低血量状态 */
    private _isHpLow: boolean = false;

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

    /** 英雄武器技能等级索引 */
    private _weaponSkillLevelMap: Map<number, number> = new Map();

    /** 玩家死亡世界坐标缓存 */
    private _heroDeathWorldPosition: Vec3 = new Vec3();


    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    /** 初始化各项脚本 */
    public addListener() {
        this.initHeroAttribute();
    }

    /** 初始化英雄属性 */
    public initHeroAttribute() {
        this._isDead = false;
        this._isHpLow = false;
        this.syncBattleSlotLimit();
        this._baseAttack = this.heroData.baseAttack;
        this._baseCritRate = this.heroData.baseCritRate;
        this._baseCritDamage = this.heroData.baseCritDamage;
        this._size = this.heroData.size;
        this._baseArmor = this.heroData.armor;
        this._baseSpeed = this.heroData.speed;
        this._baseMaxHealth = this.heroData.health;
        this._basePickupRadius = this.heroData.pickupRadius;
        this._resetBattleAttributeState();
        this._outGameEntryEffectValueMap.clear();
        this._outGameEntryLevelValueMap.clear();
        this.applyOutGameAttributeUpgrade();
        this._currentHealth = this.maxHealth;

        this.expGroupList = app.heroRuntimeData.getHeroLevelRuntimeList(this.heroData.expGroupId);
        this.level = 1;
        this.maxLevel = this.expGroupList[this.expGroupList.length - 1].level;
        this.nextLevelExp = this.expGroupList[this.level - 1].needExp;
        this._entryLevelMap.clear();
        this._entryStatusSlotMap.clear();
        this._statusSlotEntryMap.clear();
        this._entryEffectValueMap.clear();
        this._entryLevelValueMap.clear();
        this._weaponSkillLevelMap.clear();
        this.initializeWeaponSkillLevelMap();
        this.updateExperience(0);
    }

    /** 同步本局槽位上限 */
    private syncBattleSlotLimit() {
        /** 当前玩家解锁词条槽数量 */
        // const unlockedAttributeSlot = app.userModel.unlockedAttributeSlot;
        const unlockedAttributeSlot = 6;
        /** 当前玩家解锁武器槽数量 */
        // const unlockedWeaponSlot = app.userModel.unlockedWeaponSlot;
        const unlockedWeaponSlot = 5;
        this.entryTypeLimit = Math.max(0, Math.min(this.entryTypeCapacity, unlockedAttributeSlot | 0));
        this.weaponEntryTypeLimit = Math.max(0, Math.min(this.weaponEntryTypeCapacity, unlockedWeaponSlot | 0));
    }

    /**应用局外属性购买加成*/
    private applyOutGameAttributeUpgrade() {
        /**属性商店完整配置列表*/
        const shopUpgradeConfigList = buildShopUpgradeConfigList(app.dataConfig);
        /**局外加成效果列表*/
        const effectList: EffectRuntime[] = [];
        for (let i = 0; i < shopUpgradeConfigList.length; i++) {
            /**当前属性商店配置*/
            const config = shopUpgradeConfigList[i];
            /**当前英雄该属性已购买等级*/
            const currentLevel = app.heroDataSystem.getCurrentHeroAttributeUpgradeLevel(config.entryKey);
            if (currentLevel <= 0) {
                continue;
            }

            /**当前等级总加成值*/
            const finalValue = getShopUpgradeLevelConfigByLevel(config, currentLevel).value;
            this.collectOutGameEntryEquivalentValue(config, finalValue);
            effectList.push(this.buildOutGameEffectRuntime(config, finalValue));
        }

        if (effectList.length <= 0) {
            return;
        }

        /**局外效果应用上下文*/
        const effectContext: EffectApplyContext = {
            sourceType: 'outGameUpgrade',
            sourceId: 0,
            casterNode: this.node,
        };
        app.combatData.battleEffectSystem.applyEffectList(effectList, effectContext, this.node);
    }

    /**收集局外加成对应的词条等效数值*/
    private collectOutGameEntryEquivalentValue(config: ShopUpgradeConfig, value: number) {
        /** 局外词条编号 */
        const safeEntryId = config.configId;
        const effectTemplate = app.effectRuntimeData.getEffectRuntime(config.effectId);
        if (safeEntryId === 9) {
            this._outGameEntryLevelValueMap.set(safeEntryId, Math.floor(value));
            return;
        }

        let effectValueMap = this._outGameEntryEffectValueMap.get(safeEntryId);
        if (effectValueMap === undefined) {
            effectValueMap = new Map<string, number>();
            this._outGameEntryEffectValueMap.set(safeEntryId, effectValueMap);
        }
        effectValueMap.set(effectTemplate.effectKey, value);
    }

    /**构建单条局外加成效果运行时数据*/
    private buildOutGameEffectRuntime(config: ShopUpgradeConfig, value: number) {
        /**局外效果模板*/
        const effectTemplate = app.effectRuntimeData.getEffectRuntime(config.effectId);
        return {
            effectId: effectTemplate.effectId,
            name: effectTemplate.name,
            effectKey: effectTemplate.effectKey,
            value: value,
            duration: effectTemplate.duration,
        };
    }

    /** 判断玩家是否升级 */
    public checkLevelUp() {
        if (this.level >= this.maxLevel) {
            this.experience = 0;
            this.nextLevelExp = 0;
            app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
            return;
        }
        if (this.experience < this.nextLevelExp) {
            return;
        }
        const expGroup = this.expGroupList[this.level];
        this.level += 1;
        this.experience -= this.nextLevelExp;
        if (this.level >= this.maxLevel) {
            this.experience = 0;
            this.nextLevelExp = 0;
        }
        else {
            this.nextLevelExp = expGroup.needExp;
        }
        app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
        app.combatData.battlePauseSystem.pause(BattlePauseReason.REWARD);
        app.notification.emit(AppEventType.TRIGGER_REWARD_THREE_EVENT, '等级升级奖励');
    }

    /** 更新经验值 */
    public updateExperience(exp: number) {
        if (this.level >= this.maxLevel) {
            this.experience = 0;
            this.nextLevelExp = 0;
            app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
            return;
        }
        const finalExp = exp > 0 ? this._applyIntegerPercentBonus(exp, this.experienceAddValue, this.experienceAddPercent) : exp;
        this.experience += finalExp;
        app.notification.emit(AppEventType.UPDATE_EXP_EVENT, this.experience, this.nextLevelExp, this.level);
        this.checkLevelUp();
    }

    /** 重置英雄状态 */
    public resetStats() {
        this.currentHp = this.maxHealth;
        this._isDead = false;
        const heroController = this.node.getComponent(HeroController);
        heroController.resetAfterRevive();
    }

    /** 受到伤害 */
    public takeDamage(damage: number, casterNode?: Node, isCritical: boolean = false) {
        if (this._isDead) {
            return 0;
        }
        return super.takeDamage(damage, casterNode, isCritical);
    }

    /** 回复生命值 */
    public heal(amount: number) {
        if (this._isDead) {
            return;
        }
        super.heal(amount);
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
        return this._weaponSkillLevelMap;
    }

    /** 获取当前已拥有武器词条组数量 */
    public get weaponEntryTypeCount() {
        return this._weaponSkillLevelMap.size;
    }

    /** 获取指定武器技能当前等级 */
    public getWeaponSkillLevel(skillId: number) {
        const safeSkillId = skillId | 0;
        const currentLevel = this._weaponSkillLevelMap.get(safeSkillId);
        if (currentLevel === undefined) {
            return 0;
        }
        return currentLevel;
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

        this.allocateEntryStatusSlot(entryId);
        if (currentLevel > 0) {
            /** 当前等级运行时数据 */
            const currentEntryLevelRuntime = app.entryRuntimeData.getEntryRuntime(entryId).levelMap.get(currentLevel);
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
        app.notification.emit(AppEventType.UPDATE_ENTRY_STATUS_EVENT);
    }

    /** 应用武器词条奖励 */
    public applyWeaponEntryReward(weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        const safeSkillId = weaponEntryLevelRuntime.skillId | 0;
        const currentLevel = this.getWeaponSkillLevel(safeSkillId);
        const targetLevel = weaponEntryLevelRuntime.level | 0;
        const expectedLevel = currentLevel + 1;
        if (targetLevel !== expectedLevel) {
            throw new Error(`[HeroStats] 武器技能升级等级非法: skillId=${safeSkillId}, currentLevel=${currentLevel}, targetLevel=${targetLevel}, expectedLevel=${expectedLevel}`);
        }

        this._weaponSkillLevelMap.set(safeSkillId, targetLevel);
    }

    /** 应用武器进化奖励 */
    public applyWeaponAdvanceReward(sourceWeaponSkillId: number, weaponEntryLevelRuntime: WeaponEntryLevelRuntime) {
        const safeSourceWeaponSkillId = sourceWeaponSkillId | 0;
        const safeTargetSkillId = weaponEntryLevelRuntime.skillId | 0;
        const sourceCurrentLevel = this.getWeaponSkillLevel(safeSourceWeaponSkillId);
        if (sourceCurrentLevel <= 0) {
            throw new Error(`[HeroStats] 进化来源武器不存在: sourceSkillId=${safeSourceWeaponSkillId}`);
        }

        const targetCurrentLevel = this.getWeaponSkillLevel(safeTargetSkillId);
        if (targetCurrentLevel > 0) {
            throw new Error(`[HeroStats] 进化目标武器已存在: targetSkillId=${safeTargetSkillId}, currentLevel=${targetCurrentLevel}`);
        }

        const targetLevel = weaponEntryLevelRuntime.level | 0;
        if (targetLevel !== 1) {
            throw new Error(`[HeroStats] 进化武器初始等级非法: skillId=${safeTargetSkillId}, targetLevel=${targetLevel}`);
        }

        this._weaponSkillLevelMap.delete(safeSourceWeaponSkillId);
        this._weaponSkillLevelMap.set(safeTargetSkillId, targetLevel);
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
        const entryLevelRuntime = entryRuntime.levelMap.get(currentLevel);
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

    /** 受击闪红 */
    public hitFlashRed() {
        if (this._flashRed) {
            this._flashRed.play();
        }
    }

    /** 血量变化后刷新血条 */
    protected onCurrentHealthChanged() {
        this.updateHpLowState();
        this.showHpUi();
    }

    /** 显示血条 */
    private async showHpUi() {
        if (!this.hpUiNode) {
            const data = {
                target: this.node,
                ownerStats: this,
                type: HpBarType.PLAYER,
                maxHp: this.maxHealth,
                curHp: this.currentHp,
            };
            const hpUiNode = await app.objectPoolManager.spawnAndInit('hpBar', data, app.combatData.worldRoot.uiRoot);
            this.hpUiNode = {
                node: hpUiNode,
                script: hpUiNode.getComponent(HpBar),
            };
            return;
        }

        this.hpUiNode.script.refreshHp(this.currentHp, this.maxHealth);
        this.hpUiNode.script.updateHideTime();
    }

    /** 血量归零后执行玩家死亡链路 */
    protected onCurrentHealthZero() {
        if (this._isDead) {
            return;
        }
        this.updateHpLowState();
        this._isDead = true;
        this.node.getWorldPosition(this._heroDeathWorldPosition);
        app.combatData.heroDeathWorldPosition = this._heroDeathWorldPosition;
        app.combatData.gameOverReason = GameOverReason.HERO_DEAD;
        const heroController = this.node.getComponent(HeroController);
        heroController.enterDeadState();
        app.combatData.battlePauseSystem.pause(BattlePauseReason.GAME_OVER);
    }

    /** 按 20% 阈值更新低血量事件状态 */
    private updateHpLowState() {
        /** 当前血量是否低于 20% */
        const isHpLow = this.currentHp / this.maxHealth < 0.2;
        if (this._isHpLow === isHpLow) {
            return;
        }
        this._isHpLow = isHpLow;
        app.notification.emit(AppEventType.UPDATE_HP_LOW_EVENT, isHpLow);
    }

    /** 初始化初始武器技能等级 */
    private initializeWeaponSkillLevelMap() {
        const useSkillList = this.heroData.useSkillList;
        const weaponSkillIdSet: Set<number> = new Set();
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            weaponSkillIdSet.add(weaponEntryRuntimeList[i].skillId);
        }
        for (let i = 0; i < useSkillList.length; i++) {
            const skillId = useSkillList[i];
            if (!weaponSkillIdSet.has(skillId)) {
                continue;
            }
            this._weaponSkillLevelMap.set(skillId, 1);
        }
    }
}
