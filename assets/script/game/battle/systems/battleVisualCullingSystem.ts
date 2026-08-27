import { _decorator, Camera, Node, Vec3, view } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { CapturePointBuilding } from '../../entity/building/capturePointBuilding';
import { UnitController } from '../../entity/unit/unitController';
import { UnitStatus } from '../../entity/unit/unitStatus';

const { ccclass } = _decorator;

/**
 * 战斗单位视觉裁剪系统
 *
 * 用途
 * - 暂停远离玩家且处于主镜头外的单位表现节点；
 * - 隐藏镜头外的占点圈与已落地掉落物视觉节点；
 * - 单位根节点保持激活，AI、移动、碰撞等战斗逻辑继续执行；
 * - 接近玩家的远程单位提前恢复表现，避免攻击判定因表现节点暂停而延迟。
 */
@ccclass('BattleVisualCullingSystem')
export class BattleVisualCullingSystem extends BaseWindow {
    /** 裁剪检测帧间隔 */
    private readonly _checkIntervalFrame: number = 4;

    /** 镜头可视区域外扩边距 */
    private readonly _cameraPadding: number = 400;

    /** 单位表现允许暂停的最小玩家距离 */
    private readonly _visualPauseDistance: number = 600;

    /** 超出屏幕外圆周后的怪物回收距离 */
    private readonly _relocateDistanceOffset: number = 100;

    /** 当前检测帧编号 */
    private _frameIndex: number = 0;

    /** 主相机组件缓存 */
    private _mainCamera: Camera = null;

    /** 主相机世界坐标缓存 */
    private _cameraWorldPosition: Vec3 = new Vec3();

    /** 单位世界坐标缓存 */
    private _unitWorldPosition: Vec3 = new Vec3();

    /** 玩家世界坐标缓存 */
    private _heroWorldPosition: Vec3 = new Vec3();

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化视觉裁剪状态 */
    private addListener() {
        this._frameIndex = 0;
        this._mainCamera = null;
    }

    protected update() {
        this._frameIndex += 1;
        if (this._frameIndex % this._checkIntervalFrame !== 0) {
            return;
        }

        this.ensureMainCameraReady();
        this.refreshUnitVisualState();
    }

    /** 缓存主相机组件 */
    private ensureMainCameraReady() {
        if (this._mainCamera !== null) {
            return;
        }

        const heroNode = app.combatData.heroData.node;
        const cameraNode = heroNode.getChildByName('mainCamera');
        this._mainCamera = cameraNode.getComponent(Camera);
        if (this._mainCamera === null) {
            throw new Error('[BattleVisualCullingSystem] 玩家 mainCamera 节点缺少 Camera 组件');
        }
    }

    /** 刷新战斗对象的视觉节点激活状态 */
    private refreshUnitVisualState() {
        const visibleSize = view.getVisibleSize();
        const halfCameraHeight = this._mainCamera.orthoHeight * 0.5 + this._cameraPadding;
        const halfCameraWidth = halfCameraHeight * visibleSize.width / visibleSize.height;
        const visualPauseDistanceSq = this._visualPauseDistance * this._visualPauseDistance;
        const outerCircleRadius = app.combatData.enemySpawnSystems.getOuterCircleRadius();
        const relocateDistance = outerCircleRadius + this._relocateDistanceOffset;
        const relocateDistanceSq = relocateDistance * relocateDistance;
        this._mainCamera.node.getWorldPosition(this._cameraWorldPosition);
        app.combatData.heroData.node.getWorldPosition(this._heroWorldPosition);

        const unitRuntimeList = app.combatData.unitRegistrySystem.getAllUnits();
        for (let i = 0; i < unitRuntimeList.length; i++) {
            const unitRuntime = unitRuntimeList[i];
            if (unitRuntime.controller instanceof UnitController) {
                this.refreshUnitVisualStateByController(
                    unitRuntime.controller,
                    unitRuntime.node,
                    halfCameraWidth,
                    halfCameraHeight,
                    visualPauseDistanceSq,
                    relocateDistanceSq,
                );
                continue;
            }

            const capturePointBuilding = unitRuntime.node.getComponent(CapturePointBuilding);
            if (capturePointBuilding === null) {
                continue;
            }
            app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitRuntime.node, this._unitWorldPosition);
            capturePointBuilding.setVisualCulled(this.isOutsideCamera(this._unitWorldPosition, halfCameraWidth, halfCameraHeight));
        }

        const dropRuntimeList = app.combatData.dropRegistrySystem.getAllDrops();
        for (let i = 0; i < dropRuntimeList.length; i++) {
            const dropRuntime = dropRuntimeList[i];
            const dropItem = dropRuntime.dropItem;
            dropItem.setVisualCulled(this.isOutsideCamera(dropRuntime.worldPosition, halfCameraWidth, halfCameraHeight));
        }
    }

    /** 按单位控制器刷新单位表现状态 */
    private refreshUnitVisualStateByController(
        unitController: UnitController,
        unitNode: Node,
        halfCameraWidth: number,
        halfCameraHeight: number,
        visualPauseDistanceSq: number,
        relocateDistanceSq: number,
    ) {
        if (unitController.campId !== 2 || unitController.unitType === 'boss' || unitController.getCurrentStatus() === UnitStatus.DIE) {
            unitController.setVisualCulled(false);
            return;
        }

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitNode, this._unitWorldPosition);
        let heroOffsetX = this._unitWorldPosition.x - this._heroWorldPosition.x;
        let heroOffsetY = this._unitWorldPosition.y - this._heroWorldPosition.y;
        let heroDistanceSq = heroOffsetX * heroOffsetX + heroOffsetY * heroOffsetY;
        if (heroDistanceSq > relocateDistanceSq) {
            const relocateWorldPosition = app.combatData.enemySpawnSystems.findOuterCircleWalkableWorldPosition(unitController.unitStats.size);
            if (relocateWorldPosition !== null) {
                unitController.unitMove.teleportToWorldPosition(relocateWorldPosition);
                this._unitWorldPosition.set(relocateWorldPosition);
                heroOffsetX = this._unitWorldPosition.x - this._heroWorldPosition.x;
                heroOffsetY = this._unitWorldPosition.y - this._heroWorldPosition.y;
                heroDistanceSq = heroOffsetX * heroOffsetX + heroOffsetY * heroOffsetY;
            }
        }

        const isFarEnough = heroDistanceSq > visualPauseDistanceSq;
        unitController.setVisualCulled(
            this.isOutsideCamera(this._unitWorldPosition, halfCameraWidth, halfCameraHeight) && isFarEnough,
        );
    }

    /** 判断世界坐标是否处于扩展后的主镜头外 */
    private isOutsideCamera(worldPosition: Vec3, halfCameraWidth: number, halfCameraHeight: number) {
        const offsetX = worldPosition.x - this._cameraWorldPosition.x;
        const offsetY = worldPosition.y - this._cameraWorldPosition.y;
        return Math.abs(offsetX) > halfCameraWidth || Math.abs(offsetY) > halfCameraHeight;
    }
}
