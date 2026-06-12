import { _decorator, Animation, Vec3 } from 'cc';
import app from '../../../app';
import { SkillHitRuntime } from '../../../cfg/skillRuntimeData';
import { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { bulletBase } from '../base/bulletBase';

const { ccclass } = _decorator;

@ccclass('PiercingBullet')
export class PiercingBullet extends bulletBase {
    /** 弹丸当前飞行方向 */
    private _direction: Vec3 = new Vec3();

    /** 弹丸当前世界坐标缓存 */
    private _worldPosition: Vec3 = new Vec3();

    /** 弹丸上一帧世界坐标缓存 */
    private _previousWorldPosition: Vec3 = new Vec3();

    /** 弹丸本帧位移缓存 */
    private _movement: Vec3 = new Vec3();

    /** 弹丸本帧连续命中扫描长度 */
    private _frameHitLength: number = 0;

    /** 已累计飞行距离 */
    private _travelDistance: number = 0;

    /** 当前弹丸是否已经开始飞行 */
    private _isFlying: boolean = false;

    /** 当前弹丸是否已经进入回收阶段 */
    private _isEnding: boolean = false;

    /** 已命中的单位编号集合，保证同一目标只受击一次 */
    private _hitUnitIdSet: Set<number> = new Set<number>();

    /** 是否启用技能 rect 命中扫描 */
    private _useSkillRectHit: boolean = false;

    /** 技能 rect 命中宽度 */
    private _skillHitWidth: number = 0;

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
        this._frameHitLength = 0;
        this._isFlying = false;
        this._isEnding = false;
        this._hitUnitIdSet.clear();
        this._useSkillRectHit = false;
        this._skillHitWidth = 0;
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
     * 初始化 2D 穿透弹运行时数据
     * @param direction 发射方向
     * @param campId 弹丸所属阵营
     */
    public initBullet(direction: Vec3, campId: number) {
        this._direction.set(direction);
        this._direction.normalize();
        this._travelDistance = 0;
        this._frameHitLength = 0;
        this._isEnding = false;
        this._isFlying = true;
        this.campId = campId;
        this._hitUnitIdSet.clear();
        this.node.getWorldPosition(this._previousWorldPosition);
        this._applySkillHitProfileIfNeeded();
    }

    protected update(dt: number) {
        if (this._isPaused) {
            return;
        }

        if (!this._isFlying) {
            return;
        }

        if (this._isEnding) {
            return;
        }

        this._move(dt);
        this._checkHit();
        this._checkFlyDistance();
    }

    /** 执行 2D 直线飞行 */
    private _move(dt: number) {
        const remainDistance = this.flyDistance - this._travelDistance;
        if (remainDistance <= 0) {
            this._frameHitLength = 0;
            return;
        }

        const moveDistance = Math.min(this.flySpeed * dt, remainDistance);
        this._travelDistance += moveDistance;
        this._frameHitLength = moveDistance;

        this.node.getWorldPosition(this._worldPosition);
        this._previousWorldPosition.set(this._worldPosition);
        this._movement.set(
            this._direction.x * moveDistance,
            this._direction.y * moveDistance,
            0,
        );
        this._worldPosition.add(this._movement);
        this.node.setWorldPosition(this._worldPosition);
    }

    /** 检查本帧穿透命中的全部敌方单位 */
    private _checkHit() {
        if (this._useSkillRectHit) {
            this._checkSkillRectHit();
            return;
        }

        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByBullet(
            this.node,
            this.campId,
            this.hitRadius,
        );

        for (let i = 0; i < hitRuntimeList.length; i++) {
            const runtime = hitRuntimeList[i];
            if (this._hitUnitIdSet.has(runtime.unitId)) {
                continue;
            }
            this._hitUnitIdSet.add(runtime.unitId);
            this._dealDamageToRuntime(runtime);
        }
    }

    /** 按技能 rect 命中配置扫描沿途目标 */
    private _checkSkillRectHit() {
        if (this._frameHitLength <= 0) {
            return;
        }

        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition(
            this._previousWorldPosition,
            this.campId,
            this._direction,
            this._frameHitLength,
            this._skillHitWidth,
        );

        for (let i = 0; i < hitRuntimeList.length; i++) {
            const runtime = hitRuntimeList[i];
            if (this._hitUnitIdSet.has(runtime.unitId)) {
                continue;
            }
            this._hitUnitIdSet.add(runtime.unitId);
            this._dealDamageToRuntime(runtime);
        }
    }

    /** 对单个单位结算伤害 */
    private _dealDamageToRuntime(runtime: BattleUnitRuntime) {
        if (!this.canApplyDamageToRuntime(runtime)) {
            return;
        }

        if (this.skillEffectList !== null) {
            if (this.skillEffectContext === null) {
                throw new Error('[PiercingBullet] skillEffectList 已设置但 skillEffectContext 为空');
            }
            app.combatData.battleEffectSystem.applyEffectList(this.skillEffectList, this.skillEffectContext, runtime.node);
            return;
        }

        runtime.stats.takeDamage(this._buildDamageValue(), this.casterNode || undefined);
    }

    /** 检查最大飞行距离，达到终点后再爆炸回收 */
    private _checkFlyDistance() {
        if (this._travelDistance < this.flyDistance) {
            return;
        }

        this._finishAtEndPoint();
    }

    /** 到达终点后播放爆炸并回收 */
    private _finishAtEndPoint() {
        this._isEnding = true;
        this._isFlying = false;
        this._applyExplosionDamageAtEndPoint();
        this.views['fly'].active = false;
        this.views['boom'].active = true;
        this.boomAnim.play();
        this._syncBulletAnimationPauseState();

        this.boomAnim.once(Animation.EventType.FINISHED, () => {
            this._recycle();
        });
    }

    /** 结算本次命中的最终伤害 */
    private _buildDamageValue() {
        const isCritical = Math.random() * 100 < this.critRate;
        if (!isCritical) {
            return this.attack;
        }
        return this.attack * (100 + this.critDamage) / 100;
    }

    /** 到达终点后按配置触发一次爆炸范围伤害 */
    private _applyExplosionDamageAtEndPoint() {
        if (this.damageRange <= 0) {
            return;
        }

        const targetList = app.combatData.unitRegistrySystem.findTargetsInRangeByBullet(
            this.node,
            this.campId,
            this.damageRange,
        );

        for (let i = 0; i < targetList.length; i++) {
            this._dealDamageToRuntime(targetList[i]);
        }
    }

    /** 根据技能命中配置决定是否启用 rect 扫描 */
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
        if (hitRuntime.hitKey !== 'rect') {
            throw new Error(`[PiercingBullet] 当前仅支持 rect 技能命中扫描: hitId=${hitRuntime.hitId}, hitKey=${hitRuntime.hitKey}`);
        }
        const skillHitLength = this.skillHitLength > 0 ? this.skillHitLength : hitRuntime.length;
        const skillHitWidth = this.skillHitWidth > 0 ? this.skillHitWidth : hitRuntime.width;
        if (skillHitLength <= 0) {
            throw new Error(`[PiercingBullet] rect 命中长度必须大于0: hitId=${hitRuntime.hitId}, length=${skillHitLength}`);
        }
        if (skillHitWidth <= 0) {
            throw new Error(`[PiercingBullet] rect 命中宽度必须大于0: hitId=${hitRuntime.hitId}, width=${skillHitWidth}`);
        }

        this._useSkillRectHit = true;
        this.flyDistance = Math.min(this.flyDistance, skillHitLength);
        this._skillHitWidth = skillHitWidth;
    }

    /** 回收当前弹丸 */
    private _recycle() {
        this._isEnding = true;
        this._isFlying = false;
        this._travelDistance = 0;
        this._frameHitLength = 0;
        this._hitUnitIdSet.clear();
        this._useSkillRectHit = false;
        this._skillHitWidth = 0;
        this.skillEffectList = null;
        this.skillEffectContext = null;
        this.casterNode = null;
        this.views['fly'].active = false;
        this.views['boom'].active = false;
        app.objectPoolManager.recycle(this.poolKey, this.node);
    }
}
