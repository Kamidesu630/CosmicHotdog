import { _decorator, Animation, BlockInputEvents, EventTouch, isValid, Node, RichText, UITransform, Vec3, Widget } from 'cc';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';

/** 启动界面教程组件注册 */
const { ccclass } = _decorator;

/** 单个功能解锁引导 */
export interface HomeTutorialStep {
    /** 独立持久化的教程展示位 */
    flag: 1 | 2 | 4;
    /** 功能入口节点 */
    target: Node;
    /** 当前教程提示内容 */
    text: string;
    /** 点击当前高亮入口时打开对应功能界面 */
    open: () => Promise<BaseWindow>;
}

/** 启动界面教程初始化参数 */
interface HomeTutorialData {
    /** 已解锁且未展示的有序教程列表 */
    steps: HomeTutorialStep[];
    /** 由窗口管理器维护可见状态的主界面立绘容器 */
    homeMain: Node;
}

@ccclass('HomeNoviceTutorial')
export class HomeNoviceTutorial extends BaseWindow {
    /** 本次进入主界面待展示的教程 */
    private _steps: HomeTutorialStep[];
    /** 当前教程索引 */
    private _stepIndex = 0;
    /** 当前教程是否已经展示满三秒 */
    private _canClose = false;
    /** 本次触摸是否从允许关闭后开始，避免长按跨过计时或连续步骤 */
    private _touchCanClose = false;
    /** 触摸坐标缓存，避免每次点击额外分配向量 */
    private readonly _touchPosition = new Vec3();
    /** 功能界面打开后，等待主界面恢复可见再继续下一项 */
    private _waitingForFeature = false;
    /** 主界面可见状态的事件来源 */
    private _homeMain: Node;

    constructor() {
        super();
        this.views['mask'] = null;
        this.views['blackBig'] = null;
        this.views['tips'] = null;
        this.views['arrow'] = null;
    }

    public initUI(data: HomeTutorialData) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data: HomeTutorialData) {
        this._steps = data.steps;
        this._homeMain = data.homeMain;
        this._homeMain.on(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.onHomeVisibleChanged, this);
        this.node.on(Node.EventType.NODE_DESTROYED, this.onNodeDestroying, this);
        this.node.getComponent(Widget).updateAlignment();
        this.views['blackBig'].active = false;
        this.views['mask'].getComponent(UITransform).setContentSize(170, 170);
        this.views['tips'].getChildByName('txt').getComponent(RichText).handleTouchEvent = false;
        // 全屏接收触摸，高亮按钮由教程主动调用入口，避免同次点击穿透或重复打开。
        this.node.addComponent(BlockInputEvents);
        this.node.on(Node.EventType.TOUCH_START, this.onTouchStart, this);
        this.node.on(Node.EventType.TOUCH_END, this.onTouchEnd, this);
        this.showCurrentStep();
    }

    /** 复用同一预制体，关闭当前引导后直接切换下一项 */
    private showCurrentStep() {
        /** 当前功能引导 */
        const step = this._steps[this._stepIndex];
        this._canClose = false;
        this._touchCanClose = false;
        this.views['mask'].setWorldPosition(step.target.worldPosition);
        this.views['arrow'].setWorldPosition(step.target.worldPosition);
        this.views['arrow'].getComponent(Animation).play();
        this.views['tips'].getChildByName('txt').getComponent(RichText).string = `<b><color=#000000>${step.text}</color></b>`;
        this.views['tips'].getComponent(Animation).play();
        this.scheduleOnce(this.allowClose, 3);
    }

    /** 按需调度，展示期间不运行逐帧更新 */
    private allowClose() {
        this._canClose = true;
    }

    private onTouchStart() {
        this._touchCanClose = this._canClose;
    }

    /** 高亮入口立即完成并跳转，空白处仍需展示满三秒才能关闭 */
    private onTouchEnd(event: EventTouch) {
        if (this._waitingForFeature) return;
        /** 本次触摸是否满足空白关闭的展示时长 */
        const canCloseBlank = this._touchCanClose && this._canClose;
        this._touchCanClose = false;
        /** 当前触摸的界面坐标 */
        const location = event.getUILocation();
        /** 提示面板及其子节点的展示范围 */
        const tipsTransform = this.views['tips'].getComponent(UITransform);
        /** 当前高亮范围 */
        const maskTransform = this.views['mask'].getComponent(UITransform);
        this._touchPosition.set(location.x, location.y, 0);
        maskTransform.convertToNodeSpaceAR(this._touchPosition, this._touchPosition);
        // 遮罩子节点包含全屏黑底，不能用包含子节点的包围盒判断高亮按钮范围。
        /** 本次点击是否命中当前功能入口的高亮区域 */
        const openFeature = Math.abs(this._touchPosition.x) <= 85 && Math.abs(this._touchPosition.y) <= 85;
        if (!openFeature && (!canCloseBlank || tipsTransform.getBoundingBoxToWorld().contains(location))) return;
        /** 当前即将完成的教程，推进索引后仍用于打开对应功能 */
        const step = this._steps[this._stepIndex];
        // 仅用户主动点击入口或有效关闭时记录，切换到下一项后退出不会漏掉后续引导。
        app.userModel.markHomeTutorialShown(step.flag);
        this.unschedule(this.allowClose);
        this._canClose = false;
        this._stepIndex++;
        if (openFeature) this.openFeatureWindow(step);
        else this.showNextStep();
    }

    /** 打开功能界面期间暂停后续引导，失败时明确报错并继续未完成项 */
    private async openFeatureWindow(step: HomeTutorialStep) {
        this._waitingForFeature = true;
        try {
            /** 本次点击打开的功能窗口，取消请求时返回空 */
            const window = await step.open();
            if (!isValid(this.node, true)) return;
            if (window === null) {
                this._waitingForFeature = false;
                this.showNextStep();
            } else this.node.active = false;
        } catch (error) {
            console.error('[HomeNoviceTutorial] 引导功能界面打开失败', error);
            if (isValid(this.node, true)) {
                this._waitingForFeature = false;
                this.showNextStep();
            }
        }
    }

    /** 包括角色与装备横向切页，全部功能界面关闭后再继续教程 */
    private onHomeVisibleChanged() {
        if (this._waitingForFeature && this._homeMain.activeInHierarchy) {
            this._waitingForFeature = false;
            this.showNextStep();
        }
    }

    private showNextStep() {
        if (this._stepIndex < this._steps.length) {
            this.node.active = true;
            this.showCurrentStep();
        }
        else {
            this.node.active = false;
            this.node.destroy();
        }
    }

    /** 教程销毁时移除外部节点监听 */
    private onNodeDestroying() {
        this._homeMain.off(Node.EventType.ACTIVE_IN_HIERARCHY_CHANGED, this.onHomeVisibleChanged, this);
    }
}
