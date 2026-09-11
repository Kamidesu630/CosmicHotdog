import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { DropEntryRuntime } from '../../../cfg/itemRuntimeData';
import { DropItemInitData, getDropItemPoolKey } from '../../battle/common/dropItem';
import { BaseEnemySkill } from '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill';
import { EnemyHpBar } from '../../battle/ui/enemyHpBar';
import { ShowNumber } from '../../battle/ui/showNumber';
import { BattleAttributeStats } from '../common/battleAttributeStats';
import type { UnitController } from './unitController';

const { ccclass } = _decorator;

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
        this._deathExperienceDropMultiplier = 1;
        this._deathExperienceDropReplacementItemId = 0;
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
    }

    /** 受到伤害 */
    public takeDamage(damage: number, casterNode?: Node, isCritical: boolean = false) {
        if (this._isDead) {
            return 0;
        }
        this._lastDamageCasterNode = casterNode || null;
        damage = this.buildColorAffixDamage(damage, casterNode);
        this.hitFlashRed();
        if (isCritical) {
            app.audioMgr.playEnemyCriticalHitClip();
        }
        else {
            app.audioMgr.playEnemyHurtClip();
        }
        if (this.isGmLockHpEnabled()) {
            const finalArmor = this.armor;
            const damageReduction = finalArmor / (finalArmor + this.armorConstant);
            const finalDamage = damage * (1 - damageReduction);
            ShowNumber.showDamage(this.node, finalDamage, isCritical);
            return finalDamage;
        }
        return super.takeDamage(damage, casterNode, isCritical);
    }

    /** 结算彩词条的全伤害与距离伤害 */
    private buildColorAffixDamage(damage: number, casterNode: Node | undefined) {
        if (casterNode !== app.combatData.heroData.node) {
            return damage;
        }
        const colorAffixId = app.combatData.colorAffixId;
        if (colorAffixId === 201) {
            return damage * 1.4;
        }
        if (colorAffixId === 214) {
            return damage * 1.5;
        }
        if (colorAffixId !== 204 && colorAffixId !== 212) {
            return damage;
        }
        casterNode.getWorldPosition(this._damageCasterWorldPosition);
        this.node.getWorldPosition(this._dropSpawnWorldPosition);
        const distance = Vec3.distance(this._damageCasterWorldPosition, this._dropSpawnWorldPosition);
        if (colorAffixId === 204 && distance <= 100) {
            return damage * 1.2;
        }
        if (colorAffixId === 212 && distance > 200) {
            return damage * 1.2;
        }
        return damage;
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
        this.showHpUi();
    }

    /** 血量归零后执行单位死亡链路 */
    protected onCurrentHealthZero() {
        if (this._isDead) {
            return;
        }
        this._isDead = true;
        this.recycleHpUi();
        if (this.isBossUnit()) {
            app.combatData.commonBattleHUD.removeBossHp(this);
        }

        if (this._lastDamageCasterNode !== null) {
            if (this.shouldReportEnemyKilled()) {
                app.combatData.battleSkillSystem.notifyEnemyKilled(this._lastDamageCasterNode, 1);
            }
        }
        if (this.shouldRecordEnemyTask()) {
            app.taskSystem.recordKillEnemy(this.readTaskTypeKey(), 1);
        }
        this.cancelActiveEnemySkills();
        app.combatData.battleEffectSystem.clearEffectsByUnitNode(this.node);
        app.notification.emit(AppEventType.ENEMY_DEAD_EVENT, this.node, this._lastDamageCasterNode);
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        /** 本次死亡生成的掉落节点数量 */
        const deathDropCount = this.spawnDeathDrops();
        if (this.isBossUnit()) {
            app.notification.emit(AppEventType.BOSS_DEAD_EVENT, deathDropCount);
        }
        this.unitController.die();
    }

    /** 显示血条 */
    private async showHpUi() {
        if (this._isDead) {
            return;
        }
        if (this.isBossUnit()) {
            return;
        }

        if (this.hpUiNode) {
            this.hpUiNode.script.refreshHp(this.currentHp, this.maxHealth);
            this.hpUiNode.script.updateHideTime();
            return;
        }
        if (this._isCreatingHpUi) {
            return;
        }

        this._isCreatingHpUi = true;
        /** 本次血条创建对应的单位生命周期版本 */
        const requestHpUiVersion = this._hpUiVersion;
        const data = {
            target: this._hpPosNode,
            ownerStats: this,
            maxHp: this.maxHealth,
            curHp: this.currentHp,
        };
        try {
            const hpUiNode = await app.objectPoolManager.spawnAndInit('enemyHpBar', data, app.combatData.worldRoot.uiRoot);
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
            hpBar.updateHideTime();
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
        /** 掉落生成任务列表 */
        const spawnTaskList: Promise<Node>[] = [];
        for (let i = 0; i < dropResultList.length; i++) {
            /** 当前掉落条目 */
            const dropResult = dropResultList[i];
            /** 当前散落目标点 */
            const targetWorldPosition = this.buildScatterWorldPosition(this._dropSpawnWorldPosition);
            /** 当前掉落初始化参数 */
            const initData: DropItemInitData = {
                itemId: this.resolveDeathDropItemId(dropResult.itemId),
                count: dropResult.count,
                spawnWorldPosition: this._dropSpawnWorldPosition.clone(),
                targetWorldPosition: targetWorldPosition,
                // spawnDelaySec: i * 0.03,
                spawnDelaySec: 0,
                experienceMultiplier: finalExperienceDropMultiplier,
                autoRecycleDelaySec: 10,
                isBossDrop: this.isBossUnit(),
            };
            /** 当前掉落物运行时数据 */
            const itemRuntime = app.itemRuntimeData.getItemRuntime(initData.itemId);
            spawnTaskList.push(
                app.objectPoolManager.spawnAndInit(
                    getDropItemPoolKey(itemRuntime),
                    initData,
                    app.combatData.worldRoot.entityRoot,
                    this._dropSpawnWorldPosition,
                )
            );
        }
        return dropResultList.length;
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

        /** 本轮掉落条目候选列表 */
        const remainEntryList = dropPoolRuntime.entryList.slice();
        /** 本轮应掉落的条目次数 */
        let dropEntryCount = Math.ceil(dropPoolRuntime.totalWeight / 100);
        if (dropEntryCount <= 0) {
            dropEntryCount = 1;
        }
        if (dropEntryCount > remainEntryList.length) {
            dropEntryCount = remainEntryList.length;
        }

        for (let i = 0; i < dropEntryCount; i++) {
            /** 剩余总权重 */
            const remainTotalWeight = this.calculateTotalWeight(remainEntryList);
            /** 当前命中的掉落条目 */
            const selectedEntry = this.selectDropEntry(remainEntryList, remainTotalWeight);
            /** 本次固定掉落数量 */
            const dropCount = selectedEntry.count;
            for (let j = 0; j < dropCount; j++) {
                dropResultList.push({
                    itemId: selectedEntry.itemId,
                    count: 1,
                });
            }

            const selectedIndex = remainEntryList.indexOf(selectedEntry);
            remainEntryList.splice(selectedIndex, 1);
        }
        return dropResultList;
    }

    /** 按权重选择掉落条目 */
    private selectDropEntry(entryList: DropEntryRuntime[], totalWeight: number) {
        /** 当前随机权重点 */
        let remainWeight = Math.random() * totalWeight;
        for (let i = 0; i < entryList.length; i++) {
            /** 当前掉落条目 */
            const entry = entryList[i];
            remainWeight -= entry.weight;
            if (remainWeight <= 0) {
                return entry;
            }
        }
        return entryList[entryList.length - 1];
    }

    /** 计算条目列表总权重 */
    private calculateTotalWeight(entryList: DropEntryRuntime[]) {
        let totalWeight = 0;
        for (let i = 0; i < entryList.length; i++) {
            totalWeight += entryList[i].weight;
        }
        return totalWeight;
    }

    /** 生成单个掉落的散落目标点 */
    private buildScatterWorldPosition(originWorldPosition: Vec3) {
        if (this.isBossUnit()) {
            return this.buildBossScatterWorldPosition(originWorldPosition);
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

    /** 在整个 Boss 限制区域内按面积均匀生成散落目标点 */
    private buildBossScatterWorldPosition(originWorldPosition: Vec3) {
        /** Boss 限制区域世界坐标顶点列表 */
        const arenaPointList = app.combatData.bossArenaWorldPointList;
        if (arenaPointList.length < 3) {
            throw new Error(`[UnitStats] Boss 掉落散布区域顶点数量不足: count=${arenaPointList.length}`);
        }
        /** 以首个顶点为公共点拆分后的三角形总面积 */
        let totalTriangleArea = 0;
        for (let i = 1; i < arenaPointList.length - 1; i++) {
            totalTriangleArea += this.calculateTriangleArea(arenaPointList[0], arenaPointList[i], arenaPointList[i + 1]);
        }
        if (totalTriangleArea <= 0.000001) {
            throw new Error(`[UnitStats] Boss 掉落散布区域面积非法: area=${totalTriangleArea}`);
        }
        /** 按面积选取三角形的随机值 */
        let randomAreaValue = Math.random() * totalTriangleArea;
        for (let i = 1; i < arenaPointList.length - 1; i++) {
            /** 当前候选三角形面积 */
            const triangleArea = this.calculateTriangleArea(arenaPointList[0], arenaPointList[i], arenaPointList[i + 1]);
            if (randomAreaValue > triangleArea) {
                randomAreaValue -= triangleArea;
                continue;
            }
            return this.buildRandomPointInsideTriangle(
                arenaPointList[0],
                arenaPointList[i],
                arenaPointList[i + 1],
                originWorldPosition.z,
            );
        }
        throw new Error('[UnitStats] Boss 掉落散布三角形选取失败');
    }

    /** 计算三角形面积 */
    private calculateTriangleArea(pointA: Vec3, pointB: Vec3, pointC: Vec3) {
        return Math.abs(
            (pointB.x - pointA.x) * (pointC.y - pointA.y)
            - (pointB.y - pointA.y) * (pointC.x - pointA.x),
        ) * 0.5;
    }

    /** 在三角形内部按面积均匀生成随机点 */
    private buildRandomPointInsideTriangle(pointA: Vec3, pointB: Vec3, pointC: Vec3, worldPositionZ: number) {
        /** 用于构建均匀重心坐标的随机平方根 */
        const randomRoot = Math.sqrt(Math.random());
        /** 第二个重心坐标随机值 */
        const randomRatio = Math.random();
        /** 顶点 A 的重心权重 */
        const weightA = 1 - randomRoot;
        /** 顶点 B 的重心权重 */
        const weightB = randomRoot * (1 - randomRatio);
        /** 顶点 C 的重心权重 */
        const weightC = randomRoot * randomRatio;
        return new Vec3(
            pointA.x * weightA + pointB.x * weightB + pointC.x * weightC,
            pointA.y * weightA + pointB.y * weightB + pointC.y * weightC,
            worldPositionZ,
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
        return numberValue;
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
