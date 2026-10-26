import { _decorator, Camera, Node, Tween, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { evaluateTreasureLocation, TreasureLocationProfile, TreasureLocationTarget } from '../../systems/treasureLocationData';

/** Cocos 组件注册器 */
const { ccclass } = _decorator;

/** 一次定位播放请求，同批多个目标共用一个实例顺序提示 */
export interface TreasureLocationPlayData {
    /** 本次使用的完整来源配置 */
    profile: TreasureLocationProfile;
    /** 按距离排序的宝箱记录 */
    targets: TreasureLocationTarget[];
    /** 异步加载或播放期间目标是否仍有效 */
    isCurrent: () => boolean;
    /** 加载结束后确认查询位置与宝箱集合仍是最新的 */
    canStart: () => boolean;
}

/** 宝箱声纳提示，只负责坐标换算与一次性动画 */
@ccclass('TreasureLocationIndicator')
export class TreasureLocationIndicator extends BaseWindow {
    /** 位移与整体展开节点 */
    private _root: Node;
    /** 弧线图片节点 */
    private _bg: Node;
    /** 图标容器节点 */
    private _icon: Node;
    /** 同时控制图标与弧线的透明度 */
    private _opacity: UIOpacity;
    /** 动画节点原始缩放 */
    private _rootScale = new Vec3();
    /** 弧线原始缩放，纵向比例始终保持不变 */
    private _bgScale = new Vec3();
    /** 图标原始旋转，用于保持屏幕正向 */
    private _iconAngle = 0;
    /** 本次请求 */
    private _data: TreasureLocationPlayData = null;
    /** 正在播放的目标序号 */
    private _targetIndex = 0;
    /** 世界转界面坐标复用缓存 */
    private readonly _world = new Vec3();
    /** 玩家投影后的坐标 */
    private readonly _playerUi = new Vec3();
    /** 目标投影后的坐标 */
    private readonly _targetUi = new Vec3();
    /** 贴边动画终点缓存 */
    private readonly _edge = new Vec3();
    /** 界面容器的实际中心 */
    private readonly _center = new Vec3();
    /** 中心至边缘展开时间 */
    private readonly _moveDuration = 0.5;
    /** 到边缘后的短暂停留时间 */
    private readonly _holdDuration = 0.25;
    /** 轻微呼吸时间 */
    private readonly _breatheDuration = 0.25;
    /** 最后淡出时间 */
    private readonly _fadeDuration = 0.5;
    /** 与屏幕边缘保留的基础距离 */
    private readonly _safeMargin = 24;

    constructor() {
        super();
        this.views['root'] = null;
    }

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 沿固定层级缓存节点并保留美术预设比例 */
    private addListener() {
        this._root = this.views['root'];
        this._bg = this._root.getChildByName('bg');
        this._icon = this._root.getChildByName('icon');
        this._opacity = this._root.getComponent(UIOpacity);
        this._rootScale.set(this._root.scale);
        this._bgScale.set(this._bg.scale);
        this._iconAngle = this._icon.eulerAngles.z;
        this.node.setPosition(0, 0, 0);
        this.node.setScale(1, 1, 1);
        app.notification.on(AppEventType.GAME_PAUSE, this.pauseAnimation, this);
        app.notification.on(AppEventType.GAME_START, this.resumeAnimation, this);
        this.stop();
    }

    /** 新请求停止旧动画，始终复用当前实例 */
    public play(data: TreasureLocationPlayData) {
        this.stop();
        this._data = data;
        this._targetIndex = 0;
        this.playNext();
    }

    /** 一份实例顺序展示最近的若干宝箱，默认数量为一 */
    private playNext() {
        if (this._targetIndex >= this._data.targets.length || !this._data.isCurrent()) {
            this.stop();
            return;
        }
        /** 当前提示宝箱 */
        const target = this._data.targets[this._targetIndex++];
        /** 玩家实时世界坐标 */
        const player = app.combatData.heroData.node.worldPosition;
        /** 实时横向距离 */
        const dx = target.x - player.x;
        /** 实时纵向距离 */
        const dy = target.y - player.y;
        /** 当前真实距离 */
        const distance = Math.sqrt(dx * dx + dy * dy);
        if (distance > this._data.profile.maxDistance || distance === 0) {
            this.playNext();
            return;
        }
        /** 当前距离对应的宽度与偏差上限 */
        const precision = evaluateTreasureLocation(distance, this._data.profile);
        this._bg.setScale(precision.bgScaleX, this._bgScale.y, this._bgScale.z);
        /** 玩家主相机，世界坐标先转成当前 UI 容器坐标 */
        const camera = app.combatData.heroData.node.getChildByName('mainCamera').getComponent(Camera);
        camera.convertToUINode(player, this.node, this._playerUi);
        this._world.set(target.x, target.y, player.z);
        camera.convertToUINode(this._world, this.node, this._targetUi);
        /** 弧线实际尺寸 */
        const bgTransform = this._bg.getComponent(UITransform);
        /** 按当前图片宽高保守限制偏差，避免真实方向偏出弧线 */
        const visualError = Math.atan2(bgTransform.width * precision.bgScaleX * 0.5,
            bgTransform.height * Math.abs(this._bgScale.y) + Math.abs(this._bg.position.y)) * 180 / Math.PI * 0.5;
        /** 每次提示只采样一次的随机偏转角度 */
        const offset = (Math.random() * 2 - 1) * Math.min(precision.maxErrorDeg, visualError);
        /** UI 平面中的提示方位 */
        const angle = Math.atan2(this._targetUi.y - this._playerUi.y, this._targetUi.x - this._playerUi.x) + offset * Math.PI / 180;
        /** 当前资源以顶边为基准，弧线向屏幕内展开 */
        const rootAngle = angle * 180 / Math.PI - 90;
        this._root.setRotationFromEuler(0, 0, rootAngle);
        this._icon.setRotationFromEuler(0, 0, this._iconAngle - rootAngle);
        this.calculateEdge(angle, rootAngle * Math.PI / 180);
        this.node.active = true;
        this._root.setPosition(this._center);
        this._root.setScale(0, 0, 0);
        this._opacity.opacity = 0;
        tween(this._root)
            .parallel(
                tween(this._root).to(this._moveDuration, { position: this._edge.clone() }, { easing: 'cubicOut' }),
                tween(this._root).to(this._moveDuration, { scale: this._rootScale.clone() }, { easing: 'sineOut' }),
            ).start();
        tween(this._opacity)
            .to(this._moveDuration, { opacity: 255 }, { easing: 'sineOut' })
            .delay(this._holdDuration)
            .to(this._breatheDuration, { opacity: 210 }, { easing: 'sineInOut' })
            .to(this._fadeDuration, { opacity: 0 }, { easing: 'sineIn' })
            .call(() => this.playNext())
            .start();
    }

    /** 根据弧线旋转后的实际边界预留空间，再从中心射线求交 */
    private calculateEdge(angle: number, rotation: number) {
        /** 定位父容器的尺寸与锚点 */
        const container = this.node.parent.getComponent(UITransform);
        /** 弧线图片尺寸与锚点 */
        const bg = this._bg.getComponent(UITransform);
        /** 旋转后图标使用的保守包围半径 */
        const icon = this._icon.getComponent(UITransform);
        /** 弧线旋转余弦 */
        const cos = Math.cos(rotation);
        /** 弧线旋转正弦 */
        const sin = Math.sin(rotation);
        /** 图标的旋转后包围半径 */
        const iconRadius = Math.hypot(icon.width * this._icon.scale.x, icon.height * this._icon.scale.y)
            * Math.max(Math.abs(this._rootScale.x), Math.abs(this._rootScale.y)) * 0.5;
        /** 图标中心旋转后的横坐标 */
        const iconX = this._icon.position.x * this._rootScale.x * cos - this._icon.position.y * this._rootScale.y * sin;
        /** 图标中心旋转后的纵坐标 */
        const iconY = this._icon.position.x * this._rootScale.x * sin + this._icon.position.y * this._rootScale.y * cos;
        /** 当前表现的最小横坐标 */
        let minX = iconX - iconRadius;
        /** 当前表现的最大横坐标 */
        let maxX = iconX + iconRadius;
        /** 当前表现的最小纵坐标 */
        let minY = iconY - iconRadius;
        /** 当前表现的最大纵坐标 */
        let maxY = iconY + iconRadius;
        for (let corner = 0; corner < 4; corner++) {
            /** 弧线当前角点的局部横坐标 */
            const x = (this._bg.position.x + ((corner & 1) - bg.anchorX) * bg.width * this._bg.scale.x) * this._rootScale.x;
            /** 弧线当前角点的局部纵坐标 */
            const y = (this._bg.position.y + ((corner >> 1) - bg.anchorY) * bg.height * this._bg.scale.y) * this._rootScale.y;
            /** 旋转后的角点横坐标 */
            const rotatedX = x * cos - y * sin;
            /** 旋转后的角点纵坐标 */
            const rotatedY = x * sin + y * cos;
            minX = Math.min(minX, rotatedX);
            maxX = Math.max(maxX, rotatedX);
            minY = Math.min(minY, rotatedY);
            maxY = Math.max(maxY, rotatedY);
        }
        /** 屏幕中心在当前父容器的横坐标 */
        const centerX = container.width * (0.5 - container.anchorX);
        /** 屏幕中心在当前父容器的纵坐标 */
        const centerY = container.height * (0.5 - container.anchorY);
        this._center.set(centerX, centerY, 0);
        /** 提示射线横向分量 */
        const directionX = Math.cos(angle);
        /** 提示射线纵向分量 */
        const directionY = Math.sin(angle);
        /** 射线抵达横边的距离 */
        const xDistance = Math.abs(directionX) < 1e-8 ? Number.POSITIVE_INFINITY
            : (container.width * 0.5 - this._safeMargin - (directionX > 0 ? maxX : -minX)) / Math.abs(directionX);
        /** 射线抵达纵边的距离 */
        const yDistance = Math.abs(directionY) < 1e-8 ? Number.POSITIVE_INFINITY
            : (container.height * 0.5 - this._safeMargin - (directionY > 0 ? maxY : -minY)) / Math.abs(directionY);
        /** 实际可用的中心射线距离 */
        const edgeDistance = Math.min(xDistance, yDistance);
        if (!Number.isFinite(edgeDistance) || edgeDistance < 0) throw new Error('[TreasureLocationIndicator] 弧线尺寸超过定位容器可用范围');
        this._edge.set(centerX + directionX * edgeDistance, centerY + directionY * edgeDistance, 0);
        this.node.setPosition(0, 0, 0);
    }

    /** 目标被开启后及时停止旧提示 */
    public checkTarget() {
        if (this._data !== null && !this._data.isCurrent()) this.stop();
    }

    /** 暂停位置、缩放和透明度动画 */
    private pauseAnimation() {
        Tween.pauseAllByTarget(this._root);
        Tween.pauseAllByTarget(this._opacity);
    }

    /** 恢复同一时间轴 */
    private resumeAnimation() {
        Tween.resumeAllByTarget(this._root);
        Tween.resumeAllByTarget(this._opacity);
    }

    /** 回到可复用状态，不反复销毁节点 */
    public stop() {
        Tween.stopAllByTarget(this._root);
        Tween.stopAllByTarget(this._opacity);
        this._data = null;
        this._opacity.opacity = 0;
        this.node.active = false;
    }

    protected onDestroy() {
        this.stop();
        super.onDestroy();
    }
}
