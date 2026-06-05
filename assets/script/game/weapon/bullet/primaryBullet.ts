import { _decorator, Animation, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BattleUnitRuntime, BattleUnitType } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PrimaryBullet')
export class PrimaryBullet extends bulletBase {
    /** 默认直接命中判定半径 */
    private _defaultHitRadius: number = 20;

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
        this.views['fly'] = null;
        this.views['boom'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this._travelDistance = 0;
        this._isFlying = false;
        this._isHit = false;

        if(!this.isInit){
            this.flyAnim = this.views['fly'].getComponent(Animation);
            this.boomAnim = this.views['boom'].getComponent(Animation);
            this.isInit = true;
        }

        this.views['fly'].active = true;
        this.flyAnim.play();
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
     * 命中敌方单位后的处理
     * @param runtime 被命中的单位
     */
    private _hitTarget(runtime: BattleUnitRuntime) {
        this._isHit = true;
        this._isFlying = false;

        if (this.damageRange > 0) {
            this._hitTargetsInRange();
            this._playHitEffect();
            return;
        }

        this._dealDamageToRuntime(runtime);
        this._playHitEffect();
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

    /**播放命中动画特效*/
    private _playHitEffect() {
        this.views['fly'].active = false;
        this.views['boom'].active = true;
        this.boomAnim.play();

        this.boomAnim.once(Animation.EventType.FINISHED, () => {
            this._recycle();
        });
    }

    /**
     * 对单个单位结算伤害
     * @param runtime 被命中的单位
     */
    private _dealDamageToRuntime(runtime: BattleUnitRuntime) {
        runtime.stats.takeDamage(this._buildDamageValue());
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

    /** 结算本次命中的最终伤害 */
    private _buildDamageValue() {
        const isCritical = Math.random() * 100 < this.critRate;
        if (!isCritical) {
            return this.attack;
        }
        return this.attack * (100 + this.critDamage) / 100;
    }

    /**
     * 回收当前子弹
     */
    private _recycle() {
        this._isHit = true;
        this._isFlying = false;
        this.views['fly'].active = false;
        this.views['boom'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }

} 
