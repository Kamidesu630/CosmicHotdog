import { DataConfig, DataConfigRow } from './dataConfig';

interface TaskRow extends DataConfigRow {
    /**任务编号*/
    taskId: number;
    /**阶段编号*/
    stageId: number;
    /**任务标题*/
    title: string;
    /**任务描述模板*/
    desc: string;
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
        this._taskLineRuntimeList = [];
        this._taskLineRuntimeMap = new Map();
        const rowIdList = Object.keys(taskTable);
        rowIdList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < rowIdList.length; i++) {
            const rowId = rowIdList[i];
            const taskRow = taskTable[rowId];
            const taskId = this.parseRequiredPositiveNumber(taskRow.taskId, 'taskData', rowId, 'taskId');
            const stageId = this.parseRequiredPositiveNumber(taskRow.stageId, 'taskData', rowId, 'stageId');
            let taskLineRuntime = this._taskLineRuntimeMap.get(taskId);
            if (!taskLineRuntime) {
                taskLineRuntime = { taskId: taskId, title: this.parseRequiredString(taskRow.title, 'taskData', rowId, 'title'), desc: this.parseRequiredString(taskRow.desc, 'taskData', rowId, 'desc'), stageList: [] };
                this._taskLineRuntimeMap.set(taskId, taskLineRuntime);
                this._taskLineRuntimeList.push(taskLineRuntime);
            }
            taskLineRuntime.stageList.push({ stageId: stageId, bundle: this.parseRequiredString(taskRow.bundle, 'taskData', rowId, 'bundle'), icon: this.parseRequiredString(taskRow.icon, 'taskData', rowId, 'icon'), eventKey: this.parseRequiredString(taskRow.eventKey, 'taskData', rowId, 'eventKey'), isSingleRun: this.parseRequiredBoolean(taskRow.isSingleRun, 'taskData', rowId, 'isSingleRun'), target: this.parseRequiredString(taskRow.target, 'taskData', rowId, 'target'), value: this.parseRequiredPositiveNumber(taskRow.value, 'taskData', rowId, 'value'), rewardKey: this.parseRequiredString(taskRow.rewardKey, 'taskData', rowId, 'rewardKey'), rewardValue: this.parseRequiredPositiveNumber(taskRow.rewardValue, 'taskData', rowId, 'rewardValue') });
        }
        this._taskLineRuntimeList.sort((left, right) => left.taskId - right.taskId);
        for (let i = 0; i < this._taskLineRuntimeList.length; i++) {
            this._taskLineRuntimeList[i].stageList.sort((left, right) => left.stageId - right.stageId);
        }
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

    /**解析必填布尔配置字段*/
    private parseRequiredBoolean(rawValue: unknown, tableName: string, rowKey: string, fieldName: string) {
        if (typeof rawValue !== 'boolean') {
            throw new Error(`[TaskRuntimeData] 配置字段必须为布尔值: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return rawValue;
    }

    /**确保当前实例已初始化*/
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[TaskRuntimeData] 运行时数据尚未初始化，请先调用 ensureInitialized()');
        }
    }
}
