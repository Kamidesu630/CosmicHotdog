import { _decorator, Component, instantiate, Node, Prefab, Quat, Vec3 } from 'cc';
import { HeroEventType } from './heroEvent';
import { HeroStats } from './heroStats';
import { HeroWeapon } from './heroWeapon';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
const { ccclass, property } = _decorator;

@ccclass('HeroBattle')
export class HeroBattle extends BaseWindow {

    /**索敌范围*/
    attackRange:number = 10;

    /**锁定目标*/
    target:Node = null;

    /**锁定成功红圈提示*/
    lockTargetRed:Node = null;

    /**关联数值脚本*/
    heroStatsScript:HeroStats = null;

    /**关联武器脚本*/
    heroWeaponScript:HeroWeapon = null;

    _time:number = 0;

    /**战斗状态*/
    battleStatus:boolean = false;

    /**喷火器延迟关闭倒计时*/
    private _flamethrowerStopCountdown: number = -1;

    /**喷火器延迟关闭时间（秒）*/
    private readonly FLAMETHROWER_STOP_DELAY: number = 0.3;

    /**旋转平滑速度（值越大旋转越快）*/
    @property({
        tooltip: "战斗状态下朝向目标的旋转平滑速度，建议值：5-15"
    })
    public rotationSpeed: number = 10;

    /**当前旋转四元数（用于平滑插值）*/
    private _currentRotation: Quat = new Quat();

    constructor(){
        super();
        this.views["targetRing"] = null;
        this.views["hero"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();

        // 初始化当前旋转为英雄节点的初始旋转
        if (this.views["hero"]) {
            this.views["hero"].getRotation(this._currentRotation);
        }
    }

    public addListener(){
        this.lockTargetRed = this.views["targetRing"];
        // app.notification.on(HeroEventType.HERO_CHANGE_WEAPON, this.updateSightRange, this);
        // app.notification.on(AppEventType.GAME_MONSTER_KILL, this.clearTarget, this);

        // 初始化索敌范围（从当前武器配置获取）
        this.initAttackRange();
    }

    /**初始化索敌范围*/
    private initAttackRange(): void {
        // 从武器脚本获取当前武器配置
        // const weaponConfig = this.heroWeaponScript.getCurrentWeaponConfig();
        // if (weaponConfig) {
        //     this.attackRange = weaponConfig.attackRange / 2;
        // }
    }

    protected update(dt: number): void {
        this.autoTargetLock(dt);
        this.pickGoldCoin();
        // 持续更新射击冷却，即使在非战斗状态下也要冷却
        this.updateShootCooldown(dt);
    }

    /**
     * 更新射击冷却（无论是否在战斗状态都持续冷却）
     */
    private updateShootCooldown(dt: number) {
        if (app.commonModel.gameStatus) return; // 游戏暂停时不冷却

        this._time -= dt;
        if (this._time < 0) {
            this._time = 0; // 避免冷却时间变成负数
        }
    }

    /**索敌逻辑*/
    public autoTargetLock(dt){
        //无目标开始索敌
        if(!this.target){
            // 先尝试找新目标
            this.autoFindTarget();

            // 如果找新目标后还是没有目标，才退出战斗状态
            if(!this.target && this.battleStatus){
                // app.notification.emit(HeroEventType.HERO_EXIT_BATTLE);
                this.battleStatus = false;
            }

            // this.lockTargetRed.active = false;
        }
        //有目标状态
        if(this.target){
            //持续更新瞄准红圈坐标
            // this.updateLockTarget();
            //检测目标是否离开攻击范围
            this.checkTargetUnlock();
            //持续瞄准目标（传入 deltaTime 用于平滑旋转）
            this.updatePlayerFaceTarget(dt);
            //开始通知射击
            this.battleStatusShoot(dt);
            // this.lockTargetRed.active = true;
        }
    }

    /**自动索敌*/
    public autoFindTarget(){
        const playerPosition = this.node.getWorldPosition();

        // // 优先使用四叉树查询
        // if (app.quadTreeManager && app.quadTreeManager.QuadTreeEnabled) {
        //     const nearest = app.quadTreeManager.findNearestEnemyInRange(
        //         playerPosition.x, playerPosition.z, this.attackRange
        //     );
        //     if (nearest) {
        //         this.target = nearest;
        //         app.notification.emit(HeroEventType.HERO_ENTER_BATTLE);
        //         this.battleStatus = true;
        //         this.cancelFlamethrowerStopTimer();
        //     }
        //     return;
        // }

        // // 降级方案：遍历全部敌人
        // const TargetMap = app.combatData.enemyMap;
        // const others = TargetMap ? TargetMap.values() : [];

        // for (const other of others) {
        //     const dist = Vec3.distance(playerPosition, other.getWorldPosition());
        //     if (dist < this.attackRange) {
        //         this.target = other;
        //         app.notification.emit(HeroEventType.HERO_ENTER_BATTLE);
        //         this.battleStatus = true;
        //         this.cancelFlamethrowerStopTimer();
        //         return;
        //     }
        // }
    }

    /**锁定成功提示圈*/
    updateLockTarget() { 
        const targetWorldPosition = this.target.getWorldPosition();
        this.lockTargetRed.setWorldPosition(targetWorldPosition);
    }

    /**更新索敌范围*/
    updateSightRange(weaponId: string) {
        // // 从武器脚本获取当前武器配置
        // const weaponConfig = this.heroWeaponScript?.getCurrentWeaponConfig();
        // if (weaponConfig) {
        //     const attackRange = weaponConfig.attackRange;
        //     this.attackRange = attackRange / 2;
        // }
    }

    /**检测目标是否脱锁*/
    checkTargetUnlock() {
        // 检查目标是否无效或已死亡
        if (!this.target || !this.target.isValid || !this.target.active) {
            this.target = null;
            this.lockTargetRed.active = false;
            return;
        }

        const targetWorldPosition = this.target.getWorldPosition();
        const playerWorldPosition = this.node.getWorldPosition();
        const distance = Vec3.distance(playerWorldPosition, targetWorldPosition);

        if (distance > this.attackRange) {
            this.target = null;
            this.lockTargetRed.active = false;
        }
    }

    /**设置玩家持续面向目标（平滑旋转）*/
    updatePlayerFaceTarget(dt: number) {
        if (!this.node || !this.target) return;

        // 获取目标和自身的世界坐标
        const selfPos = this.node.getWorldPosition();
        const targetPos = this.target.getWorldPosition();

        // 计算方向向量（忽略 Y 坐标，只在水平面上转向）
        const dir = new Vec3(
            targetPos.x - selfPos.x,
            0,
            targetPos.z - selfPos.z
        ).normalize();

        if (dir.equals(Vec3.ZERO)) return;

        // 计算目标朝向四元数（注意 Cocos 的 forward 是 -Z，因此需要取负方向）
        const targetRotation = new Quat();
        Quat.fromViewUp(targetRotation, dir.clone().negative());

        // 使用 Slerp 进行平滑插值
        const t = Math.min(1, this.rotationSpeed * dt);
        Quat.slerp(this._currentRotation, this._currentRotation, targetRotation, t);

        // 应用平滑后的旋转
        this.views["hero"].setRotation(this._currentRotation);
    }

    /**战斗状态射击*/
    battleStatusShoot(dt:number) {
        if(!this.battleStatus || !this.target || !app.commonModel.gameStatus) return;

        // 冷却已在 updateShootCooldown 中处理，这里只检查是否可以射击
        if(this._time <= 0) {
            app.notification.emit(HeroEventType.HERO_SHOOT_START,this.target.getChildByName("damagePos"));

            // // 从当前武器配置中获取攻击速度
            // const weaponConfig = this.heroWeaponScript?.getCurrentWeaponConfig();
            // this._time = weaponConfig ? weaponConfig.attackSpeed : 0.5; // 默认0.5秒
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


