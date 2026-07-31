import { _decorator, Animation, sp, Vec3 } from 'cc';
import type { EffectRuntime } from '../../../cfg/effectRuntimeData';
import type { EffectApplyContext } from '../../battle/systems/battleEffectSystem/battleEffectSystem';
import type { Node } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import type { BattleUnitRuntime } from '../../battle/systems/unitRegistrySystem';
import { BattleFrameTaskCategory } from '../../battle/systems/battleFrameScheduler';
import type { BattleFrameScheduler, BattleFrameTask } from '../../battle/systems/battleFrameScheduler';

const { ccclass, property } = _decorator;

/** 单次伤害结算结果 */
export interface BulletDamageResult {
    /** 本次伤害数值 */
    damage: number;
    /** 本次是否暴击 */
    isCritical: boolean;
}

@ccclass('bulletBase')
export class bulletBase extends BaseWindow {
    /** 对象池键名 */
    public poolKey: string = '';

    /** 命中特效对象池键名 */
    public hitEffectKey: string = '';

    /** 命中特效是否使用 Spine 动画 */
    @property({
        displayName: '命中特效使用Spine动画',
        tooltip: '勾选后播放命中特效 img 节点上 Spine 组件的默认动画，并在动画完成后回收',
    })
    public hitEffectUseSpineAnimation: boolean = false;

    /** 飞行距离 */
    public flyDistance: number = 0;

    /** 弹丸伤害 */
    public attack: number = 0;

    /** 暴击率 */
    public critRate: number = 0;

    /** 暴击伤害 */
    public critDamage: number = 0;

    /** 飞行速度 */
    public flySpeed: number = 0;

    /** 命中判定半径 */
    public hitRadius: number = 0;

    /** 范围伤害半径 */
    public damageRange: number = 0;

    /** 弹丸根节点缩放 */
    public projectileVisualScale: number = 1;

    /** 命中特效根节点缩放 */
    public hitEffectScale: number = 1;

    /** 技能 rect 命中最终长度快照，0 表示沿用命中配置 */
    public skillHitLength: number = 0;

    /** 技能 rect 命中最终宽度快照，0 表示沿用命中配置 */
    public skillHitWidth: number = 0;

    /** 技能 circle 命中最终半径快照，0 表示沿用命中配置 */
    public skillHitRadius: number = 0;

    /** 技能效果列表，为空表示沿用普通弹丸伤害逻辑 */
    public skillEffectList: EffectRuntime[] | null = null;

    /** 技能效果上下文 */
    public skillEffectContext: EffectApplyContext | null = null;

    /** 弹丸施法者节点 */
    public casterNode: Node | null = null;

    /** 导弹锁定目标节点 */
    public targetNode: Node | null = null;

    /** 导弹目标世界坐标缓存 */
    public targetWorldPosition: Vec3 = new Vec3();

    /** 命中特效世界坐标快照 */
    protected _hitEffectWorldPosition: Vec3 = new Vec3();

    /** 缓存飞行动画组件 */
    public flyAnim: Animation = null;

    /** 缓存爆炸动画组件 */
    public boomAnim: Animation = null;

    /** 是否初始化完成 */
    public isInit: boolean = false;

    /** 当前是否处于暂停状态 */
    protected _isPaused: boolean = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;
    /** 是否已注册为活跃弹道分帧任务 */
    private _isProjectileFrameTaskRegistered: boolean = false;
    /** 当前注册到弹道分帧调度器的任务 */
    private _projectileFrameTask: BattleFrameTask | null = null;
    /** 注册时绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler | null = null;

    public initUI(data?: unknown): void {
        super.initUI();
        this._registerPauseListener();
    }

    /**
     * 写入导弹目标数据
     * @param targetNode 导弹锁定目标节点
     * @param targetWorldPosition 导弹目标世界坐标
     */
    public setTargetData(targetNode: Node | null, targetWorldPosition: Vec3) {
        this.targetNode = targetNode;
        this.targetWorldPosition.set(targetWorldPosition);
    }

    /** 注册暂停恢复事件 */
    private _registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            this._syncBulletAnimationPauseState();
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameStart, this);
        this._isPauseListenerRegistered = true;
        this._syncBulletAnimationPauseState();
    }

    /** 游戏暂停 */
    private _onGamePause() {
        this._isPaused = true;
        this._syncBulletAnimationPauseState();
    }

    /** 游戏恢复 */
    private _onGameStart() {
        this._isPaused = false;
        this._syncBulletAnimationPauseState();
    }

    /** 同步弹丸动画暂停状态 */
    protected _syncBulletAnimationPauseState() {
        if (this.flyAnim) {
            if (this._isPaused) {
                this.flyAnim.pause();
            } else {
                this.flyAnim.resume();
            }
        }

        if (this.boomAnim) {
            if (this._isPaused) {
                this.boomAnim.pause();
            } else {
                this.boomAnim.resume();
            }
        }
    }

    /** 将当前飞行弹道注册到分帧调度器 */
    protected registerProjectileFrameTask(task: BattleFrameTask) {
        if (this._isProjectileFrameTaskRegistered) {
            throw new Error(`[bulletBase] 弹道分帧任务重复注册: node=${this.node.name}`);
        }
        this._battleFrameScheduler = app.combatData.battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.PROJECTILE, task);
        this._projectileFrameTask = task;
        this._isProjectileFrameTaskRegistered = true;
    }

    /** 将当前飞行弹道从分帧调度器注销 */
    protected unregisterProjectileFrameTask() {
        if (!this._isProjectileFrameTaskRegistered) {
            return;
        }
        if (this._projectileFrameTask === null) {
            throw new Error(`[bulletBase] 弹道分帧任务状态异常: node=${this.node.name}`);
        }
        if (this._battleFrameScheduler === null) {
            throw new Error(`[bulletBase] 弹道分帧调度器未初始化: node=${this.node.name}`);
        }
        if (this._battleFrameScheduler.isValid) {
            this._battleFrameScheduler.unregisterTask(BattleFrameTaskCategory.PROJECTILE, this._projectileFrameTask);
        }
        this._projectileFrameTask = null;
        this._isProjectileFrameTaskRegistered = false;
    }

    protected onDestroy() {
        this.unregisterProjectileFrameTask();
        if (this._isPauseListenerRegistered) {
            app.notification.off(AppEventType.GAME_PAUSE, this._onGamePause, this);
            app.notification.off(AppEventType.GAME_START, this._onGameStart, this);
            this._isPauseListenerRegistered = false;
        }
        super.onDestroy();
    }

    /** 判断当前目标是否仍可接受本次弹丸结算 */
    protected canApplyDamageToRuntime(runtime: BattleUnitRuntime) {
        if (!runtime) {
            return false;
        }
        const currentRuntime = app.combatData.unitRegistrySystem.getUnit(runtime.unitId);
        if (currentRuntime !== runtime) {
            return false;
        }
        if (runtime.stats === null || runtime.stats === undefined) {
            return false;
        }

        const rawIsDead = (runtime.stats as { isDead?: unknown }).isDead;
        if (typeof rawIsDead !== 'boolean') {
            throw new Error(`[bulletBase] 目标数值脚本缺少 isDead 状态: unitId=${runtime.unitId}, node=${runtime.node.name}`);
        }
        return !rawIsDead;
    }

    /** 构建本次弹丸最终伤害结果 */
    protected buildDamageResult(): BulletDamageResult {
        /** 当前是否暴击 */
        const isCritical = Math.random() * 100 < this.critRate;
        if (!isCritical) {
            return {
                damage: this.attack,
                isCritical: false,
            };
        }

        return {
            damage: this.attack * (100 + this.critDamage) / 100,
            isCritical: true,
        };
    }

    /** 对单个单位结算弹丸伤害 */
    protected applyDamageToRuntime(runtime: BattleUnitRuntime) {
        if (!this.canApplyDamageToRuntime(runtime)) {
            return;
        }

        if (this.skillEffectList !== null) {
            if (this.skillEffectContext === null) {
                throw new Error(`[${this.constructor.name}] skillEffectList 已设置但 skillEffectContext 为空`);
            }
            app.combatData.battleEffectSystem.applyEffectList(this.skillEffectList, this.skillEffectContext, runtime.node);
            return;
        }

        /** 当前伤害结果 */
        const damageResult = this.buildDamageResult();
        /** 当前施法者节点 */
        let casterNode: Node | undefined = undefined;
        if (this.casterNode !== null) {
            casterNode = this.casterNode;
        }
        const finalDamage = runtime.stats.takeDamage(damageResult.damage, casterNode, damageResult.isCritical);
        if (damageResult.isCritical && finalDamage > 0 && casterNode === app.combatData.heroData.node) {
            app.taskSystem.recordTaskProgressByAdd('criticalHit', 'all', 1);
        }
    }

    /** 在当前节点位置播放命中特效 */
    protected playHitEffectAtCurrentPosition() {
        this.node.getWorldPosition(this._hitEffectWorldPosition);
        this.playHitEffectAtWorldPosition(this._hitEffectWorldPosition);
    }

    /** 在指定世界坐标播放命中特效 */
    protected playHitEffectAtWorldPosition(worldPosition: Vec3) {
        if (!this.hitEffectKey) {
            return;
        }

        /** 命中特效位置快照，避免异步出池前坐标被复用修改 */
        const hitEffectWorldPosition = new Vec3(worldPosition.x, worldPosition.y, worldPosition.z);
        if (this.hitEffectUseSpineAnimation) {
            const hitEffectKey = this.hitEffectKey;
            const hitEffectScale = this.hitEffectScale;
            void this.playSpineHitEffectAndRecycle(hitEffectKey, hitEffectWorldPosition, hitEffectScale);
            return;
        }
        void app.objectPoolManager.spawnEffectAndRecycle(
            this.hitEffectKey,
            app.combatData.worldRoot.effectRoot,
            hitEffectWorldPosition,
            this.hitEffectScale,
        );
    }

    /** 播放命中特效的 Spine 默认动画并在完成后回收 */
    private async playSpineHitEffectAndRecycle(hitEffectKey: string, worldPosition: Vec3, scale: number) {
        const hitEffectNode = await app.objectPoolManager.spawnAndInit(
            hitEffectKey,
            undefined,
            app.combatData.worldRoot.effectRoot,
            worldPosition,
        );
        hitEffectNode.active = true;
        hitEffectNode.setScale(scale, scale, scale);

        /** 命中特效 Spine 节点 */
        const spineNode = hitEffectNode.getChildByName('img');
        spineNode.active = true;
        /** 命中特效 Spine 组件 */
        const spineAnimation = spineNode.getComponent(sp.Skeleton);
        const animationName = spineAnimation.animation;
        if (!animationName) {
            throw new Error(`[bulletBase] 命中特效 Spine 组件未配置默认动画: node=${spineNode.name}`);
        }

        spineAnimation.setCompleteListener(null);
        spineAnimation.setAnimation(0, animationName, false);
        spineAnimation.setCompleteListener((trackEntry: sp.spine.TrackEntry) => {
            if (trackEntry.animation.name !== animationName) {
                return;
            }
            spineAnimation.setCompleteListener(null);
            app.objectPoolManager.recycle(hitEffectKey, hitEffectNode);
        });
    }
}
