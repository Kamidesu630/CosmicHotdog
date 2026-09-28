import { _decorator, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleFrameTaskCategory } from './battleFrameScheduler';
import type { EnemyBrain } from '../../entity/unit/enemyBrain';
import { MONSTER_PERFORMANCE_PROFILE_ENABLED, MonsterPerformanceProfile } from './monsterPerformanceProfile';

const { ccclass } = _decorator;

/** 普通怪 AI 调度距离档位 */
enum EnemyAiDistanceTier {
    /** 近距离高频档 */
    NEAR = 0,
    /** 中距离中频档 */
    MIDDLE = 1,
    /** 远距离低频档 */
    FAR = 2,
}

/** 普通怪 AI 调度运行时 */
interface EnemyAiRuntime {
    /** 怪物 AI 实例 */
    brain: EnemyBrain;
    /** 当前距离档位 */
    tier: EnemyAiDistanceTier;
    /** 当前调度版本，用于跳过距离档位切换后遗留的旧队列项 */
    scheduleVersion: number;
    /** 上一次执行 AI 时的累计战斗时间 */
    lastProcessTime: number;
}

/** 普通怪 AI 队列项 */
interface EnemyAiQueueItem {
    /** 怪物 AI 运行时 */
    runtime: EnemyAiRuntime;
    /** 入队时的调度版本 */
    scheduleVersion: number;
}

/** 普通怪距离分层 AI 调度器 */
@ccclass('EnemyAiScheduler')
export class EnemyAiScheduler extends BaseWindow {
    /** 近距离 AI 检查帧间隔 */
    private readonly _nearIntervalFrame: number = 6;
    /** 中距离 AI 检查帧间隔 */
    private readonly _middleIntervalFrame: number = 16;
    /** 远距离 AI 检查帧间隔 */
    private readonly _farIntervalFrame: number = 60;
    /** 近距离进入中距离的阈值平方 */
    private readonly _nearToMiddleDistanceSq: number = 220 * 220;
    /** 中距离回到近距离的阈值平方 */
    private readonly _middleToNearDistanceSq: number = 180 * 180;
    /** 中距离进入远距离的阈值平方 */
    private readonly _middleToFarDistanceSq: number = 420 * 420;
    /** 远距离回到中距离的阈值平方 */
    private readonly _farToMiddleDistanceSq: number = 380 * 380;

    /** 已注册的普通怪 AI 运行时表 */
    private _runtimeMap: Map<EnemyBrain, EnemyAiRuntime> = new Map<EnemyBrain, EnemyAiRuntime>();
    /** 近距离时间轮 */
    private _nearQueueWheel: EnemyAiQueueItem[][] = this.createQueueWheel(this._nearIntervalFrame);
    /** 中距离时间轮 */
    private _middleQueueWheel: EnemyAiQueueItem[][] = this.createQueueWheel(this._middleIntervalFrame);
    /** 远距离时间轮 */
    private _farQueueWheel: EnemyAiQueueItem[][] = this.createQueueWheel(this._farIntervalFrame);
    /** 当前调度帧编号 */
    private _frameIndex: number = 0;
    /** 累计战斗时间 */
    private _elapsedTime: number = 0;
    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();
    /** 怪物世界坐标缓存 */
    private _enemyWorldPosition: Vec3 = new Vec3();
    /** 是否暂停普通怪 AI 行为 */
    private _isAiPaused: boolean = false;

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 注册普通怪 AI 分帧任务 */
    private addListener() {
        app.combatData.battleFrameScheduler.registerTask(BattleFrameTaskCategory.ENEMY_AI, this);
    }

    /** 注册普通怪 AI */
    public registerEnemyBrain(brain: EnemyBrain) {
        if (this._runtimeMap.has(brain)) {
            throw new Error('[EnemyAiScheduler] 普通怪 AI 重复注册');
        }
        const runtime: EnemyAiRuntime = {
            brain: brain,
            tier: EnemyAiDistanceTier.NEAR,
            scheduleVersion: 0,
            lastProcessTime: this._elapsedTime,
        };
        this._runtimeMap.set(brain, runtime);
        this.refreshHeroWorldPosition();
        runtime.tier = this.resolveDistanceTier(runtime);
        const intervalFrame = this.getIntervalFrame(runtime.tier);
        this.scheduleRuntime(runtime, this._frameIndex + this._runtimeMap.size % intervalFrame);
    }

    /** 注销普通怪 AI */
    public unregisterEnemyBrain(brain: EnemyBrain) {
        this._runtimeMap.delete(brain);
    }

    /** 设置普通怪 AI 暂停状态 */
    public setAiPaused(isPaused: boolean) {
        if (this._isAiPaused === isPaused) {
            return;
        }
        this._isAiPaused = isPaused;
        if (isPaused) {
            this._runtimeMap.forEach((runtime) => {
                runtime.brain.unitController.forceAiIdleState();
            });
            return;
        }

        let scheduleOffset = 0;
        this._runtimeMap.forEach((runtime) => {
            runtime.lastProcessTime = this._elapsedTime;
            const intervalFrame = this.getIntervalFrame(runtime.tier);
            this.scheduleRuntime(runtime, this._frameIndex + scheduleOffset % intervalFrame);
            scheduleOffset += 1;
        });
    }

    /** 执行本帧到期的普通怪 AI */
    public processFrameTask(deltaTime: number) {
        /** 普通怪 AI 调度开始时间，仅采样时读取 */
        const startTime = MONSTER_PERFORMANCE_PROFILE_ENABLED ? performance.now() : 0;
        this._frameIndex += 1;
        this._elapsedTime += deltaTime;
        if (this._isAiPaused) {
            return;
        }
        this.refreshHeroWorldPosition();
        this.processTierQueue(EnemyAiDistanceTier.NEAR);
        this.processTierQueue(EnemyAiDistanceTier.MIDDLE);
        this.processTierQueue(EnemyAiDistanceTier.FAR);
        if (MONSTER_PERFORMANCE_PROFILE_ENABLED) {
            MonsterPerformanceProfile.recordAi(performance.now() - startTime);
        }
    }

    /** 创建指定长度的时间轮 */
    private createQueueWheel(intervalFrame: number): EnemyAiQueueItem[][] {
        const queueWheel: EnemyAiQueueItem[][] = new Array<EnemyAiQueueItem[]>(intervalFrame);
        for (let i = 0; i < intervalFrame; i++) {
            queueWheel[i] = [];
        }
        return queueWheel;
    }

    /** 执行一个距离档位的到期队列 */
    private processTierQueue(tier: EnemyAiDistanceTier) {
        const intervalFrame = this.getIntervalFrame(tier);
        const queueWheel = this.getQueueWheel(tier);
        const queueItemList = queueWheel[this._frameIndex % intervalFrame];
        if (queueItemList.length <= 0) {
            return;
        }
        queueWheel[this._frameIndex % intervalFrame] = [];

        for (let i = 0; i < queueItemList.length; i++) {
            const queueItem = queueItemList[i];
            const runtime = queueItem.runtime;
            if (runtime.scheduleVersion !== queueItem.scheduleVersion || !this._runtimeMap.has(runtime.brain)) {
                continue;
            }
            const taskDeltaTime = this._elapsedTime - runtime.lastProcessTime;
            runtime.lastProcessTime = this._elapsedTime;
            runtime.brain.processFrameTask(taskDeltaTime);

            if (!this._runtimeMap.has(runtime.brain)) {
                continue;
            }

            const nextTier = this.resolveDistanceTier(runtime);
            runtime.tier = nextTier;
            this.scheduleRuntime(runtime, this._frameIndex + this.getIntervalFrame(nextTier));
        }
    }

    /** 将运行时加入目标距离档位的时间轮 */
    private scheduleRuntime(runtime: EnemyAiRuntime, targetFrame: number) {
        runtime.scheduleVersion += 1;
        const queueWheel = this.getQueueWheel(runtime.tier);
        const intervalFrame = this.getIntervalFrame(runtime.tier);
        queueWheel[targetFrame % intervalFrame].push({
            runtime: runtime,
            scheduleVersion: runtime.scheduleVersion,
        });
    }

    /** 按玩家距离计算怪物当前 AI 档位，包含阈值滞回 */
    private resolveDistanceTier(runtime: EnemyAiRuntime): EnemyAiDistanceTier {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(runtime.brain.node, this._enemyWorldPosition);
        const offsetX = this._enemyWorldPosition.x - this._heroWorldPosition.x;
        const offsetY = this._enemyWorldPosition.y - this._heroWorldPosition.y;
        const distanceSq = offsetX * offsetX + offsetY * offsetY;
        if (runtime.tier === EnemyAiDistanceTier.NEAR) {
            if (distanceSq <= this._nearToMiddleDistanceSq) {
                return EnemyAiDistanceTier.NEAR;
            }
            return distanceSq > this._middleToFarDistanceSq ? EnemyAiDistanceTier.FAR : EnemyAiDistanceTier.MIDDLE;
        }
        if (runtime.tier === EnemyAiDistanceTier.MIDDLE) {
            if (distanceSq < this._middleToNearDistanceSq) {
                return EnemyAiDistanceTier.NEAR;
            }
            return distanceSq > this._middleToFarDistanceSq ? EnemyAiDistanceTier.FAR : EnemyAiDistanceTier.MIDDLE;
        }
        return distanceSq < this._farToMiddleDistanceSq ? EnemyAiDistanceTier.MIDDLE : EnemyAiDistanceTier.FAR;
    }

    /** 从单位管理器读取本帧玩家世界坐标缓存 */
    private refreshHeroWorldPosition() {
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(
            app.combatData.heroData.node,
            this._heroWorldPosition,
        );
    }

    /** 获取距离档位的执行间隔 */
    private getIntervalFrame(tier: EnemyAiDistanceTier): number {
        if (tier === EnemyAiDistanceTier.NEAR) {
            return this._nearIntervalFrame;
        }
        if (tier === EnemyAiDistanceTier.MIDDLE) {
            return this._middleIntervalFrame;
        }
        return this._farIntervalFrame;
    }

    /** 获取距离档位对应的时间轮 */
    private getQueueWheel(tier: EnemyAiDistanceTier): EnemyAiQueueItem[][] {
        if (tier === EnemyAiDistanceTier.NEAR) {
            return this._nearQueueWheel;
        }
        if (tier === EnemyAiDistanceTier.MIDDLE) {
            return this._middleQueueWheel;
        }
        return this._farQueueWheel;
    }

}
