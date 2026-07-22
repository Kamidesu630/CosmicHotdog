import { _decorator, Node, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import type { BuildingController } from './buildingController';
import { GuideArrowControlEvent, GuideArrowControlState } from '../../battle/ui/battleCommon/guideArrowSystem';
const { ccclass } = _decorator;

/** 占点圈引导键 */
const CAPTURE_GUIDE_KEY = 'capture_1099';

@ccclass('CapturePointBuilding')
export class CapturePointBuilding extends BaseWindow {
    /** 建筑控制器 */
    public buildingController: BuildingController = null;

    /** 占点圈视觉节点 */
    private _ringImageNode: Node = null;

    /** 占点圈视觉尺寸组件 */
    private _ringImageTransform: UITransform = null;

    /** 占点半径 */
    private _ringRadius: number = 0;

    /** 占点完成所需时长 */
    private _captureDuration: number = 0;

    /** 当前占点累计时间 */
    private _captureElapsedTime: number = 0;

    /** 是否已开始占点 */
    private _isCapturing: boolean = false;

    /** 是否已结束流程 */
    private _isFinished: boolean = false;

    /** 英雄世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    /** 占点中心世界坐标缓存 */
    private _captureCenterWorldPosition: Vec3 = new Vec3();

    constructor() {
        super();
    }

    public initUI(data?: BuildingController) {
        super.initUI();
        this.addListener(data);
    }

    public addListener(data?: BuildingController) {
        this.buildingController = data;
        this.initCaptureConfig();
    }

    /** 初始化占点配置 */
    private initCaptureConfig() {
        this._ringRadius = Number(this.buildingController.buildingData.ring);
        if (!Number.isFinite(this._ringRadius) || this._ringRadius <= 0) {
            throw new Error(`[CapturePointBuilding] 占点圈半径非法: buildingId=${this.buildingController.buildingId}, ring=${this.buildingController.buildingData.ring}`);
        }

        this._captureDuration = Number(this.buildingController.buildingData.captureDuration);
        if (!Number.isFinite(this._captureDuration) || this._captureDuration <= 0) {
            throw new Error(`[CapturePointBuilding] 占点时长非法: buildingId=${this.buildingController.buildingId}, captureDuration=${this.buildingController.buildingData.captureDuration}`);
        }

        this._ringImageNode = this.node.getChildByName('img');
        this._ringImageTransform = this._ringImageNode.getComponent(UITransform);
        const ringDiameter = this._ringRadius * 2;
        this._ringImageTransform.setContentSize(ringDiameter, ringDiameter);
    }

    update() {
        if (this._isFinished) {
            return;
        }
        if (!app.commonModel.gameStatus) {
            return;
        }

        const heroNode = app.combatData.heroData.node;
        heroNode.getWorldPosition(this._heroWorldPosition);
        this.node.getWorldPosition(this._captureCenterWorldPosition);

        const heroDistance = Vec3.distance(this._heroWorldPosition, this._captureCenterWorldPosition);
        if (heroDistance <= this._ringRadius) {
            this.updateCaptureProgress(app.combatData.battleTimeSystem.deltaSeconds);
            return;
        }

        if (!this._isCapturing) {
            return;
        }

        this.finishCapture(false);
    }

    /** 更新占点进度 */
    private updateCaptureProgress(dt: number) {
        if (!this._isCapturing) {
            this._isCapturing = true;
            if (this.buildingController.mapDropLifeController !== null) {
                this.buildingController.mapDropLifeController.pauseRecycleTimer();
            }
            /** 引导箭头控制事件 */
            const guideEventData: GuideArrowControlEvent = {
                guideKey: CAPTURE_GUIDE_KEY,
                state: GuideArrowControlState.HIDE,
            };
            app.notification.emit(AppEventType.GUIDE_ARROW_CONTROL_EVENT, guideEventData);
            app.notification.emit(AppEventType.SHOW_CAPTURE_PROGRESS_EVENT);
        }

        this._captureElapsedTime += dt;
        app.notification.emit(
            AppEventType.UPDATE_CAPTURE_PROGRESS_EVENT,
            this._captureElapsedTime / this._captureDuration,
        );
        if (this._captureElapsedTime < this._captureDuration) {
            return;
        }

        this.finishCapture(true);
    }

    /** 结束占点流程 */
    private finishCapture(isSuccess: boolean) {
        if (this._isFinished) {
            return;
        }
        this._isFinished = true;
        /** 引导箭头控制事件 */
        const guideEventData: GuideArrowControlEvent = {
            guideKey: CAPTURE_GUIDE_KEY,
            state: GuideArrowControlState.COMPLETE,
        };
        app.notification.emit(AppEventType.GUIDE_ARROW_CONTROL_EVENT, guideEventData);
        app.notification.emit(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT);

        if (isSuccess) {
            app.notification.emit(AppEventType.TRIGGER_REWARD_THREE_EVENT, '占领奖励');
        }

        if (this.buildingController.mapDropLifeController !== null) {
            this.buildingController.mapDropLifeController.finishRecycle();
            return;
        }

        this.buildingController.destroyBuilding();
    }
}
