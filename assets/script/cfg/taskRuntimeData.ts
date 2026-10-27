import { DataConfig, DataConfigRow } from './dataConfig';

/** 任务所属页签 */
export type TaskType = 'daily' | 'weekly' | 'achievement';
/** 可重置的任务周期类型 */
export type TaskCycleType = 'daily' | 'weekly';

/** 活跃奖励阶段配置 */
export interface TaskActivityRewardRow {
    /** 所属周期 */
    activityType: TaskCycleType;
    /** 奖励阶段 */
    tier: number;
    /** 所需活跃值 */
    requiredPoint: number;
    /** 奖励物品编号 */
    rewardIds: number[];
    /** 对应物品数量 */
    rewardCounts: number[];
}

interface TaskRow extends DataConfigRow {
    /** 前置任务编号，未配置或0表示无前置 */
    preTaskId?: number;
    /**任务编号*/
    taskId: number;
    /**阶段编号*/
    stageId: number;
    /**任务标题*/
    title: string;
    /**任务描述模板*/
    desc: string;
    /**图标路径*/
    icon: string;
    /**目标键*/
    target: string;
    /**任务事件键*/
    eventKey: string;
    /** 任务类别 */
    taskType: TaskType;
    /** 进度累计范围 */
    progressScope: 'singleRun' | 'cumulative';
    /** 页内排序 */
    sortOrder: number;
    /** 领取任务获得的活跃值 */
    activityPoint: number;
    /**阶段目标值*/
    value: number;
    /**奖励键*/
    rewardKey: string;
    /**奖励值*/
    rewardValue: number;
}

export interface TaskStageRuntime {
    /** 普通成就的勾玉奖励，权限解锁与货币奖励分开。 */
    goldReward?: number;
    /** 领取获得的活跃值 */
    activityPoint: number;
    /**阶段编号*/
    stageId: number;
    /**图标分包*/
    bundle: string;
    /**图标路径*/
    icon: string;
    /**目标键*/
    target: string;
    /**任务事件键*/
    eventKey: string;
    /**是否单局任务*/
    isSingleRun: boolean;
    /**阶段目标值*/
    value: number;
    /**奖励键*/
    rewardKey: string;
    /**奖励值*/
    rewardValue: number;
}

export interface TaskLineRuntime {
    /** 奖励已领取后才解锁本任务的前置任务编号 */
    preTaskId: number;
    /** 任务类别 */
    taskType: TaskType;
    /** 页内排序 */
    sortOrder: number;
    /**任务编号*/
    taskId: number;
    /**任务标题*/
    title: string;
    /**任务描述模板*/
    desc: string;
    /**阶段列表*/
    stageList: TaskStageRuntime[];
}

export class TaskRuntimeData {
    /**配置表缓存中心*/
    private _dataConfig: DataConfig;

    /**是否已初始化*/
    private _isReady = false;

    /**任务运行时列表*/
    private _taskLineRuntimeList: TaskLineRuntime[] = [];

    /**任务运行时索引*/
    private _taskLineRuntimeMap: Map<number, TaskLineRuntime> = new Map();

    /** 按周期缓存的五档活跃奖励 */
    private _activityRewardMap: Record<TaskCycleType, TaskActivityRewardRow[]> = { daily: [], weekly: [] };

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /**确保任务运行时初始化完成*/
    public async ensureInitialized() {
        if (this._isReady) {
            return;
        }
        await this._dataConfig.ensureLoaded();
        this.buildRuntimeData();
        this._isReady = true;
    }

    /**获取任务运行时列表*/
    public get taskLineRuntimeList() {
        this.ensureReady();
        return this._taskLineRuntimeList;
    }

    /**获取指定任务运行时*/
    public getTaskLineRuntime(taskId: number) {
        this.ensureReady();
        /** 安全任务编号 */
        const safeTaskId = taskId | 0;
        /** 目标任务运行时 */
        const taskLineRuntime = this._taskLineRuntimeMap.get(safeTaskId);
        if (!taskLineRuntime) {
            throw new Error(`[TaskRuntimeData] 任务运行时不存在: taskId=${safeTaskId}`);
        }
        return taskLineRuntime;
    }

    /** 获取已校验的活跃奖励阶段 */
    public getActivityRewards(taskType: TaskCycleType) {
        this.ensureReady();
        return this._activityRewardMap[taskType];
    }

    /**构建完整任务运行时缓存*/
    private buildRuntimeData() {
        /** 任务主表 */
        const taskTable = this._dataConfig.getTable<Record<string, TaskRow>>('taskData');
        this._taskLineRuntimeList = [];
        this._taskLineRuntimeMap = new Map();
        const rowIdList = Object.keys(taskTable);
        rowIdList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < rowIdList.length; i++) {
            const rowId = rowIdList[i];
            const taskRow = taskTable[rowId];
            const taskId = this.parseRequiredPositiveNumber(taskRow.taskId, 'taskData', rowId, 'taskId');
            const stageId = this.parseRequiredPositiveNumber(taskRow.stageId, 'taskData', rowId, 'stageId');
            /** 旧配置未提供前置字段时保持原并行任务逻辑 */
            const preTaskId = taskRow.preTaskId === undefined ? 0 : taskRow.preTaskId;
            if (!['daily', 'weekly', 'achievement'].includes(taskRow.taskType)
                || !Number.isSafeInteger(preTaskId) || preTaskId < 0
                || !['singleRun', 'cumulative'].includes(taskRow.progressScope)
                || !Number.isInteger(taskRow.activityPoint) || taskRow.activityPoint < 0
                || !Number.isInteger(taskRow.sortOrder) || taskRow.sortOrder < 0) {
                throw new Error(`[TaskRuntimeData] 任务分类、进度范围、排序或活跃值非法: row=${rowId}`);
            }
            let taskLineRuntime = this._taskLineRuntimeMap.get(taskId);
            if (!taskLineRuntime) {
                taskLineRuntime = { preTaskId, taskType: taskRow.taskType, sortOrder: taskRow.sortOrder, taskId: taskId, title: this.parseRequiredString(taskRow.title, 'taskData', rowId, 'title'), desc: this.parseRequiredString(taskRow.desc, 'taskData', rowId, 'desc'), stageList: [] };
                this._taskLineRuntimeMap.set(taskId, taskLineRuntime);
                this._taskLineRuntimeList.push(taskLineRuntime);
            }
            if (taskLineRuntime.taskType !== taskRow.taskType || taskLineRuntime.preTaskId !== preTaskId || taskLineRuntime.stageList.some(stage => stage.stageId === stageId)) {
                throw new Error(`[TaskRuntimeData] 任务类别不一致或阶段重复: row=${rowId}, taskId=${taskId}, stageId=${stageId}`);
            }
            taskLineRuntime.stageList.push({
                goldReward: taskRow.goldReward === undefined ? 0 : this.parseRequiredPositiveNumber(taskRow.goldReward, 'taskData', rowId, 'goldReward'),
                stageId, activityPoint: taskRow.activityPoint,
                bundle: 'common',
                icon: this.parseRequiredString(taskRow.icon, 'taskData', rowId, 'icon'),
                eventKey: this.parseRequiredString(taskRow.eventKey, 'taskData', rowId, 'eventKey'),
                isSingleRun: taskRow.progressScope === 'singleRun',
                target: this.parseRequiredString(taskRow.target, 'taskData', rowId, 'target'),
                value: this.parseRequiredPositiveNumber(taskRow.value, 'taskData', rowId, 'value'),
                rewardKey: taskRow.taskType === 'achievement' ? this.parseRequiredString(taskRow.rewardKey, 'taskData', rowId, 'rewardKey') : 'activity',
                rewardValue: taskRow.taskType === 'achievement' ? this.parseRequiredPositiveNumber(taskRow.rewardValue, 'taskData', rowId, 'rewardValue') : taskRow.activityPoint,
            });
        }
        this._taskLineRuntimeList.sort((left, right) => left.taskId - right.taskId);
        for (let i = 0; i < this._taskLineRuntimeList.length; i++) {
            this._taskLineRuntimeList[i].stageList.sort((left, right) => left.stageId - right.stageId);
            /** 配置加载时检查前置依赖和循环，运行期直接使用 */
            const line = this._taskLineRuntimeList[i];
            /** 当前依赖链已经经过的任务编号 */
            const seen = new Set<number>([line.taskId]);
            /** 沿任务链向前检查的依赖编号 */
            let preTaskId = line.preTaskId;
            while (preTaskId !== 0) {
                /** 当前依赖任务 */
                const previous = this._taskLineRuntimeMap.get(preTaskId);
                if (previous === undefined || previous.taskType !== line.taskType || seen.has(preTaskId)) {
                    throw new Error(`[TaskRuntimeData] 前置任务缺失、跨类别或存在循环: taskId=${line.taskId}, preTaskId=${preTaskId}`);
                }
                seen.add(preTaskId);
                preTaskId = previous.preTaskId;
            }
        }
        this.buildActivityRewards();
    }

    /** 校验奖励槽位及物品，运行期直接使用缓存 */
    private buildActivityRewards() {
        /** 活跃奖励配置表 */
        const table = this._dataConfig.getTable<Record<string, TaskActivityRewardRow>>('taskActivityRewardData');
        /** 奖励允许使用的物品表 */
        const itemTables = ['equipmentData', 'dropItemData', 'consumableData'].map(name => this._dataConfig.getTable(name));
        this._activityRewardMap = { daily: [], weekly: [] };
        for (const row of Object.values(table)) {
            if (!['daily', 'weekly'].includes(row.activityType) || !Number.isInteger(row.tier) || row.tier < 1 || row.tier > 5
                || !Number.isInteger(row.requiredPoint) || row.requiredPoint <= 0
                || !Array.isArray(row.rewardIds) || !Array.isArray(row.rewardCounts)
                || row.rewardIds.length === 0 || row.rewardIds.length !== row.rewardCounts.length) {
                throw new Error('[TaskRuntimeData] 活跃奖励配置非法');
            }
            for (let index = 0; index < row.rewardIds.length; index++) {
                if (!Number.isSafeInteger(row.rewardIds[index]) || !itemTables.some(items => items[String(row.rewardIds[index])] !== undefined)
                    || !Number.isSafeInteger(row.rewardCounts[index]) || row.rewardCounts[index] <= 0) {
                    throw new Error(`[TaskRuntimeData] 活跃奖励物品或数量非法: type=${row.activityType}, tier=${row.tier}`);
                }
                if (itemTables[1][String(row.rewardIds[index])] !== undefined && row.rewardIds[index] !== 501) {
                    throw new Error(`[TaskRuntimeData] 活跃奖励不支持局内掉落物品: itemId=${row.rewardIds[index]}`);
                }
            }
            this._activityRewardMap[row.activityType].push(row);
        }
        for (const type of ['daily', 'weekly'] as TaskCycleType[]) {
            /** 当前周期五档奖励 */
            const rows = this._activityRewardMap[type];
            rows.sort((left, right) => left.tier - right.tier);
            if (rows.length !== 5 || rows.some((row, index) => row.tier !== index + 1 || (index > 0 && row.requiredPoint <= rows[index - 1].requiredPoint))) {
                throw new Error(`[TaskRuntimeData] 活跃奖励必须为门槛递增的五档: type=${type}`);
            }
        }
    }

    /**解析必填字符串字段*/
    private parseRequiredString(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        if (typeof rawValue !== 'string') {
            throw new Error(`[TaskRuntimeData] 配置字段必须为字符串: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        /** 字符串结果 */
        const stringValue = String(rawValue).trim();
        if (stringValue.length <= 0) {
            throw new Error(`[TaskRuntimeData] 配置字段不能为空字符串: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }
        return stringValue;
    }

    /**解析正整数配置字段*/
    private parseRequiredPositiveNumber(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        /** 数值结果 */
        const numberValue = Number(rawValue);
        if (!Number.isSafeInteger(numberValue) || numberValue <= 0) {
            throw new Error(`[TaskRuntimeData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue | 0;
    }

    /**确保当前实例已初始化*/
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[TaskRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
