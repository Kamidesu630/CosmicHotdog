import { _decorator, Component, instantiate, Node, Prefab, Quat, Vec3 } from 'cc';
import { HeroEventType } from './heroEvent';
import { HeroStats } from './heroStats';
import { HeroWeapon } from './heroWeapon';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { HeroController } from './heroController';
const { ccclass, property } = _decorator;

@ccclass('HeroBattle')
export class HeroBattle extends BaseWindow {
    /**锁定目标*/
    public target:Node = null;

    /**关联武器脚本*/
    public heroWeaponScript:HeroWeapon = null;


    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
    }

    protected update(dt: number) {
        this.autoTargetLock();
    }


    /**索敌逻辑*/
    public autoTargetLock(){
        //无目标开始索敌
        if(!this.target){
            // 先尝试找新目标
            this.autoFindTarget();
        }

        //有目标状态
        if(this.target){
            //检测目标是否离开攻击范围
            this.checkTargetUnlock();
        }
    }

    /**自动索敌*/
    public autoFindTarget(){
        //获取武器范围
        const attackRange = this.heroWeaponScript.getCurrentWeaponAttackRange();
        //根据武器范围查找最近敌人
        this.target = app.combatData.unitRegistrySystem.findNearestEnemyNode(this.node,attackRange);

        if(this.target){
            //锁定目标
            app.notification.emit(HeroEventType.HERO_ENTER_BATTLE);
        }
    }

    /**检测目标是否脱锁,未脱锁则武器系统进行攻击*/
    checkTargetUnlock() {
        // 检查目标是否无效或已死亡
        if (!this.target || !this.target.isValid || !this.target.active) {
            this.target = null;
            return;
        }

        const attackRange = this.heroWeaponScript.getCurrentWeaponAttackRange();

        const targetWorldPosition = this.target.getWorldPosition();
        const playerWorldPosition = app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(
            this.node
        );
        const distance = Vec3.distance(playerWorldPosition, targetWorldPosition);

        if (distance > attackRange) {
            this.target = null;
            app.notification.emit(HeroEventType.HERO_EXIT_BATTLE);
        }
        else {
            this.heroWeaponScript.attackTarget(this.target);
        }
    }

    /**清空目标*/
    clearTarget() {
        this.target = null;
    }

    /**遍历拾取金币*/
    pickGoldCoin() {
    }
}


