import { _decorator, Animation, isValid, Node, sp, UITransform, Vec3 } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import type { BuildingController } from './buildingController';
import type { SideQuestRules } from '../../battle/systems/battleSideQuestSystem';

const { ccclass } = _decorator;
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
    /** 本座方尖碑已触发的敌群阶段，零到二分别对应未触发、第一档和第二档 */
    private _repairWaveStage: number = 0;
    /** 初始化时缓存的支线修复刷怪配置 */
    private _sideQuestRules: SideQuestRules = null;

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
    /** 对象池方尖碑骨骼组件，生成时缓存 */
    private _steleSkeleton: sp.Skeleton = null;

    /** 当前游戏是否暂停 */
    private _isGamePaused: boolean = false;

    /** 方尖碑 Spine 恢复播放倍率 */
    private _steleResumeTimeScale: number = 1;

    constructor() {
        super();
        this.views['captureRingImage'] = null;
    }

    public initUI(data?: BuildingController) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data: BuildingController) {
        this.buildingController = data;
        this._isGamePaused = !app.commonModel.gameStatus;
        app.notification.on(AppEventType.GAME_PAUSE, this.pauseSteleAnimation, this);
        app.notification.on(AppEventType.GAME_START, this.resumeSteleAnimation, this);
        this.initCaptureConfig();
    }

    /** 初始化占点配置 */
    private initCaptureConfig() {
        this._sideQuestRules = app.dataConfig.getTable<Record<string, SideQuestRules>>('sideQuestRules')['1'];
        this._ringRadius = Number(this.buildingController.buildingData.ring);
        if (!Number.isFinite(this._ringRadius) || this._ringRadius <= 0) {
            throw new Error(`[CapturePointBuilding] 占点圈半径非法: buildingId=${this.buildingController.buildingId}, ring=${this.buildingController.buildingData.ring}`);
        }

        this._captureDuration = Number(this.buildingController.buildingData.captureDuration);
        if (!Number.isFinite(this._captureDuration) || this._captureDuration <= 0) {
            throw new Error(`[CapturePointBuilding] 占点时长非法: buildingId=${this.buildingController.buildingId}, captureDuration=${this.buildingController.buildingData.captureDuration}`);
        }

        this._captureElapsedTime = this.buildingController.captureSeconds;
        this._repairWaveStage = this.buildingController.repairWaveStage;
        this._ringImageNode = this.views['captureRingImage'];
        this._ringImageTransform = this._ringImageNode.getComponent(UITransform);
        /** 占点圈显示直径 */
        const ringDiameter = this._ringRadius * 2;
        this._ringImageTransform.setContentSize(ringDiameter, ringDiameter);
        this.spawnStele().catch(error => console.error('[CapturePointBuilding] 方尖碑视觉生成失败', error));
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

        if (this._isCapturing) {
            this._isCapturing = false;
            if (this._captureElapsedTime === 0) {
                app.notification.emit(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT, this.node);
            }
        }
        // 离开范围后每秒回退0.5点，返回范围后从剩余进度继续修复。
        if (this._captureElapsedTime > 0) {
            this._captureElapsedTime = Math.max(0, this._captureElapsedTime - app.combatData.battleTimeSystem.deltaSeconds * 0.5);
            this.syncRepairAnimation();
            if (this._captureElapsedTime > 0) {
                app.notification.emit(AppEventType.UPDATE_CAPTURE_PROGRESS_EVENT, this._captureElapsedTime / this._captureDuration, this.node);
            } else {
                app.notification.emit(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT, this.node);
            }
        }
    }

    /** 更新占点进度 */
    private updateCaptureProgress(dt: number) {
        if (!this._isCapturing) {
            this._isCapturing = true;
            if (this.buildingController.mapDropLifeController !== null) {
                this.buildingController.mapDropLifeController.pauseRecycleTimer();
            }
            this.playSteleRepairAnimation();

        }

        this._captureElapsedTime = Math.min(this._captureDuration, this._captureElapsedTime + dt);
        this.triggerRepairWaves();
        this.syncRepairAnimation();
        app.notification.emit(
            AppEventType.UPDATE_CAPTURE_PROGRESS_EVENT,
            this._captureElapsedTime / this._captureDuration, this.node,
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
        app.notification.emit(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT, this.node);

        if (isSuccess) {
            app.taskSystem.recordTaskProgressByAdd('capturePoint', 'all', 1);
            this.playSteleCompleteAnimation();
            app.notification.emit(AppEventType.BATTLE_OBELISK_REPAIRED, this.buildingController.battleQuestInstanceId);
            return;
        }

        // 任务可能在方尖碑异步生成完成前超时。
        if (this._steleNode !== null) {
            this.recycleStele();
        }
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
        if (this._isFinished || !isValid(this.node, true)) {
            app.objectPoolManager.recycle(STELE_POOL_KEY, steleNode);
            return;
        }
        steleNode.active = true;
        steleNode.setWorldPosition(this._captureCenterWorldPosition);
        this._steleNode = steleNode;
        this._steleSkeleton = steleNode.getComponentInChildren(sp.Skeleton);
        this.initSteleAnimation();
        this.playSteleRepairAnimation();
        this.syncRepairAnimation();
        this._steleSkeleton.node.active = true;
        app.combatData.sorting2DSystem.markSiblingOrderDirty(this.node);
    }

    /** 支线超时后结束修复并移除方尖碑 */
    public expireCapture() {
        this.finishCapture(false);
    }

    /** 直接按当前位置判断修复范围，避免倒计时依赖组件更新顺序 */
    public get isPlayerInRange() {
        return Vec3.squaredDistance(this.node.worldPosition, app.combatData.heroData.node.worldPosition) <= this._ringRadius * this._ringRadius;
    }

    /** 初始化对象池取出的方尖碑动画 */
    private initSteleAnimation() {
        const steleAnimation = this._steleNode.getComponent(Animation);
        steleAnimation.off(Animation.EventType.FINISHED, this.onSteleCompleteAnimationFinished, this);
        steleAnimation.stop();

        const steleSkeleton = this._steleSkeleton;
        steleSkeleton.color.set(255, 255, 255, 255);
        this._steleResumeTimeScale = 1;
        steleSkeleton.timeScale = this._isGamePaused ? 0 : this._steleResumeTimeScale;
        steleSkeleton.setAnimation(0, STELE_DAMAGED_ANIMATION_NAME, true);
    }

    /** 播放方尖碑修复动画 */
    private playSteleRepairAnimation() {
        const steleSkeleton = this._steleSkeleton;
        this._steleResumeTimeScale = STELE_REPAIR_ANIMATION_DURATION / this._captureDuration;
        steleSkeleton.timeScale = 0;
        steleSkeleton.setAnimation(0, STELE_REPAIR_ANIMATION_NAME, false);
    }

    /** 将修复动画定位到实际进度，支持返回范围续修及离开倒退 */
    private syncRepairAnimation() {
        /** 当前方尖碑骨骼动画 */
        const skeleton = this._steleSkeleton;
        skeleton.getCurrent(0).trackTime = STELE_REPAIR_ANIMATION_DURATION * this._captureElapsedTime / this._captureDuration;
    }

    /** 按配置进度追加敌群，第二档使用事件触发时锁定的组数，回退不重复触发。 */
    private triggerRepairWaves() {
        if (this._repairWaveStage < 1 && this._captureElapsedTime >= this._sideQuestRules.obeliskFirstWaveTime) {
            this._repairWaveStage = 1;
            app.combatData.enemySpawnSystems.spawnObeliskWolfClusters(this._sideQuestRules.obeliskFirstWaveClusters);
        }
        if (this._repairWaveStage < 2 && this._captureElapsedTime >= this._sideQuestRules.obeliskSecondWaveTime) {
            this._repairWaveStage = 2;
            if (this.buildingController.repairSecondWaveClusters > 0) {
                app.combatData.enemySpawnSystems.spawnObeliskWolfClusters(this.buildingController.repairSecondWaveClusters);
            }
        }
    }

    /** 已触发敌群阶段，进度回退时仍保留并参与存档 */
    public get repairWaveStage() { return this._repairWaveStage; }

    /** 当前累计修复秒数 */
    public get captureSeconds() { return this._captureElapsedTime; }

    /** 是否已经修复完成 */
    public get isFinished() { return this._isFinished; }

    /** 当前玩家是否正在范围内修复 */
    public get isCapturing() { return this._isCapturing && !this._isFinished; }

    /** 场景销毁时同步清理独立挂载的方尖碑视觉 */
    protected onDestroy() {
        app.notification.emit(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT, this.node);
        if (this._steleNode !== null && this._steleNode.isValid) {
            this.recycleStele();
        }
        super.onDestroy();
    }

    /** 播放方尖碑占领完成动画 */
    private playSteleCompleteAnimation() {
        const steleSkeleton = this._steleSkeleton;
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

        const steleSkeleton = this._steleSkeleton;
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

        const steleSkeleton = this._steleSkeleton;
        if (!this._isFinished) {
            steleSkeleton.timeScale = 0;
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
        this._steleSkeleton = null;
    }

    /** 结束占领圈建筑生命周期 */
    private finishCaptureBuildingLife() {
        if (this.buildingController.mapDropLifeController !== null) {
            this.buildingController.mapDropLifeController.finishRecycle();
            return;
        }
        this.buildingController.destroyBuilding();
    }
}
