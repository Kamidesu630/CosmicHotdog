import { _decorator, EventTouch, instantiate, isValid, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TaskDisplayData } from '../globalSystem/taskSystem';

const { ccclass } = _decorator;

/** 任务项复用节点运行时数据 */
interface TaskItemRuntime {
    /** 任务项节点 */
    taskNode: Node;
    /** 标题节点 */
    titleNode: Node;
    /** 标题文本 */
    titleLabel: Label;
    /** 进度条 */
    progressSprite: Sprite;
    /** 进度文本 */
    progressLabel: Label;
    /** 奖励文本 */
    rewardLabel: Label;
    /** 已完成标记 */
    getNode: Node;
    /** 领取按钮节点 */
    confirmNode: Node;
    /** 已领取按钮节点 */
    disableNode: Node;
    /** 图标精灵 */
    iconSprite: Sprite;
    /** 当前绑定的数据下标 */
    dataIndex: number;
    /** 当前绑定的任务编号 */
    taskId: number;
    /** 图标资源唯一键 */
    iconKey: string;
    /** 图标异步加载序号 */
    iconLoadVersion: number;
}

@ccclass('taskWindow')
export class TaskWindow extends CommonPopupWindow {
    /** 任务内容容器 */
    private _taskContentNode: Node = null;

    /** 任务项模板节点 */
    private _taskTemplateNode: Node = null;

    /** 任务滚动组件 */
    private _taskScrollView: ScrollView = null;

    /** 任务显示数据列表 */
    private _taskDisplayDataList: TaskDisplayData[] = [];

    /** 任务项复用节点列表 */
    private _taskItemRuntimeList: TaskItemRuntime[] = [];

    /** 数据下标到任务项复用节点映射 */
    private _taskDataIndexRuntimeMap: Map<number, TaskItemRuntime> = new Map();

    /** 领取按钮节点到运行时数据映射 */
    private _taskConfirmRuntimeMap: Map<Node, TaskItemRuntime> = new Map();

    /** 单条任务占用高度 */
    private _taskItemStepHeight: number = 0;

    /** 任务列表顶部边距 */
    private _taskListPaddingTop: number = 0;

    /** 任务项默认横向坐标 */
    private _taskItemLocalX: number = 0;

    /** 可视区域外预加载任务项数量 */
    private _taskItemBufferCount: number = 2;

    /** 当前虚拟列表首条数据下标 */
    private _virtualFirstDataIndex: number = -1;

    /** 滚动刷新是否已排入本帧队列 */
    private _isTaskScrollRefreshQueued: boolean = false;

    public constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['taskList'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.cacheTaskNode();
        this.addListener();
        this.refreshTaskList();
    }

    public async addListener() {
        await this.spawnWindowBg('任务');
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.onTaskProgressUpdated, this);
    }

    /** 缓存任务滚动节点 */
    private cacheTaskNode() {
        const taskListNode = this.views['taskList'];
        this._taskScrollView = taskListNode.getComponent(ScrollView);
        this._taskContentNode = taskListNode.getChildByName('view').getChildByName('content');
        this._taskTemplateNode = this._taskContentNode.getChildByName('task');
        const taskLayout = this._taskContentNode.getComponent(Layout);
        const templateTransform = this._taskTemplateNode.getComponent(UITransform);
        this._taskItemStepHeight = templateTransform.height + taskLayout.spacingY;
        this._taskListPaddingTop = taskLayout.paddingTop;
        this._taskItemLocalX = this._taskTemplateNode.position.x;
        taskLayout.enabled = false;
        this._taskScrollView.node.on(ScrollView.EventType.SCROLLING, this.onTaskListScrolling, this);
    }

    /** 任务进度变化后刷新显示 */
    private onTaskProgressUpdated() {
        this.refreshTaskList();
    }

    /** 任务列表滚动时更新可视任务项 */
    private onTaskListScrolling() {
        if (this._isTaskScrollRefreshQueued) {
            return;
        }
        this._isTaskScrollRefreshQueued = true;
        this.scheduleOnce(this.flushTaskScrollRefresh, 0);
    }

    /** 在本帧末尾统一执行一次滚动刷新 */
    private flushTaskScrollRefresh() {
        this._isTaskScrollRefreshQueued = false;
        this.refreshVisibleTaskItem();
    }

    /** 刷新任务虚拟列表 */
    private refreshTaskList() {
        this._taskDisplayDataList = app.taskSystem.getTaskDisplayDataList();
        this.ensureTaskItemRuntimeCount();
        this.updateTaskContentHeight();
        if (this._taskDisplayDataList.length <= 0) {
            this.clearTaskItemBinding();
            return;
        }
        this._virtualFirstDataIndex = -1;
        this.refreshVisibleTaskItem(true);
    }

    /** 创建满足可视区域与缓冲区需求的任务项复用节点 */
    private ensureTaskItemRuntimeCount() {
        const viewHeight = this._taskScrollView.view.getComponent(UITransform).height;
        const needCount = Math.ceil(viewHeight / this._taskItemStepHeight) + this._taskItemBufferCount;
        while (this._taskItemRuntimeList.length < needCount) {
            const taskNode = this._taskItemRuntimeList.length === 0
                ? this._taskTemplateNode
                : instantiate(this._taskTemplateNode);
            if (taskNode.parent === null) {
                this._taskContentNode.addChild(taskNode);
            }
            const taskItemRuntime = this.createTaskItemRuntime(taskNode);
            this._taskItemRuntimeList.push(taskItemRuntime);
            this._taskConfirmRuntimeMap.set(taskItemRuntime.confirmNode, taskItemRuntime);
            taskItemRuntime.confirmNode.on(Node.EventType.TOUCH_END, this.onTaskItemTouchEnd, this);
        }
    }

    /** 创建任务项缓存引用，避免滚动时重复查找节点与组件 */
    private createTaskItemRuntime(taskNode: Node) {
        const titleNode = taskNode.getChildByName('title');
        const buttonNode = taskNode.getChildByName('btn');
        return {
            taskNode: taskNode,
            titleNode: titleNode,
            titleLabel: titleNode.getComponent(Label),
            progressSprite: taskNode.getChildByName('bar').getComponent(Sprite),
            progressLabel: taskNode.getChildByName('progress').getChildByName('txt').getComponent(Label),
            rewardLabel: taskNode.getChildByName('reward').getComponent(Label),
            getNode: taskNode.getChildByName('icon').getChildByName('get'),
            confirmNode: buttonNode.getChildByName('confirm'),
            disableNode: buttonNode.getChildByName('disable'),
            iconSprite: taskNode.getChildByName('icon').getChildByName('icon').getComponent(Sprite),
            dataIndex: -1,
            taskId: 0,
            iconKey: '',
            iconLoadVersion: 0,
        };
    }

    /** 刷新当前视区与缓冲区中的任务项 */
    private refreshVisibleTaskItem(forceRefresh: boolean = false) {
        const poolCount = this._taskItemRuntimeList.length;
        const taskCount = this._taskDisplayDataList.length;
        if (poolCount <= 0 || taskCount <= 0) {
            return;
        }

        const nextFirstDataIndex = this.getFirstVisibleDataIndex(taskCount, poolCount);
        if (!forceRefresh && nextFirstDataIndex === this._virtualFirstDataIndex) {
            return;
        }

        const previousFirstDataIndex = this._virtualFirstDataIndex;
        if (forceRefresh || previousFirstDataIndex < 0) {
            this.rebindVisibleTaskRangeFully(nextFirstDataIndex, poolCount, taskCount);
            this._virtualFirstDataIndex = nextFirstDataIndex;
            return;
        }

        const dataIndexDelta = nextFirstDataIndex - previousFirstDataIndex;
        if (Math.abs(dataIndexDelta) >= poolCount) {
            this.rebindVisibleTaskRangeFully(nextFirstDataIndex, poolCount, taskCount);
            this._virtualFirstDataIndex = nextFirstDataIndex;
            return;
        }

        if (dataIndexDelta > 0) {
            for (let step = 1; step <= dataIndexDelta; step++) {
                const outgoingDataIndex = previousFirstDataIndex + step - 1;
                const incomingDataIndex = previousFirstDataIndex + poolCount + step - 1;
                const taskItemRuntime = this.getTaskItemRuntimeByDataIndex(outgoingDataIndex);
                if (taskItemRuntime === undefined) {
                    this.rebindVisibleTaskRangeFully(nextFirstDataIndex, poolCount, taskCount);
                    this._virtualFirstDataIndex = nextFirstDataIndex;
                    return;
                }
                this.bindTaskItemRuntimeToDataIndex(taskItemRuntime, incomingDataIndex, taskCount);
            }
            this._virtualFirstDataIndex = nextFirstDataIndex;
            return;
        }

        for (let step = 1; step <= -dataIndexDelta; step++) {
            const outgoingDataIndex = previousFirstDataIndex + poolCount - step;
            const incomingDataIndex = previousFirstDataIndex - step;
            const taskItemRuntime = this.getTaskItemRuntimeByDataIndex(outgoingDataIndex);
            if (taskItemRuntime === undefined) {
                this.rebindVisibleTaskRangeFully(nextFirstDataIndex, poolCount, taskCount);
                this._virtualFirstDataIndex = nextFirstDataIndex;
                return;
            }
            this.bindTaskItemRuntimeToDataIndex(taskItemRuntime, incomingDataIndex, taskCount);
        }
        this._virtualFirstDataIndex = nextFirstDataIndex;
    }

    /** 整段重绑任务节点，仅用于首次显示、数据刷新与跨屏滑动 */
    private rebindVisibleTaskRangeFully(firstDataIndex: number, poolCount: number, taskCount: number) {
        this._taskDataIndexRuntimeMap.clear();
        for (let i = 0; i < poolCount; i++) {
            this.bindTaskItemRuntimeToDataIndex(
                this._taskItemRuntimeList[i],
                firstDataIndex + i,
                taskCount,
            );
        }
    }

    /** 清理全部任务项绑定 */
    private clearTaskItemBinding() {
        this._taskDataIndexRuntimeMap.clear();
        this._virtualFirstDataIndex = -1;
        for (let i = 0; i < this._taskItemRuntimeList.length; i++) {
            const taskItemRuntime = this._taskItemRuntimeList[i];
            taskItemRuntime.dataIndex = -1;
            taskItemRuntime.taskNode.active = false;
        }
    }

    /** 将任务项复用节点绑定到指定数据下标 */
    private bindTaskItemRuntimeToDataIndex(taskItemRuntime: TaskItemRuntime, dataIndex: number, taskCount: number) {
        if (taskItemRuntime.dataIndex >= 0) {
            this._taskDataIndexRuntimeMap.delete(taskItemRuntime.dataIndex);
        }
        if (dataIndex < 0 || dataIndex >= taskCount) {
            taskItemRuntime.dataIndex = -1;
            taskItemRuntime.taskNode.active = false;
            return;
        }

        taskItemRuntime.dataIndex = dataIndex;
        taskItemRuntime.taskNode.active = true;
        this._taskDataIndexRuntimeMap.set(dataIndex, taskItemRuntime);
        this.refreshTaskItem(taskItemRuntime, dataIndex);
    }

    /** 按数据下标查找任务项复用节点 */
    private getTaskItemRuntimeByDataIndex(dataIndex: number) {
        return this._taskDataIndexRuntimeMap.get(dataIndex);
    }

    /** 计算当前可视范围的首条任务下标 */
    private getFirstVisibleDataIndex(taskCount: number, poolCount: number) {
        const scrollOffsetY = Math.max(0, this._taskScrollView.getScrollOffset().y);
        const firstVisibleDataIndex = Math.floor(scrollOffsetY / this._taskItemStepHeight);
        const maxFirstDataIndex = Math.max(0, taskCount - poolCount);
        return Math.min(maxFirstDataIndex, firstVisibleDataIndex);
    }

    /** 将任务数据渲染到已绑定的复用节点 */
    private refreshTaskItem(taskItemRuntime: TaskItemRuntime, dataIndex: number) {
        const taskDisplayData = this._taskDisplayDataList[dataIndex];
        taskItemRuntime.dataIndex = dataIndex;
        taskItemRuntime.taskId = taskDisplayData.taskId;
        taskItemRuntime.taskNode.setPosition(
            this._taskItemLocalX,
            -this._taskListPaddingTop - (dataIndex + 0.5) * this._taskItemStepHeight,
            0,
        );

        let progressRate = 1;
        if (!taskDisplayData.isFinished) {
            progressRate = taskDisplayData.progressValue / taskDisplayData.targetValue;
        }
        if (taskDisplayData.isSingleRun && !taskDisplayData.isClaimable && !taskDisplayData.isFinished) {
            progressRate = 0;
        }

        taskItemRuntime.titleNode.active = true;
        taskItemRuntime.titleLabel.string = taskDisplayData.desc;
        taskItemRuntime.progressSprite.fillRange = Math.max(0, Math.min(1, progressRate));
        taskItemRuntime.progressLabel.string = `${taskDisplayData.progressValue}/${taskDisplayData.targetValue}`;
        taskItemRuntime.rewardLabel.string = taskDisplayData.rewardText;
        taskItemRuntime.getNode.active = taskDisplayData.isFinished;
        taskItemRuntime.confirmNode.active = taskDisplayData.isClaimable && !taskDisplayData.isFinished;
        taskItemRuntime.disableNode.active = taskDisplayData.isFinished;
        this.refreshTaskItemIcon(taskItemRuntime, taskDisplayData);
    }

    /** 异步刷新任务图标，仅在图标发生变化时加载 */
    private async refreshTaskItemIcon(taskItemRuntime: TaskItemRuntime, taskDisplayData: TaskDisplayData) {
        const iconKey = `${taskDisplayData.bundle}:${taskDisplayData.icon}`;
        if (taskItemRuntime.iconKey === iconKey) {
            return;
        }
        taskItemRuntime.iconKey = iconKey;
        const iconLoadVersion = ++taskItemRuntime.iconLoadVersion;
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `icon/${taskDisplayData.icon}/spriteFrame`,
            SpriteFrame,
            taskDisplayData.bundle,
        );
        if (!isValid(taskItemRuntime.taskNode, true)) {
            return;
        }
        if (iconLoadVersion !== taskItemRuntime.iconLoadVersion) {
            return;
        }
        taskItemRuntime.iconSprite.spriteFrame = iconSpriteFrame;
    }

    /** 点击复用任务项时领取当前绑定任务奖励 */
    private onTaskItemTouchEnd(event: EventTouch) {
        const confirmNode = event.currentTarget as Node;
        const taskItemRuntime = this._taskConfirmRuntimeMap.get(confirmNode);
        if (taskItemRuntime === undefined) {
            throw new Error(`[TaskWindow] 未找到任务领取按钮复用数据: node=${confirmNode.name}`);
        }
        app.taskSystem.claimTaskReward(taskItemRuntime.taskId);
        app.audioMgr.playClickClip();
    }

    /** 更新虚拟列表内容高度 */
    private updateTaskContentHeight() {
        const contentTransform = this._taskContentNode.getComponent(UITransform);
        const viewHeight = this._taskScrollView.view.getComponent(UITransform).height;
        const taskContentHeight = this._taskListPaddingTop + this._taskDisplayDataList.length * this._taskItemStepHeight;
        contentTransform.setContentSize(contentTransform.width, Math.max(viewHeight, taskContentHeight));
    }
}
