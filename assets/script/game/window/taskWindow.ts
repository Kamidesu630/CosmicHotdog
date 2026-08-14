import { _decorator, EventTouch, isValid, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TaskDisplayData } from '../globalSystem/taskSystem';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';

const { ccclass } = _decorator;

/** 任务项复用节点运行时数据 */
interface TaskItemRuntime {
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
    /** 当前绑定的任务编号 */
    taskId: number;
    /** 图标资源唯一键 */
    iconKey: string;
    /** 图标异步加载序号 */
    iconLoadVersion: number;
}

@ccclass('taskWindow')
export class TaskWindow extends CommonPopupWindow {
    /** 任务显示数据列表 */
    private _taskDisplayDataList: TaskDisplayData[] = [];

    /** 任务项节点运行时数据映射 */
    private _taskItemRuntimeMap: Map<Node, TaskItemRuntime> = new Map();

    /** 领取按钮节点运行时数据映射 */
    private _taskConfirmRuntimeMap: Map<Node, TaskItemRuntime> = new Map();

    /** 任务虚拟列表控制器 */
    private _taskVirtualList: VerticalVirtualList<TaskDisplayData> = null;

    /** 可视区域外预加载任务项数量 */
    private _taskItemBufferCount: number = 2;

    public constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['taskList'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.initializeTaskVirtualList();
        this.addListener();
        this.refreshTaskList();
    }

    public addListener() {
        this.addSpawnWindowBg('任务');
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.onTaskProgressUpdated, this);
    }

    /**加载背景*/
    private async addSpawnWindowBg(title: string) {
        await this.spawnWindowBg(title, 'prefab/windowBg');
    }

    /** 初始化任务虚拟列表 */
    private initializeTaskVirtualList() {
        const taskListNode = this.views['taskList'];
        const scrollView = taskListNode.getComponent(ScrollView);
        const contentNode = taskListNode.getChildByName('view').getChildByName('content');
        const templateNode = contentNode.getChildByName('task');
        const taskLayout = contentNode.getComponent(Layout);
        const templateTransform = templateNode.getComponent(UITransform);
        const itemStepHeight = templateTransform.height + taskLayout.spacingY;
        taskLayout.enabled = false;
        this._taskVirtualList = this.createVerticalVirtualList<TaskDisplayData>({
            scrollView: scrollView,
            contentNode: contentNode,
            templateNode: templateNode,
            itemStepHeight: itemStepHeight,
            paddingTop: taskLayout.paddingTop,
            itemLocalX: templateNode.position.x,
            bufferCount: this._taskItemBufferCount,
            initItemNode: this.initializeTaskItemNode.bind(this),
            renderItem: this.renderTaskItem.bind(this),
        });
    }

    /** 任务进度变化后刷新显示 */
    private onTaskProgressUpdated() {
        this.refreshTaskList();
    }

    /** 刷新任务数据 */
    private refreshTaskList() {
        this._taskDisplayDataList = app.taskSystem.getTaskDisplayDataList();
        this._taskVirtualList.setDataList(this._taskDisplayDataList);
    }

    /** 缓存任务项节点与组件，并绑定一次领取事件 */
    private initializeTaskItemNode(taskNode: Node) {
        const titleNode = taskNode.getChildByName('title');
        const buttonNode = taskNode.getChildByName('btn');
        const taskItemRuntime: TaskItemRuntime = {
            titleNode: titleNode,
            titleLabel: titleNode.getComponent(Label),
            progressSprite: taskNode.getChildByName('bar').getComponent(Sprite),
            progressLabel: taskNode.getChildByName('progress').getChildByName('txt').getComponent(Label),
            rewardLabel: taskNode.getChildByName('reward').getComponent(Label),
            getNode: taskNode.getChildByName('icon').getChildByName('get'),
            confirmNode: buttonNode.getChildByName('confirm'),
            disableNode: buttonNode.getChildByName('disable'),
            iconSprite: taskNode.getChildByName('icon').getChildByName('icon').getComponent(Sprite),
            taskId: 0,
            iconKey: '',
            iconLoadVersion: 0,
        };
        this._taskItemRuntimeMap.set(taskNode, taskItemRuntime);
        this._taskConfirmRuntimeMap.set(taskItemRuntime.confirmNode, taskItemRuntime);
        taskItemRuntime.confirmNode.on(Node.EventType.TOUCH_END, this.onTaskItemTouchEnd, this);
    }

    /** 将任务数据渲染到复用节点 */
    private renderTaskItem(taskNode: Node, taskDisplayData: TaskDisplayData, dataIndex: number) {
        const taskItemRuntime = this._taskItemRuntimeMap.get(taskNode);
        if (taskItemRuntime === undefined) {
            throw new Error(`[TaskWindow] 未找到任务项运行时数据: index=${dataIndex}`);
        }
        taskItemRuntime.taskId = taskDisplayData.taskId;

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
        this.refreshTaskItemIcon(taskNode, taskItemRuntime, taskDisplayData);
    }

    /** 异步刷新任务图标，仅在图标发生变化时加载 */
    private async refreshTaskItemIcon(
        taskNode: Node,
        taskItemRuntime: TaskItemRuntime,
        taskDisplayData: TaskDisplayData,
    ) {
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
        if (!isValid(taskNode, true)) {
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
            throw new Error(`[TaskWindow] 未找到任务领取按钮运行时数据: node=${confirmNode.name}`);
        }
        app.taskSystem.claimTaskReward(taskItemRuntime.taskId);
        app.audioMgr.playClickClip();
    }
}
