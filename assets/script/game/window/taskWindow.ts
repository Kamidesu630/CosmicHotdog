import { _decorator, instantiate, isValid, Label, Layout, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TaskDisplayData } from '../globalSystem/taskSystem';

const { ccclass } = _decorator;

@ccclass('taskWindow')
export class TaskWindow extends BaseWindow {
    /**任务内容容器*/
    private _taskContentNode: Node = null;

    /**任务项模板节点*/
    private _taskTemplateNode: Node = null;

    /**任务项节点列表*/
    private _taskItemNodeList: Node[] = [];

    /**任务列表布局组件*/
    private _taskLayout: Layout = null;

    /**任务列表刷新序号*/
    private _taskRefreshVersion: number = 0;

    constructor(){
        super();
        this.views['close'] = null;
        this.views['taskList'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.cacheTaskNode();
        this.addListener();
        this.refreshTaskList();
    }
    
    public addListener(){
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickHome);
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.onTaskProgressUpdated, this);
    }

    /**点击关闭窗口*/
    private onClickHome() {
        this.closeSelf();
    }

    /**缓存任务滚动节点*/
    private cacheTaskNode() {
        this._taskContentNode = this.views['taskList'].getChildByName('view').getChildByName('content');
        this._taskTemplateNode = this._taskContentNode.getChildByName('task');
        this._taskLayout = this._taskContentNode.getComponent(Layout);
    }

    /**任务进度变化后刷新显示*/
    private onTaskProgressUpdated() {
        this.refreshTaskList();
    }

    /**刷新任务列表*/
    private async refreshTaskList() {
        /**本次任务列表刷新序号*/
        const refreshVersion = ++this._taskRefreshVersion;
        /** 任务显示列表 */
        const taskDisplayDataList = app.taskSystem.getTaskDisplayDataList();
        /** 本次刷新任务项快照，避免异步加载图标期间被后续刷新改写 */
        const taskItemNodeList = this.ensureTaskItemCount(taskDisplayDataList.length);
        for (let i = 0; i < taskDisplayDataList.length; i++) {
            await this.refreshTaskItem(taskItemNodeList[i], taskDisplayDataList[i], refreshVersion);
            if (!this.isTaskRefreshValid(refreshVersion)) {
                return;
            }
        }
        this.updateTaskContentHeight();
    }

    /**确保任务项节点数量足够*/
    private ensureTaskItemCount(needCount: number) {
        /** 当前已存在的任务节点数量 */
        const oldNodeCount = this._taskContentNode.children.length;
        for (let i = oldNodeCount; i < needCount; i++) {
            /** 新任务节点 */
            const newTaskNode = instantiate(this._taskTemplateNode);
            this._taskContentNode.addChild(newTaskNode);
        }

        this._taskItemNodeList.length = 0;
        for (let i = 0; i < needCount; i++) {
            this._taskItemNodeList.push(this._taskContentNode.children[i]);
        }

        for (let i = 0; i < this._taskContentNode.children.length; i++) {
            /** 当前任务节点 */
            const taskNode = this._taskContentNode.children[i];
            taskNode.active = i < needCount;
        }

        this._taskLayout.updateLayout();
        return this._taskItemNodeList.slice();
    }

    /**刷新单个任务项*/
    private async refreshTaskItem(taskNode: Node, taskDisplayData: TaskDisplayData, refreshVersion: number) {
        /** 标题文本组件 */
        const titleNode = taskNode.getChildByName('title');
        /** 标题文本组件 */
        const titleLabel = titleNode.getComponent(Label);
        /** 进度条精灵组件 */
        const progressSprite = taskNode.getChildByName('bar').getComponent(Sprite);
        /** 任务进度文本组件 */
        const progressLabel = taskNode.getChildByName('progress').getChildByName('txt').getComponent(Label);
        /** 奖励文本组件 */
        const rewardLabel = taskNode.getChildByName('reward').getComponent(Label);
        /** 已完成标记 */
        const getNode = taskNode.getChildByName('icon').getChildByName('get');
        /** 按钮容器节点 */
        const buttonNode = taskNode.getChildByName('btn');
        /** 领取按钮节点 */
        const confirmNode = buttonNode.getChildByName('confirm');
        /** 已领取按钮节点 */
        const disableNode = buttonNode.getChildByName('disable');
        /** 图标精灵组件 */
        const iconSprite = taskNode.getChildByName('icon').getChildByName('icon').getComponent(Sprite);
        /** 任务进度比例 */
        let progressRate = 1;
        if (!taskDisplayData.isFinished) {
            progressRate = taskDisplayData.progressValue / taskDisplayData.targetValue;
        }
        if (taskDisplayData.isSingleRun && !taskDisplayData.isClaimable && !taskDisplayData.isFinished) {
            progressRate = 0;
        }

        titleNode.active = true;
        titleLabel.string = taskDisplayData.desc;
        progressSprite.fillRange = Math.max(0, Math.min(1, progressRate));
        progressLabel.string = `${taskDisplayData.progressValue}/${taskDisplayData.targetValue}`;
        rewardLabel.string = taskDisplayData.rewardText;
        getNode.active = taskDisplayData.isFinished;
        confirmNode.active = taskDisplayData.isClaimable && !taskDisplayData.isFinished;
        disableNode.active = taskDisplayData.isFinished;
        confirmNode.targetOff(this);
        if (taskDisplayData.isClaimable) {
            this.bindClickEvent(confirmNode, () => {
                app.taskSystem.claimTaskReward(taskDisplayData.taskId);
            });
        }

        /** 图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `icon/${taskDisplayData.icon}/spriteFrame`,
            SpriteFrame,
            taskDisplayData.bundle,
        );
        if (!this.isTaskRefreshValid(refreshVersion) || !isValid(taskNode, true)) {
            return;
        }
        iconSprite.spriteFrame = iconSpriteFrame;
    }

    /**检查异步任务刷新是否仍可写入界面*/
    private isTaskRefreshValid(refreshVersion: number) {
        return this._taskRefreshVersion === refreshVersion && isValid(this.node, true);
    }

    /**更新滚动内容高度*/
    private updateTaskContentHeight() {
        /** 内容区域变换组件 */
        const contentTransform = this._taskContentNode.getComponent(UITransform);
        /** 模板变换组件 */
        const templateTransform = this._taskTemplateNode.getComponent(UITransform);
        /** 布局纵向间距 */
        const spacingY = this._taskLayout.spacingY;
        /** 单条任务高度 */
        const itemHeight = templateTransform.contentSize.height + spacingY;
        /** 任务总高度 */
        const totalHeight = Math.max(templateTransform.contentSize.height, this._taskItemNodeList.length * itemHeight);
        contentTransform.setContentSize(contentTransform.contentSize.width, totalHeight);
        this._taskLayout.updateLayout();
    }
}
