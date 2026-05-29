import { _decorator, Component, CCFloat, CCInteger, Node, Prefab, instantiate, Vec3, Enum, Animation, CCBoolean } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { EnemyController } from './enemyController';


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
    private _speed: number = 1;

    /**追击范围*/
    private _chaseRange: number = 10;

    /**攻击范围*/
    private _attackRange: number = 2;

    /**攻击间隔（秒）*/
    private _attackInterval: number = 2;

    /**当前生命值*/
    private _currentHp: number = 100;

    /**最大生命值*/
    private _maxHp: number = 100;

    /**碰撞半径*/
    private _size: number = 1;

    /**伤害*/
    private _attack: number = 1;

    /**上次播放近战音效的时间戳（毫秒）*/
    private _lastMeleeSoundTime: number = 0;

    /**近战音效冷却时间（毫秒）*/
    private readonly _meleeSoundCooldown: number = 250; // 0.5秒

    /**状态机脚本*/
    enemyController: EnemyController = null;


    constructor(){
        super();
    }
        
    /**
     * @description: 初始化，由框架自动调用
     */
    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    /**初始化各项脚本*/
    public addListener(){
        this.initEnemyAttribute();
    }

    /**初始化怪物属性*/
    public initEnemyAttribute() {
        const data:{enemy:[]} = app.dataConfig.getTable("enemyData");
        this.enemyData = data.enemy[this.enemyController.enemyId];
        console.log(this.enemyData);
        this._speed = this.enemyData.speed;
        this._maxHp = this.enemyData.health;
        this._attack = this.enemyData.attack;
        this._attackInterval = this.enemyData.attackInterval;
        this._chaseRange = this.enemyData.chaseRange;
        this._attackRange = this.enemyData.attackRange;

        this._currentHp = this._maxHp;
    }

    /**命中判断*/
    public hitTest(id: string, damage: number,blade?:boolean) {
        // 检查音效冷却时间
        const now = Date.now();
        if (now - this._lastMeleeSoundTime >= this._meleeSoundCooldown) {
            this._lastMeleeSoundTime = now;
        }

        this.updateHp(damage);
    }

    /**血量更新*/
    public async updateHp(damage: number) {
        // 更新血量
        this.currentHp = this._currentHp - damage;

        if (this._currentHp <= 0) {
            // // 掉落奖励（仅当开启且未掉落过）
            // if (this.dropRewardOnDeath && !this._rewardDropped) {
            //     this._rewardDropped = true;
            //     this.dropReward();
            // }
            // 通知击杀
            // app.notification.emit(AppEventType.GAME_MONSTER_KILL, this.node.uuid, this.monsterDamage);
        }
    }


    /**更新血量*/
    set currentHp(val: number) {
        this._currentHp = val;
        // app.notification.emit(AppEventType.GAME_UPDATE_MONSTER_HP, this.node.uuid,this._currentHp, this.maxHp);
    }

    /**
     * 重置状态
     */
    public resetStats(): void {
        this.currentHp = this._maxHp;
    }

    /**死亡掉落奖励*/
    public dropReward() {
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
        return this._maxHp;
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