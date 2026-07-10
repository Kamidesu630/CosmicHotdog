import { _decorator, Animation, CCFloat, instantiate, Layout, Node, UITransform, Vec3, Widget } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass, property } = _decorator;

/** 线性技能指示器 */
@ccclass('LinearSkillIndicator')
export class LinearSkillIndicator extends BaseWindow {
    /** 是否启用进度裁切 */
    @property({
        displayName: '启用进度条',
        tooltip: '关闭后不要求存在 mask/bar 节点，也不会执行读条裁切',
    })
    public enableProgress: boolean = true;

    /** 箭头起算偏移 */
    @property({
        type: CCFloat,
        displayName: '箭头起算偏移',
        tooltip: '可视总长度先减去该值，再进入箭头数量计算',
    })
    public arrowStartOffset: number = 85;

    /** 箭头间距步长 */
    @property({
        type: CCFloat,
        displayName: '箭头间距步长',
        tooltip: '箭头数量计算的步长，按向下取整生效',
    })
    public arrowSpacing: number = 60;

    /** 箭头最少数量 */
    @property({
        type: CCFloat,
        displayName: '箭头最少数量',
        tooltip: '箭头数量向下取整后，再和该最小值取较大者',
    })
    public minArrowCount: number = 1;

    /** 流光特效 */
    @property({
        displayName: '流光特效',
        tooltip: '流光特效激活',
    })
    public flowLight: boolean = false;

    /** 流光移动速度 */
    @property({
        type: CCFloat,
        displayName: '流光速度',
        tooltip: '流光沿本地Y轴移动的速度',
    })
    public flowLightSpeed: number = 500;

    /** 可视逻辑根节点 */
    private _viewNode: Node = null;

    /** 背景节点 */
    private _bgNode: Node = null;

    /** 顶部主箭头节点 */
    private _arrowHeadNode: Node = null;

    /** 箭头布局节点 */
    private _layoutNode: Node = null;

    /** 箭头模板节点 */
    private _arrowTemplateNode: Node = null;

    /** 读条遮罩节点 */
    private _maskNode: Node = null;

    /** 读条填充节点 */
    private _barNode: Node = null;

    /** 第一条流光节点 */
    private _lightNode1: Node = null;

    /** 第二条流光节点 */
    private _lightNode2: Node = null;

    /** 流光遮罩节点 */
    private _flowMaskNode: Node = null;

    /** 可视逻辑根尺寸组件 */
    private _viewTransform: UITransform = null;

    /** 箭头布局尺寸组件 */
    private _layoutTransform: UITransform = null;

    /** 遮罩尺寸组件 */
    private _maskTransform: UITransform = null;

    /** 读条填充尺寸组件 */
    private _barTransform: UITransform = null;

    /** 第一条流光尺寸组件 */
    private _lightTransform1: UITransform = null;

    /** 第二条流光尺寸组件 */
    private _lightTransform2: UITransform = null;

    /** 箭头布局组件 */
    private _layoutComponent: Layout = null;

    /** 箭头布局部件 */
    private _layoutWidget: Widget = null;

    /** 背景部件 */
    private _bgWidget: Widget = null;

    /** 顶部主箭头部件 */
    private _arrowHeadWidget: Widget = null;

    /** 流光遮罩部件 */
    private _flowMaskWidget: Widget = null;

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

    /** 当前流光累计位移 */
    private _flowLightDistance: number = 0;

    constructor() {
        super();
        this.views['view'] = null;
        this.views['bg'] = null;
        this.views['arrow'] = null;
        this.views['layout'] = null;
        this.views['arrow_1'] = null;
        this.views['mask'] = null;
        this.views['bar'] = null;
        this.views['mask_1'] = null;

        this.views['light_1'] = null;
        this.views['light_2'] = null;
    }
    public initUI(data?: unknown) {
        super.initUI(data);
        this.resolveNodes();
        if (this._animation !== null) {
            this._animation.play();
        }
        this.resetFlowLightState();
    }

    protected onDisable() {
        this.resetFlowLightState();
    }

    protected update(dt: number) {
        if (!this.flowLight) {
            return;
        }
        if (dt <= 0) {
            return;
        }
        this.updateFlowLight(dt);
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
        this.refreshBgArea();
        this.refreshArrowHeadArea();
        this.refreshLayoutArea();
        this.refreshFlowMaskArea();
        this.refreshMaskArea();
        this.refreshArrowCount();
        this.refreshProgress();
        this.resetFlowLightState();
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
    }

    /** 刷新箭头布局区域 */
    private refreshLayoutArea() {
        const bgWidth = this.getBgWidth();
        const bgHeight = this.getBgHeight();
        const layoutHeight = Math.max(0, bgHeight - this._layoutTopInset);
        this._layoutTransform.setContentSize(bgWidth, layoutHeight);
        this._layoutWidget.updateAlignment();
    }

    /** 刷新背景区域 */
    private refreshBgArea() {
        this._bgWidget.updateAlignment();
    }

    /** 刷新顶部主箭头区域 */
    private refreshArrowHeadArea() {
        this._arrowHeadWidget.updateAlignment();
    }

    /** 刷新流光遮罩区域 */
    private refreshFlowMaskArea() {
        if (!this.flowLight) {
            return;
        }
        if (this._flowMaskWidget === null) {
            return;
        }
        this._flowMaskWidget.updateAlignment();
    }

    /** 刷新遮罩区域 */
    private refreshMaskArea() {
        if (!this.enableProgress) {
            return;
        }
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
        if (!this.enableProgress) {
            return;
        }
        const currentMaskHeight = this._length * this._progress;
        this._maskTransform.setContentSize(this._width, currentMaskHeight);
    }

    /** 按可视总长度计算箭头数量 */
    private getArrowCountByVisibleLength() {
        const visibleLength = this._length;
        if (this.arrowSpacing <= 0) {
            throw new Error(`[LinearSkillIndicator] 箭头间距步长必须大于0: arrowSpacing=${this.arrowSpacing}`);
        }
        const arrowCount = Math.floor((visibleLength - this.arrowStartOffset) / this.arrowSpacing);
        return Math.max(this.readMinArrowCount(), arrowCount);
    }

    /** 读取箭头最小数量 */
    private readMinArrowCount() {
        const safeMinArrowCount = Math.floor(this.minArrowCount);
        if (safeMinArrowCount < 0) {
            throw new Error(`[LinearSkillIndicator] 箭头最少数量不能小于0: minArrowCount=${this.minArrowCount}`);
        }
        return safeMinArrowCount;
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

    /** 推进双流光循环 */
    private updateFlowLight(dt: number) {
        const lightTransform1 = this._lightTransform1;
        const lightTransform2 = this._lightTransform2;
        const travelDistance1 = this.readFlowLightTravelDistance(lightTransform1.height);
        const travelDistance2 = this.readFlowLightTravelDistance(lightTransform2.height);
        if (travelDistance1 <= 0 || travelDistance2 <= 0) {
            return;
        }
        this._flowLightDistance += this.flowLightSpeed * dt;
        this._flowLightDistance %= travelDistance1;
        this.refreshSingleFlowLightPosition(this._lightNode1, lightTransform1.height, this._flowLightDistance);
        const secondDistance = (this._flowLightDistance + travelDistance2 * 0.5) % travelDistance2;
        this.refreshSingleFlowLightPosition(this._lightNode2, lightTransform2.height, secondDistance);
    }

    /** 重置流光状态 */
    private resetFlowLightState() {
        if (!this.flowLight) {
            return;
        }
        this.resolveNodes();
        this._flowLightDistance = 0;
        this._lightNode1.active = true;
        this._lightNode2.active = true;
        this.refreshSingleFlowLightPosition(this._lightNode1, this._lightTransform1.height, 0);
        const secondDistance = this.readFlowLightTravelDistance(this._lightTransform2.height) * 0.5;
        this.refreshSingleFlowLightPosition(this._lightNode2, this._lightTransform2.height, secondDistance);
    }

    /** 读取流光起点 */
    private readFlowLightStartY(lightHeight: number) {
        return -lightHeight * 0.5;
    }

    /** 读取流光终点 */
    private readFlowLightEndY(lightHeight: number) {
        return this._length + lightHeight * 0.5;
    }

    /** 读取流光总路程 */
    private readFlowLightTravelDistance(lightHeight: number) {
        return this.readFlowLightEndY(lightHeight) - this.readFlowLightStartY(lightHeight);
    }

    /** 刷新单条流光位置 */
    private refreshSingleFlowLightPosition(lightNode: Node, lightHeight: number, distance: number) {
        const startY = this.readFlowLightStartY(lightHeight);
        lightNode.setPosition(0, startY + distance, 0);
    }

    /** 解析节点结构 */
    private resolveNodes() {
        if (this._bgNode !== null) {
            return;
        }
        this._viewNode = this.views['view'];
        this._bgNode = this.views['bg'];
        this._arrowHeadNode = this.views['arrow'];
        this._layoutNode = this.views['layout'];
        this._arrowTemplateNode = this.views['arrow_1'];
        if (this.enableProgress) {
            this._maskNode = this.views['mask'];
            this._barNode = this.views['bar'];
        }
        if (this.flowLight) {
            this._flowMaskNode = this.views['mask_1'];
            this._lightNode1 = this.views['light_1'];
            this._lightNode2 = this.views['light_2'];
        }

        this._viewTransform = this._viewNode.getComponent(UITransform);
        this._layoutTransform = this._layoutNode.getComponent(UITransform);
        if (this.enableProgress) {
            this._maskTransform = this._maskNode.getComponent(UITransform);
            this._barTransform = this._barNode.getComponent(UITransform);
        }
        if (this.flowLight) {
            this._lightTransform1 = this._lightNode1.getComponent(UITransform);
            this._lightTransform2 = this._lightNode2.getComponent(UITransform);
        }
        this._layoutComponent = this._layoutNode.getComponent(Layout);
        this._layoutWidget = this._layoutNode.getComponent(Widget);
        this._bgWidget = this._bgNode.getComponent(Widget);
        this._arrowHeadWidget = this._arrowHeadNode.getComponent(Widget);
        if (this.flowLight) {
            this._flowMaskWidget = this._flowMaskNode.getComponent(Widget);
        }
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
