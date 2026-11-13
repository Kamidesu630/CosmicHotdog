import type { BattleEnemySaveState } from './spawn/enemySpawnSystems';

/** 支线通用数值配置 */
export interface SideQuestRules {
    /** 随机事件判定间隔秒数 */
    checkInterval: number;
    /** 每次判定触发随机支线的概率 */
    eventProbability: number;
    /** 同时存在的随机支线数量上限 */
    maxTaskCount: number;
    /** 方尖碑第一档修复进度秒数 */
    obeliskFirstWaveTime: number;
    /** 方尖碑第一档狼群组数 */
    obeliskFirstWaveClusters: number;
    /** 方尖碑第二档修复进度秒数 */
    obeliskSecondWaveTime: number;
    /** 每组方尖碑狼群数量 */
    obeliskWolfCountPerCluster: number;
    /** 方尖碑第二档每增加一组对应的关卡跨度 */
    obeliskSecondWaveLevelStep: number;
    /** 方尖碑第二档组数上限 */
    obeliskSecondWaveMaxClusters: number;
    /** 骷髅兵随机数量下限，包含该值 */
    skeletonCountMin: number;
    /** 骷髅兵随机数量上限，包含该值 */
    skeletonCountMax: number;
    /** 骷髅兵出生区域半径 */
    skeletonSpawnRadius: number;
    /** 玩家招募骷髅兵的距离 */
    skeletonConvertDistance: number;
    /** 同任务骷髅兵出生最小间距 */
    skeletonMinSpacing: number;
    /** 骷髅兵生命相对玩家最大生命的倍率 */
    skeletonHealthMultiplier: number;
}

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
    /** 方尖碑事件触发时锁定的二十秒档集群数，旧存档没有此字段 */
    obeliskSecondWaveClusters?: number;
    /** 支线精英的存档状态，方尖碑及旧存档没有此字段 */
    targetState?: BattleEnemySaveState;
    /** 傀儡任务士兵状态，生成前及旧存档没有此字段 */
    skeletons?: SkeletonQuestSaveEntry[];
}

/** 傀儡士兵的独立存档 */
export interface SkeletonQuestSaveEntry {
    /** 士兵世界位置 */
    position: { x: number; y: number; z: number };
    /** 是否已经加入玩家阵营 */
    converted: boolean;
    /** 当前生命 */
    hp: number;
    /** 出生时锁定的最大生命 */
    health: number;
    /** 出生时锁定的攻击 */
    attack: number;
    /** 出生时锁定的防御 */
    armor: number;
    /** 出生时继承的角色移动速度，旧存档没有此字段 */
    speed?: number;
    /** 出生时继承的每秒回血量，旧存档没有此字段 */
    naturalHpRegen?: number;
}

/** 奖励任务系统存档 */
export interface SideQuestSaveData {
    /** 无尽主线累计击杀敌人数，旧存档没有此字段。 */
    endlessKillCount?: number;
    /** 第一关第二个集群波次的固定傀儡事件是否已触发，旧存档没有此字段 */
    firstStageSkeletonTriggered?: boolean;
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
    /** 新任务抽取时读取动态精英池；存档恢复仍校验完整地图精英池。 */
    getEnemyIds?: () => number[];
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
    private readonly _checkInterval: number;
    /** 每次事件触发概率 */
    private readonly _eventProbability: number;
    /** 随机奖励任务并发上限，固定波次事件可额外占用一个名额 */
    private readonly _maxTaskCount: number;
    /** 下一次事件判定时间 */
    private _nextCheckSecond: number;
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
    /** 固定波次事件只触发一次，独立于随机支线的名额与概率 */
    private _firstStageSkeletonTriggered = false;

    constructor(table: Record<string, SideQuestRow>, enemyIds: number[], callbacks: SideQuestCallbacks, rules: SideQuestRules, random = Math.random) {
        // 创建调度器时校验一次，缺失或非法配置直接暴露错误，不使用硬编码默认值。
        for (const field of ['checkInterval', 'maxTaskCount', 'obeliskFirstWaveClusters', 'obeliskWolfCountPerCluster',
            'obeliskSecondWaveLevelStep', 'obeliskSecondWaveMaxClusters', 'skeletonCountMin', 'skeletonCountMax'] as const) {
            if (!Number.isSafeInteger(rules[field]) || rules[field] <= 0) {
                throw new Error(`[BattleSideQuestSystem] 支线整数配置非法: field=${field}, value=${rules[field]}`);
            }
        }
        for (const field of ['obeliskFirstWaveTime', 'obeliskSecondWaveTime', 'skeletonSpawnRadius',
            'skeletonConvertDistance', 'skeletonMinSpacing', 'skeletonHealthMultiplier'] as const) {
            if (!Number.isFinite(rules[field]) || rules[field] <= 0) {
                throw new Error(`[BattleSideQuestSystem] 支线数值配置非法: field=${field}, value=${rules[field]}`);
            }
        }
        if (!Number.isFinite(rules.eventProbability) || rules.eventProbability < 0 || rules.eventProbability > 1
            || rules.skeletonCountMin > rules.skeletonCountMax || rules.obeliskFirstWaveTime >= rules.obeliskSecondWaveTime) {
            throw new Error('[BattleSideQuestSystem] 支线概率、随机数量范围或修复阶段配置非法');
        }
        this._checkInterval = rules.checkInterval;
        this._nextCheckSecond = rules.checkInterval;
        this._eventProbability = rules.eventProbability;
        this._maxTaskCount = rules.maxTaskCount;
        this._enemyIds = enemyIds;
        this._callbacks = callbacks;
        this._random = random;
        // 奖励池支持精英击杀、方尖碑修复与骷髅兵转化。
        for (const questId in table) {
            /** 当前任务配置 */
            const row = table[questId];
            if (row.completionAction !== 'reward' || !['killElite', 'repairObelisk', 'recruitSkeleton'].includes(row.objectiveType)) {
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
            /** 只在命中概率后读取动态池，不增加逐帧更新。 */
            const enemyIds = this._callbacks.getEnemyIds === undefined ? this._enemyIds : this._callbacks.getEnemyIds();
            for (const candidate of this._candidates) {
                if (candidate.row.startTime <= checkSecond && (candidate.row.objectiveType !== 'killElite' || enemyIds.length > 0)) {
                    totalWeight += candidate.row.weight;
                }
            }
            if (totalWeight === 0) {
                continue;
            }
            /** 当前权重抽签值 */
            let weightTicket = this._random() * totalWeight;
            for (const candidate of this._candidates) {
                if (candidate.row.startTime > checkSecond || candidate.row.objectiveType === 'killElite' && enemyIds.length === 0) {
                    continue;
                }
                weightTicket -= candidate.row.weight;
                if (weightTicket < 0) {
                    /** 从地图生态怪物组中等概率选择的目标 */
                    const enemyId = this.selectTargetId(candidate.row, enemyIds);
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
        /** 强制任务也只能从已经解锁的精英中抽取。 */
        const enemyIds = this._callbacks.getEnemyIds === undefined ? this._enemyIds : this._callbacks.getEnemyIds();
        for (const candidate of this._candidates) {
            if (candidate.row.objectiveType === 'killElite' && enemyIds.length === 0) continue;
            totalWeight += candidate.row.weight;
        }
        if (totalWeight === 0) return 'unavailable';
        /** 按权重选择任务的签值 */
        let weightTicket = this._random() * totalWeight;
        for (const candidate of this._candidates) {
            if (candidate.row.objectiveType === 'killElite' && enemyIds.length === 0) continue;
            weightTicket -= candidate.row.weight;
            if (weightTicket < 0) {
                /** 随机选出的地图精英目标编号 */
                const enemyId = this.selectTargetId(candidate.row, enemyIds);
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

    /** 第一关第二个集群波次必定触发傀儡任务，随机任务满额也不阻挡固定事件 */
    public async triggerFirstStageSkeletonQuest(elapsedSeconds: number) {
        if (this._disposed || this._firstStageSkeletonTriggered) return;
        /** 已实现的傀儡任务配置，缺失时直接暴露配置错误 */
        const candidate = this._candidates.find(value => value.row.objectiveType === 'recruitSkeleton');
        if (candidate === undefined) throw new Error('[BattleSideQuestSystem] 缺少固定波次傀儡任务配置');
        this._firstStageSkeletonTriggered = true;
        this._elapsedSeconds = elapsedSeconds;
        await this.startTask({ instanceId: this._nextInstanceId++, questId: candidate.questId,
            enemyId: 901, remainSeconds: candidate.row.duration }, candidate.row);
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
            ...(this._firstStageSkeletonTriggered ? { firstStageSkeletonTriggered: true } : {}),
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
            || data.firstStageSkeletonTriggered !== undefined && typeof data.firstStageSkeletonTriggered !== 'boolean'
            || !Array.isArray(data.entries) || data.entries.length > this._maxTaskCount + (data.firstStageSkeletonTriggered === true ? 1 : 0)) {
            throw new Error('[BattleSideQuestSystem] 支线任务存档结构非法');
        }
        this._nextCheckSecond = data.nextCheckSecond;
        this._nextInstanceId = data.nextInstanceId;
        this._firstStageSkeletonTriggered = data.firstStageSkeletonTriggered === true;
        /** 恢复时的目标生成任务列表 */
        const spawnTasks: Promise<void>[] = [];
        for (const entry of data.entries) {
            /** 存档条目对应的当前任务配置 */
            const candidate = this._candidates.find(value => value.questId === entry.questId);
            if (candidate === undefined || !Number.isInteger(entry.instanceId) || entry.instanceId <= 0
                || entry.instanceId >= data.nextInstanceId || this._tasks.has(entry.instanceId)
                || (candidate.row.objectiveType === 'repairObelisk' ? entry.enemyId !== 1099
                    : candidate.row.objectiveType === 'recruitSkeleton' ? entry.enemyId !== 901 : !this._enemyIds.includes(entry.enemyId)) || !Number.isFinite(entry.remainSeconds)
                || (candidate.row.duration === -1 ? entry.remainSeconds !== -1 : entry.remainSeconds <= 0 || entry.remainSeconds > candidate.row.duration)) {
                throw new Error(`[BattleSideQuestSystem] 支线任务存档条目非法: instanceId=${entry.instanceId}`);
            }
            if (entry.skeletons !== undefined) {
                if (candidate.row.objectiveType !== 'recruitSkeleton' || !Array.isArray(entry.skeletons)
                    // 调表后保留存档原有队伍，不按新的随机范围否决旧存档。
                    || entry.skeletons.length < 1
                    || entry.skeletons.every(soldier => soldier.converted)) {
                    throw new Error(`[BattleSideQuestSystem] 傀儡任务存档数量或进度非法: instanceId=${entry.instanceId}`);
                }
                for (const soldier of entry.skeletons) {
                    if (typeof soldier.converted !== 'boolean' || !Number.isFinite(soldier.health) || soldier.health <= 0
                        || !Number.isFinite(soldier.hp) || soldier.hp < 0 || soldier.hp > soldier.health
                        || !soldier.converted && soldier.hp === 0
                        || !Number.isFinite(soldier.attack) || soldier.attack < 0 || !Number.isFinite(soldier.armor) || soldier.armor < 0
                        || soldier.speed !== undefined && (!Number.isFinite(soldier.speed) || soldier.speed < 0)
                        || soldier.naturalHpRegen !== undefined && (!Number.isFinite(soldier.naturalHpRegen) || soldier.naturalHpRegen < 0)
                        || !Number.isFinite(soldier.position.x) || !Number.isFinite(soldier.position.y) || !Number.isFinite(soldier.position.z)) {
                        throw new Error(`[BattleSideQuestSystem] 傀儡士兵存档属性非法: instanceId=${entry.instanceId}`);
                    }
                }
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

    /** 固定建筑和骷髅兵不消耗地图精英组随机值 */
    private selectTargetId(row: SideQuestRow, enemyIds = this._enemyIds) {
        if (row.objectiveType === 'repairObelisk') return 1099;
        if (row.objectiveType === 'recruitSkeleton') return 901;
        return enemyIds[Math.floor(this._random() * enemyIds.length)];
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
