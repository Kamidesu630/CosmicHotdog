import { _decorator, Node, UITransform, Vec3, Widget } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;

/** 极简矩形技能指示器 */
@ccclass('RectSkillIndicator')
export class RectSkillIndicator extends BaseWindow {
    /** 是否启用进度裁切 */
    @property({
        displayName: '启用进度条',
        tooltip: '关闭后不要求存在 mask/bar 节点，也不会执行读条裁切',
    })
    public enableProgress: boolean = true;

    /** 可视逻辑根节点 */
    private _viewNode: Node = null;

    /** 背景节点 */
    private _bgNode: Node = null;

    /** 读条遮罩节点 */
    private _maskNode: Node = null;

    /** 读条填充节点 */
    private _barNode: Node = null;

    /** 可视逻辑根尺寸组件 */
    private _viewTransform: UITransform = null;

    /** 遮罩尺寸组件 */
    private _maskTransform: UITransform = null;

    /** 读条填充尺寸组件 */
    private _barTransform: UITransform = null;

    /** 背景部件 */
    private _bgWidget: Widget = null;

    /** 遮罩部件 */
    private _maskWidget: Widget = null;

    /** 读条填充部件 */
    private _barWidget: Widget = null;

    /** 当前方向缓存 */
    private _direction: Vec3 = new Vec3(1, 0, 0);

    /** 当前长度 */
    private _length: number = 0;

    /** 当前宽度 */
    private _width: number = 0;

    /** 当前进度 */
    private _progress: number = 0;

    /** 背景顶部外扩像素 */
    private _bgTopInset: number = 0;

    /** 背景底部外扩像素 */
    private _bgBottomInset: number = 0;

    /** 背景左侧外扩像素 */
    private _bgLeftInset: number = 0;

    /** 背景右侧外扩像素 */
    private _bgRightInset: number = 0;

    constructor() {
        super();
        this.views['view'] = null;
        this.views['bg'] = null;
        this.views['mask'] = null;
        this.views['bar'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.resolveNodes();
    }

    /** 设定指示器尺寸 */
    public setSize(length: number, width: number) {
        if (length <= 0) {
            throw new Error(`[RectSkillIndicator] 指示器长度必须大于0: length=${length}`);
        }
        if (width <= 0) {
            throw new Error(`[RectSkillIndicator] 指示器宽度必须大于0: width=${width}`);
        }
        this.resolveNodes();
        this._length = length;
        this._width = width;
        this._viewTransform.setContentSize(width, length);
        this.refreshBgArea();
        this.refreshMaskArea();
        this.refreshProgress();
    }

    /** 设定指示器方向 */
    public setDirection(direction: Vec3) {
        this._direction.set(direction);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error('[RectSkillIndicator] 指示器方向不能为空');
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
            throw new Error(`[RectSkillIndicator] 读条进度非法: progress=${progress}`);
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
    }

    /** 刷新背景区域 */
    private refreshBgArea() {
        this._bgWidget.updateAlignment();
    }

    /** 刷新遮罩区域 */
    private refreshMaskArea() {
        if (!this.enableProgress) {
            return;
        }
        this._maskWidget.updateAlignment();
        this._maskTransform.setContentSize(this.getBgWidth(), this.getBgHeight());
        this._barTransform.setContentSize(this._width, this._length);
    }

    /** 刷新读条显示 */
    private refreshProgress() {
        if (!this.enableProgress) {
            return;
        }
        const currentMaskWidth = this.getBgWidth() * this._progress;
        const currentMaskHeight = this.getBgHeight() * this._progress;
        this._maskTransform.setContentSize(currentMaskWidth, currentMaskHeight);
    }

    /** 获取背景宽度 */
    private getBgWidth() {
        return this._width - this._bgLeftInset - this._bgRightInset;
    }

    /** 获取背景高度 */
    private getBgHeight() {
        return this._length - this._bgTopInset - this._bgBottomInset;
    }

    /** 解析节点结构 */
    private resolveNodes() {
        if (this._bgNode !== null) {
            return;
        }
        this._viewNode = this.views['view'];
        this._bgNode = this.views['bg'];
        if (this.enableProgress) {
            this._maskNode = this.views['mask'];
            this._barNode = this.views['bar'];
        }

        this._viewTransform = this._viewNode.getComponent(UITransform);
        this._bgWidget = this._bgNode.getComponent(Widget);
        if (this.enableProgress) {
            this._maskTransform = this._maskNode.getComponent(UITransform);
            this._barTransform = this._barNode.getComponent(UITransform);
            this._maskWidget = this._maskNode.getComponent(Widget);
            this._barWidget = this._barNode.getComponent(Widget);
            if (this._barWidget !== null) {
                this._barWidget.enabled = false;
            }
        }

        this._bgTopInset = this._bgWidget.top;
        this._bgBottomInset = this._bgWidget.bottom;
        this._bgLeftInset = this._bgWidget.left;
        this._bgRightInset = this._bgWidget.right;
        this._length = this._viewTransform.height;
        this._width = this._viewTransform.width;
    }
}
