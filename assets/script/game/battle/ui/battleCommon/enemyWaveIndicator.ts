import { _decorator, Animation, Camera, Color, Node, Sprite, SpriteFrame, UITransform, Vec3 } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 敌群方向指示器对象池键 */
export const ENEMY_WAVE_INDICATOR_POOL_KEY = 'enemyWaveIndicator';

/** 敌群方向指示器脚本类名 */
export const ENEMY_WAVE_INDICATOR_SCRIPT_NAME = 'EnemyWaveIndicator';

/** 敌群方向指示器预制体路径 */
export const ENEMY_WAVE_INDICATOR_PREFAB_PATH = 'prefab/common/indicator';

/** 敌群图标路径 */
export const CLUSTER_INDICATOR_ICON_PATH = 'img/icon_battleCommon_cluster/spriteFrame';

/** Boss 图标路径 */
export const BOSS_INDICATOR_ICON_PATH = 'img/icon_battleCommon_bossIcon/spriteFrame';

/** 战斗通用资源包名 */
export const ENEMY_WAVE_INDICATOR_BUNDLE_NAME = 'battleCommon';

/** 敌群方向指示器初始化参数 */
export type EnemyWaveIndicatorInitData = {
    /** 是否为 Boss 持续指示器 */
    isBoss: false;
    /** 敌群首只怪物节点 */
    targetNode: Node;
    /** 当前指示图标 */
    iconSpriteFrame: SpriteFrame;
} | {
    /** 是否为 Boss 持续指示器 */
    isBoss: true;
    /** Boss 节点 */
    targetNode: Node;
    /** 当前指示图标 */
    iconSpriteFrame: SpriteFrame;
};

/** 屏幕边缘敌群方向指示器 */
@ccclass('EnemyWaveIndicator')
export class EnemyWaveIndicator extends BaseWindow {
    /** 指针旋转节点 */
    private _pointerNode: Node = null;

    /** 指针图片 */
    private _pointerSprite: Sprite = null;

    /** 图标底框图片 */
    private _frameSprite: Sprite = null;

    /** 敌群或 Boss 图标 */
    private _iconSprite: Sprite = null;

    /** 根节点动画 */
    private _animation: Animation = null;

    /** 战斗主相机 */
    private _mainCamera: Camera = null;

    /** 指示器容器变换 */
    private _containerTransform: UITransform = null;

    /** 指示器根节点变换 */
    private _indicatorTransform: UITransform = null;

    /** 当前持续跟踪的怪物节点 */
    private _targetNode: Node = null;

    /** 当前是否为 Boss 持续指示器 */
    private _isBossIndicator: boolean = false;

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
        this.views['img'] = null;
        this.views['icon'] = null;
    }

    public initUI(data: EnemyWaveIndicatorInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存节点并启动对应类型的指示逻辑 */
    private addListener(data: EnemyWaveIndicatorInitData) {
        this._pointerNode = this.views['bg'];
        this._pointerSprite = this._pointerNode.getChildByName('img2').getComponent(Sprite);
        this._frameSprite = this.views['img'].getComponent(Sprite);
        this._iconSprite = this.views['icon'].getComponent(Sprite);
        this._animation = this.node.getComponent(Animation);
        this._mainCamera = app.combatData.heroData.node.getChildByName('mainCamera').getComponent(Camera);
        this._containerTransform = this.node.parent.getComponent(UITransform);
        this._indicatorTransform = this.node.getComponent(UITransform);
        this.cacheIndicatorBoundary();
        this._animation.off(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this._animation.on(Animation.EventType.FINISHED, this.onAnimationFinished, this);
        this._animation.stop();
        this._pointerSprite.color = Color.WHITE;
        this._frameSprite.color = Color.WHITE;
        this._iconSprite.spriteFrame = data.iconSpriteFrame;
        this.node.active = true;
        this._targetNode = data.targetNode;
        this._isBossIndicator = data.isBoss;
        this._targetNode.getWorldPosition(this._targetWorldPosition);
        this.refreshIndicator(this._targetWorldPosition);

        if (data.isBoss === true) {
            return;
        }

        this._animation.play();
    }

    protected lateUpdate() {
        if (this._targetNode === null) {
            return;
        }
        if (!this._targetNode.activeInHierarchy) {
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
        this._isBossIndicator = false;
        this._pointerNode.active = false;
        this.views['img'].active = false;
        app.objectPoolManager.recycle(ENEMY_WAVE_INDICATOR_POOL_KEY, this.node);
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
        this._pointerNode.active = isOutsideScreen;
        this.views['img'].active = isOutsideScreen;
        if (!isOutsideScreen) {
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

    /** 敌群指示动画播放完成 */
    private onAnimationFinished() {
        if (this._isBossIndicator) {
            return;
        }
        this.recycleSelf();
    }
}
