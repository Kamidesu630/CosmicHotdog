import { _decorator } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 战斗分帧任务类别 */
export enum BattleFrameTaskCategory {
    /** 普通怪物 AI */
    ENEMY_AI = 'enemy_ai',
    /** 精英怪 AI */
    ELITE_AI = 'elite_ai',
    /** Boss AI */
    BOSS_AI = 'boss_ai',
    /** 怪物与地图对象生成 */
    SPAWN = 'spawn',
    /** 对象池预热 */
    POOL_WARMUP = 'pool_warmup',
    /** 可延后的技能逻辑 */
    SKILL_LOGIC = 'skill_logic',
    /** 寻路与路径重规划 */
    PATHFINDING = 'pathfinding',
    /** 弹道命中检测 */
    PROJECTILE = 'projectile',
    /** 伤害飘字创建 */
    DAMAGE_NUMBER = 'damage_number',
}

/** 可由战斗分帧调度器执行的任务 */
export interface BattleFrameTask {
    /** 执行本次分帧任务 */
    processFrameTask(deltaTime: number): void;
}

/** 单个分帧任务的运行时数据 */
interface BattleFrameTaskRuntime {
    /** 任务执行入口 */
    task: BattleFrameTask;
    /** 上次执行时的战斗累计时间 */
    lastProcessTime: number;
}

/** 单个类别的轮询数据 */
interface BattleFrameTaskBucket {
    /** 当前类别任务列表 */
    taskList: BattleFrameTaskRuntime[];
    /** 下一批任务的起始下标 */
    cursor: number;
    /** 完成一轮任务需要分摊的帧数 */
    batchFrameCount: number;
    /** 单帧最多执行的任务数量，0 表示不限制 */
    maxProcessCountPerFrame: number;
}

/**
 * 战斗分帧调度器
 *
 * 仅决定本帧执行哪一批任务，不保存任务所属业务状态。
 * 每个类别独立轮询，避免刷怪、预热等低优先级工作阻塞 AI。
 */
@ccclass('BattleFrameScheduler')
export class BattleFrameScheduler extends BaseWindow {
    /** 各类别的独立轮询桶 */
    private _bucketMap: Map<BattleFrameTaskCategory, BattleFrameTaskBucket> = new Map();
    /** 调度器累计经过时间 */
    private _elapsedTime: number = 0;

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化分帧任务类别 */
    private addListener() {
        this._createBucket(BattleFrameTaskCategory.ENEMY_AI, 6);
        this._createBucket(BattleFrameTaskCategory.ELITE_AI, 2);
        this._createBucket(BattleFrameTaskCategory.BOSS_AI, 1);
        this._createBucket(BattleFrameTaskCategory.SPAWN, 1);
        this._createBucket(BattleFrameTaskCategory.POOL_WARMUP, 1);
        this._createBucket(BattleFrameTaskCategory.SKILL_LOGIC, 4);
        this._createBucket(BattleFrameTaskCategory.PATHFINDING, 4);
        this._createBucket(BattleFrameTaskCategory.PROJECTILE, 1, 50);
        this._createBucket(BattleFrameTaskCategory.DAMAGE_NUMBER, 1);
    }

    /** 注册一个可分帧任务 */
    public registerTask(category: BattleFrameTaskCategory, task: BattleFrameTask) {
        const bucket = this._getBucket(category);
        if (this._findTaskIndex(bucket, task) >= 0) {
            throw new Error(`[BattleFrameScheduler] 分帧任务重复注册: category=${category}`);
        }
        bucket.taskList.push({
            task: task,
            lastProcessTime: this._elapsedTime,
        });
    }

    /** 注销一个可分帧任务 */
    public unregisterTask(category: BattleFrameTaskCategory, task: BattleFrameTask) {
        const bucket = this._getBucket(category);
        const taskIndex = this._findTaskIndex(bucket, task);
        if (taskIndex < 0) {
            throw new Error(`[BattleFrameScheduler] 分帧任务注销失败，任务未注册: category=${category}`);
        }
        bucket.taskList.splice(taskIndex, 1);
        if (taskIndex < bucket.cursor) {
            bucket.cursor -= 1;
        }
        if (bucket.cursor >= bucket.taskList.length) {
            bucket.cursor = 0;
        }
    }

    protected update(deltaTime: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        this._elapsedTime += deltaTime;
        this._processBucket(BattleFrameTaskCategory.ENEMY_AI);
        this._processBucket(BattleFrameTaskCategory.ELITE_AI);
        this._processBucket(BattleFrameTaskCategory.BOSS_AI);
        this._processBucket(BattleFrameTaskCategory.SPAWN);
        this._processBucket(BattleFrameTaskCategory.POOL_WARMUP);
        this._processBucket(BattleFrameTaskCategory.SKILL_LOGIC);
        this._processBucket(BattleFrameTaskCategory.PATHFINDING);
        this._processBucket(BattleFrameTaskCategory.PROJECTILE);
        this._processBucket(BattleFrameTaskCategory.DAMAGE_NUMBER);
    }

    /** 创建一个类别的任务桶 */
    private _createBucket(category: BattleFrameTaskCategory, batchFrameCount: number, maxProcessCountPerFrame: number = 0) {
        this._bucketMap.set(category, {
            taskList: [],
            cursor: 0,
            batchFrameCount: batchFrameCount,
            maxProcessCountPerFrame: maxProcessCountPerFrame,
        });
    }

    /** 获取指定类别的任务桶 */
    private _getBucket(category: BattleFrameTaskCategory) {
        const bucket = this._bucketMap.get(category);
        if (bucket === undefined) {
            throw new Error(`[BattleFrameScheduler] 未配置分帧任务类别: category=${category}`);
        }
        return bucket;
    }

    /** 执行当前类别在本帧应处理的一批任务 */
    private _processBucket(category: BattleFrameTaskCategory) {
        const bucket = this._getBucket(category);
        const taskCount = bucket.taskList.length;
        if (taskCount <= 0) {
            return;
        }

        let processCount = Math.ceil(taskCount / bucket.batchFrameCount);
        if (bucket.maxProcessCountPerFrame > 0) {
            processCount = Math.min(processCount, bucket.maxProcessCountPerFrame);
        }
        /** 本帧已选定的任务快照，允许任务执行中安全注销自身 */
        const selectedTaskRuntimeList: BattleFrameTaskRuntime[] = new Array<BattleFrameTaskRuntime>(processCount);
        let taskIndex = bucket.cursor;
        for (let i = 0; i < processCount; i++) {
            selectedTaskRuntimeList[i] = bucket.taskList[taskIndex];
            taskIndex += 1;
            if (taskIndex >= taskCount) {
                taskIndex = 0;
            }
        }
        bucket.cursor = taskIndex;

        for (let i = 0; i < selectedTaskRuntimeList.length; i++) {
            const taskRuntime = selectedTaskRuntimeList[i];
            const taskDeltaTime = this._elapsedTime - taskRuntime.lastProcessTime;
            taskRuntime.lastProcessTime = this._elapsedTime;
            taskRuntime.task.processFrameTask(taskDeltaTime);
        }
    }

    /** 查找任务在类别桶中的下标 */
    private _findTaskIndex(bucket: BattleFrameTaskBucket, task: BattleFrameTask) {
        for (let i = 0; i < bucket.taskList.length; i++) {
            if (bucket.taskList[i].task === task) {
                return i;
            }
        }
        return -1;
    }
}
