import { _decorator, Component, CCFloat, CCInteger, Node, Animation, instantiate, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HpBar, HpBarType } from '../../battle/ui/hpBar';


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

        // 初始化生命值
        this._currentHealth = this.maxHealth;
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

    /**重置血条ui*/
    public recycleHpUi() {
        this.hpUiNode = null;
    }

    /**受击闪红*/
    public hitFlashRed() {
        if(this._flashRed){
            this._flashRed.play();
        }
    }
}
