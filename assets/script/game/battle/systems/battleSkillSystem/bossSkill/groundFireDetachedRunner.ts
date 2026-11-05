import { _decorator, Animation, Node, Prefab, Vec3 } from 'cc';
import type { BattleDangerZones } from '../../battleDangerZones';
import app from '../../../../../app';
import { EffectRuntime } from '../../../../../cfg/effectRuntimeData';
import { BaseWindow } from '../../../../../framework/base/baseWindow';
import { EffectApplyContext } from '../../battleEffectSystem/battleEffectSystem';
import { CircularSkillIndicator } from '../../../ui/indicator/circularSkillIndicator';

const { ccclass } = _decorator;

/** 敌方圆形指示器对象池键 */
const ENEMY_CIRCLE_INDICATOR_POOL_KEY = 'redCircle_1';
/** 地火触发特效对象池键 */
const GROUND_FIRE_CAST_EFFECT_POOL_KEY = 'groundFireCastEffect';
/** 地火触发特效预热数量 */
const GROUND_FIRE_CAST_EFFECT_WARM_COUNT = 8;
/** 地火触发特效对象池最大容量 */
const GROUND_FIRE_CAST_EFFECT_MAX_COUNT = 100;

/** 地火实例运行时 */
export interface GroundFireInstanceRuntime {
    /** 地火中心世界坐标 */
    centerWorldPosition: import('cc').Vec3;
    /** 剩余反应时间 */
    reactionRemaining: number;
    /** 总反应时间 */
    reactionTotalDuration: number;
    /** 指示器节点 */
    indicatorNode: Node | null;
    /** 指示器脚本 */
    indicatorView: CircularSkillIndicator | null;
    /** 是否已经进入回收流程 */
    isDisposed: boolean;
    /** 是否已脱离施法者生命周期继续运行 */
    isDetachedRunning: boolean;
}

/** 脱离施法者后继续推进的地火运行器 */
@ccclass('GroundFireDetachedRunner')
export class GroundFireDetachedRunner extends BaseWindow {
    /** 接管后的地火实例列表 */
    private _groundFireInstanceList: GroundFireInstanceRuntime[] = [];

    /** 地火伤害半径 */
    private _radius: number = 0;

    /** 地火伤害效果缓存 */
    private _damageEffectList: EffectRuntime[] = [];

    /** 地火效果上下文缓存 */
    private _effectContext: EffectApplyContext = null;

    /** 施法者阵营编号 */
    private _campId: number = 0;
    /** 地火触发特效预制体 */
    private _castEffectPrefab: Prefab | null = null;
    /** 地火爆发位置缓存 */
    private _effectWorldPosition: Vec3 = new Vec3();

    /** 初始化脱离施法者后的地火运行时 */
    public initDetachedRuntime(
        fireInstanceList: GroundFireInstanceRuntime[],
        radius: number,
        damageEffectList: EffectRuntime[],
        effectContext: EffectApplyContext,
        campId: number,
        castEffectPrefab: Prefab | null,
    ) {
        this._groundFireInstanceList.length = 0;
        for (let i = 0; i < fireInstanceList.length; i++) {
            this._groundFireInstanceList.push(fireInstanceList[i]);
        }
        this._radius = radius;
        if (campId === 2) app.combatData.autoPlay.sources.add(this);
        this._damageEffectList = damageEffectList.slice();
        this._effectContext = effectContext;
        this._campId = campId;
        this._castEffectPrefab = castEffectPrefab;
        this.ensureCastEffectPoolRegistered();
    }

    /** 施法者死亡后独立地火仍参与托管规避 */
    public collectAutoPlayDangers(zones: BattleDangerZones) {
        for (const fire of this._groundFireInstanceList) {
            if (!fire.isDisposed) zones.circle(fire.centerWorldPosition.x, fire.centerWorldPosition.y, this._radius, fire.reactionRemaining);
        }
    }

    protected onDestroy() {
        app.combatData.autoPlay.sources.delete(this);
        super.onDestroy();
    }

    protected update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (dt <= 0) {
            return;
        }
        for (let i = this._groundFireInstanceList.length - 1; i >= 0; i--) {
            const fireInstance = this._groundFireInstanceList[i];
            fireInstance.reactionRemaining -= dt;
            this.refreshGroundFireIndicatorProgress(fireInstance);
            if (fireInstance.reactionRemaining > 0) {
                continue;
            }
            fireInstance.reactionRemaining = 0;
            this.playCastEffect(fireInstance.centerWorldPosition);
            app.audioMgr.playLightningClip();
            this.executeGroundFireDamage(fireInstance);
            this.disposeGroundFireInstance(fireInstance);
            this._groundFireInstanceList.splice(i, 1);
        }
        if (this._groundFireInstanceList.length <= 0) {
            this.node.destroy();
        }
    }

    /** 刷新单个地火实例的进度 */
    private refreshGroundFireIndicatorProgress(fireInstance: GroundFireInstanceRuntime) {
        if (fireInstance.indicatorView === null) {
            return;
        }
        if (fireInstance.reactionTotalDuration <= 0) {
            fireInstance.indicatorView.setProgress(1);
            return;
        }
        const progress = (fireInstance.reactionTotalDuration - fireInstance.reactionRemaining) / fireInstance.reactionTotalDuration;
        fireInstance.indicatorView.setProgress(progress);
    }

    /** 执行单个地火的伤害结算 */
    private executeGroundFireDamage(fireInstance: GroundFireInstanceRuntime) {
        const hitRuntimeList = app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition(
            fireInstance.centerWorldPosition,
            this._campId,
            this._radius,
        );
        for (let i = 0; i < hitRuntimeList.length; i++) {
            app.combatData.battleEffectSystem.applyEffectList(
                this._damageEffectList,
                this._effectContext,
                hitRuntimeList[i].node,
                hitRuntimeList[i],
            );
        }
    }

    /** 确保地火触发特效对象池已注册 */
    private ensureCastEffectPoolRegistered() {
        const effectPrefab = this._castEffectPrefab;
        if (effectPrefab === null) {
            return;
        }
        app.objectPoolManager.registerConfig(
            GROUND_FIRE_CAST_EFFECT_POOL_KEY,
            effectPrefab,
            GROUND_FIRE_CAST_EFFECT_WARM_COUNT,
            GROUND_FIRE_CAST_EFFECT_MAX_COUNT,
        );
    }

    /** 在地火爆发位置播放触发特效 */
    private async playCastEffect(worldPosition: Vec3) {
        this._effectWorldPosition.set(worldPosition);
        const effectNode = await app.objectPoolManager.spawnAndInit(
            GROUND_FIRE_CAST_EFFECT_POOL_KEY,
            undefined,
            app.combatData.worldRoot.mapRoot,
            this._effectWorldPosition,
        );
        effectNode.active = true;
        effectNode.angle = 0;
        /** 特效原始有效范围为100×100，残留地火沿用接管时的伤害直径。 */
        const effectScale = this._radius * 2 / 100;
        effectNode.setScale(effectScale, effectScale, 1);
        this.playCastEffectAnimation(effectNode);
    }

    /** 播放地火触发特效根节点默认动画并在结束后回收 */
    private playCastEffectAnimation(effectNode: Node) {
        const animation = effectNode.getComponent(Animation);
        if (animation === null) {
            throw new Error(`[GroundFireDetachedRunner] 触发特效根节点缺少 Animation 组件: node=${effectNode.name}`);
        }
        if (animation.defaultClip === null) {
            throw new Error(`[GroundFireDetachedRunner] 触发特效根节点缺少默认动画: node=${effectNode.name}`);
        }
        const onFinished = () => {
            animation.off(Animation.EventType.FINISHED, onFinished, this);
            if (!effectNode.isValid) {
                return;
            }
            app.objectPoolManager.recycle(GROUND_FIRE_CAST_EFFECT_POOL_KEY, effectNode);
        };
        animation.off(Animation.EventType.FINISHED, onFinished, this);
        animation.on(Animation.EventType.FINISHED, onFinished, this);
        animation.play();
    }

    /** 回收单个地火实例 */
    private disposeGroundFireInstance(fireInstance: GroundFireInstanceRuntime) {
        fireInstance.isDisposed = true;
        fireInstance.isDetachedRunning = false;
        if (fireInstance.indicatorNode === null) {
            return;
        }
        fireInstance.indicatorNode.active = false;
        app.objectPoolManager.recycle(ENEMY_CIRCLE_INDICATOR_POOL_KEY, fireInstance.indicatorNode);
        fireInstance.indicatorNode = null;
        fireInstance.indicatorView = null;
    }
}
