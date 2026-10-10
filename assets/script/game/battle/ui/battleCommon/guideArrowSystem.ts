import { _decorator, Camera, Node, UITransform, Vec3 } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BuildingController } from '../../../entity/building/buildingController';
import { BattleUnitRuntime, BattleUnitType } from '../../systems/unitRegistrySystem';

const { ccclass } = _decorator;

/** 引导箭头控制状态 */
export enum GuideArrowControlState {
    /** 显示引导 */
    SHOW = 'show',
    /** 隐藏引导 */
    HIDE = 'hide',
    /** 完成引导 */
    COMPLETE = 'complete',
    /** 恢复引导 */
    RESUME = 'resume',
}

/** 引导箭头注册配置 */
export interface GuideArrowRegisterConfig {
    /** 引导唯一键 */
    guideKey: string;
    /** 目标建筑编号 */
    targetBuildingId: number;
    /** 对应箭头节点名称 */
    arrowNodeName: string;
}

/** 引导箭头控制事件 */
export interface GuideArrowControlEvent {
    /** 引导唯一键 */
    guideKey: string;
    /** 控制状态 */
    state: GuideArrowControlState;
}

/** 单个引导箭头运行时 */
interface GuideArrowRuntime {
    /** 引导唯一键 */
    guideKey: string;
    /** 目标建筑编号 */
    targetBuildingId: number;
    /** 箭头节点 */
    arrowNode: Node;
    /** 箭头图片旋转节点 */
    arrowImageNode: Node;
    /** 箭头尺寸组件 */
    arrowTransform: UITransform;
    /** 当前目标建筑控制器 */
    targetController: BuildingController;
    /** 当前目标节点 */
    targetNode: Node;
    /** 目标搜索累计时间 */
    targetSearchElapsed: number;
    /** 是否手动隐藏 */
    isHidden: boolean;
}

@ccclass('GuideArrowSystem')
export class GuideArrowSystem extends BaseWindow {
    /** 目标搜索间隔 */
    private _targetSearchInterval: number = 0.2;

    /** 箭头边缘留白 */
    private _edgePadding: number = 48;

    /** 箭头图片朝向修正角度 */
    private _imageRotationOffset: number = -90;

    /** 活动范围尺寸组件 */
    private _guideArrowRangeTransform: UITransform = null;

    /** 主相机 */
    private _mainCamera: Camera = null;

    /** 引导运行时列表 */
    private _guideRuntimeList: GuideArrowRuntime[] = [];

    /** 英雄世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 目标世界坐标缓存 */
    private _targetWorldPosition: Vec3 = new Vec3();

    /** 目标投影本地坐标缓存 */
    private _targetLocalPosition: Vec3 = new Vec3();

    /** 箭头裁切后本地坐标缓存 */
    private _clampedLocalPosition: Vec3 = new Vec3();

    constructor() {
        super();
    }

    public initUI(data?: GuideArrowRegisterConfig[]) {
        super.initUI(data);
        this.initGuideArrowRangeNode();
        this.initGuideArrowConfigList(data);
        this.addListener();
    }

    /** 初始化箭头活动范围节点缓存 */
    private initGuideArrowRangeNode() {
        this._guideArrowRangeTransform = this.node.getComponent(UITransform);
    }

    /** 初始化引导箭头配置列表 */
    private initGuideArrowConfigList(configList?: GuideArrowRegisterConfig[]) {
        this._guideRuntimeList = [];
        if (configList === undefined) {
            return;
        }

        for (let i = 0; i < configList.length; i++) {
            this.registerGuideArrow(configList[i]);
        }
    }

    /** 添加监听 */
    private addListener() {
        app.notification.on(AppEventType.GUIDE_ARROW_CONTROL_EVENT, this.onGuideArrowControl, this);
    }

    /** 注册单个引导箭头 */
    private registerGuideArrow(config: GuideArrowRegisterConfig) {
        /** 当前箭头节点 */
        const arrowNode = this.node.getChildByName(config.arrowNodeName);
        /** 当前箭头图片节点 */
        const arrowImageNode = arrowNode.getChildByName('img');
        /** 当前箭头尺寸组件 */
        const arrowTransform = arrowNode.getComponent(UITransform);
        /** 当前箭头运行时 */
        const guideRuntime: GuideArrowRuntime = {
            guideKey: config.guideKey,
            targetBuildingId: config.targetBuildingId,
            arrowNode: arrowNode,
            arrowImageNode: arrowImageNode,
            arrowTransform: arrowTransform,
            targetController: null,
            targetNode: null,
            targetSearchElapsed: this._targetSearchInterval,
            isHidden: false,
        };
        guideRuntime.arrowNode.active = false;
        this._guideRuntimeList.push(guideRuntime);
    }

    protected update(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }

        this.ensureMainCameraReady();
        if (this._mainCamera === null) {
            return;
        }

        for (let i = 0; i < this._guideRuntimeList.length; i++) {
            this.updateSingleGuideArrow(this._guideRuntimeList[i], dt);
        }
    }

    /** 更新单个引导箭头 */
    private updateSingleGuideArrow(guideRuntime: GuideArrowRuntime, dt: number) {
        this.trySearchTarget(guideRuntime, dt);
        if (!this.isGuideTargetValid(guideRuntime)) {
            if (!this.isGuideTargetValid(guideRuntime)) {
                guideRuntime.arrowNode.active = false;
                return;
            }
        }

        if (guideRuntime.isHidden) {
            guideRuntime.arrowNode.active = false;
            return;
        }

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(guideRuntime.targetNode, this._targetWorldPosition);
        this._mainCamera.convertToUINode(this._targetWorldPosition, this.node, this._targetLocalPosition);
        this.refreshGuideArrowDisplay(guideRuntime);
    }

    /** 确保主相机已就绪 */
    private ensureMainCameraReady() {
        if (this._mainCamera !== null) {
            return;
        }

        /** 英雄节点 */
        const heroNode = app.combatData.heroData.node;
        if (heroNode === null) {
            return;
        }

        /** 主相机节点 */
        const cameraNode = heroNode.getChildByName('mainCamera');
        this._mainCamera = cameraNode.getComponent(Camera);
    }

    /** 尝试搜索目标 */
    private trySearchTarget(guideRuntime: GuideArrowRuntime, dt: number) {
        guideRuntime.targetSearchElapsed += dt;
        if (guideRuntime.targetSearchElapsed < this._targetSearchInterval) {
            return;
        }

        guideRuntime.targetSearchElapsed = 0;
        this.findTargetBuildingController(guideRuntime);
    }

    /** 查找目标建筑控制器 */
    private findTargetBuildingController(guideRuntime: GuideArrowRuntime) {
        /** 建筑运行时列表 */
        const buildingRuntimeList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.BUILDING);
        /** 英雄节点 */
        const heroNode = app.combatData.heroData.node;
        /** 最近目标控制器 */
        let nearestController: BuildingController = null;
        /** 最近目标节点 */
        let nearestNode: Node = null;
        /** 最近距离平方 */
        let nearestDistanceSqr: number = Number.MAX_VALUE;

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this._heroWorldPosition);
        for (let i = 0; i < buildingRuntimeList.length; i++) {
            /** 当前建筑运行时 */
            const buildingRuntime = buildingRuntimeList[i] as BattleUnitRuntime;
            /** 当前建筑控制器 */
            const buildingController = buildingRuntime.controller as BuildingController;
            if (buildingController.buildingId !== guideRuntime.targetBuildingId) {
                continue;
            }
            if (buildingController.capturePoint !== null && buildingController.capturePoint.isFinished) {
                continue;
            }

            /** 当前建筑节点 */
            const buildingNode = buildingRuntime.node;
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(buildingNode, this._targetWorldPosition);
            /** 当前横向偏移 */
            const offsetX = this._targetWorldPosition.x - this._heroWorldPosition.x;
            /** 当前纵向偏移 */
            const offsetY = this._targetWorldPosition.y - this._heroWorldPosition.y;
            /** 当前距离平方 */
            const distanceSqr = offsetX * offsetX + offsetY * offsetY;
            // 范围内正在修复的方尖碑无需箭头，其他目标继续独立引导。
            if (buildingController.capturePoint !== null && distanceSqr <= buildingController.buildingData.ring * buildingController.buildingData.ring) {
                continue;
            }
            if (distanceSqr >= nearestDistanceSqr) {
                continue;
            }

            nearestDistanceSqr = distanceSqr;
            nearestController = buildingController;
            nearestNode = buildingNode;
        }

        guideRuntime.targetController = nearestController;
        guideRuntime.targetNode = nearestNode;
    }

    /** 当前引导目标是否有效 */
    private isGuideTargetValid(guideRuntime: GuideArrowRuntime) {
        if (guideRuntime.targetController === null) {
            return false;
        }
        if (guideRuntime.targetNode === null) {
            return false;
        }
        if (!guideRuntime.targetNode.isValid) {
            this.clearGuideTarget(guideRuntime);
            return false;
        }
        if (!guideRuntime.targetNode.activeInHierarchy) {
            this.clearGuideTarget(guideRuntime);
            return false;
        }
        if (guideRuntime.targetController.buildingId !== guideRuntime.targetBuildingId) {
            this.clearGuideTarget(guideRuntime);
            return false;
        }
        if (guideRuntime.targetController.capturePoint !== null
            && (guideRuntime.targetController.capturePoint.isFinished || guideRuntime.targetController.capturePoint.isCapturing)) {
            this.clearGuideTarget(guideRuntime);
            return false;
        }
        return true;
    }

    /** 刷新箭头显示 */
    private refreshGuideArrowDisplay(guideRuntime: GuideArrowRuntime) {
        /** 活动范围半宽 */
        const halfRangeWidth = this._guideArrowRangeTransform.width * 0.5;
        /** 活动范围半高 */
        const halfRangeHeight = this._guideArrowRangeTransform.height * 0.5;
        /** 箭头半宽 */
        const halfArrowWidth = guideRuntime.arrowTransform.width * 0.5;
        /** 箭头半高 */
        const halfArrowHeight = guideRuntime.arrowTransform.height * 0.5;
        /** 屏幕边缘可放置的最大横向距离 */
        const maxArrowX = halfRangeWidth - halfArrowWidth - this._edgePadding;
        /** 屏幕边缘可放置的最大纵向距离 */
        const maxArrowY = halfRangeHeight - halfArrowHeight - this._edgePadding;
        /** 当前横向坐标 */
        const localX = this._targetLocalPosition.x;
        /** 当前纵向坐标 */
        const localY = this._targetLocalPosition.y;
        /** 是否在屏幕范围内 */
        let isInsideRange = false;
        if (Math.abs(localX) <= halfRangeWidth) {
            if (Math.abs(localY) <= halfRangeHeight) {
                isInsideRange = true;
            }
        }

        guideRuntime.arrowNode.active = true;
        if (isInsideRange) {
            guideRuntime.arrowNode.setPosition(localX, localY, 0);
            this.refreshArrowRotation(guideRuntime, localX, localY);
            return;
        }

        /** 横向裁切比例 */
        const clampRatioByX = localX === 0 ? Number.MAX_VALUE : Math.abs(maxArrowX / localX);
        /** 纵向裁切比例 */
        const clampRatioByY = localY === 0 ? Number.MAX_VALUE : Math.abs(maxArrowY / localY);
        /** 最终裁切比例 */
        const clampRatio = Math.min(clampRatioByX, clampRatioByY);

        this._clampedLocalPosition.set(localX * clampRatio, localY * clampRatio, 0);
        guideRuntime.arrowNode.setPosition(this._clampedLocalPosition);
        this.refreshArrowRotation(guideRuntime, localX, localY);
    }

    /** 刷新箭头旋转 */
    private refreshArrowRotation(guideRuntime: GuideArrowRuntime, localX: number, localY: number) {
        if (localX === 0) {
            if (localY === 0) {
                return;
            }
        }

        /** 当前箭头角度 */
        const angle = Math.atan2(localY, localX) * 180 / Math.PI + this._imageRotationOffset;
        guideRuntime.arrowImageNode.setRotationFromEuler(0, 0, angle);
    }

    /** 处理引导箭头控制事件 */
    private onGuideArrowControl(eventData: GuideArrowControlEvent) {
        /** 当前引导运行时 */
        const guideRuntime = this.findGuideRuntimeByKey(eventData.guideKey);
        if (guideRuntime === null) {
            throw new Error(`[GuideArrowSystem] 引导键不存在: guideKey=${eventData.guideKey}`);
        }

        switch (eventData.state) {
            case GuideArrowControlState.SHOW:
            case GuideArrowControlState.RESUME:
                guideRuntime.isHidden = false;
                break;

            case GuideArrowControlState.HIDE:
                guideRuntime.isHidden = true;
                guideRuntime.arrowNode.active = false;
                break;

            case GuideArrowControlState.COMPLETE:
                guideRuntime.isHidden = false;
                guideRuntime.arrowNode.active = false;
                this.clearGuideTarget(guideRuntime);
                break;

            default:
                throw new Error(`[GuideArrowSystem] 不支持的引导控制状态: state=${eventData.state}`);
        }
    }

    /** 按键查找引导运行时 */
    private findGuideRuntimeByKey(guideKey: string) {
        for (let i = 0; i < this._guideRuntimeList.length; i++) {
            /** 当前引导运行时 */
            const guideRuntime = this._guideRuntimeList[i];
            if (guideRuntime.guideKey !== guideKey) {
                continue;
            }
            return guideRuntime;
        }
        return null;
    }

    /** 清理单个引导目标 */
    private clearGuideTarget(guideRuntime: GuideArrowRuntime) {
        guideRuntime.targetController = null;
        guideRuntime.targetNode = null;
        guideRuntime.targetSearchElapsed = this._targetSearchInterval;
    }

}
