import { _decorator, Animation, Node, UITransform, Vec3, Widget } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 圆环技能指示器 */
@ccclass('RingSkillIndicator')
export class RingSkillIndicator extends BaseWindow {
    /** 可视逻辑根节点 */
    private _viewNode: Node = null;

    /** 内圈参考节点 */
    private _innerBgNode: Node = null;

    /** 内圈图片节点 */
    private _innerBgImgNode: Node = null;

    /** 外圈底图节点 */
    private _outerBgNode: Node = null;

    /** 读条遮罩节点 */
    private _maskNode: Node = null;

    /** 内圈挖空遮罩节点 */
    private _innerMaskNode: Node = null;

    /** 读条填充节点 */
    private _barNode: Node = null;

    /** 可视逻辑根尺寸组件 */
    private _viewTransform: UITransform = null;

    /** 内圈参考尺寸组件 */
    private _innerBgTransform: UITransform = null;

    /** 外圈底图尺寸组件 */
    private _outerBgTransform: UITransform = null;

    /** 遮罩尺寸组件 */
    private _maskTransform: UITransform = null;

    /** 内圈挖空遮罩尺寸组件 */
    private _innerMaskTransform: UITransform = null;

    /** 读条填充尺寸组件 */
    private _barTransform: UITransform = null;

    /** 内圈图片部件 */
    private _innerBgImgWidget: Widget = null;

    /** 动画组件缓存 */
    private _animation: Animation = null;

    /** 当前内圈半径 */
    private _innerRadius: number = 0;

    /** 当前外圈半径 */
    private _outerRadius: number = 0;

    /** 当前进度 */
    private _progress: number = 0;

    constructor() {
        super();
        this.views['view'] = null;
        this.views['bg_1'] = null;
        this.views['bg_2'] = null;
        this.views['mask'] = null;
        this.views['mask_1'] = null;
        this.views['bar'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.resolveNodes();
        this.syncRadiusFromNodes();
        this.refreshNodeSize();
        this.refreshProgress();
        if (this._animation !== null) {
            this._animation.play();
        }
    }

    /** 按半径设定圆环尺寸 */
    public setRingRadius(innerRadius: number, outerRadius: number) {
        this.resolveNodes();
        this.validateRingRadius(innerRadius, outerRadius);
        this._innerRadius = innerRadius;
        this._outerRadius = outerRadius;
        this.refreshNodeSize();
        this.refreshProgress();
    }

    /** 按直径设定圆环尺寸 */
    public setRingDiameter(innerDiameter: number, outerDiameter: number) {
        if (innerDiameter < 0) {
            throw new Error(`[RingSkillIndicator] 内圈直径不能小于0: innerDiameter=${innerDiameter}`);
        }
        if (outerDiameter <= 0) {
            throw new Error(`[RingSkillIndicator] 外圈直径必须大于0: outerDiameter=${outerDiameter}`);
        }
        this.setRingRadius(innerDiameter * 0.5, outerDiameter * 0.5);
    }

    /** 从当前节点尺寸同步圆环半径 */
    public syncRadiusFromNodes() {
        this.resolveNodes();
        const innerRadius = this.readRadiusByTransform(this._innerBgTransform, 'bg_1');
        const outerRadius = this.readRadiusByTransform(this._outerBgTransform, 'bg_2');
        this.validateRingRadius(innerRadius, outerRadius);
        this._innerRadius = innerRadius;
        this._outerRadius = outerRadius;
    }

    /** 设定指示器世界坐标 */
    public setAnchorWorldPosition(anchorWorldPosition: Vec3) {
        this.node.setWorldPosition(anchorWorldPosition);
    }

    /** 设定读条进度 */
    public setProgress(progress: number) {
        if (!Number.isFinite(progress)) {
            throw new Error(`[RingSkillIndicator] 读条进度非法: progress=${progress}`);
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
        void direction;
        this.setAnchorWorldPosition(anchorWorldPosition);
        if (progress !== undefined) {
            this.setProgress(progress);
        }
    }

    /** 刷新节点尺寸 */
    private refreshNodeSize() {
        const outerDiameter = this._outerRadius * 2;
        const innerDiameter = this._innerRadius * 2;
        this._viewTransform.setContentSize(outerDiameter, outerDiameter);
        this._outerBgTransform.setContentSize(outerDiameter, outerDiameter);
        this.refreshInnerBgArea();
        this._maskTransform.setContentSize(innerDiameter, innerDiameter);
        this._innerMaskTransform.setContentSize(innerDiameter, innerDiameter);
        this._innerBgTransform.setContentSize(innerDiameter, innerDiameter);
        this._barTransform.setContentSize(this._outerBgTransform.width, this._outerBgTransform.height);
    }

    /** 刷新内圈背景区域 */
    private refreshInnerBgArea() {
        this._innerBgTransform.setContentSize(this._innerRadius * 2, this._innerRadius * 2);
        if (this._innerBgImgWidget === null) {
            return;
        }
        this._innerBgImgWidget.updateAlignment();
    }

    /** 刷新读条显示 */
    private refreshProgress() {
        const currentRadius = this._innerRadius + (this._outerRadius - this._innerRadius) * this._progress;
        const currentDiameter = currentRadius * 2;
        this._maskTransform.setContentSize(currentDiameter, currentDiameter);
    }

    /** 读取尺寸组件对应半径 */
    private readRadiusByTransform(transform: UITransform, nodeName: string) {
        const width = transform.width;
        const height = transform.height;
        if (width <= 0) {
            throw new Error(`[RingSkillIndicator] 节点宽度必须大于0: node=${nodeName}, width=${width}`);
        }
        if (height <= 0) {
            throw new Error(`[RingSkillIndicator] 节点高度必须大于0: node=${nodeName}, height=${height}`);
        }
        return Math.min(width, height) * 0.5;
    }

    /** 校验圆环半径合法性 */
    private validateRingRadius(innerRadius: number, outerRadius: number) {
        if (innerRadius < 0) {
            throw new Error(`[RingSkillIndicator] 内圈半径不能小于0: innerRadius=${innerRadius}`);
        }
        if (outerRadius <= 0) {
            throw new Error(`[RingSkillIndicator] 外圈半径必须大于0: outerRadius=${outerRadius}`);
        }
        if (outerRadius <= innerRadius) {
            throw new Error(`[RingSkillIndicator] 外圈半径必须大于内圈半径: innerRadius=${innerRadius}, outerRadius=${outerRadius}`);
        }
    }

    /** 解析节点结构 */
    private resolveNodes() {
        if (this._viewNode !== null) {
            return;
        }
        this._viewNode = this.views['view'];
        this._innerBgNode = this.views['bg_1'];
        this._innerBgImgNode = this._innerBgNode.getChildByName('img');
        this._outerBgNode = this.views['bg_2'];
        this._maskNode = this.views['mask'];
        this._innerMaskNode = this.views['mask_1'];
        this._barNode = this.views['bar'];

        this._viewTransform = this._viewNode.getComponent(UITransform);
        this._innerBgTransform = this._innerBgNode.getComponent(UITransform);
        this._outerBgTransform = this._outerBgNode.getComponent(UITransform);
        this._maskTransform = this._maskNode.getComponent(UITransform);
        this._innerMaskTransform = this._innerMaskNode.getComponent(UITransform);
        this._barTransform = this._barNode.getComponent(UITransform);
        this._innerBgImgWidget = this._innerBgImgNode.getComponent(Widget);
        this._animation = this.node.getComponent(Animation);
    }
}
