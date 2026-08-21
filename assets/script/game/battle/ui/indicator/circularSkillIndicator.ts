import { _decorator, Animation, Node, UITransform, Vec3, Widget } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;

/** 圆形技能指示器 */
@ccclass('CircularSkillIndicator')
export class CircularSkillIndicator extends BaseWindow {
    /** 是否使用缩放值驱动进度 */
    @property({
        displayName: '使用缩放值驱动进度',
        tooltip: '开启后使用 0~1 的 scale 同步驱动遮罩宽高缩放，关闭后直接修改遮罩宽高',
    })
    public useScaleProgress: boolean = false;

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

    /** 背景部件 */
    private _bgWidget: Widget = null;

    /** 遮罩尺寸组件 */
    private _maskTransform: UITransform = null;

    /** 读条填充尺寸组件 */
    private _barTransform: UITransform = null;

    /** 动画组件缓存 */
    private _animation: Animation = null;

    /** 当前方向缓存 */
    private _direction: Vec3 = new Vec3(1, 0, 0);

    /** 当前高度 */
    private _height: number = 0;

    /** 当前宽度 */
    private _width: number = 0;

    /** 当前进度 */
    private _progress: number = 1;

    /** 是否从本地坐标底边单向填充 */
    private _isProgressFromBottom: boolean = false;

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
        if (this._animation !== null) {
            this._animation.play();
        }
    }

    /** 设定指示器尺寸 */
    public setSize(length: number, width: number) {
        if (length <= 0) {
            throw new Error(`[CircularSkillIndicator] 指示器高度必须大于0: length=${length}`);
        }
        if (width <= 0) {
            throw new Error(`[CircularSkillIndicator] 指示器宽度必须大于0: width=${width}`);
        }
        this.resolveNodes();
        this._height = length;
        this._width = width;
        this._viewTransform.setContentSize(width, length);
        this.refreshBgArea();
        this.refreshMaskArea();
        this.refreshProgress();
    }

    /** 设定圆形指示器半径 */
    public setRadius(radius: number) {
        if (radius <= 0) {
            throw new Error(`[CircularSkillIndicator] 指示器半径必须大于0: radius=${radius}`);
        }
        const diameter = radius * 2;
        this.setSize(diameter, diameter);
    }

    /** 设定指示器方向 */
    public setDirection(direction: Vec3) {
        this._direction.set(direction);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error('[CircularSkillIndicator] 指示器方向不能为空');
        }
        this._direction.normalize();
        this.node.angle = Math.atan2(this._direction.y, this._direction.x) * RADIAN_TO_DEGREE - 90;
    }

    /** 设定指示器世界坐标 */
    public setAnchorWorldPosition(anchorWorldPosition: Vec3) {
        this.node.setWorldPosition(anchorWorldPosition);
    }

    /** 设定读条进度 */
    public setProgress(progress: number) {
        if (!Number.isFinite(progress)) {
            throw new Error(`[CircularSkillIndicator] 读条进度非法: progress=${progress}`);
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

    /** 设置读条是否从本地坐标底边向顶边单向填充 */
    public setProgressFromBottom(isEnabled: boolean) {
        this._isProgressFromBottom = isEnabled;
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
        if (this._bgWidget === null) {
            return;
        }
        this._bgWidget.updateAlignment();
    }

    /** 刷新遮罩基准尺寸 */
    private refreshMaskArea() {
        this._maskTransform.setContentSize(this._width, this._height);
        this._maskTransform.setAnchorPoint(0.5, 0.5);
        this._maskNode.setPosition(0, 0, 0);
        this._barTransform.setContentSize(this._width, this._height);
        this._barNode.setPosition(0, 0, 0);
        this._maskNode.setScale(1, 1, 1);
    }

    /** 刷新读条显示 */
    private refreshProgress() {
        if (this._isProgressFromBottom) {
            const currentMaskHeight = this._height * this._progress;
            this._maskNode.setScale(1, 1, 1);
            this._maskTransform.setAnchorPoint(0.5, 0);
            this._maskNode.setPosition(0, -this._height * 0.5, 0);
            /** 填充节点对齐到底边锚点遮罩的完整区域 */
            this._barNode.setPosition(0, this._height * 0.5, 0);
            this._maskTransform.setContentSize(this._width, currentMaskHeight);
            return;
        }
        if (this.useScaleProgress) {
            this._maskTransform.setContentSize(this._width, this._height);
            this._maskTransform.setAnchorPoint(0.5, 0.5);
            this._maskNode.setPosition(0, 0, 0);
            this._barNode.setPosition(0, 0, 0);
            this._maskNode.setScale(this._progress, this._progress, 1);
            return;
        }
        const currentMaskWidth = this._width * this._progress;
        const currentMaskHeight = this._height * this._progress;
        this._maskNode.setScale(1, 1, 1);
        this._maskTransform.setAnchorPoint(0.5, 0.5);
        this._maskNode.setPosition(0, 0, 0);
        this._barNode.setPosition(0, 0, 0);
        this._maskTransform.setContentSize(currentMaskWidth, currentMaskHeight);
    }

    /** 解析节点结构 */
    private resolveNodes() {
        if (this._viewNode !== null) {
            return;
        }
        this._viewNode = this.views['view'];
        this._bgNode = this.views['bg'];
        this._maskNode = this.views['mask'];
        this._barNode = this.views['bar'];

        this._viewTransform = this._viewNode.getComponent(UITransform);
        this._bgWidget = this._bgNode.getComponent(Widget);
        this._maskTransform = this._maskNode.getComponent(UITransform);
        this._barTransform = this._barNode.getComponent(UITransform);
        this._animation = this.node.getComponent(Animation);

        this._height = this._viewTransform.height;
        this._width = this._viewTransform.width;
    }
}
