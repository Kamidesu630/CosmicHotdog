import { _decorator, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime, BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PrimaryBullet')
export class PrimaryBullet extends bulletBase {
    /** 默认直接命中判定半径 */
    private _defaultHitRadius: number = 30;

    /** 子弹当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 子弹当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 子弹本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

    /** 目标受击点坐标缓存 */
    private _targetPosition: Vec3 = new Vec3();

    /** 已累计飞行距离 */
    private _travelDistance: number = 0;

    /** 当前子弹是否已经开始飞行 */
    private _isFlying: boolean = false;

    /** 当前子弹是否已经命中 */
    private _isHit: boolean = false;

    /**子弹所属阵营*/
    public campId: number = 0;

    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this._travelDistance = 0;
        this._isFlying = false;
        this._isHit = false;
    }

    /**
     * 初始化 2D 子弹运行时数据
     * @param direction 发射方向
     */
    public initBullet(direction: Vec3,campId:number) {
        this._direction.set(direction);
        this._direction.normalize();
        this._travelDistance = 0;
        this._isHit = false;
        this._isFlying = true;
        this.campId = campId;
    }

    protected update(dt: number) {
        if (!this._isFlying) {
            return;
        }

        if (this._isHit) {
            return;
        }

        this._move(dt);
        this._checkHit();
        this._checkFlyDistance();
    }

    /**
     * 执行 2D 直线飞行
     * @param dt 帧间隔
     */
    private _move(dt: number) {
        const moveDistance = this.flySpeed * dt;
        this._travelDistance += moveDistance;

        this.node.getWorldPosition(this._worldPosition);
        this._movement.set(
            this._direction.x * moveDistance,
            this._direction.y * moveDistance,
            0,
        );
        this._worldPosition.add(this._movement);
        this.node.setWorldPosition(this._worldPosition);
    }

    /**
     * 检查是否命中敌方单位
     */
    private _checkHit() {
        const hitRadius = this._getHitRadius();
        const hitRuntime = app.combatData.unitRegistrySystem.findFirstHitTargetByBullet(
            this.node,
            this.campId,
            hitRadius,
        );
        if (hitRuntime) {
            this._hitTarget(hitRuntime);
        }
    }

    /**
     * 取得单位命中判定坐标
     * @param runtime 单位运行时缓存
     */
    private _getRuntimeHitPosition(runtime: BattleUnitRuntime) {
        if (runtime.damagePos) {
            runtime.damagePos.getWorldPosition(this._targetPosition);
            return;
        }

        runtime.node.getWorldPosition(this._targetPosition);
    }

    /**
     * 命中敌方单位后的处理
     * @param runtime 被命中的单位
     */
    private _hitTarget(runtime: BattleUnitRuntime) {
        this._isHit = true;
        this._isFlying = false;

        if (this.damageRange > 0) {
            this._hitTargetsInRange();
            this._recycle();
            return;
        }

        this._dealDamageToRuntime(runtime);
        this._recycle();
    }

    /**
     * 对范围内全部敌人造成伤害
     */
    private _hitTargetsInRange() {
        const targetList = app.combatData.unitRegistrySystem.findTargetsInRangeByBullet(
            this.node,
            this.campId,
            this.damageRange,
        );

        for (let i = 0; i < targetList.length; i++) {
            this._dealDamageToRuntime(targetList[i]);
        }
    }

    /**
     * 对单个单位结算伤害
     * @param runtime 被命中的单位
     */
    private _dealDamageToRuntime(runtime: BattleUnitRuntime) {
        if (!runtime.stats) {
            throw new Error('[PrimaryBullet] 命中单位缺少 stats 脚本，无法结算伤害');
        }

        if (typeof runtime.stats.hitTest === 'function') {
            runtime.stats.hitTest(runtime.node.uuid, this.attack);
            return;
        }

        if (typeof runtime.stats.takeDamage === 'function') {
            runtime.stats.takeDamage(this.attack);
            return;
        }

        throw new Error('[PrimaryBullet] 命中单位缺少 hitTest 或 takeDamage 接口');
    }

    /**
     * 检查最大飞行距离
     */
    private _checkFlyDistance() {
        if (this._travelDistance < this.flyDistance) {
            return;
        }

        this._recycle();
    }

    /**
     * 获取当前子弹命中半径
     */
    private _getHitRadius() {
        return this._defaultHitRadius;
    }

    /**
     * 回收当前子弹
     */
    private _recycle() {
        this._isHit = true;
        this._isFlying = false;
        this.node.destroy();
    }

} 
