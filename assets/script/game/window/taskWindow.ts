import { _decorator, Animation, Canvas, Color, director, EventTouch, input, Input, instantiate, isValid, Label, Layout, Node, ScrollView, Sprite, SpriteFrame, Touch, tween, Tween, UITransform } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TaskDisplayData } from '../globalSystem/taskSystem';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';
import { TaskCycleType, TaskType } from '../../cfg/taskRuntimeData';
import { ItemIcon } from '../common/itemIcon';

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
    /** 领取按钮文本 */
    confirmLabel: Label;
    /** 已领取按钮节点 */
    disableNode: Node;
    /** 已领取按钮文本 */
    disableLabel: Label;
    /** 图标精灵 */
    iconSprite: Sprite;
    /** 当前绑定的任务编号 */
    taskId: number;
    /** 图标资源唯一键 */
    iconKey: string;
    /** 图标异步加载序号 */
    iconLoadVersion: number;
}

/** 单档活跃奖励的固定节点缓存 */
interface ActivityPointRuntime {
    /** 外层奖励按钮节点 */
    node: Node;
    /** 门槛文本 */
    label: Label;
    /** 可领取光效 */
    light: Node;
    /** 已领取标记 */
    check: Node;
    /** 光效动画 */
    animation: Animation;
    /** 奖励说明 */
    desc: Node;
    /** 说明标题 */
    title: Label;
    /** 说明中的物品图标池 */
    items: ItemIcon[];
    /** 上次是否可领取 */
    claimable: boolean;
}

@ccclass('taskWindow')
export class TaskWindow extends CommonPopupWindow {
    /** 任务显示数据列表 */
    private _taskDisplayDataList: TaskDisplayData[] = [];

    /** 任务项节点运行时数据映射 */
    private _taskItemRuntimeMap: Map<Node, TaskItemRuntime> = new Map();

    /** 已领取完成的任务图标颜色 */
    private readonly _finishedIconColor = new Color(75, 75, 75, 255);

    /** 每日和每周共用的虚拟列表 */
    private _dailyVirtualList: VerticalVirtualList<TaskDisplayData>;
    /** 成就虚拟列表 */
    private _achievementVirtualList: VerticalVirtualList<TaskDisplayData>;
    /** 成就面板，与按钮同名，按根节点作用域获取 */
    private _achievementPanel: Node;
    /** 当前选中页签 */
    private _taskType: TaskType = 'daily';
    /** 页签普通态、选中态图片与奖励红点缓存 */
    private _tabs: { type: TaskType; normal: Node; pressed: Node; red: Node }[] = [];
    /** 五档活跃奖励节点 */
    private _activityPoints: ActivityPointRuntime[] = [];
    /** 活跃进度条 */
    private _activityBar: Sprite;
    /** 活跃值增长动画时长，单位秒 */
    private _activityBarAnimationDuration = 0.25;
    /** 当前动画的目标进度，负值表示首次展示或刚切换页签 */
    private _activityBarTarget = -1;
    /** 当前展开的奖励说明 */
    private _shownPoint: ActivityPointRuntime = null;
    /** 本次手势刚关闭的说明，避免抬起时立即重开 */
    private _dismissedPoint: ActivityPointRuntime = null;
    /** 关闭说明的触摸手势 */
    private _dismissedTouch: Touch = null;
    /** 监听触摸捕获的画布节点，窗口销毁时统一清理 */
    private _touchRoots: Node[] = [];

    /** 可视区域外预加载任务项数量 */
    private _taskItemBufferCount: number = 2;

    public constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['btnLayout'] = null;
        this.views['dailyAndWeekly'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    /** 缓存固定结构、绑定事件并默认展示每日任务 */
    private addListener() {
        this.spawnWindowBg('任务', 'prefab/windowTaskBg').catch(error => {
            console.error('[TaskWindow] 任务背景加载失败', error);
        });
        this._achievementPanel = this.node.getChildByName('achievement');
        this._dailyVirtualList = this.initializeTaskVirtualList(this.views['dailyAndWeekly'].getChildByName('taskList'));
        this._achievementVirtualList = this.initializeTaskVirtualList(this._achievementPanel.getChildByName('taskList'));
        for (const type of ['daily', 'weekly', 'achievement'] as TaskType[]) {
            /** 当前页签固定按钮 */
            const button = this.views['btnLayout'].getChildByName(type).getChildByName('btn');
            /** 按钮下的状态图片容器 */
            const image = button.getChildByName('img');
            this._tabs.push({ type, normal: image.getChildByName('img_nor'), pressed: image.getChildByName('img_pressed'), red: button.getChildByName('red') });
            this.bindClickEvent(button, () => this.selectTab(type), true);
        }
        this.initializeActivityPoints();
        app.notification.on(AppEventType.UPDATE_TASK_PROGRESS_EVENT, this.onTaskProgressUpdated, this);
        for (const canvas of director.getScene().getComponentsInChildren(Canvas)) {
            this._touchRoots.push(canvas.node);
            canvas.node.on(Node.EventType.TOUCH_START, this.onCanvasTouchStart, this, true);
        }
        input.on(Input.EventType.MOUSE_WHEEL, this.hideActivityDesc, this);
        input.on(Input.EventType.KEY_DOWN, this.hideActivityDesc, this);
        this.selectTab('daily');
    }

    /** 初始化任务虚拟列表 */
    private initializeTaskVirtualList(taskListNode: Node) {
        const scrollView = taskListNode.getComponent(ScrollView);
        const contentNode = taskListNode.getChildByName('view').getChildByName('content');
        const templateNode = contentNode.getChildByName('task');
        const taskLayout = contentNode.getComponent(Layout);
        const templateTransform = templateNode.getComponent(UITransform);
        const itemStepHeight = templateTransform.height + taskLayout.spacingY;
        taskLayout.enabled = false;
        return this.createVerticalVirtualList<TaskDisplayData>({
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
        this.hideActivityDesc();
        for (const tab of this._tabs) {
            tab.red.active = app.taskSystem.hasClaimableTaskReward(tab.type);
        }
        this._taskDisplayDataList = app.taskSystem.getTaskDisplayDataList(this._taskType);
        if (this._taskType === 'achievement') {
            this._achievementVirtualList.setDataList(this._taskDisplayDataList);
        } else {
            this._dailyVirtualList.setDataList(this._taskDisplayDataList);
            this.refreshActivity();
        }
    }

    /** 切换互斥页签并刷新共用面板标题 */
    private selectTab(type: TaskType) {
        this.hideActivityDesc();
        if (this._taskType !== type) {
            Tween.stopAllByTarget(this._activityBar);
            this._activityBarTarget = -1;
        }
        this._taskType = type;
        for (const tab of this._tabs) {
            tab.normal.active = tab.type !== type;
            tab.pressed.active = tab.type === type;
        }
        this.views['dailyAndWeekly'].active = type !== 'achievement';
        this._achievementPanel.active = type === 'achievement';
        if (type !== 'achievement') {
            /** 每日与每周共用的标题容器 */
            const title = this.views['dailyAndWeekly'].getChildByName('title');
            title.getChildByName('txt').getComponent(Label).string = type === 'daily' ? '每日任务' : '每周任务';
            title.getChildByName('txt_1').getComponent(Label).string = type === 'daily' ? '每日 0:00 刷新' : '每周一 0:00 刷新';
            this.views['dailyAndWeekly'].getChildByName('taskList').getComponent(ScrollView).scrollToTop(0);
        } else {
            this._achievementPanel.getChildByName('taskList').getComponent(ScrollView).scrollToTop(0);
        }
        this.refreshTaskList();
    }

    /** 缓存五档奖励，图标仅在配置需要时克隆 */
    private initializeActivityPoints() {
        /** 活跃度进度容器 */
        const progress = this.views['dailyAndWeekly'].getChildByName('activity').getChildByName('progress');
        this._activityBar = progress.getChildByName('bar').getComponent(Sprite);
        for (let index = 1; index <= 5; index++) {
            /** 当前档位外层按钮 */
            const button = progress.getChildByName('layout').getChildByName(`point_${index}`);
            /** 当前档位内部展示及动画节点 */
            const node = button.getChildByName('point');
            /** 当前档位说明 */
            const desc = node.getChildByName('desc');
            /** 当前档位固定缓存 */
            const point: ActivityPointRuntime = {
                node: button, desc, label: node.getChildByName('txt').getComponent(Label),
                light: node.getChildByName('light'), check: node.getChildByName('check'),
                animation: node.getComponent(Animation), title: desc.getChildByName('title').getComponent(Label),
                items: [desc.getChildByName('layout').children[0].getComponent(ItemIcon)],
                claimable: false,
            };
            desc.active = false;
            this._activityPoints.push(point);
            button.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
                this.onClickActivity(point, index, event);
                app.audioMgr.playClickClip();
            }, this);
        }
    }

    /** 根据当前周期刷新门槛、光效、勾选及奖励预览 */
    private refreshActivity() {
        /** 当前周期活跃值与五档配置 */
        const data = app.taskSystem.getTaskActivityData(this._taskType as TaskCycleType);
        /** 限制在满格以内的实际目标进度 */
        const targetRate = Math.min(1, data.cycle.point / data.rewards[4].requiredPoint);
        if (targetRate !== this._activityBarTarget) {
            Tween.stopAllByTarget(this._activityBar);
            if (this._activityBarTarget < 0 || targetRate < this._activityBarTarget) {
                this._activityBar.fillRange = targetRate;
            } else {
                // 连续领取时从当前显示进度继续增长，同目标刷新不重复启动动画。
                tween(this._activityBar)
                    .to(this._activityBarAnimationDuration, { fillRange: targetRate }, { easing: 'quadOut' })
                    .start();
            }
            this._activityBarTarget = targetRate;
        }
        for (let index = 0; index < this._activityPoints.length; index++) {
            /** 当前档位缓存 */
            const point = this._activityPoints[index];
            /** 当前档位配置 */
            const row = data.rewards[index];
            /** 当前档位是否已领取 */
            const claimed = data.cycle.claimedTierList.includes(row.tier);
            /** 当前档位是否可领取 */
            const claimable = data.cycle.point >= row.requiredPoint && !claimed;
            point.label.string = `${row.requiredPoint}`;
            if (claimable) {
                point.light.active = true;
                point.check.active = false;
                if (!point.claimable || !point.animation.getState(point.animation.defaultClip.name).isPlaying) point.animation.play();
            } else {
                point.animation.stop();
                point.light.active = false;
                point.check.active = claimed;
            }
            point.claimable = claimable;
            point.title.string = `${row.requiredPoint}活跃奖励`;
            // 图标按奖励条目数复用，物品堆叠数量显示在对应图标上。
            while (point.items.length < row.rewardIds.length) {
                /** 由标准图标模板克隆的奖励项 */
                const item = instantiate(point.items[0].node);
                point.items[0].node.parent.addChild(item);
                point.items.push(item.getComponent(ItemIcon));
            }
            for (let itemIndex = 0; itemIndex < point.items.length; itemIndex++) {
                point.items[itemIndex].node.active = itemIndex < row.rewardIds.length;
                if (itemIndex < row.rewardIds.length) {
                    point.items[itemIndex].initUI({ itemId: row.rewardIds[itemIndex], count: row.rewardCounts[itemIndex], descriptionEnabled: false });
                }
            }
        }
    }

    /** 达标时领取奖励，其余状态显示对应奖励说明 */
    private onClickActivity(point: ActivityPointRuntime, tier: number, event: EventTouch) {
        if (this._taskType === 'achievement') return;
        if (this._dismissedPoint === point && this._dismissedTouch === event.touch) return;
        this.hideActivityDesc();
        /** 当前点击档位是否已达标且尚未领取。 */
        const data = app.taskSystem.getTaskActivityData(this._taskType);
        if (data.cycle.point >= data.rewards[tier - 1].requiredPoint && !data.cycle.claimedTierList.includes(tier)) {
            /** 本次所有达标档位实际发放并合并后的物品。 */
            const items = app.taskSystem.claimAllTaskActivityRewards(this._taskType);
            app.uiMgr.showWindow(AppEventType.GAME_GET_ITEM_WINDOW, {
                items,
            }).catch(error => {
                console.error(`[TaskWindow] 活跃奖励弹窗打开失败: tier=${tier}`, error);
            });
        } else {
            point.desc.active = true;
            point.desc.getChildByName('layout').getComponent(Layout).updateLayout();
            this._shownPoint = point;
        }
    }

    /** 在画布捕获阶段收起说明，空白处及阻止冒泡的控件都可触发 */
    private onCanvasTouchStart(event: EventTouch) {
        this._dismissedPoint = this._shownPoint;
        this._dismissedTouch = event.touch;
        this.hideActivityDesc();
    }

    /** 隐藏当前奖励说明 */
    private hideActivityDesc() {
        if (this._shownPoint !== null) {
            this._shownPoint.desc.active = false;
            this._shownPoint = null;
        }
    }

    /** 窗口销毁时清理全局输入监听 */
    protected onDestroy() {
        Tween.stopAllByTarget(this._activityBar);
        for (const root of this._touchRoots) {
            root.off(Node.EventType.TOUCH_START, this.onCanvasTouchStart, this, true);
        }
        this._touchRoots.length = 0;
        input.off(Input.EventType.MOUSE_WHEEL, this.hideActivityDesc, this);
        input.off(Input.EventType.KEY_DOWN, this.hideActivityDesc, this);
        super.onDestroy();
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
            confirmLabel: buttonNode.getChildByName('confirm').getChildByName('img').getChildByName('txt').getComponent(Label),
            disableNode: buttonNode.getChildByName('disable'),
            disableLabel: buttonNode.getChildByName('disable').getChildByName('txt').getComponent(Label),
            iconSprite: taskNode.getChildByName('icon').getChildByName('icon').getComponent(Sprite),
            taskId: 0,
            iconKey: '',
            iconLoadVersion: 0,
        };
        this._taskItemRuntimeMap.set(taskNode, taskItemRuntime);
        this.bindClickEvent(taskItemRuntime.confirmNode, () => {
            this.onClickTaskItem();
        }, true);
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
        taskItemRuntime.iconSprite.color = taskDisplayData.isFinished ? this._finishedIconColor : Color.WHITE;
        taskItemRuntime.confirmNode.active = taskDisplayData.isClaimable && !taskDisplayData.isFinished;
        taskItemRuntime.disableNode.active = !taskDisplayData.isClaimable || taskDisplayData.isFinished;
        taskItemRuntime.confirmLabel.string = taskDisplayData.isFinished ? '已领取' : '领取';
        taskItemRuntime.disableLabel.string = taskDisplayData.isFinished ? '已领取' : '领取';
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

    /** 批量领取当前页所有已达标且已解锁的任务或成就。 */
    private onClickTaskItem() {
        app.taskSystem.claimAllTaskRewards(this._taskType);
    }
}
