import { _decorator, Component, CCFloat, CCInteger, Node, Animation, instantiate, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroEventType } from './heroEvent';


const { ccclass, property } = _decorator;

/**
 * HeroStats - 英雄数值/状态
 *
 * 用途
 * - 维护英雄的生命、移动速度等基础参数；
 * - 通过事件系统通知 UI 层更新血量显示；
 * - 管理护盾系统和受击反馈。
 *
 * 重要说明
 * - 武器相关数值（伤害、攻击速度、攻击范围等）统一由 HeroWeapon 和 WeaponConfig 管理
 * - 本脚本只负责玩家自身的生命值、移动速度等基础属性
 */
@ccclass('HeroStats')
export class HeroStats extends BaseWindow {
    heroData:any = {};
    speed: number = 1;

    maxHealth: number = 1;

    /**当前生命值*/
    private _currentHealth: number = 1;

    /**玩家血条偏移*/
    public hpUiOffset: Vec3 = new Vec3(0, 80, 0);

    /**是否触发过死亡事件*/
    private _isDeathEvent: boolean = false;

    /**受击闪红动画*/
    private _flashRed: Animation = null;

    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        this.initHeroAttribute();
        // 移动速度初始化
        app.combatData.heroData.speed = this.speed;

        // 初始化生命值
        this.currentHp = this.maxHealth;

        // // 受击事件监听
        // app.notification.on(HeroEventType.HERO_TAKES_DAMAGE, this.takeDamage, this);

        // // 治疗事件监听
        // app.notification.on(HeroEventType.HERO_HEAL, this.heal, this);

        // // 受击闪红动画初始化
        // this._flashRed = this.node.getComponent(Animation);

        // // 初始化血条UI
        // this.initHpUi();

        // app.notification.emit(HeroEventType.HERO_HP_UPDATE, this._currentHealth, this.maxHealth);
    }

    /**初始化英雄属性*/
    public initHeroAttribute(){ 
        this.speed = this.heroData.speed;
        this.maxHealth = this.heroData.health;
    }

    /**
     * 初始化血条UI
     */
    public async initHpUi(){
        // let followUi: Node = null;
        // followUi = await app.effectManager.spawn('hp_ui');

        // if(app.commonModel.uiRoot.common.getChildByName("hpRoot")){
        //    followUi.parent = app.commonModel.uiRoot.common.getChildByName("hpRoot");
        // }
        // else{
        //     const commonRoot = app.commonModel.uiRoot.common;
        //     const clone = instantiate(commonRoot);
        //     clone.name = "hpRoot";
        //     clone.parent = commonRoot;
        //     followUi.parent = clone;
        // }

        // const scriptHp = followUi.getComponent(FollowHp);
        // scriptHp.target = this.node;
        // scriptHp.code = this.node.uuid;
        // scriptHp.isPlayer = true;

        // let date = {
        //     target: this.node,
        //     offset: this.hpUiOffset,
        // }

        // scriptHp.initUI(date);
        // this.currentHp = this.maxHealth;
    }

    /** 是否已经死亡 */
    public get isDead(): boolean {
        return this._currentHealth <= 0;
    }

    /**
     * 造成伤害
     * @param damage 被伤害的数值
     */
    public takeDamage(damage: number): void {
        // 玩家实际扣血
        const heal = this._currentHealth - damage

        if(heal < 8){
            damage = 0
        }

        this.currentHp = this._currentHealth - damage;
        this.hitFlashRed(); // 播放受击闪红动画

        if (this._currentHealth <= 0) {
            // this.currentHp = 0;
            // this.onDeath();
        }
    }

    /**
     * 回血（不能超过最大生命值）
     * @param amount 回复的血量
     */
    public heal(amount: number): void {
        const newHp = this._currentHealth + amount;
        this.currentHp = Math.min(newHp, this.maxHealth);
    }

    /**
     * 角色死亡逻辑
     */
    private onDeath(): void {
        if(this._isDeathEvent) return;
        this._isDeathEvent = true;
    }

    /**
     * 重置英雄状态
     */
    public resetStats(): void {
        this.currentHp = this.maxHealth;
    }

    /**
     * 更新血量（发出血量更新事件通知 UI 层）
     */
    set currentHp(val: number) {
        this._currentHealth = val;
        // // 发出血量更新事件，附带当前血量和最大血量
        // app.notification.emit(HeroEventType.HERO_HP_UPDATE, this._currentHealth, this.maxHealth);
        // // 发出玩家血条更新事件（用于 FollowHp 组件）
        // app.notification.emit(AppEventType.GAME_UPDATE_PLAYER_HP, this.node.uuid, this._currentHealth, this.maxHealth);
    }

    /**受击闪红*/
    public hitFlashRed() {
        if(this._flashRed){
            this._flashRed.play();
        }
    }
}
