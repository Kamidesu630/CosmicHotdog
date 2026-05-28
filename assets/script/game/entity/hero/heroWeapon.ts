import { _decorator, Camera, Node, tween, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroEventType } from './heroEvent';

const { ccclass, property } = _decorator;

@ccclass('HeroWeapon')
export class HeroWeapon extends BaseWindow {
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

    // ==================== 配置属性 ====================

    // /**
    //  * 武器父节点（包含所有武器子节点）
    //  */
    // @property({
    //     type: Node,
    //     tooltip: "武器父节点，包含所有武器子节点"
    // })
    // public weaponNode: Node = null;

    // /**
    //  * 初始武器ID
    //  */
    // @property({
    //     tooltip: "初始武器ID，对应武器节点名称"
    // })
    // public weaponId: string = '';

    // // ==================== 运行时状态 ====================

    // /**
    //  * 当前激活的武器脚本
    //  */
    // private _currentWeaponScript: WeaponScript = null;

    // /**
    //  * 当前激活的武器节点
    //  */
    // private _currentWeaponNode: Node = null;

    // // ==================== 生命周期方法 ====================

    // constructor(){
    //     super();
    //     this.views["attackRange"] = null;
    // }

    // public initUI(data?: any): void {
    //     super.initUI();
    //     this.addListener();

    //     // 初始化武器
    //     this._initializeWeapon();
    // }

    // public addListener(){
    //     // 监听武器切换事件
    //     app.notification.on(HeroEventType.HERO_CHANGE_WEAPON, this.switchWeapon, this);

    //     // 监听自动射击事件（自动索敌模式）
    //     app.notification.on(HeroEventType.HERO_SHOOT_START, this.onAutoShoot, this);
    // }

    // // ==================== 核心方法 ====================

    // /**
    //  * 初始化武器（激活初始武器）
    //  */
    // private _initializeWeapon(): void {
    //     if (!this.weaponNode) {
    //         console.error('[HeroWeapon] weaponNode 未配置');
    //         return;
    //     }

    //     if (!this.weaponId || this.weaponId === '') {
    //         console.error('[HeroWeapon] weaponId 未配置');
    //         return;
    //     }

    //     // 激活初始武器
    //     this.switchWeapon(this.weaponId);
    // }

    // /**
    //  * 切换武器（激活指定武器节点，隐藏其他）
    //  * @param weaponId 武器ID字符串（对应武器节点名称）
    //  */
    // public switchWeapon(weaponId: string): void {
    //     if (!this.weaponNode) {
    //         console.error('[HeroWeapon] weaponNode 未配置');
    //         return;
    //     }

    //     // 查找目标武器节点
    //     let targetWeaponNode: Node = null;
    //     for (let i = 0; i < this.weaponNode.children.length; i++) {
    //         const child = this.weaponNode.children[i];
    //         if (child.name === weaponId) {
    //             targetWeaponNode = child;
    //             break;
    //         }
    //     }

    //     if (!targetWeaponNode) {
    //         console.error(`[HeroWeapon] 未找到武器节点: ${weaponId}`);
    //         return;
    //     }

    //     // 隐藏所有武器节点
    //     for (let i = 0; i < this.weaponNode.children.length; i++) {
    //         this.weaponNode.children[i].active = false;
    //     }

    //     // 激活目标武器节点
    //     targetWeaponNode.active = true;
    //     this._currentWeaponNode = targetWeaponNode;

    //     // 获取武器脚本
    //     this._currentWeaponScript = targetWeaponNode.getComponent(WeaponScript);
    //     if (!this._currentWeaponScript) {
    //         console.error(`[HeroWeapon] 武器节点 ${weaponId} 缺少 WeaponScript 组件`);
    //         return;
    //     }

    //     // 更新攻击范围显示
    //     this.updateAttackRange(this._currentWeaponScript.config.attackRange);

    //     // 更新相机FOV
    //     this._updateCameraFOV(this._currentWeaponScript.config);

    //     // console.log(`[HeroWeapon] 切换武器成功: ${weaponId}`);
    // }

    // /**
    //  * 停止射击（喷火器专用）
    //  */
    // public stopShooting(): void {
    //     if (!this._currentWeaponScript) {
    //         return;
    //     }

    //     // 调用武器脚本停止射击
    //     this._currentWeaponScript.stopShooting();
    // }

    // /**
    //  * 按指定方向射击（点击模式）
    //  * @param direction 射击方向
    //  */
    // public shootAtDirection(direction: Vec3): void {
    //     if (!this._currentWeaponScript) {
    //         console.warn('[HeroWeapon] 当前没有装备武器');
    //         return;
    //     }

    //     // 调用武器脚本射击
    //     this._currentWeaponScript.shoot(direction);
    // }

    // /**
    //  * 获取当前武器的攻击范围
    //  */
    // public getAttackRange(): number {
    //     if (!this._currentWeaponScript) {
    //         return 20; // 默认攻击范围
    //     }
    //     return this._currentWeaponScript.config.attackRange;
    // }

    // /**
    //  * 自动射击方法（自动索敌模式）
    //  * @param targetDamagePos 目标伤害位置节点
    //  */
    // private onAutoShoot(targetDamagePos: Node): void {
    //     if (!this._currentWeaponScript) {
    //         console.warn('[HeroWeapon] 当前没有装备武器');
    //         return;
    //     }

    //     if (!targetDamagePos || !targetDamagePos.isValid) {
    //         console.warn('[HeroWeapon] 目标位置无效');
    //         return;
    //     }

    //     // 计算从枪口指向目标的方向
    //     const direction = this._calculateAutoShootDirection(targetDamagePos);
    //     if (!direction) {
    //         return;
    //     }

    //     // 调用武器脚本射击
    //     this._currentWeaponScript.shoot(direction);
    // }

    // /**
    //  * 计算自动射击方向（自动索敌模式）
    //  * @param targetDamagePos 目标伤害位置节点
    //  * @returns 射击方向向量（已归一化），失败返回null
    //  */
    // private _calculateAutoShootDirection(targetDamagePos: Node): Vec3 | null {
    //     // 1. 获取枪口位置
    //     const firePos = this._currentWeaponScript?.firePosition;
    //     if (!firePos || !firePos.isValid) {
    //         console.warn('[HeroWeapon] 枪口位置无效');
    //         return null;
    //     }

    //     // 2. 获取目标位置
    //     const muzzlePos = firePos.getWorldPosition();
    //     const targetPos = targetDamagePos.getWorldPosition();

    //     // 3. 计算从枪口指向目标的方向向量
    //     const direction = new Vec3();
    //     Vec3.subtract(direction, targetPos, muzzlePos);
    //     direction.normalize();

    //     return direction;
    // }

    // /**
    //  * 更新攻击范围显示
    //  * @param attackRange 攻击范围（米）
    //  */
    // public updateAttackRange(attackRange: number): void {
    //     if (!this.views["attackRange"]) {
    //         return;
    //     }

    //     const baseRange = 10; // 参考基准攻击范围
    //     const scale = attackRange / baseRange; // 比例缩放
    //     this.views["attackRange"].setScale(scale, scale, scale);
    // }

    // /**
    //  * 更新相机FOV
    //  * @param config 武器配置
    //  */
    // private _updateCameraFOV(config: WeaponConfig): void {
    //     if (!config.fovActive) {
    //         return;
    //     }

    //     // 更新相机FOV
    //     const camera = app.commonModel?.cameraManager?.cameraMin?.getComponent(Camera);
    //     if (camera) {
    //         tween(camera)
    //             .to(0.2, { fov: config.fov })
    //             .start();
    //     }
    // }

    // // ==================== 公共接口 ====================

    // /**
    //  * 获取当前武器配置
    //  */
    // public getCurrentWeaponConfig(): WeaponConfig | null {
    //     return this._currentWeaponScript?.config || null;
    // }

    // /**
    //  * 获取当前武器脚本
    //  */
    // public getCurrentWeaponScript(): WeaponScript | null {
    //     return this._currentWeaponScript;
    // }

    // // ==================== 生命周期 ====================

    // public onDestroy(): void {
    //     // 移除事件监听
    //     app.notification.off(HeroEventType.HERO_CHANGE_WEAPON, this.switchWeapon, this);
    //     app.notification.off(HeroEventType.HERO_SHOOT_START, this.onAutoShoot, this);
    // }
}
