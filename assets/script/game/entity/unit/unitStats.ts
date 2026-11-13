import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { DropItemInitData, getDropItemPoolKey } from '../../battle/common/dropItem';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { EnemyHpBar } from '../../battle/ui/enemyHpBar';
import { ShowNumber } from '../../battle/ui/showNumber';
import { BattleAttributeStats } from '../common/battleAttributeStats';
import type { UnitController } from './unitController';
import { getEnemyJadeReward } from '../../../model/balanceProgression';

const { ccclass } = _decorator;

/** Boss 死亡掉落散布半径 */
const BOSS_DROP_SCATTER_RADIUS = 250;
/** 精英金币逐枚掉落的散布半径 */
const ELITE_GOLD_SCATTER_RADIUS = 180;
/** Boss 金币逐枚掉落的散布半径 */
const BOSS_GOLD_SCATTER_RADIUS = 320;

/**
 * UnitStats - 通用单位数值/配置
 *
 * 用途
 * - 保存并初始化单位的追击、掉落与显示相关状态；
 * - 继承通用属性底层，实现与英雄一致的 buff 结算；
 * - 负责单位血条、死亡与掉落链路。
 */
@ccclass('UnitStats')
export class UnitStats extends BattleAttributeStats {
    /** 被动技能合并后的近战受伤倍率，每次出生重新计算 */
    private _meleeDamageMultiplier = 1;
    /** 被动技能合并后的远程受伤倍率，每次出生重新计算 */
    private _rangedDamageMultiplier = 1;
    /** 按来源保存伤害类型修正，只在来源变化时重算倍率 */
    private _damageTypeModifiers = new Map<object, { damageType: 'MELEE' | 'RANGED'; multiplier: number }>();
    /** 掉落散落半径 */
    private _dropScatterRadius: number = 70;

    /** 掉落出生坐标缓存 */
    private _dropSpawnWorldPosition: Vec3 = new Vec3();

    /** 最后伤害来源坐标缓存 */
    private _damageCasterWorldPosition: Vec3 = new Vec3();

    /** 血条定位挂点缓存 */
    private _hpPosNode: Node = null;

    /** 基础追击范围 */
    private _baseChaseRange: number = 0;

    /** 状态机脚本 */
    unitController: UnitController = null;

    /** 血条激活节点 */
    public hpUiNode: { node: Node, script: EnemyHpBar } = null;

    /** 当前是否正在创建血条 */
    private _isCreatingHpUi: boolean = false;

    /** 血条所属单位生命周期版本 */
    private _hpUiVersion: number = 0;

    /** 是否已经死亡 */
    private _isDead: boolean = false;

    /** 最后一次伤害来源节点 */
    private _lastDamageCasterNode: Node = null;
    /** 最后一次命中是否允许触发玩家套装击杀效果 */
    private _lastDamageAllowsEquipmentSet = false;

    /** 本次死亡经验掉落倍率 */
    private _deathExperienceDropMultiplier: number = 1;

    /** 本次死亡经验掉落替换物品编号 */
    private _deathExperienceDropReplacementItemId: number = 0;

    /** 动画组件 */
    private _animation:Animation = null;

    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    /** 初始化各项脚本 */
    public addListener() {
        this.initUnitAttribute();
    }

    /** 初始化单位属性 */
    public initUnitAttribute() {
        this.cacheHpPosNode();
        this.recycleHpUi();
        this._isDead = false;
        this._lastDamageCasterNode = null;
        this._lastDamageAllowsEquipmentSet = false;
        this._deathExperienceDropMultiplier = 1;
        this._deathExperienceDropReplacementItemId = 0;
        this._damageTypeModifiers.clear();
        this.refreshDamageTypeMultipliers();
        const baseMultiplier = this.readBaseMultiplier();
        this._baseSpeed = this.readUnitNumber('speed');
        this._baseMaxHealth = this.readUnitNumber('health') * baseMultiplier;
        this._baseAttack = this.readUnitNumber('attack') * baseMultiplier;
        this._baseAttackInterval = this.readUnitNumber('attackInterval');
        this._baseChaseRange = this.readUnitNumber('chaseRange');
        this._baseAttackRange = this.readUnitNumber('attackRange');
        this._size = this.readUnitNumber('size');
        this._baseCritRate = this.readUnitOptionalNumber('critRate', 0);
        this._baseCritDamage = this.readUnitOptionalNumber('critDamage', 0);
        this._baseArmor = this.readUnitOptionalNumber('armor', 0) * baseMultiplier;
        this._baseSkillRange = this.readUnitOptionalNumber('skillRange', 0);
        this._basePickupRadius = this.readUnitOptionalNumber('pickupRadius', 0);
        this._resetBattleAttributeState();
        this._currentHealth = this.maxHealth;
        if (this.unitController.unitType === 'elites' || this.isBossUnit() || this.isPlayerSummon()) {
            this.showHpUi();
        }
    }

    /** 狂暴沿用基础系数的生命、攻击与护甲范围，并保持当前生命比例 */
    public applyRampageMultiplier() {
        /** 强化前最大生命 */
        const oldMaxHealth = this.maxHealth;
        this._baseMaxHealth *= 10;
        this._baseAttack *= 10;
        this._baseArmor *= 10;
        this._syncCurrentHealthByMaxHealthRatio(oldMaxHealth);
    }

    /** 按来源注册通用伤害类型修正，同一来源重复应用会覆盖旧值。 */
    public setDamageTypeMultiplier(source: object, damageType: 'MELEE' | 'RANGED', multiplier: number) {
        if ((damageType !== 'MELEE' && damageType !== 'RANGED') || !Number.isFinite(multiplier) || multiplier < 0) {
            throw new Error('[UnitStats] 伤害类型修正非法: type=' + damageType + ', multiplier=' + multiplier);
        }
        this._damageTypeModifiers.set(source, { damageType, multiplier });
        this.refreshDamageTypeMultipliers();
    }

    /** 技能撤销时移除自身来源，不影响其他被动效果。 */
    public removeDamageTypeMultiplier(source: object) {
        if (this._damageTypeModifiers.delete(source)) this.refreshDamageTypeMultipliers();
    }

    /** 仅在修正增删时合并，命中时直接读取缓存。 */
    private refreshDamageTypeMultipliers() {
        this._meleeDamageMultiplier = 1;
        this._rangedDamageMultiplier = 1;
        for (const modifier of this._damageTypeModifiers.values()) {
            if (modifier.damageType === 'MELEE') this._meleeDamageMultiplier *= modifier.multiplier;
            else this._rangedDamageMultiplier *= modifier.multiplier;
        }
    }

    /** 受到伤害 */
    public takeDamage(damage: number, casterNode?: Node, isCritical: boolean = false, sourceId: number = 0,
        isEquipmentSetDamage: boolean = false, targetBonusesApplied = false, damageType: 'MELEE' | 'RANGED' = 'RANGED') {
        // 中立傀儡任务尚未转化时不参与交战，也不接受直接技能伤害。
        if (this.unitController.unitData.untargetable === true) return 0;
        if (this._isDead) {
            return 0;
        }
        this._lastDamageCasterNode = casterNode || null;
        this._lastDamageAllowsEquipmentSet = !isEquipmentSetDamage && casterNode === app.combatData.heroData.node && this.unitController.campId === 2;
        if (!isEquipmentSetDamage && !targetBonusesApplied) {
            damage *= Math.max(0, 1 + this.getIncomingDamageBonusPercent(casterNode) / 100);
        }
        if (damage > 0) {
            this.unitController.activateBossHatredByPlayerAttack(casterNode);
        }
        this.hitFlashRed();
        if (isCritical) {
            app.audioMgr.playEnemyCriticalHitClip();
        }
        else {
            app.audioMgr.playEnemyHurtClip();
        }
        if (!isEquipmentSetDamage && casterNode === app.combatData.heroData.node && this.unitController.campId === 2) {
            damage += app.combatData.heroData.stats.getTalentDamageBonus(this.unitController.unitType === 'boss');
        }
        /** 分类抗性涵盖本次命中的天赋附加伤害，不参与通用免伤加算。 */
        damage *= damageType === 'MELEE' ? this._meleeDamageMultiplier : this._rangedDamageMultiplier;
        /** 本次直接命中资格独立保存，套装范围伤害可能同步重入当前单位 */
        const directHit = this._lastDamageAllowsEquipmentSet && damage > 0;
        /** 命中时单位生命周期编号 */
        const unitId = directHit ? app.combatData.unitRegistrySystem.getUnitByNode(this.node).unitId : 0;
        if (directHit) app.combatData.heroData.stats.equipmentSetEffects.beforeDirectHit(this);
        if (this.isGmLockHpEnabled()) {
            /** 锁血模式沿用同一套护甲与独立免伤公式 */
            const finalDamage = this.calculateTakenDamage(damage);
            ShowNumber.showDamage(this.node, finalDamage, isCritical);
            if (directHit && finalDamage > 0) app.combatData.heroData.stats.equipmentSetEffects.afterDirectHit(this.node.worldPosition, unitId);
            return finalDamage;
        }
        /** 护甲结算后的实际伤害 */
        const finalDamage = super.takeDamage(damage, casterNode, isCritical, sourceId);
        if (directHit && finalDamage > 0) app.combatData.heroData.stats.equipmentSetEffects.afterDirectHit(this.node.worldPosition, unitId);
        return finalDamage;
    }

    /** 彩词条与套装条件返回百分点，与技能普通增伤加算 */
    public getIncomingDamageBonusPercent(casterNode: Node | undefined) {
        if (casterNode !== app.combatData.heroData.node) {
            return 0;
        }
        return this.getColorAffixDamageBonusPercent(casterNode) + (this.unitController.campId === 2
            ? app.combatData.heroData.stats.equipmentSetEffects.getDirectDamageBonusPercent(this)
                + app.combatData.getConsumableDamageBonus(this.isBossUnit()) : 0);
    }

    /** 读取彩词条的全伤害与距离条件增伤百分点 */
    private getColorAffixDamageBonusPercent(casterNode: Node) {
        const colorAffixId = app.combatData.colorAffixId;
        if (colorAffixId === 201) {
            return 40;
        }
        if (colorAffixId === 214) {
            return 50;
        }
        if (colorAffixId !== 204 && colorAffixId !== 212) {
            return 0;
        }
        casterNode.getWorldPosition(this._damageCasterWorldPosition);
        this.node.getWorldPosition(this._dropSpawnWorldPosition);
        const distance = Vec3.distance(this._damageCasterWorldPosition, this._dropSpawnWorldPosition);
        if (colorAffixId === 204 && distance <= 100) {
            return 20;
        }
        if (colorAffixId === 212 && distance > 200) {
            return 20;
        }
        return 0;
    }

    /** 回复生命值 */
    public heal(amount: number) {
        if (this._isDead) {
            return;
        }
        super.heal(amount);
    }

    /** 重置状态 */
    public resetStats() {
        this.recycleHpUi();
        this._isDead = false;
        this._lastDamageAllowsEquipmentSet = false;
        this._deathExperienceDropMultiplier = 1;
        this._deathExperienceDropReplacementItemId = 0;
        this.currentHp = this.maxHealth;
    }

    /** 按技能效果处决当前单位 */
    public executeBySkill(casterNode: Node, experienceDropMultiplier: number, experienceDropReplacementItemId: number) {
        if (this.isGmLockHpEnabled()) {
            return;
        }
        if (!Number.isFinite(experienceDropMultiplier) || experienceDropMultiplier <= 0) {
            throw new Error(`[UnitStats] 技能处决经验倍率非法: unit=${this.unitController.unitData.name}, multiplier=${experienceDropMultiplier}`);
        }
        const replacementItemRuntime = app.itemRuntimeData.getItemRuntime(experienceDropReplacementItemId);
        if (replacementItemRuntime.itemType !== 'exp') {
            throw new Error(`[UnitStats] 技能处决经验替换物品不是经验类型: unit=${this.unitController.unitData.name}, itemId=${experienceDropReplacementItemId}`);
        }
        this._lastDamageCasterNode = casterNode;
        this._lastDamageAllowsEquipmentSet = casterNode === app.combatData.heroData.node && this.unitController.campId === 2;
        this._deathExperienceDropMultiplier = experienceDropMultiplier;
        this._deathExperienceDropReplacementItemId = experienceDropReplacementItemId;
        this.currentHp = 0;
    }

    /** 获取追击范围 */
    public get chaseRange(): number {
        return this._baseChaseRange;
    }

    /** 血量变化后刷新血条 */
    protected onCurrentHealthChanged() {
        if (this.isBossUnit()) {
            app.combatData.commonBattleHUD.refreshBossHp(this);
            return;
        }
        if (this.unitController.unitType === 'elites' || this.isPlayerSummon()) {
            this.showHpUi();
        }
    }

    /** 自爆生效后立即死亡，只为本次结算指定表现，不保留到对象池下一生命周期。 */
    public dieBySelfDestruct() {
        if (this._isDead) return;
        this._currentHealth = 0;
        this.onCurrentHealthZero(true);
    }

    /** 血量归零后执行统一死亡结算，自爆仅替换控制器的死亡表现。 */
    protected onCurrentHealthZero(isSelfDestruct = false) {
        if (this._isDead) {
            return;
        }
        this._isDead = true;
        this.unitController.recycleRampageEffect();
        if (this.unitController.campId === 2 && this.unitController.unitData.summonerUnitId === undefined) {
            app.combatData.heroData.stats.equipmentSetEffects.onEnemyDeath(this, this._lastDamageAllowsEquipmentSet);
        } else if (this.unitController.campId === 1 && this.unitController.unitData.brainTypeOverride === 'summon') {
            app.combatData.heroData.stats.equipmentSetEffects.onSummonDeath(this);
        }
        this.recycleHpUi();
        if (this.isBossUnit()) {
            app.combatData.commonBattleHUD.removeBossHp(this);
        }

        if (this._lastDamageCasterNode !== null) {
            if (this.unitController.unitData.summonerUnitId === undefined && this.shouldReportEnemyKilled()) {
                app.combatData.battleSkillSystem.notifyEnemyKilled(this._lastDamageCasterNode, 1);
            }
        }
        if (!isSelfDestruct && this._lastDamageCasterNode !== null && this.unitController.unitData.summonerUnitId === undefined && this.shouldRecordEnemyTask()) {
            app.taskSystem.recordKillEnemy(this.readTaskTypeKey(), 1);
        }
        this.cancelActiveEnemySkills();
        app.combatData.battleEffectSystem.clearEffectsByUnitNode(this.node);
        app.notification.emit(AppEventType.ENEMY_DEAD_EVENT, this.node, this._lastDamageCasterNode);
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        /** 本次死亡生成的掉落节点数量 */
        const deathDropCount = this.spawnDeathDrops();
        if ((this.isBossUnit() || this.unitController.unitData.isStageVictoryElite === true)
            && this.unitController.unitData.skipBossDeathSettlement !== true) {
            app.notification.emit(AppEventType.BOSS_DEAD_EVENT, deathDropCount, this.unitController.unitData.isStageVictoryElite === true);
        }
        this.unitController.die(isSelfDestruct);
    }

    /** 友军召唤物常驻显示头顶HP，中立任务士兵不显示 */
    private isPlayerSummon() {
        return this.unitController.campId === 1 && this.unitController.unitData.brainTypeOverride === 'summon';
    }

    /** 显示血条 */
    private async showHpUi() {
        if (this._isDead) {
            return;
        }
        if (this.unitController.unitType !== 'elites' && !this.isBossUnit() && !this.isPlayerSummon()) {
            return;
        }

        if (this.hpUiNode) {
            this.hpUiNode.script.refreshHp(this.currentHp, this.maxHealth);
            return;
        }
        if (this._isCreatingHpUi) {
            return;
        }

        this._isCreatingHpUi = true;
        /** 本次血条创建对应的单位生命周期版本 */
        const requestHpUiVersion = this._hpUiVersion;
        /** 血条或标识初始化参数 */
        const data = {
            target: this._hpPosNode,
            ownerStats: this,
            maxHp: this.maxHealth,
            curHp: this.currentHp,
            isBoss: this.isBossUnit(),
            showMarking: this.unitController.unitData.battleQuestInstanceId !== undefined,
            isPlayerSummon: this.isPlayerSummon(),
        };
        try {
            /** 精英与召唤物复用血条池，Boss 使用独立常驻标识 */
            const hpUiNode = await app.objectPoolManager.spawnAndInit(data.isBoss ? 'marking' : 'enemyHpBar', data, app.combatData.worldRoot.uiRoot);
            /** 当前血条脚本 */
            const hpBar = app.objectPoolManager.getCachedScript<EnemyHpBar>(hpUiNode);

            if (this._isDead || requestHpUiVersion !== this._hpUiVersion) {
                hpBar.recycleSelf();
                return;
            }

            this.hpUiNode = {
                node: hpUiNode,
                script: hpBar,
            };
            hpBar.refreshHp(this.currentHp, this.maxHealth);
        }
        finally {
            if (requestHpUiVersion === this._hpUiVersion) {
                this._isCreatingHpUi = false;
            }
        }
    }

    /** 回收当前血条并使未完成的创建请求失效 */
    public recycleHpUi() {
        this._hpUiVersion += 1;
        this._isCreatingHpUi = false;
        if (this.hpUiNode) {
            const hpUiNode = this.hpUiNode;
            this.hpUiNode = null;
            hpUiNode.script.recycleSelf();
        }
    }

    /** 缓存血条定位挂点 */
    private cacheHpPosNode() {
        if (this._hpPosNode === null) {
            this._hpPosNode = this.node.getChildByName('hpPos');
        }
    }

    /** 取消当前节点上仍在执行的敌方技能 */
    private cancelActiveEnemySkills() {
        /** 当前节点上的敌方技能组件列表 */
        const enemySkillComponentList = this.node.getComponents(BaseEnemySkill);
        for (let i = 0; i < enemySkillComponentList.length; i++) {
            enemySkillComponentList[i].onCasterDeath();
        }
    }

    /** 生成死亡掉落 */
    private spawnDeathDrops() {
        /** 只有当前托管目标死亡才创建收取批次，零掉落会在下轮立即结束 */
        const targetLootCollection = app.combatData.autoPlay.beginTargetLoot(this);
        /** 当前单位掉落池编号 */
        const dropPoolId = Number(this.unitController.unitData.dropPoolId);
        if (!Number.isFinite(dropPoolId)) {
            throw new Error(`[UnitStats] 单位掉落池编号非法: unit=${this.unitController.unitData.name}, dropPoolId=${this.unitController.unitData.dropPoolId}`);
        }
        if (dropPoolId <= 0) {
            return 0;
        }

        /** 掉落结果列表 */
        const dropResultList = this.buildDropResultList(dropPoolId);
        if (dropResultList.length <= 0) {
            return 0;
        }
        /** 当前单位经验掉落倍率 */
        const unitExperienceDropMultiplier = this.readExperienceDropMultiplier();
        /** 本次死亡最终经验掉落倍率 */
        const finalExperienceDropMultiplier = unitExperienceDropMultiplier * this._deathExperienceDropMultiplier;
        if (!Number.isFinite(finalExperienceDropMultiplier) || finalExperienceDropMultiplier <= 0) {
            throw new Error(`[UnitStats] 最终经验掉落倍率非法: unit=${this.unitController.unitData.name}, multiplier=${finalExperienceDropMultiplier}`);
        }

        this.node.getWorldPosition(this._dropSpawnWorldPosition);
        if (this.unitController.campId === 2 && this.unitController.unitData.summonerUnitId === undefined
            && (this.unitController.unitType === 'elites' || this.isBossUnit())) {
            app.combatData.dropRegistrySystem.spawnMonsterEquipment(this._dropSpawnWorldPosition.clone(), this.isBossUnit(), targetLootCollection,
                this.unitController.unitData.isStageVictoryElite === true)
                .catch(error => console.error('[UnitStats] 怪物装备掉落生成失败', error));
        }
        /** 掉落生成任务列表 */
        const spawnTaskList: Promise<Node>[] = [];
        /** 参与 Boss 普通掉落拾取计数的数量，宝箱由宝箱系统独立等待 */
        let ordinaryDropCount = 0;
        for (let i = 0; i < dropResultList.length; i++) {
            /** 当前掉落条目 */
            const dropResult = dropResultList[i];
            /** 当前散落目标点 */
            const targetWorldPosition = dropResult.itemId === 506
                ? this._dropSpawnWorldPosition.clone() : this.buildScatterWorldPosition(this._dropSpawnWorldPosition, dropResult.itemId === 501);
            /** 当前掉落物实际编号与运行时配置，避免普通掉落重复查询 */
            const itemId = this.resolveDeathDropItemId(dropResult.itemId);
            const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
            if (itemRuntime.itemType === 'box') {
                app.combatData.dropRegistrySystem.spawnDroppedTreasureBox(targetWorldPosition,
                    this.isBossUnit() || this.unitController.unitData.isStageVictoryElite === true, this._dropSpawnWorldPosition, this.isBossUnit(), targetLootCollection);
                continue;
            }
            /** 当前掉落所属的托管收取记录 */
            const targetLoot = targetLootCollection === null ? undefined
                : app.combatData.dropRegistrySystem.trackTargetLoot(targetLootCollection, targetWorldPosition);
            /** 生成前同时绑定账本和真实散落点，异步出池不能漏记 */
            const initData: DropItemInitData = {
                targetLoot,
                logicalRewardId: app.combatData.dropRegistrySystem.trackLogicalReward({ itemId, count: dropResult.count,
                    experienceMultiplier: finalExperienceDropMultiplier, source: 'monster', targetLoot }, this._dropSpawnWorldPosition),
                itemId: itemId,
                count: dropResult.count,
                spawnWorldPosition: this._dropSpawnWorldPosition.clone(),
                targetWorldPosition: targetWorldPosition,
                // spawnDelaySec: i * 0.03,
                spawnDelaySec: 0,
                experienceMultiplier: finalExperienceDropMultiplier,
                autoRecycleDelaySec: 10,
                isBossDrop: this.isBossUnit() || this.unitController.unitData.isStageVictoryElite === true,
                source: 'monster',
            };
            ordinaryDropCount += 1;
            spawnTaskList.push(
                app.objectPoolManager.spawnAndInit(
                    getDropItemPoolKey(itemRuntime),
                    initData,
                    app.combatData.worldRoot.entityRoot,
                    this._dropSpawnWorldPosition,
                )
            );
        }
        // 逻辑奖励已在入队前登记，精英磁吸无需等待对象池异步生成。
        if (this.unitController.unitType === 'elites') app.combatData.dropRegistrySystem.pickupAllExperienceByHero();
        Promise.all(spawnTaskList).catch(error => console.error('[UnitStats] 死亡掉落生成失败', error));
        return ordinaryDropCount;
    }

    /** 读取当前单位经验掉落倍率 */
    private readExperienceDropMultiplier() {
        const multiplier = Number(this.unitController.unitData.experienceDropMultiplier);
        if (!Number.isFinite(multiplier) || multiplier <= 0) {
            throw new Error(`[UnitStats] 单位经验掉落倍率非法: unit=${this.unitController.unitData.name}, multiplier=${this.unitController.unitData.experienceDropMultiplier}`);
        }
        return multiplier;
    }

    /** 解析本次死亡实际掉落物品编号 */
    private resolveDeathDropItemId(itemId: number) {
        if (this._deathExperienceDropReplacementItemId <= 0) {
            return itemId;
        }
        const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
        if (itemRuntime.itemType !== 'exp') {
            return itemId;
        }
        return this._deathExperienceDropReplacementItemId;
    }

    /** 构建死亡掉落结果列表 */
    private buildDropResultList(dropPoolId: number) {
        /** 掉落池运行时数据 */
        const dropPoolRuntime = app.itemRuntimeData.getDropPoolRuntime(dropPoolId);
        /** 掉落结果列表 */
        const dropResultList: { itemId: number; count: number }[] = [];

        for (let i = 0; i < dropPoolRuntime.entryList.length; i++) {
            /** 当前条目独立判定掉落概率，零不掉落，百分之百不抽随机数 */
            const selectedEntry = dropPoolRuntime.entryList[i];
            if (selectedEntry.weight === 0
                || (selectedEntry.weight < 100 && Math.random() * 100 >= selectedEntry.weight)) {
                continue;
            }
            /** 本次固定掉落数量 */
            const dropCount = selectedEntry.itemId === 501 && (this.isBossUnit() || this.unitController.unitType === 'elites')
                ? getEnemyJadeReward(app.combatData.isEndlessMode ? app.combatData.endlessRewardMapId : app.combatData.mapId,
                    this.isBossUnit()) : selectedEntry.count;
            if (selectedEntry.itemId === 501 && (this.isBossUnit() || this.unitController.unitType === 'elites')) {
                // 精英和 Boss 的金币逐枚生成，每个节点只承载一枚奖励。
                /** 本次逐枚生成的金币序号 */
                for (let coinIndex = 0; coinIndex < dropCount; coinIndex++) {
                    dropResultList.push({ itemId: selectedEntry.itemId, count: 1 });
                }
            } else {
                // 其他奖励继续聚合，减少经验等掉落的节点开销。
                dropResultList.push({ itemId: selectedEntry.itemId, count: dropCount });
            }
        }
        return dropResultList;
    }

    /** 生成单个掉落的散落目标点 */
    private buildScatterWorldPosition(originWorldPosition: Vec3, isGold: boolean) {
        if (isGold && (this.isBossUnit() || this.unitController.unitType === 'elites')) {
            return this.buildAreaScatterWorldPosition(originWorldPosition, this.isBossUnit() ? BOSS_GOLD_SCATTER_RADIUS : ELITE_GOLD_SCATTER_RADIUS);
        }
        if (this.isBossUnit()) {
            return this.buildAreaScatterWorldPosition(originWorldPosition, BOSS_DROP_SCATTER_RADIUS);
        }
        /** 当前散落角度 */
        const angle = Math.random() * Math.PI * 2;
        /** 当前散落半径 */
        const radius = 28 + Math.random() * this._dropScatterRadius;
        /** 当前偏移 X */
        const offsetX = Math.cos(angle) * radius;
        /** 当前偏移 Y */
        const offsetY = Math.sin(angle) * radius;
        return new Vec3(
            originWorldPosition.x + offsetX,
            originWorldPosition.y + offsetY,
            originWorldPosition.z,
        );
    }

    /** 在死亡位置周围按指定半径和面积均匀生成散落目标点 */
    private buildAreaScatterWorldPosition(originWorldPosition: Vec3, scatterRadius: number) {
        /** 当前散落角度 */
        const angle = Math.random() * Math.PI * 2;
        /** 面积均匀分布的散落半径 */
        const radius = Math.sqrt(Math.random()) * scatterRadius;
        return new Vec3(
            originWorldPosition.x + Math.cos(angle) * radius,
            originWorldPosition.y + Math.sin(angle) * radius,
            originWorldPosition.z,
        );
    }

    /** 是否需要上报敌人击杀 */
    private shouldReportEnemyKilled() {
        return this.unitController.campId === 2;
    }

    /** 是否需要记录敌人任务 */
    private shouldRecordEnemyTask() {
        return this.unitController.campId === 2;
    }

    /** 当前单位是否为 Boss */
    private isBossUnit() {
        return this.unitController.unitType === 'boss';
    }

    /** 读取单位必填数值配置 */
    private readUnitNumber(key: string) {
        const rawValue = this.unitController.unitData[key];
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[UnitStats] 单位数值配置非法: key=${key}, unit=${this.unitController.unitData.name}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取单位可选数值配置 */
    private readUnitOptionalNumber(key: string, defaultValue: number) {
        const rawValue = this.unitController.unitData[key];
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return defaultValue;
        }
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[UnitStats] 单位可选数值配置非法: key=${key}, unit=${this.unitController.unitData.name}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取单位基础倍率 */
    private readBaseMultiplier() {
        const numberValue = Number(this.unitController.baseMultiplier);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new Error(`[UnitStats] 单位基础倍率非法: unit=${this.unitController.unitData.name}, baseMultiplier=${this.unitController.baseMultiplier}`);
        }
        return numberValue * this.unitController.stageAttributeMultiplier;
    }

    /** 当前单位是否启用 GM 锁血 */
    private isGmLockHpEnabled() {
        return this.unitController.unitData.gmLockHp === true;
    }

    /** 读取单位任务类型键 */
    private readTaskTypeKey() {
        /** 任务类型键 */
        const typeKey = String(this.unitController.unitData.typeKey).trim();
        if (typeKey.length <= 0) {
            throw new Error(`[UnitStats] 单位缺少任务类型键: unit=${this.unitController.unitData.name}`);
        }
        return typeKey;
    }

    /** 播放受击闪红 */
    private hitFlashRed() {
        if(!this._animation){
            this._animation = this.node.getComponent(Animation);
        }
        this._animation.play();
    }
}
