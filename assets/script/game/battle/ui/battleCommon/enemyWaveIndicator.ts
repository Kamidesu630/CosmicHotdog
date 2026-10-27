import { _decorator, Animation, Camera, Color, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 目标方向指示器对象池键，沿用已注册的资源键 */
export const ENEMY_WAVE_INDICATOR_POOL_KEY = 'enemyWaveIndicator';

/** 目标方向指示器脚本类名 */
export const ENEMY_WAVE_INDICATOR_SCRIPT_NAME = 'EnemyWaveIndicator';

/** 目标方向指示器预制体路径 */
export const ENEMY_WAVE_INDICATOR_PREFAB_PATH = 'prefab/common/indicator';

/** 方尖碑图标路径 */
export const OBELISK_INDICATOR_ICON_PATH = 'img/icon_battle_obelisk/spriteFrame';

/** 支线精英图标路径 */
export const ELITE_INDICATOR_ICON_PATH = 'img/icon_battle_elite/spriteFrame';

/** Boss 图标路径 */
export const BOSS_INDICATOR_ICON_PATH = 'img/icon_battle_boss/spriteFrame';

/** 战斗通用资源包名 */
export const ENEMY_WAVE_INDICATOR_BUNDLE_NAME = 'battleCommon';

/** 持续目标方向指示器初始化参数 */
export type EnemyWaveIndicatorInitData = {
    /** 当前跟踪的目标节点 */
    targetNode: Node;
    /** 当前指示图标 */
    iconSpriteFrame: SpriteFrame;
    /** 入镜后是否在目标血条锚点上方保留指示 */
    showAboveTarget?: boolean;
    /** 回收时移除界面中的目标记录 */
    onRecycled: () => void;
};

/** 屏幕边缘持续目标方向指示器，保留原脚本名以兼容预制体 */
@ccclass('EnemyWaveIndicator')
export class EnemyWaveIndicator extends BaseWindow {
    /** 指针旋转节点 */
    private _pointerNode: Node = null;

    /** 指针图片 */
    private _pointerSprite: Sprite = null;

    /** 图标底框图片 */
    private _frameSprite: Sprite = null;

    /** 当前目标类型图标 */
    private _iconSprite: Sprite = null;

    /** 根节点动画 */
    private _animation: Animation = null;

    /** 战斗主相机 */
    private _mainCamera: Camera = null;

    /** 指示器容器变换 */
    private _containerTransform: UITransform = null;

    /** 指示器根节点变换 */
    private _indicatorTransform: UITransform = null;

    /** 当前持续跟踪的目标节点 */
    private _targetNode: Node = null;

    /** 当前目标是否启用屏内头顶指示 */
    private _showAboveTarget = false;
    /** 支线精英血条的固定锚点 */
    private _headAnchor: Node = null;
    /** 头顶指示高于血条锚点的世界坐标偏移 */
    private readonly _headOffsetY = 150;

    /** 当前目标回收通知 */
    private _onRecycled: () => void = null;

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 目标 HUD 坐标缓存 */
    private _targetHudPosition: Vec3 = new Vec3();

    /** 容器原始左边界 */
    private _rawLeft: number = 0;

    /** 容器原始右边界 */
    private _rawRight: number = 0;

    /** 容器原始下边界 */
    private _rawBottom: number = 0;

    /** 容器原始上边界 */
    private _rawTop: number = 0;

    /** 指示器中心横坐标 */
    private _centerX: number = 0;

    /** 指示器中心纵坐标 */
    private _centerY: number = 0;

    /** 指示器可用左边界 */
    private _left: number = 0;

    /** 指示器可用右边界 */
    private _right: number = 0;

    /** 指示器可用下边界 */
    private _bottom: number = 0;

    /** 指示器可用上边界 */
    private _top: number = 0;

    constructor() {
        super();
        this.views['bg'] = null;
        this.views['img2'] = null;
        this.views['img'] = null;
        this.views['icon'] = null;
    }

    public initUI(data: EnemyWaveIndicatorInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存节点并启动持续目标跟踪 */
    private addListener(data: EnemyWaveIndicatorInitData) {
        this._pointerNode = this.views['bg'];
        this._pointerSprite = this.views['img2'].getComponent(Sprite);
        this._frameSprite = this.views['img'].getComponent(Sprite);
        this._iconSprite = this.views['icon'].getComponent(Sprite);
        this._animation = this.node.getComponent(Animation);
        this._mainCamera = app.combatData.heroData.node.getChildByName('mainCamera').getComponent(Camera);
        this._containerTransform = this.node.parent.getComponent(UITransform);
        this._indicatorTransform = this.node.getComponent(UITransform);
        this.cacheIndicatorBoundary();
        this._animation.stop();
        this._pointerSprite.color = Color.WHITE;
        this._frameSprite.color = Color.WHITE;
        this._iconSprite.spriteFrame = data.iconSpriteFrame;
        this.node.active = true;
        this._targetNode = data.targetNode;
        this._showAboveTarget = data.showAboveTarget === true;
        this._headAnchor = this._showAboveTarget ? this._targetNode.getChildByName('hpPos') : null;
        this._onRecycled = data.onRecycled;
        this._targetNode.getWorldPosition(this._targetWorldPosition);
        this.refreshIndicator(this._targetWorldPosition);
    }

    protected lateUpdate() {
        if (this._targetNode === null) {
            return;
        }
        // 建筑可能跨帧销毁，怪物可能被对象池回收。
        if (!this._targetNode.isValid || !this._targetNode.activeInHierarchy) {
            this.recycleSelf();
            return;
        }
        this._targetNode.getWorldPosition(this._targetWorldPosition);
        this.refreshIndicator(this._targetWorldPosition);
    }

    /** 回收当前指示器 */
    public recycleSelf() {
        this._animation.stop();
        this._targetNode = null;
        this._headAnchor = null;
        this._showAboveTarget = false;
        this._onRecycled();
        this._onRecycled = null;
        this._pointerNode.active = false;
        this.views['img'].active = false;
        app.objectPoolManager.recycle(ENEMY_WAVE_INDICATOR_POOL_KEY, this.node);
    }

    /** 父界面销毁时子节点先销毁，及时移除目标记录，避免父界面再次回收已销毁组件 */
    protected onDestroy() {
        if (this._onRecycled !== null) {
            this._onRecycled();
            this._onRecycled = null;
        }
        super.onDestroy();
    }

    /** 缓存容器与指示器尺寸对应的可用边界 */
    private cacheIndicatorBoundary() {
        /** 容器尺寸 */
        const containerSize = this._containerTransform.contentSize;
        /** 容器锚点 */
        const containerAnchor = this._containerTransform.anchorPoint;
        /** 指示器尺寸 */
        const indicatorSize = this._indicatorTransform.contentSize;
        /** 指示器锚点 */
        const indicatorAnchor = this._indicatorTransform.anchorPoint;
        this._rawLeft = -containerSize.width * containerAnchor.x;
        this._rawRight = containerSize.width * (1 - containerAnchor.x);
        this._rawBottom = -containerSize.height * containerAnchor.y;
        this._rawTop = containerSize.height * (1 - containerAnchor.y);
        this._centerX = (this._rawLeft + this._rawRight) * 0.5;
        this._centerY = (this._rawBottom + this._rawTop) * 0.5;
        this._left = this._rawLeft + indicatorSize.width * indicatorAnchor.x;
        this._right = this._rawRight - indicatorSize.width * (1 - indicatorAnchor.x);
        this._bottom = this._rawBottom + indicatorSize.height * indicatorAnchor.y;
        this._top = this._rawTop - indicatorSize.height * (1 - indicatorAnchor.y);
    }

    /** 根据目标位置刷新贴边坐标与指针方向 */
    private refreshIndicator(targetWorldPosition: Vec3) {
        this._mainCamera.convertToUINode(targetWorldPosition, this.node.parent, this._targetHudPosition);

        /** 目标 HUD 横坐标 */
        const targetX = this._targetHudPosition.x;
        /** 目标 HUD 纵坐标 */
        const targetY = this._targetHudPosition.y;
        /** 目标是否位于屏幕范围外 */
        const isOutsideScreen = targetX < this._rawLeft
            || targetX > this._rawRight
            || targetY < this._rawBottom
            || targetY > this._rawTop;
        this._pointerNode.active = isOutsideScreen || this._showAboveTarget;
        this.views['img'].active = isOutsideScreen || this._showAboveTarget;
        if (!isOutsideScreen) {
            if (this._showAboveTarget) {
                this._headAnchor.getWorldPosition(this._targetWorldPosition);
                this._targetWorldPosition.y += this._headOffsetY;
                this._mainCamera.convertToUINode(this._targetWorldPosition, this.node.parent, this._targetHudPosition);
                this.node.setPosition(this._targetHudPosition.x, this._targetHudPosition.y, 0);
                this._pointerNode.setRotationFromEuler(0, 0, -90);
            }
            return;
        }

        /** 目标相对屏幕中心的横向分量 */
        const directionX = targetX - this._centerX;
        /** 目标相对屏幕中心的纵向分量 */
        const directionY = targetY - this._centerY;
        /** 屏幕中心射线抵达可用边界的比例 */
        let edgeScale = Number.POSITIVE_INFINITY;

        if (directionX > 0) {
            edgeScale = Math.min(edgeScale, (this._right - this._centerX) / directionX);
        } else if (directionX < 0) {
            edgeScale = Math.min(edgeScale, (this._left - this._centerX) / directionX);
        }
        if (directionY > 0) {
            edgeScale = Math.min(edgeScale, (this._top - this._centerY) / directionY);
        } else if (directionY < 0) {
            edgeScale = Math.min(edgeScale, (this._bottom - this._centerY) / directionY);
        }

        this.node.setPosition(
            this._centerX + directionX * edgeScale,
            this._centerY + directionY * edgeScale,
            0,
        );
        /** 指针绕 Z 轴旋转角度 */
        const angle = Math.atan2(directionY, directionX) * 180 / Math.PI;
        this._pointerNode.setRotationFromEuler(0, 0, angle);
    }
}
