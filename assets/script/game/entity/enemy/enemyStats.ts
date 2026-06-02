import { _decorator, Component, CCFloat, CCInteger, Node, Prefab, instantiate, Vec3, Enum, Animation, CCBoolean } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EnemyController } from './enemyController';
import { HpBar, HpBarType } from '../../battle/ui/hpBar';


const { ccclass, property } = _decorator;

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
    /**怪物数据*/
    enemyData:any = {};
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

    /**血条请求版本*/
    private _hpUiVersion: number = 0;

    /**死亡后待回收的血条脚本*/
    private _pendingRecycleHpBar: HpBar = null;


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
        const data:any = app.dataConfig.getTable("enemyData");
        const enemyId = this.enemyController.enemyId;
        this.enemyData = data[String(enemyId)];
        
        this._speed = this.enemyData.speed;
        this.maxHealth = this.enemyData.health;
        this._attack = this.enemyData.attack;
        this._attackInterval = this.enemyData.attackInterval;
        this._chaseRange = this.enemyData.chaseRange;
        this._attackRange = this.enemyData.attackRange;

        this._currentHp = this.maxHealth;
    }

    /**血量更新*/
    public async takeDamage(damage: number) {
        // 更新血量
        this.currentHp = this._currentHp - damage;
    }

    /**显示血条*/
    private async showHpUi() { 
        if (this._isDead) {
            return;
        }

        if(!this.hpUiNode){
            /** 当前血条请求版本 */
            const hpUiVersion = this._hpUiVersion;
            const data = {
            target: this.node,
            type: HpBarType.ENEMY,
            maxHp: this.maxHealth,
            curHp: this.currentHp,
            }
            const hpUiNode = await app.objectPoolManager.spawnAndInit('hpBar',data,app.combatData.worldRoot.uiRoot);

            if (this._isDead || hpUiVersion !== this._hpUiVersion) {
                hpUiNode.getComponent(HpBar).reset();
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
            this._hpUiVersion += 1;

            if (this.hpUiNode) {
                this.hpUiNode.script.refreshHp(this._currentHp, this.maxHealth);
                this._pendingRecycleHpBar = this.hpUiNode.script;
                this.scheduleOnce(this.recycleDeadHpBar, 0);
            }

            this.enemyController.die();
            return;
        }

        this.showHpUi();
    }

    /**
     * 重置状态
     */
    public resetStats(){
        if (this._pendingRecycleHpBar) {
            this.unschedule(this.recycleDeadHpBar);
            this._pendingRecycleHpBar = null;
        }

        this._isDead = false;
        this._hpUiVersion += 1;
        this.currentHp = this.maxHealth;
    }

    /**重置血条ui*/
    public recycleHpUi() {
        this.hpUiNode = null;
    }

    /**回收死亡怪物血条*/
    private recycleDeadHpBar() {
        this._pendingRecycleHpBar.reset();
        this._pendingRecycleHpBar = null;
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

} 
