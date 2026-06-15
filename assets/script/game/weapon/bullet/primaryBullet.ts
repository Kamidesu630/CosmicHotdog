import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { SkillHitRuntime } from '../../../cfg/skillRuntimeData';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PrimaryBullet')
export class PrimaryBullet extends bulletBase {
    /** 弹丸当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 弹丸当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 弹丸本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

    /** 已累计飞行距离 */
    private _travelDistance: number = 0;

    /** 当前弹丸是否已经开始飞行 */
    private _isFlying: boolean = false;

    /** 当前弹丸是否已经命中 */
    private _isHit: boolean = false;

    /** 弹丸所属阵营 */
    public campId: number = 0;

    constructor() {
        super();
        this.views['fly'] = null;
        this.views['boom'] = null;
    }

    public initUI(data?: unknown): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this._travelDistance = 0;
        this._isFlying = false;
        this._isHit = false;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;

        if (!this.isInit) {
            this.flyAnim = this.views['fly'].getComponent(Animation);
            this.boomAnim = this.views['boom'].getComponent(Animation);
            this.isInit = true;
        }

        this.views['fly'].active = true;
        this.views['boom'].active = false;
        if(this.flyAnim){
            this.flyAnim.play();
        }
        this._syncBulletAnimationPauseState();
    }

    /**
     * 初始化 2D 弹丸运行时数据
     * @param direction 发射方向
     * @param campId 弹丸所属阵营
     */
    public initBullet(direction: Vec3, campId: number) {
        this._direction.set(direction);
        this._direction.normalize();
        this._travelDistance = 0;
        this._isHit = false;
        this._isFlying = true;
        this.campId = campId;
        this._applySkillHitProfileIfNeeded();
    }

    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }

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

    /** 执行 2D 直线飞行 */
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

    /** 检查是否命中敌方单位 */
    private _checkHit() {
        const hitRuntime = app.combatData.unitRegistrySystem.findFirstHitTargetByBullet(
            this.node,
            this.campId,
            this.hitRadius,
        );
        if (hitRuntime) {
            this._hitTarget(hitRuntime);
        }
    }

    /** 处理命中目标后的逻辑 */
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

    /** 对范围内全部敌人造成伤害 */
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

    /** 播放命中动画特效 */
    private _playHitEffect() {
        this.views['fly'].active = false;
        this.views['boom'].active = true;
        this.boomAnim.play();
        this._syncBulletAnimationPauseState();

        this.boomAnim.once(Animation.EventType.FINISHED, () => {
            this._recycle();
        });
    }

    /** 对单个单位结算伤害 */
    private _dealDamageToRuntime(runtime: BattleUnitRuntime) {
        if (!this.canApplyDamageToRuntime(runtime)) {
            return;
        }

        if (this.skillEffectList !== null) {
            if (this.skillEffectContext === null) {
                throw new Error('[PrimaryBullet] skillEffectList 已设置但 skillEffectContext 为空');
            }
            app.combatData.battleEffectSystem.applyEffectList(this.skillEffectList, this.skillEffectContext, runtime.node);
            return;
        }

        runtime.stats.takeDamage(this._buildDamageValue(), this.casterNode || undefined);
    }

    /** 检查最大飞行距离 */
    private _checkFlyDistance() {
        if (this._travelDistance < this.flyDistance) {
            return;
        }

        this._recycle();
    }

    /** 结算本次命中的最终伤害 */
    private _buildDamageValue() {
        const isCritical = Math.random() * 100 < this.critRate;
        if (!isCritical) {
            return this.attack;
        }
        return this.attack * (100 + this.critDamage) / 100;
    }

    /** 根据技能命中配置修正技能弹丸有效射程 */
    private _applySkillHitProfileIfNeeded() {
        const safeSkillHitId = this.skillHitId | 0;
        if (safeSkillHitId <= 0) {
            return;
        }

        const hitRuntime = app.skillRuntimeData.getSkillHitRuntime(safeSkillHitId);
        this._applySkillHitProfile(hitRuntime);
    }

    /** 应用技能命中配置 */
    private _applySkillHitProfile(hitRuntime: SkillHitRuntime) {
        if (hitRuntime.hitKey === 'circle') {
            const skillHitRadius = this.skillHitRadius > 0 ? this.skillHitRadius : hitRuntime.radius;
            if (skillHitRadius > 0) {
                this.damageRange = skillHitRadius;
            }
            return;
        }
        if (hitRuntime.hitKey !== 'rect') {
            return;
        }
        const skillHitLength = this.skillHitLength > 0 ? this.skillHitLength : hitRuntime.length;
        if (skillHitLength <= 0) {
            throw new Error(`[PrimaryBullet] rect 命中长度必须大于0: hitId=${hitRuntime.hitId}, length=${skillHitLength}`);
        }

        this.flyDistance = Math.min(this.flyDistance, skillHitLength);
    }

    /** 回收当前弹丸 */
    private _recycle() {
        this._isHit = true;
        this._isFlying = false;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.views['fly'].active = false;
        this.views['boom'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
