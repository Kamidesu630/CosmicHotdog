import { _decorator, Animation, Node, UITransform, Vec3, Widget } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;

/** 锥形技能指示器 */
@ccclass('ConicalSkillIndicator')
export class ConicalSkillIndicator extends BaseWindow {
    /** 可视逻辑根节点 */
    private _viewNode: Node = null;

    /** 背景节点 */
    private _bgNode: Node = null;

    /** 可视逻辑根尺寸组件 */
    private _viewTransform: UITransform = null;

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

    constructor() {
        super();
        this.views['view'] = null;
        this.views['bg'] = null;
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
            throw new Error(`[ConicalSkillIndicator] 指示器长度必须大于0: length=${length}`);
        }
        if (width <= 0) {
            throw new Error(`[ConicalSkillIndicator] 指示器宽度必须大于0: width=${width}`);
        }
        this.resolveNodes();
        this._length = length;
        this._width = width;
        this._viewTransform.setContentSize(width, length);
        this.refreshBgArea();
    }

    /** 设定指示器方向 */
    public setDirection(direction: Vec3) {
        this._direction.set(direction);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error('[ConicalSkillIndicator] 指示器方向不能为空');
        }
        this._direction.normalize();
        this.node.angle = Math.atan2(this._direction.y, this._direction.x) * RADIAN_TO_DEGREE - 90;
    }

    /** 设定指示器世界坐标 */
    public setAnchorWorldPosition(anchorWorldPosition: Vec3) {
        this.node.setWorldPosition(anchorWorldPosition);
    }

    /** 同步刷新指示器 */
    public refreshIndicator(anchorWorldPosition: Vec3, direction: Vec3) {
        this.setDirection(direction);
        this.setAnchorWorldPosition(anchorWorldPosition);
    }

    /** 刷新背景区域 */
    private refreshBgArea() {
        this._bgWidget.updateAlignment();
    }

    /** 解析节点结构 */
    private resolveNodes() {
        if (this._viewNode !== null) {
            return;
        }
        this._viewNode = this.views['view'];
        this._bgNode = this.views['bg'];

        this._viewTransform = this._viewNode.getComponent(UITransform);
        this._bgWidget = this._bgNode.getComponent(Widget);
        this._animation = this.node.getComponent(Animation);

        this._length = this._viewTransform.height;
        this._width = this._viewTransform.width;
    }
}
