import type { BattleEnemySaveState } from './spawn/enemySpawnSystems';

/** 可参与随机事件的任务配置 */
export interface SideQuestRow {
    /** 为true时隐藏任务列表条目，不影响计时、完成和奖励 */
    hideInUI?: boolean;
    /** 任务目标类型 */
    objectiveType: string;
    /** 完成动作 */
    completionAction: string;
    /** 任务目标次数 */
    targetCount: number;
    /** 局内进入候选池的时间 */
    startTime: number;
    /** 持续时间，负一表示不限时 */
    duration: number;
    /** 抽取权重 */
    weight: number;
    /** 任务描述 */
    description: string;
}

/** 奖励任务存档条目 */
export interface SideQuestSaveEntry {
    /** 本局唯一任务实例编号 */
    instanceId: number;
    /** 配置任务编号 */
    questId: string;
    /** 本次任务目标编号，修复任务使用建筑 1099，击杀任务使用怪物编号 */
    enemyId: number;
    /** 剩余任务时间，负一表示不限时 */
    remainSeconds: number;
    /** 支线精英的存档状态，方尖碑及旧存档没有此字段 */
    targetState?: BattleEnemySaveState;
}

/** 奖励任务系统存档 */
export interface SideQuestSaveData {
    /** 有效修复任务的方尖碑状态；旧存档没有此字段 */
    obelisks?: ObeliskSaveEntry[];
    /** 下一次任务概率判定时间 */
    nextCheckSecond: number;
    /** 下一个任务实例编号 */
    nextInstanceId: number;
    /** 当前奖励任务列表 */
    entries: SideQuestSaveEntry[];
}

/** 地图中尚未修复完成的方尖碑存档 */
export interface ObeliskSaveEntry {
    /** 所属任务实例编号 */
    instanceId: number;
    /** 世界坐标 */
    position: { x: number; y: number; z: number };
    /** 已累计的修复秒数 */
    captureSeconds: number;
    /** 已触发的敌群阶段，旧存档没有此字段 */
    repairWaveStage?: number;
}

/** 奖励任务运行时 */
interface SideQuestRuntime {
    /** 任务存档信息 */
    data: SideQuestSaveEntry;
    /** 本次任务配置 */
    row: SideQuestRow;
    /** 任务到期时间，负一表示不限时 */
    expiresAt: number;
    /** 本任务上次同步倒计时的战斗时间 */
    lastUpdateSecond: number;
}

/** 奖励任务对场景和界面的调用边界 */
export interface SideQuestCallbacks {
    /** 生成任务目标；异步结束时检查任务是否仍然有效 */
    spawnTarget: (data: SideQuestSaveEntry, isCurrent: () => boolean) => Promise<void>;
    /** 创建任务列表项，并区分新任务与存档恢复 */
    addItem: (data: SideQuestSaveEntry, row: SideQuestRow, isNewTask: boolean) => void;
    /** 按需刷新剩余时间 */
    refreshItem: (instanceId: number, remainSeconds: number) => void;
    /** 玩家在方尖碑范围内时暂停该任务倒计时 */
    isCountdownPaused: (data: SideQuestSaveEntry) => boolean;
    /** 超时销毁方尖碑，精英保留普通击杀掉落 */
    expireTarget: (data: SideQuestSaveEntry) => void;
    /** 移除任务列表项 */
    removeItem: (instanceId: number) => void;
    /** 通过已有奖励队列发放词条奖励 */
    grantReward: () => void;
    /** 报告异步生成失败 */
    reportError: (error: unknown) => void;
}

/** 局内随机奖励任务调度，不创建额外逐帧组件 */
export class BattleSideQuestSystem {
    /** 事件判定间隔秒数 */
    private readonly _checkInterval = 30;
    /** 每次事件触发概率 */
    private readonly _eventProbability = 0.05;
    /** 同时存在的奖励任务上限 */
    private readonly _maxTaskCount = 2;
    /** 下一次事件判定时间 */
    private _nextCheckSecond = 30;
    /** 下一个任务实例编号 */
    private _nextInstanceId = 1;
    /** 最近一次同步的有效战斗时间 */
    private _elapsedSeconds = 0;
    /** 当前奖励任务映射 */
    private _tasks = new Map<number, SideQuestRuntime>();
    /** 当前地图可生成的精英编号 */
    private _enemyIds: number[];
    /** 已实现的奖励任务候选列表 */
    private _candidates: { questId: string; row: SideQuestRow }[] = [];
    /** 场景和界面回调 */
    private _callbacks: SideQuestCallbacks;
    /** 随机数来源，验证时可替换 */
    private _random: () => number;
    /** 当前任务系统是否已经退出本局 */
    private _disposed = false;

    constructor(table: Record<string, SideQuestRow>, enemyIds: number[], callbacks: SideQuestCallbacks, random = Math.random) {
        this._enemyIds = enemyIds;
        this._callbacks = callbacks;
        this._random = random;
        // 奖励池目前支持精英击杀与方尖碑修复。
        for (const questId in table) {
            /** 当前任务配置 */
            const row = table[questId];
            if (row.completionAction !== 'reward' || (row.objectiveType !== 'killElite' && row.objectiveType !== 'repairObelisk')) {
                continue;
            }
            if (!Number.isFinite(row.startTime) || row.startTime < 0 || !Number.isFinite(row.weight) || row.weight < 0
                || !Number.isFinite(row.duration) || (row.duration !== -1 && row.duration <= 0) || row.targetCount !== 1) {
                throw new Error(`[BattleSideQuestSystem] 支线任务配置非法: questId=${questId}`);
            }
            if (row.weight > 0) {
                this._candidates.push({ questId, row });
            }
        }
        if (this._candidates.some(candidate => candidate.row.objectiveType === 'killElite') && enemyIds.length === 0) {
            throw new Error('[BattleSideQuestSystem] 地图精英怪物组为空');
        }
    }

    /** 使用已有局内时钟推进任务，不在暂停期间累计 */
    public tick(elapsedSeconds: number) {
        if (this._disposed) {
            return;
        }
        this._elapsedSeconds = elapsedSeconds;
        for (const task of this._tasks.values()) {
            this.updateTaskTimer(task, elapsedSeconds);
            /** 当前任务剩余秒数 */
            const remainSeconds = task.expiresAt === -1 ? -1 : Math.max(0, task.expiresAt - elapsedSeconds);
            if (remainSeconds === 0) {
                this.expireTask(task);
            } else {
                this._callbacks.refreshItem(task.data.instanceId, remainSeconds);
            }
        }
        while (this._nextCheckSecond <= elapsedSeconds) {
            /** 当前概率判定对应的战斗时间 */
            const checkSecond = this._nextCheckSecond;
            this._nextCheckSecond += this._checkInterval;
            if (this._tasks.size >= this._maxTaskCount || this._random() >= this._eventProbability) {
                continue;
            }
            /** 当前已达到开始时间门槛的总权重 */
            let totalWeight = 0;
            for (const candidate of this._candidates) {
                if (candidate.row.startTime <= checkSecond) {
                    totalWeight += candidate.row.weight;
                }
            }
            if (totalWeight === 0) {
                continue;
            }
            /** 当前权重抽签值 */
            let weightTicket = this._random() * totalWeight;
            for (const candidate of this._candidates) {
                if (candidate.row.startTime > checkSecond) {
                    continue;
                }
                weightTicket -= candidate.row.weight;
                if (weightTicket < 0) {
                    /** 从地图生态怪物组中等概率选择的目标 */
                    const enemyId = candidate.row.objectiveType === 'repairObelisk' ? 1099 : this._enemyIds[Math.floor(this._random() * this._enemyIds.length)];
                    /** 本次任务的初始存档数据 */
                    const data: SideQuestSaveEntry = {
                        instanceId: this._nextInstanceId++, questId: candidate.questId, enemyId, remainSeconds: candidate.row.duration,
                    };
                    this.startTask(data, candidate.row).catch(this._callbacks.reportError);
                    break;
                }
            }
        }
    }

    /** GM 立即触发一条奖励支线，跳过概率及开始时间，保留并发上限 */
    public async triggerByGm(elapsedSeconds: number): Promise<'started' | 'limit' | 'unavailable'> {
        if (this._disposed || this._candidates.length === 0) {
            return 'unavailable';
        }
        if (this._tasks.size >= this._maxTaskCount) {
            return 'limit';
        }
        this._elapsedSeconds = elapsedSeconds;
        /** 当前已实现奖励任务的总权重 */
        let totalWeight = 0;
        for (const candidate of this._candidates) {
            totalWeight += candidate.row.weight;
        }
        /** 按权重选择任务的签值 */
        let weightTicket = this._random() * totalWeight;
        for (const candidate of this._candidates) {
            weightTicket -= candidate.row.weight;
            if (weightTicket < 0) {
                /** 随机选出的地图精英目标编号 */
                const enemyId = candidate.row.objectiveType === 'repairObelisk' ? 1099 : this._enemyIds[Math.floor(this._random() * this._enemyIds.length)];
                /** 本次强制触发的任务数据 */
                const data: SideQuestSaveEntry = {
                    instanceId: this._nextInstanceId++, questId: candidate.questId, enemyId, remainSeconds: candidate.row.duration,
                };
                await this.startTask(data, candidate.row);
                return this._disposed ? 'unavailable' : 'started';
            }
        }
        throw new Error('[BattleSideQuestSystem] GM任务权重抽取未命中候选');
    }

    /** 根据本次生成的目标实例完成任务；过期或重复死亡不再发奖 */
    public completeTarget(instanceId: number, elapsedSeconds: number) {
        /** 对应目标的任务运行时 */
        const task = this._tasks.get(instanceId);
        // 目标可能属于已过期任务，或由对象池复用后的旧事件触发。
        if (task === undefined) {
            return false;
        }
        this.updateTaskTimer(task, elapsedSeconds);
        /** 击杀发生时任务是否已经超时 */
        const isExpired = task.expiresAt !== -1 && elapsedSeconds >= task.expiresAt;
        if (isExpired) {
            this.expireTask(task);
            return false;
        }
        this.removeTask(instanceId);
        this._callbacks.grantReward();
        return true;
    }

    /** 目标非击杀回收时按失败移除任务 */
    public failTarget(instanceId: number) {
        if (this._tasks.has(instanceId)) {
            this.removeTask(instanceId);
        }
    }

    /** 保存任务目标和独立倒计时 */
    public getSaveData(elapsedSeconds: number): SideQuestSaveData {
        /** 当前仍有效的任务存档条目 */
        const entries: SideQuestSaveEntry[] = [];
        for (const task of this._tasks.values()) {
            this.updateTaskTimer(task, elapsedSeconds);
            /** 当前任务剩余时间 */
            const remainSeconds = task.expiresAt === -1 ? -1 : task.expiresAt - elapsedSeconds;
            if (task.expiresAt === -1 || remainSeconds > 0) {
                entries.push({ ...task.data, remainSeconds });
            } else {
                this.expireTask(task);
            }
        }
        // 存档可能在主线完成或开发靶场期间保存，不补抽已经过去的事件。
        return {
            nextCheckSecond: Math.max(this._nextCheckSecond, (Math.floor(elapsedSeconds / this._checkInterval) + 1) * this._checkInterval),
            nextInstanceId: this._nextInstanceId, entries,
        };
    }

    /** 恢复任务时重生成对应精英，保留剩余时间和随机判定进度 */
    public async restore(data: SideQuestSaveData | undefined, elapsedSeconds: number) {
        this._elapsedSeconds = elapsedSeconds;
        // 旧版本存档没有支线任务数据，这是明确的存档迁移分支。
        if (data === undefined) {
            this._nextCheckSecond = (Math.floor(elapsedSeconds / this._checkInterval) + 1) * this._checkInterval;
            return;
        }
        if (!Number.isInteger(data.nextInstanceId) || data.nextInstanceId <= 0
            || !Number.isFinite(data.nextCheckSecond) || data.nextCheckSecond <= elapsedSeconds
            || !Array.isArray(data.entries) || data.entries.length > this._maxTaskCount) {
            throw new Error('[BattleSideQuestSystem] 支线任务存档结构非法');
        }
        this._nextCheckSecond = data.nextCheckSecond;
        this._nextInstanceId = data.nextInstanceId;
        /** 恢复时的目标生成任务列表 */
        const spawnTasks: Promise<void>[] = [];
        for (const entry of data.entries) {
            /** 存档条目对应的当前任务配置 */
            const candidate = this._candidates.find(value => value.questId === entry.questId);
            if (candidate === undefined || !Number.isInteger(entry.instanceId) || entry.instanceId <= 0
                || entry.instanceId >= data.nextInstanceId || this._tasks.has(entry.instanceId)
                || (candidate.row.objectiveType === 'repairObelisk' ? entry.enemyId !== 1099 : !this._enemyIds.includes(entry.enemyId)) || !Number.isFinite(entry.remainSeconds)
                || (candidate.row.duration === -1 ? entry.remainSeconds !== -1 : entry.remainSeconds <= 0 || entry.remainSeconds > candidate.row.duration)) {
                throw new Error(`[BattleSideQuestSystem] 支线任务存档条目非法: instanceId=${entry.instanceId}`);
            }
            spawnTasks.push(this.startTask({ ...entry }, candidate.row, false));
        }
        await Promise.all(spawnTasks);
    }

    /** 界面销毁时终止异步生成并释放任务引用 */
    public dispose() {
        this._disposed = true;
        this._tasks.clear();
    }

    /** 预留任务名额后生成目标；新任务通知界面弹出提示，读档恢复不重复提示 */
    private async startTask(data: SideQuestSaveEntry, row: SideQuestRow, isNewTask = true) {
        /** 当前任务运行时 */
        const task: SideQuestRuntime = {
            data, row, expiresAt: data.remainSeconds === -1 ? -1 : this._elapsedSeconds + data.remainSeconds,
            lastUpdateSecond: this._elapsedSeconds,
        };
        this._tasks.set(data.instanceId, task);
        this._callbacks.addItem(data, row, isNewTask);
        try {
            await this._callbacks.spawnTarget(data, () => !this._disposed && this._tasks.get(data.instanceId) === task);
        } catch (error) {
            if (!this._disposed && this._tasks.get(data.instanceId) === task) {
                this.removeTask(data.instanceId);
            }
            throw error;
        }
    }

    /** 只延长正在范围内修复的方尖碑期限，精英计时保持不变 */
    private updateTaskTimer(task: SideQuestRuntime, elapsedSeconds: number) {
        if (task.expiresAt !== -1 && task.row.objectiveType === 'repairObelisk' && this._callbacks.isCountdownPaused(task.data)) {
            task.expiresAt += elapsedSeconds - task.lastUpdateSecond;
        }
        task.lastUpdateSecond = elapsedSeconds;
    }

    /** 超时先释放任务，再清理需要消失的地图目标 */
    private expireTask(task: SideQuestRuntime) {
        this.removeTask(task.data.instanceId);
        this._callbacks.expireTarget(task.data);
    }

    /** 完成或失败统一移除任务，立即释放名额 */
    private removeTask(instanceId: number) {
        this._tasks.delete(instanceId);
        this._callbacks.removeItem(instanceId);
    }
}
