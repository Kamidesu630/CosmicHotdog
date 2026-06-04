import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { DropEntryRuntime } from '../../../cfg/itemRuntimeData';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { DropItemInitData } from '../../battle/common/dropItem';
import { EnemyController } from './enemyController';
import { HpBar, HpBarType } from '../../battle/ui/hpBar';


const { ccclass } = _decorator;

/**
 * EnemyStats - 怪物数值/配置
 *
 * 用途
 * - 保存并初始化怪物的移动/追击/攻击/生命/体积/伤害等参数；
 * - 负责怪物血条 UI 的生成与事件联动；
 * - 支持从 data.json 读取预设（区分点击/摇杆模式）。
 */

@ccclass('EnemyStats')
export class EnemyStats extends BaseWindow {
    /** 掉落散落半径 */
    private _dropScatterRadius: number = 70;

    /** 掉落最小拾取半径 */
    private _dropPickupRadius: number = 70;

    /** 掉落出生坐标缓存 */
    private _dropSpawnWorldPosition: Vec3 = new Vec3();

    /**移动速度*/
    private _speed: number;

    /**追击范围*/
    private _chaseRange: number;

    /**攻击范围*/
    private _attackRange: number;

    /**攻击间隔（秒）*/
    private _attackInterval: number;

    /**当前生命值*/
    private _currentHp: number;

    /**最大生命值*/
    private maxHealth: number;

    /**碰撞半径*/
    private _size: number;

    /**伤害*/
    private _attack: number;


    /**状态机脚本*/
    enemyController: EnemyController = null;

    /**血条激活节点*/
    public hpUiNode: {node: Node, script: any} = null;

    /**是否已经死亡*/
    private _isDead: boolean = false;

    constructor(){
        super();
    }
        
    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any){
        super.initUI();
        this.addListener();
    }
    /**初始化各项脚本*/
    public addListener(){
        this.initEnemyAttribute();
    }

    /**初始化怪物属性*/
    public initEnemyAttribute() {
        this._isDead = false;
        this.hpUiNode = null;
        
        this._speed = this.enemyController.enemyData.speed;
        this.maxHealth = this.enemyController.enemyData.health;
        this._attack = this.enemyController.enemyData.attack;
        this._attackInterval = this.enemyController.enemyData.attackInterval;
        this._chaseRange = this.enemyController.enemyData.chaseRange;
        this._attackRange = this.enemyController.enemyData.attackRange;
        this._size = this.enemyController.enemyData.size;

        this._currentHp = this.maxHealth;
    }

    /**血量更新*/
    public async takeDamage(damage: number) {
        if (this._isDead) {
            return;
        }

        // 更新血量
        this.currentHp = this._currentHp - damage;
    }

    /**显示血条*/
    private async showHpUi() { 
        if (this._isDead) {
            return;
        }

        if(!this.hpUiNode){
            const data = {
            target: this.node,
            ownerStats: this,
            type: HpBarType.ENEMY,
            maxHp: this.maxHealth,
            curHp: this.currentHp,
            }
            const hpUiNode = await app.objectPoolManager.spawnAndInit('hpBar',data,app.combatData.worldRoot.uiRoot);

            if (this._isDead) {
                hpUiNode.getComponent(HpBar).recycleSelf();
                return;
            }

            this.hpUiNode = {
                node: hpUiNode,
                script: hpUiNode.getComponent(HpBar),
            };
        }
        else {
            this.hpUiNode.script.refreshHp(this.currentHp, this.maxHealth);
            this.hpUiNode.script.updateHideTime();
        }
    }


    /**更新血量*/
    set currentHp(val: number) {
        this._currentHp = Math.max(0, val);

        if (this._currentHp <= 0) {
            this._isDead = true;

            if (this.hpUiNode) {
                const hpUiNode = this.hpUiNode;
                this.hpUiNode = null;
                hpUiNode.script.playZeroAndRecycle();
            }

            app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
            this.spawnDeathDrops();
            this.enemyController.die();
            return;
        }

        this.showHpUi();
    }

    /**
     * 重置状态
     */
    public resetStats(){
        this._isDead = false;
        this.currentHp = this.maxHealth;
    }
    /**
     * 获取当前血量
     */
    public get currentHp(): number {
        return this._currentHp;
    }
    /** 获取速度 */
    public get speed(): number {
        return this._speed;
    }
    /**
     * 获取最大血量
     */
    public get maxHp(): number {
        return this.maxHealth;
    }
    /**
     * 获取攻击力
     */
    public get attack(): number {
        return this._attack;
    }
    /**获取攻击速度*/
    public get attackInterval(): number {
        return this._attackInterval;
    }
    /**获取追击范围*/
    public get chaseRange(): number {
        return this._chaseRange;
    }
    /**获取攻击范围*/
    public get attackRange(): number {
        return this._attackRange;
    }
    /**获取怪物体积*/
    public get size(): number {
        return this._size;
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
                pickupRadius: this._dropPickupRadius,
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
}
