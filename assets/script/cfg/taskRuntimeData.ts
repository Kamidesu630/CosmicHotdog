import { DataConfig, DataConfigRow } from './dataConfig';

interface TaskRow extends DataConfigRow {
    /**任务标题*/
    title: string;
    /**任务描述模板*/
    desc: string;
    /**条件配置表名*/
    conditionTable: string;
    /**条件组名*/
    conditionGroup: string;
}

interface TaskStageRow extends DataConfigRow {
    /**图标分包*/
    bundle: string;
    /**图标路径*/
    icon: string;
    /**阶段所属组*/
    group: string;
    /**目标键*/
    target: string;
    /**任务事件键*/
    eventKey: string;
    /**阶段目标值*/
    value: number;
    /**奖励键*/
    rewardKey: string;
    /**奖励值*/
    rewardValue: number;
}

export interface TaskStageRuntime {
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
    /**阶段目标值*/
    value: number;
    /**奖励键*/
    rewardKey: string;
    /**奖励值*/
    rewardValue: number;
}

export interface TaskLineRuntime {
    /**任务编号*/
    taskId: number;
    /**任务标题*/
    title: string;
    /**任务描述模板*/
    desc: string;
    /**条件表名*/
    conditionTable: string;
    /**条件组名*/
    conditionGroup: string;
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

    /**构建完整任务运行时缓存*/
    private buildRuntimeData() {
        /** 任务主表 */
        const taskTable = this._dataConfig.getTable<Record<string, TaskRow>>('taskData');
        /** 任务编号列表 */
        const taskIdList = Object.keys(taskTable);
        taskIdList.sort((left, right) => Number(left) - Number(right));

        this._taskLineRuntimeList = [];
        this._taskLineRuntimeMap = new Map();
        for (let i = 0; i < taskIdList.length; i++) {
            /** 当前任务编号 */
            const taskId = Number(taskIdList[i]);
            /** 当前任务配置 */
            const taskRow = taskTable[taskIdList[i]];
            /** 条件表名 */
            const conditionTable = this.parseRequiredString(taskRow.conditionTable, 'taskData', `${taskId}`, 'conditionTable');
            /** 条件组名 */
            const conditionGroup = this.parseRequiredString(taskRow.conditionGroup, 'taskData', `${taskId}`, 'conditionGroup');
            /** 阶段列表 */
            const stageList = this.buildTaskStageList(taskId, conditionTable, conditionGroup);
            /** 任务运行时 */
            const taskLineRuntime: TaskLineRuntime = {
                taskId: taskId,
                title: this.parseRequiredString(taskRow.title, 'taskData', `${taskId}`, 'title'),
                desc: this.parseRequiredString(taskRow.desc, 'taskData', `${taskId}`, 'desc'),
                conditionTable: conditionTable,
                conditionGroup: conditionGroup,
                stageList: stageList,
            };
            this._taskLineRuntimeList.push(taskLineRuntime);
            this._taskLineRuntimeMap.set(taskId, taskLineRuntime);
        }
    }

    /**构建单条任务线的阶段列表*/
    private buildTaskStageList(taskId: number, conditionTable: string, conditionGroup: string) {
        /** 条件分表 */
        const stageTable = this._dataConfig.getTable<Record<string, TaskStageRow>>(conditionTable);
        /** 阶段编号列表 */
        const stageIdList = Object.keys(stageTable);
        /** 当前任务线阶段列表 */
        const stageList: TaskStageRuntime[] = [];

        stageIdList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < stageIdList.length; i++) {
            /** 当前阶段编号 */
            const stageId = Number(stageIdList[i]);
            /** 当前阶段配置 */
            const stageRow = stageTable[stageIdList[i]];
            /** 当前阶段组名 */
            const groupName = this.parseRequiredString(stageRow.group, conditionTable, `${stageId}`, 'group');
            if (groupName !== conditionGroup) {
                continue;
            }

            stageList.push({
                stageId: stageId,
                bundle: this.parseRequiredString(stageRow.bundle, conditionTable, `${stageId}`, 'bundle'),
                icon: this.parseRequiredString(stageRow.icon, conditionTable, `${stageId}`, 'icon'),
                eventKey: this.parseRequiredString(stageRow.eventKey, conditionTable, `${stageId}`, 'eventKey'),
                target: this.parseRequiredString(stageRow.target, conditionTable, `${stageId}`, 'target'),
                value: this.parseRequiredPositiveNumber(stageRow.value, conditionTable, `${stageId}`, 'value'),
                rewardKey: this.parseRequiredString(stageRow.rewardKey, conditionTable, `${stageId}`, 'rewardKey'),
                rewardValue: this.parseRequiredPositiveNumber(stageRow.rewardValue, conditionTable, `${stageId}`, 'rewardValue'),
            });
        }

        if (stageList.length <= 0) {
            throw new Error(`[TaskRuntimeData] 任务分组缺少阶段配置: taskId=${taskId}, table=${conditionTable}, group=${conditionGroup}`);
        }
        return stageList;
    }

    /**解析必填字符串字段*/
    private parseRequiredString(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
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
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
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
