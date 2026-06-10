import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { HeroController } from './heroController';
import { PrimaryWeapon } from '../../weapon/primaryWeapon';

const { ccclass } = _decorator;

/**
 * HeroWeapon - 英雄武器门面
 *
 * 用途
 * - 根据英雄当前装备信息初始化实际武器脚本；
 * - 对战斗层统一提供武器相关查询与开火接口，屏蔽具体武器实现差异；
 * - 作为 `HeroBattle` 与具体武器脚本之间的中间层，避免战斗逻辑直接依赖具体武器类型。
 *
 * 当前实现说明
 * - 当前版本没有采用“预挂载多个武器节点再切换显示”的方案；
 * - 当前仅在初始化时，根据控制器里的 `heroData.useWeapon` 动态挂载一个运行时武器脚本；
 * - `weaponId === 1` 时挂载 `PrimaryWeapon`，并注入当前英雄运行时上下文。
 *
 * 当前对外能力
 * - `getCurrentWeaponAttackRange()`：提供当前武器攻击范围，供索敌与脱锁判定使用；
 * - `canAttack()`：提供当前武器冷却状态，供战斗层判断是否允许起手攻击；
 * - `attackTarget(target)`：对指定目标节点开火；
 * - `attackWorldPosition(worldPosition)`：对指定世界坐标开火，用于攻击起手后目标脱锁时保底发射。
 */
@ccclass('HeroWeapon')
export class HeroWeapon extends BaseWindow {
    /** 控制器脚本 */
    public heroControllerScript: HeroController = null;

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
        const heroData = this.heroControllerScript.heroData;
        const heroStatsScript = this.heroControllerScript.heroStatsScript;
        const heroRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this.node);
        const weaponId = heroData.useWeapon;

        if(weaponId === 1){
            this.currentWeaponScript = this.node.addComponent(PrimaryWeapon);
            this.currentWeaponScript.campId = heroRuntime.campId;
            this.currentWeaponScript.entityProperty = heroStatsScript;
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
            return this.currentWeaponScript.getCurrentAttackRange();
        }
        return 0;
    }

    /** 获取当前武器最终攻击间隔 */
    public getCurrentWeaponAttackInterval(): number {
        if (this.currentWeaponScript) {
            return this.currentWeaponScript.getCurrentAttackInterval();
        }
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
