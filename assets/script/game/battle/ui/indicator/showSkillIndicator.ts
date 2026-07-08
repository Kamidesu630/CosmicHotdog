import { _decorator, Node, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;
const RADIAN_TO_DEGREE = 180 / Math.PI;

@ccclass('ShowSkillIndicator')
export class ShowSkillIndicator extends BaseWindow {
    /** 指示器图片节点 */
    private _imgNode: Node = null;

    /** 指示器长度 */
    private _length: number = 0;

    /** 指示器方向缓存 */
    private _direction: Vec3 = new Vec3(1, 0, 0);

    constructor() {
        super();
        this.views['img'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this._imgNode = this.views['img'];
    }

    /** 设定指示器尺寸 */
    public setSize(length: number, width: number) {
        if (this._imgNode === null) {
            this._imgNode = this.views['img'];
        }
        this._length = length;
        this._imgNode.getComponent(UITransform).setContentSize(width, length);
    }

    /** 设定指示器方向 */
    public setDirection(direction: Vec3) {
        this._direction.set(direction);
        if (this._direction.lengthSqr() <= 0) {
            throw new Error('[ShowSkillIndicator] 指示器方向不能为空');
        }
        this._direction.normalize();
        this.node.angle = Math.atan2(this._direction.y, this._direction.x) * RADIAN_TO_DEGREE - 90;
    }

    /** 设定指示器锚点世界坐标 */
    public setAnchorWorldPosition(anchorWorldPosition: Vec3) {
        if (this._length <= 0) {
            throw new Error('[ShowSkillIndicator] 指示器长度未初始化');
        }
        this.node.setWorldPosition(anchorWorldPosition);
    }

    /** 同步刷新指示器 */
    public refreshIndicator(anchorWorldPosition: Vec3, direction: Vec3) {
        this.setDirection(direction);
        this.setAnchorWorldPosition(anchorWorldPosition);
    }
}
