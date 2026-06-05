import { _decorator, Component, CCFloat, CCInteger, Node, Animation, instantiate, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HpBar, HpBarType } from '../../battle/ui/hpBar';
import { HeroLevelRuntime, HeroRuntime } from '../../../cfg/heroRuntimeData';
import { AppEventType } from '../../../appEventType';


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
    /**英雄数据*/
    heroData:HeroRuntime;

    /**速度*/
    speed: number = 1;

    /**最大生命值*/
    maxHealth: number = 1;

    /**英雄当前经验*/
    experience: number = 0;

    /**升级下一级经验*/
    nextLevelExp: number = 0;

    /**当前等级*/
    level: number = 1;

    /**拾取半径*/
    pickupRadius: number = 0;

    /**使用的经验组*/
    expGroupList: HeroLevelRuntime[] = [];

    /**当前生命值*/
    private _currentHealth: number = 1;

    /**是否触发过死亡事件*/
    private _isDeathEvent: boolean = false;

    /**受击闪红动画*/
    private _flashRed: Animation = null;

    /**血条激活节点*/
    public hpUiNode: {node: Node, script: any} = null;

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
        this.speed = this.heroData.speed;
        this.maxHealth = this.heroData.health;
        this.pickupRadius = this.heroData.pickupRadius;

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
        this.experience += exp;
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
        
        this.currentHp = this._currentHealth - damage;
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

    /**
     * 更新血量（发出血量更新事件通知 UI 层）
     */
    set currentHp(val: number) {
        this._currentHealth = val;
        this.showHpUi();
    }

    /**获得血量*/
    public get currentHp(): number {
        return this._currentHealth;
    }
    /**受击闪红*/
    public hitFlashRed() {
        if(this._flashRed){
            this._flashRed.play();
        }
    }
}
