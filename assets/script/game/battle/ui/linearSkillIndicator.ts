import { _decorator, Animation, instantiate, Layout, Node, UITransform, Vec3, Widget } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 线性技能指示器 */
@ccclass('LinearSkillIndicator')
export class LinearSkillIndicator extends BaseWindow {
    /** 可视逻辑根节点 */
    private _viewNode: Node = null;

    /** 背景节点 */
    private _bgNode: Node = null;

    /** 顶部箭头节点 */
    private _topArrowNode: Node = null;

    /** 箭头布局节点 */
    private _layoutNode: Node = null;

    /** 箭头模板节点 */
    private _arrowTemplateNode: Node = null;

    /** 读条遮罩节点 */
    private _maskNode: Node = null;

    /** 读条填充节点 */
    private _barNode: Node = null;

    /** 可视逻辑根尺寸组件 */
    private _viewTransform: UITransform = null;

    /** 背景尺寸组件 */
    private _bgTransform: UITransform = null;

    /** 箭头布局尺寸组件 */
    private _layoutTransform: UITransform = null;

    /** 遮罩尺寸组件 */
    private _maskTransform: UITransform = null;

    /** 读条填充尺寸组件 */
    private _barTransform: UITransform = null;

    /** 箭头布局组件 */
    private _layoutComponent: Layout = null;

    /** 箭头布局部件 */
    private _layoutWidget: Widget = null;

    /** 背景部件 */
    private _bgWidget: Widget = null;

    /** 动画组件缓存 */
    private _animation: Animation = null;

    /** 当前方向缓存 */
    private _direction: Vec3 = new Vec3(1, 0, 0);

    /** 当前长度 */
    private _length: number = 0;

    /** 当前宽度 */
    private _width: number = 0;

    /** 当前进度 */
    private _progress: number = 0;

    /** 箭头模板高度 */
    private _arrowTemplateHeight: number = 0;

    /** 箭头布局顶部保留像素 */
    private _layoutTopInset: number = 0;

    /** 背景顶部外扩像素 */
    private _bgTopInset: number = 0;

    /** 背景底部外扩像素 */
    private _bgBottomInset: number = 0;

    /** 背景左侧外扩像素 */
    private _bgLeftInset: number = 0;

    /** 背景右侧外扩像素 */
    private _bgRightInset: number = 0;

    /** 当前箭头节点列表 */
    private _arrowNodeList: Node[] = [];

    public initUI(data?: unknown) {
        super.initUI(data);
        this.resolveNodes();
    }

    protected onLoad() {
        this.resolveNodes();
    }

    /** 设定指示器尺寸 */
    public setSize(length: number, width: number) {
        if (length <= 0) {
            throw new Error(`[LinearSkillIndicator] 指示器长度必须大于0: length=${length}`);
        }
        if (width <= 0) {
            throw new Error(`[LinearSkillIndicator] 指示器宽度必须大于0: width=${width}`);
        }
        this.resolveNodes();
        this._length = length;
        this._width = width;
        this._viewTransform.setContentSize(width, length);
        this.refreshLayoutArea();
        this.refreshMaskArea();
        this.refreshArrowCount();
        this.refreshProgress();
    }

    /** 设定指示器方向 */
    public setDirection(direction: Vec3) {
        this._direction.set(direction);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error('[LinearSkillIndicator] 指示器方向不能为空');
        }
        this._direction.normalize();
        this.node.angle = Math.atan2(this._direction.y, this._direction.x) * 180 / Math.PI - 90;
    }

    /** 设定指示器世界坐标 */
    public setAnchorWorldPosition(anchorWorldPosition: Vec3) {
        this.node.setWorldPosition(anchorWorldPosition);
    }

    /** 设定读条进度 */
    public setProgress(progress: number) {
        if (!Number.isFinite(progress)) {
            throw new Error(`[LinearSkillIndicator] 读条进度非法: progress=${progress}`);
        }
        if (progress < 0) {
            this._progress = 0;
        } else if (progress > 1) {
            this._progress = 1;
        } else {
            this._progress = progress;
        }
        this.refreshProgress();
    }

    /** 同步刷新指示器 */
    public refreshIndicator(anchorWorldPosition: Vec3, direction: Vec3, progress?: number) {
        this.setDirection(direction);
        this.setAnchorWorldPosition(anchorWorldPosition);
        if (progress !== undefined) {
            this.setProgress(progress);
        }
        this._animation.play();
    }

    /** 刷新箭头布局区域 */
    private refreshLayoutArea() {
        const bgWidth = this.getBgWidth();
        const bgHeight = this.getBgHeight();
        const layoutHeight = Math.max(0, bgHeight - this._layoutTopInset);
        this._layoutTransform.setContentSize(bgWidth, layoutHeight);
    }

    /** 刷新遮罩区域 */
    private refreshMaskArea() {
        this._maskTransform.setContentSize(this._width, this._length);
        this._barTransform.setContentSize(this._width, this._length);
    }

    /** 刷新箭头数量 */
    private refreshArrowCount() {
        const arrowCount = this.getArrowCountByVisibleLength();
        this.ensureArrowCount(arrowCount);
        this._layoutComponent.updateLayout();
    }

    /** 刷新读条显示 */
    private refreshProgress() {
        const fullMaskHeight = this.getFullProgressLength();
        const currentMaskHeight = fullMaskHeight * this._progress;
        this._maskTransform.setContentSize(this._width, currentMaskHeight);
    }

    /** 获取满读条长度 */
    private getFullProgressLength() {
        return Math.max(0, this._length);
    }

    /** 按可视总长度计算箭头数量 */
    private getArrowCountByVisibleLength() {
        const visibleLength = this._length;
        const arrowCount = Math.floor((visibleLength - 85) / 60);
        return Math.max(1, arrowCount);
    }

    /** 获取背景宽度 */
    private getBgWidth() {
        return this._width - this._bgLeftInset - this._bgRightInset;
    }

    /** 获取背景高度 */
    private getBgHeight() {
        return this._length - this._bgTopInset - this._bgBottomInset;
    }

    /** 确保箭头数量满足目标值 */
    private ensureArrowCount(targetCount: number) {
        if (targetCount <= 0) {
            throw new Error(`[LinearSkillIndicator] 箭头数量非法: targetCount=${targetCount}`);
        }
        while (this._arrowNodeList.length < targetCount) {
            const newArrowNode = instantiate(this._arrowTemplateNode);
            newArrowNode.name = `arrow_${this._arrowNodeList.length + 1}`;
            this._layoutNode.addChild(newArrowNode);
            this._arrowNodeList.push(newArrowNode);
        }
        while (this._arrowNodeList.length > targetCount) {
            const removeArrowNode = this._arrowNodeList.pop();
            removeArrowNode.destroy();
        }
    }

    /** 解析节点结构 */
    private resolveNodes() {
        if (this._bgNode !== null) {
            return;
        }
        this._viewNode = this.node.getChildByName('view');
        this._bgNode = this._viewNode.getChildByName('bg');
        this._topArrowNode = this._bgNode.getChildByName('arrow');
        this._layoutNode = this._bgNode.getChildByName('layout');
        this._arrowTemplateNode = this._layoutNode.getChildByName('arrow_1');
        this._maskNode = this._viewNode.getChildByName('mask');
        this._barNode = this._maskNode.getChildByName('bar');

        this._viewTransform = this._viewNode.getComponent(UITransform);
        this._bgTransform = this._bgNode.getComponent(UITransform);
        this._layoutTransform = this._layoutNode.getComponent(UITransform);
        this._maskTransform = this._maskNode.getComponent(UITransform);
        this._barTransform = this._barNode.getComponent(UITransform);
        this._layoutComponent = this._layoutNode.getComponent(Layout);
        this._layoutWidget = this._layoutNode.getComponent(Widget);
        this._bgWidget = this._bgNode.getComponent(Widget);
        this._animation = this.node.getComponent(Animation);

        this._arrowTemplateHeight = this._arrowTemplateNode.getComponent(UITransform).height;
        if (this._arrowTemplateHeight <= 0) {
            throw new Error('[LinearSkillIndicator] arrow_1 模板高度必须大于0');
        }
        this._layoutTopInset = this._layoutWidget.top;
        this._bgTopInset = this._bgWidget.top;
        this._bgBottomInset = this._bgWidget.bottom;
        this._bgLeftInset = this._bgWidget.left;
        this._bgRightInset = this._bgWidget.right;
        this._arrowNodeList.length = 0;
        this._arrowNodeList.push(this._arrowTemplateNode);
        this._length = this._viewTransform.height;
        this._width = this._viewTransform.width;
    }
}
