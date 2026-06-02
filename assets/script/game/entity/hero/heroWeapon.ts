import { _decorator, Camera, Node, tween, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroEventType } from './heroEvent';
import { HeroStats } from './heroStats';
import { PrimaryWeapon } from '../../weapon/primaryWeapon';

const { ccclass, property } = _decorator;

/**
 * HeroWeapon - 英雄武器管理器（全新架构）
 *
 * 用途：
 * - 管理 weaponNode 下的所有武器子节点
 * - 根据 weaponId 激活/隐藏武器节点
 * - 调用当前激活武器的 WeaponScript.shoot()
 * - 更新攻击范围显示和相机FOV
 *
 * 架构说明：
 * - 所有武器预挂载在 weaponNode 下
 * - 每个武器节点挂载 WeaponScript + WeaponConfig
 * - 通过激活/隐藏节点切换武器（无需动态加载）
 */
@ccclass('HeroWeapon')
export class HeroWeapon extends BaseWindow {

    /**属性脚本*/
    public heroStatsScript: HeroStats = null;
    /**
     * 当前激活的武器脚本
     */
    public currentWeaponScript: any = null;

    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        // 初始化武器
        this._initializeWeapon();
    }

    /**
     * 初始化武器
     */
    private _initializeWeapon(){
        const weaponId = this.heroStatsScript.heroData.useWeapon;

        if(weaponId === 1){
            this.currentWeaponScript = this.node.addComponent(PrimaryWeapon);
            const heroConfig = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
            this.currentWeaponScript.campId = heroConfig.campId;
            this.currentWeaponScript.initUI();
        }
    }

    /**
     * 切换武器
     * @param weaponId 武器ID字符串
     */
    public switchWeapon(weaponId: string) {
        
    }

    /**获取武器攻击范围*/
    public getCurrentWeaponAttackRange(): number {
        if (this.currentWeaponScript) {
            return this.currentWeaponScript.attackRange;
        }
        return 0;
    }

    /** 当前武器是否完成攻击冷却 */
    public canAttack(): boolean {
        if (this.currentWeaponScript) {
            return this.currentWeaponScript.isAttackable;
        }
        return false;
    }

    /**对目标进行攻击*/
    public attackTarget(target: Node) {
        if (this.currentWeaponScript){
            return this.currentWeaponScript.shootByTargetNode(target);
        }
        return false;
    }

    /**对指定世界坐标进行攻击*/
    public attackWorldPosition(worldPosition: Vec3) {
        if (this.currentWeaponScript){
            return this.currentWeaponScript.shoot(worldPosition);
        }
        return false;
    }
    

}
