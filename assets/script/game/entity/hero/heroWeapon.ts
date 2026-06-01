import { _decorator, Camera, Node, tween, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroEventType } from './heroEvent';
import { HeroStats } from './heroStats';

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
    heroStatsScript: HeroStats = null;
    /**
     * 当前激活的武器脚本
     */
    private _currentWeaponScript: WeaponScript = null;

    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener(){
        // 初始化武器
        this._initializeWeapon();
        // 监听自动射击事件（自动索敌模式）
        app.notification.on(HeroEventType.HERO_SHOOT_START, this.onAutoShoot, this);
    }

    // ==================== 核心方法 ====================

    /**
     * 初始化武器
     */
    private _initializeWeapon(){
        const weaponData = app.dataConfig.getTable('weaponData');
        const weaponId = this.heroStatsScript.heroData.weaponId;
        this.weaponData = weaponData[String(weaponId)];
        
        this.attack = this.weaponData.attack;
        this.attackRange = this.weaponData.attackRange;
        this.attackInterval = this.weaponData.attackInterval;
        this.bulletNum = this.weaponData.bulletNum;
    }

    /**
     * 切换武器
     * @param weaponId 武器ID字符串
     */
    public switchWeapon(weaponId: string): void {
        
    }

    /**
     * 获取当前武器的攻击范围
     */
    public getAttackRange(): number {
        if (!this._currentWeaponScript) {
            return 0; // 默认攻击范围
        }
        return this._currentWeaponScript.config.attackRange;
    }


}
