import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../app';
import { DropEntryRuntime } from '../../../cfg/itemRuntimeData';
import { DropItemInitData } from '../../battle/common/dropItem';
import { HpBar, HpBarType } from '../../battle/ui/hpBar';
import { BattleAttributeStats } from '../common/battleAttributeStats';
import { EnemyController } from './enemyController';

const { ccclass } = _decorator;

/**
 * EnemyStats - 怪物数值/配置
 *
 * 用途
 * - 保存并初始化怪物的追击、掉落与显示相关状态；
 * - 继承通用属性底层，实现与英雄一致的 buff 结算；
 * - 负责怪物血条、死亡与掉落链路。
 */
@ccclass('EnemyStats')
export class EnemyStats extends BattleAttributeStats {
    /** 掉落散落半径 */
    private _dropScatterRadius: number = 70;

    /** 掉落出生坐标缓存 */
    private _dropSpawnWorldPosition: Vec3 = new Vec3();

    /** 基础追击范围 */
    private _baseChaseRange: number = 0;

    /** 状态机脚本 */
    enemyController: EnemyController = null;

    /** 血条激活节点 */
    public hpUiNode: { node: Node, script: HpBar } = null;

    /** 是否已经死亡 */
    private _isDead: boolean = false;

    /** 最后一次伤害来源节点 */
    private _lastDamageCasterNode: Node = null;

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
        this.initEnemyAttribute();
    }

    /** 初始化怪物属性 */
    public initEnemyAttribute() {
        this._isDead = false;
        this.hpUiNode = null;
        this._lastDamageCasterNode = null;
        const baseMultiplier = this.readBaseMultiplier();
        this._baseSpeed = this.readEnemyNumber('speed');
        this._baseMaxHealth = this.readEnemyNumber('health') * baseMultiplier;
        this._baseAttack = this.readEnemyNumber('attack') * baseMultiplier;
        this._baseAttackInterval = this.readEnemyNumber('attackInterval');
        this._baseChaseRange = this.readEnemyNumber('chaseRange');
        this._baseAttackRange = this.readEnemyNumber('attackRange');
        this._size = this.readEnemyNumber('size');
        this._baseCritRate = this.readEnemyOptionalNumber('critRate', 0);
        this._baseCritDamage = this.readEnemyOptionalNumber('critDamage', 0);
        this._baseArmor = this.readEnemyOptionalNumber('armor', 0) * baseMultiplier;
        this._baseSkillRange = this.readEnemyOptionalNumber('skillRange', 0);
        this._basePickupRadius = this.readEnemyOptionalNumber('pickupRadius', 0);
        this._resetBattleAttributeState();
        this._currentHealth = this.maxHealth;
    }

    /** 受到伤害 */
    public takeDamage(damage: number, casterNode?: Node, isCritical: boolean = false) {
        if (this._isDead) {
            return 0;
        }
        this._lastDamageCasterNode = casterNode || null;
        this.hitFlashRed();
        return super.takeDamage(damage, casterNode, isCritical);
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
        this._isDead = false;
        this.currentHp = this.maxHealth;
    }

    /** 获取追击范围 */
    public get chaseRange(): number {
        return this._baseChaseRange;
    }

    /** 血量变化后刷新血条 */
    protected onCurrentHealthChanged() {
        this.showHpUi();
    }

    /** 血量归零后执行怪物死亡链路 */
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

        if (this._lastDamageCasterNode !== null) {
            app.combatData.battleSkillSystem.notifyEnemyKilled(this._lastDamageCasterNode, 1);
        }
        app.taskSystem.recordKillEnemy(this.readTaskTypeKey(), 1);
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        this.spawnDeathDrops();
        this.enemyController.die();
    }

    /** 显示血条 */
    private async showHpUi() {
        if (this._isDead) {
            return;
        }

        if (!this.hpUiNode) {
            const data = {
                target: this.node,
                ownerStats: this,
                type: HpBarType.ENEMY,
                maxHp: this.maxHealth,
                curHp: this.currentHp,
            };
            const hpUiNode = await app.objectPoolManager.spawnAndInit('hpBar', data, app.combatData.worldRoot.uiRoot);

            if (this._isDead) {
                hpUiNode.getComponent(HpBar).recycleSelf();
                return;
            }

            this.hpUiNode = {
                node: hpUiNode,
                script: hpUiNode.getComponent(HpBar),
            };
            return;
        }

        this.hpUiNode.script.refreshHp(this.currentHp, this.maxHealth);
        this.hpUiNode.script.updateHideTime();
    }

    /** 生成死亡掉落 */
    private async spawnDeathDrops() {
        /** 当前怪物掉落池编号 */
        const dropPoolId = this.enemyController.enemyData.dropPoolId;
        if (dropPoolId <= 0) {
            return;
        }

        /** 掉落结果列表 */
        const dropResultList = this.buildDropResultList(dropPoolId);
        if (dropResultList.length <= 0) {
            return;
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
                itemId: dropResult.itemId,
                count: dropResult.count,
                spawnWorldPosition: this._dropSpawnWorldPosition.clone(),
                targetWorldPosition: targetWorldPosition,
                spawnDelaySec: i * 0.03,
            };
            /** 当前物品运行时数据 */
            const itemRuntime = app.itemRuntimeData.getItemRuntime(dropResult.itemId);
            spawnTaskList.push(
                app.objectPoolManager.spawnAndInit(
                    itemRuntime.key,
                    initData,
                    app.combatData.worldRoot.entityRoot,
                    this._dropSpawnWorldPosition,
                )
            );
        }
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
            /** 本次掉落数量 */
            const dropCount = this.randomRangeInt(selectedEntry.minCount, selectedEntry.maxCount);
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

    /** 生成指定区间内的随机整数 */
    private randomRangeInt(minValue: number, maxValue: number) {
        if (maxValue <= minValue) {
            return minValue;
        }
        return minValue + Math.floor(Math.random() * (maxValue - minValue + 1));
    }

    /** 读取怪物必填数值配置 */
    private readEnemyNumber(key: string) {
        const rawValue = this.enemyController.enemyData[key];
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EnemyStats] 怪物数值配置非法: key=${key}, enemy=${this.enemyController.enemyData.name}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取怪物可选数值配置 */
    private readEnemyOptionalNumber(key: string, defaultValue: number) {
        const rawValue = this.enemyController.enemyData[key];
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return defaultValue;
        }
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EnemyStats] 怪物可选数值配置非法: key=${key}, enemy=${this.enemyController.enemyData.name}, value=${rawValue}`);
        }
        return numberValue;
    }

    /** 读取怪物基础倍率 */
    private readBaseMultiplier() {
        const numberValue = Number(this.enemyController.baseMultiplier);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new Error(`[EnemyStats] 怪物基础倍率非法: enemy=${this.enemyController.enemyData.name}, baseMultiplier=${this.enemyController.baseMultiplier}`);
        }
        return numberValue;
    }

    /** 读取怪物任务类型键 */
    private readTaskTypeKey() {
        /** 任务类型键 */
        const typeKey = String(this.enemyController.enemyData.typeKey).trim();
        if (typeKey.length <= 0) {
            throw new Error(`[EnemyStats] 怪物缺少任务类型键: enemy=${this.enemyController.enemyData.name}`);
        }
        return typeKey;
    }

    /** 播放受击闪红 */
    private hitFlashRed() {
        if(!this._animation){
            this._animation = this.node.getComponent(Animation);
        }
        this._animation.play('commonHitRed');
    }
}
