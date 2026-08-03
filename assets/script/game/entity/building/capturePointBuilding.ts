import { _decorator, Animation, Node, sp, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import type { BuildingController } from './buildingController';
import { GuideArrowControlEvent, GuideArrowControlState } from '../../battle/ui/battleCommon/guideArrowSystem';
const { ccclass } = _decorator;

/** 占点圈引导键 */
const CAPTURE_GUIDE_KEY = 'capture_1099';

/** 方尖碑对象池键 */
const STELE_POOL_KEY = 'stele';

/** 方尖碑破损动画名称 */
const STELE_DAMAGED_ANIMATION_NAME = 'damaged';

/** 方尖碑修复动画名称 */
const STELE_REPAIR_ANIMATION_NAME = 'Repair';

/** 方尖碑修复动画原始时长秒数 */
const STELE_REPAIR_ANIMATION_DURATION = 1.3;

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

    /** 当前方尖碑节点 */
    private _steleNode: Node = null;

    /** 当前游戏是否暂停 */
    private _isGamePaused: boolean = false;

    /** 方尖碑 Spine 恢复播放倍率 */
    private _steleResumeTimeScale: number = 1;

    /** 当前占点视觉是否因离屏裁剪而隐藏 */
    private _isVisualCulled: boolean = false;

    constructor() {
        super();
    }

    public initUI(data?: BuildingController) {
        super.initUI();
        this.addListener(data);
    }

    public addListener(data?: BuildingController) {
        this.buildingController = data;
        this._isGamePaused = !app.commonModel.gameStatus;
        app.notification.on(AppEventType.GAME_PAUSE, this.pauseSteleAnimation, this);
        app.notification.on(AppEventType.GAME_START, this.resumeSteleAnimation, this);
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
        void this.spawnStele();
    }

    update() {
        if (this._isFinished) {
            return;
        }
        if (this._steleNode === null) {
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
            this.setVisualCulled(false);
            this._isCapturing = true;
            if (this.buildingController.mapDropLifeController !== null) {
                this.buildingController.mapDropLifeController.pauseRecycleTimer();
            }
            this.playSteleRepairAnimation();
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
            app.taskSystem.recordTaskProgressByAdd('capturePoint', 'all', 1);
            this.playSteleCompleteAnimation();
            app.notification.emit(AppEventType.TRIGGER_REWARD_THREE_EVENT, '占领奖励');
            return;
        }

        this.recycleStele();
        this.finishCaptureBuildingLife();
    }

    /** 生成占领圈方尖碑 */
    private async spawnStele() {
        this.node.getWorldPosition(this._captureCenterWorldPosition);
        const steleNode = await app.objectPoolManager.spawnAndInit(
            STELE_POOL_KEY,
            undefined,
            app.combatData.worldRoot.entityRoot,
            this._captureCenterWorldPosition,
        );
        /** 异步取出期间占领圈已销毁 */
        if (!this.node.isValid) {
            app.objectPoolManager.recycle(STELE_POOL_KEY, steleNode);
            return;
        }
        steleNode.active = true;
        steleNode.setWorldPosition(this._captureCenterWorldPosition);
        this._steleNode = steleNode;
        this.initSteleAnimation();
        this._steleNode.getChildByName('img').active = !this._isVisualCulled;
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    /** 设置占点圈与方尖碑视觉节点的离屏裁剪状态 */
    public setVisualCulled(isVisualCulled: boolean) {
        if (this._isCapturing) {
            isVisualCulled = false;
        }
        if (this._isVisualCulled === isVisualCulled) {
            return;
        }
        this._isVisualCulled = isVisualCulled;
        this._ringImageNode.active = !isVisualCulled;
        if (this._steleNode !== null) {
            this._steleNode.getChildByName('img').active = !isVisualCulled;
        }
    }

    /** 初始化对象池取出的方尖碑动画 */
    private initSteleAnimation() {
        const steleAnimation = this._steleNode.getComponent(Animation);
        steleAnimation.off(Animation.EventType.FINISHED, this.onSteleCompleteAnimationFinished, this);
        steleAnimation.stop();

        const steleSkeleton = this._steleNode.getChildByName('img').getComponent(sp.Skeleton);
        steleSkeleton.color.set(255, 255, 255, 255);
        this._steleResumeTimeScale = 1;
        steleSkeleton.timeScale = this._isGamePaused ? 0 : this._steleResumeTimeScale;
        steleSkeleton.setAnimation(0, STELE_DAMAGED_ANIMATION_NAME, true);
    }

    /** 播放方尖碑修复动画 */
    private playSteleRepairAnimation() {
        const steleSkeleton = this._steleNode.getChildByName('img').getComponent(sp.Skeleton);
        this._steleResumeTimeScale = STELE_REPAIR_ANIMATION_DURATION / this._captureDuration;
        steleSkeleton.timeScale = this._isGamePaused ? 0 : this._steleResumeTimeScale;
        steleSkeleton.setAnimation(0, STELE_REPAIR_ANIMATION_NAME, false);
    }

    /** 播放方尖碑占领完成动画 */
    private playSteleCompleteAnimation() {
        const steleSkeleton = this._steleNode.getChildByName('img').getComponent(sp.Skeleton);
        steleSkeleton.timeScale = 0;

        const steleAnimation = this._steleNode.getComponent(Animation);
        steleAnimation.off(Animation.EventType.FINISHED, this.onSteleCompleteAnimationFinished, this);
        steleAnimation.on(Animation.EventType.FINISHED, this.onSteleCompleteAnimationFinished, this);
        steleAnimation.play();
        if (this._isGamePaused) {
            steleAnimation.pause();
        }
    }

    /** 暂停方尖碑动画 */
    private pauseSteleAnimation() {
        this._isGamePaused = true;
        if (this._steleNode === null) {
            return;
        }

        const steleSkeleton = this._steleNode.getChildByName('img').getComponent(sp.Skeleton);
        if (steleSkeleton.timeScale > 0) {
            this._steleResumeTimeScale = steleSkeleton.timeScale;
        }
        steleSkeleton.timeScale = 0;

        const steleAnimation = this._steleNode.getComponent(Animation);
        steleAnimation.pause();
    }

    /** 恢复方尖碑动画 */
    private resumeSteleAnimation() {
        this._isGamePaused = false;
        if (this._steleNode === null) {
            return;
        }

        const steleSkeleton = this._steleNode.getChildByName('img').getComponent(sp.Skeleton);
        if (!this._isFinished) {
            steleSkeleton.timeScale = this._steleResumeTimeScale;
        }

        const steleAnimation = this._steleNode.getComponent(Animation);
        steleAnimation.resume();
    }

    /** 方尖碑占领完成动画结束 */
    private onSteleCompleteAnimationFinished() {
        this.recycleStele();
        this.finishCaptureBuildingLife();
    }

    /** 回收方尖碑 */
    private recycleStele() {
        const steleAnimation = this._steleNode.getComponent(Animation);
        steleAnimation.off(Animation.EventType.FINISHED, this.onSteleCompleteAnimationFinished, this);
        app.objectPoolManager.recycle(STELE_POOL_KEY, this._steleNode);
        this._steleNode = null;
    }

    /** 结束占领圈建筑生命周期 */
    private finishCaptureBuildingLife() {
        if (this.buildingController.mapDropLifeController !== null) {
            this.buildingController.mapDropLifeController.finishRecycle();
            return;
        }
        this.buildingController.destroyBuilding();
    }

    protected onDestroy() {
        app.notification.off(AppEventType.GAME_PAUSE, this.pauseSteleAnimation, this);
        app.notification.off(AppEventType.GAME_START, this.resumeSteleAnimation, this);
        if (this._steleNode !== null) {
            this.recycleStele();
        }
        super.onDestroy();
    }
}
