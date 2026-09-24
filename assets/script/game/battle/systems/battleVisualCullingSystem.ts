import { _decorator, Camera, Node, Sprite, Vec3, view } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { CapturePointBuilding } from '../../entity/building/capturePointBuilding';
import { UnitController } from '../../entity/unit/unitController';
import { UnitStatus } from '../../entity/unit/unitStatus';

const { ccclass } = _decorator;

/** 静态地形表现裁剪记录 */
interface TerrainVisualRecord {
    /** 地形节点 */
    node: Node;
    /** 节点树内的精灵组件 */
    spriteList: Sprite[];
    /** 世界横坐标 */
    worldX: number;
    /** 世界纵坐标 */
    worldY: number;
    /** 在顺序列表中的下标 */
    listIndex: number;
    /** 当前是否处于裁剪状态 */
    isCulled: boolean;
}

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

    /** RVO 可视范围外扩边距 */
    private readonly _rvoRangePadding: number = 100;

    /** RVO 可视范围退出滞回距离 */
    private readonly _rvoRangeHysteresis: number = 80;

    /** 地形裁剪重新检测所需的玩家累计移动距离 */
    private readonly _terrainCullingMovementThreshold: number = 64;

    /** 单位表现允许暂停的最小玩家距离 */
    private readonly _visualPauseDistance: number = 600;

    // /** 超出屏幕外圆周后的怪物回收距离 */
    // private readonly _relocateDistanceOffset: number = 100;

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

    /** RVO 进入范围横向半宽 */
    private _rvoEnterHalfWidth: number = 0;

    /** RVO 进入范围纵向半高 */
    private _rvoEnterHalfHeight: number = 0;

    /** RVO 退出范围横向半宽 */
    private _rvoExitHalfWidth: number = 0;

    /** RVO 退出范围纵向半高 */
    private _rvoExitHalfHeight: number = 0;

    /** 静态地形表现记录表 */
    private readonly _terrainVisualMap: Map<Node, TerrainVisualRecord> = new Map<Node, TerrainVisualRecord>();

    /** 静态地形表现顺序列表 */
    private readonly _terrainVisualList: TerrainVisualRecord[] = [];

    /** 地形节点世界坐标缓存 */
    private readonly _terrainWorldPosition: Vec3 = new Vec3();

    /** 上次执行地形裁剪时的玩家世界坐标 */
    private readonly _lastTerrainCullingHeroPosition: Vec3 = new Vec3();

    /** 地形裁剪列表是否需要强制刷新 */
    private _terrainCullingDirty: boolean = true;

    public initUI() {
        super.initUI();
        this.addListener();
    }

    /** 初始化视觉裁剪状态 */
    private addListener() {
        this._frameIndex = 0;
        this._mainCamera = null;
        this._terrainCullingDirty = true;
        this._lastTerrainCullingHeroPosition.set(0, 0, 0);
        this.ensureMainCameraReady();
        this.refreshRvoCameraRange();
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
        const halfCameraHeight = this._mainCamera.orthoHeight + this._cameraPadding;
        const halfCameraWidth = halfCameraHeight * visibleSize.width / visibleSize.height;
        const visualPauseDistanceSq = this._visualPauseDistance * this._visualPauseDistance;
        // const outerCircleRadius = app.combatData.enemySpawnSystems.getOuterCircleRadius();
        // const relocateDistance = outerCircleRadius + this._relocateDistanceOffset;
        // const relocateDistanceSq = relocateDistance * relocateDistance;
        this._mainCamera.node.getWorldPosition(this._cameraWorldPosition);
        this.refreshRvoCameraRangeByVisibleSize(visibleSize.width, visibleSize.height);
        app.combatData.heroData.node.getWorldPosition(this._heroWorldPosition);

        this.refreshTerrainVisualStateIfNeeded(halfCameraWidth, halfCameraHeight);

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
                    // relocateDistanceSq,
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
        // relocateDistanceSq: number,
    ) {
        if (unitController.campId !== 2 || unitController.unitType === 'boss' || unitController.getCurrentStatus() === UnitStatus.DIE) {
            unitController.setVisualCulled(false);
            return;
        }

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(unitNode, this._unitWorldPosition);
        let heroOffsetX = this._unitWorldPosition.x - this._heroWorldPosition.x;
        let heroOffsetY = this._unitWorldPosition.y - this._heroWorldPosition.y;
        let heroDistanceSq = heroOffsetX * heroOffsetX + heroOffsetY * heroOffsetY;
        // if (heroDistanceSq > relocateDistanceSq) {
        //     const relocateWorldPosition = app.combatData.enemySpawnSystems.findOuterCircleWalkableWorldPosition();
        //     if (relocateWorldPosition !== null) {
        //         unitController.unitMove.teleportToWorldPosition(relocateWorldPosition);
        //         this._unitWorldPosition.set(relocateWorldPosition);
        //         heroOffsetX = this._unitWorldPosition.x - this._heroWorldPosition.x;
        //         heroOffsetY = this._unitWorldPosition.y - this._heroWorldPosition.y;
        //         heroDistanceSq = heroOffsetX * heroOffsetX + heroOffsetY * heroOffsetY;
        //     }
        // }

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

    /** 判断世界坐标是否位于 RVO 相机矩形范围，退出时使用滞回边距 */
    public isWorldPositionInsideRvoRange(worldPosition: Vec3, currentlyInside: boolean) {
        const offsetX = worldPosition.x - this._cameraWorldPosition.x;
        const offsetY = worldPosition.y - this._cameraWorldPosition.y;
        const halfWidth = currentlyInside ? this._rvoExitHalfWidth : this._rvoEnterHalfWidth;
        const halfHeight = currentlyInside ? this._rvoExitHalfHeight : this._rvoEnterHalfHeight;
        return Math.abs(offsetX) <= halfWidth && Math.abs(offsetY) <= halfHeight;
    }

    /** 按当前可视尺寸刷新 RVO 相机范围 */
    private refreshRvoCameraRange() {
        const visibleSize = view.getVisibleSize();
        this._mainCamera.node.getWorldPosition(this._cameraWorldPosition);
        this.refreshRvoCameraRangeByVisibleSize(visibleSize.width, visibleSize.height);
    }

    /** 使用相机可视矩形计算 RVO 范围 */
    private refreshRvoCameraRangeByVisibleSize(visibleWidth: number, visibleHeight: number) {
        const halfCameraHeight = this._mainCamera.orthoHeight;
        const halfCameraWidth = halfCameraHeight * visibleWidth / visibleHeight;
        this._rvoEnterHalfWidth = halfCameraWidth + this._rvoRangePadding;
        this._rvoEnterHalfHeight = halfCameraHeight + this._rvoRangePadding;
        this._rvoExitHalfWidth = this._rvoEnterHalfWidth + this._rvoRangeHysteresis;
        this._rvoExitHalfHeight = this._rvoEnterHalfHeight + this._rvoRangeHysteresis;
    }

    /** 注册不会移动的程序化地形表现 */
    public registerTerrainVisual(node: Node) {
        if (this._terrainVisualMap.has(node)) {
            throw new Error(`[BattleVisualCullingSystem] 地形表现重复注册: node=${node.name}`);
        }
        /** 节点树内的精灵组件 */
        const spriteList = node.getComponentsInChildren(Sprite);
        if (spriteList.length === 0) {
            throw new Error(`[BattleVisualCullingSystem] 地形表现缺少 Sprite: node=${node.name}`);
        }
        node.getWorldPosition(this._terrainWorldPosition);
        /** 新增地形表现记录 */
        const record: TerrainVisualRecord = {
            node: node,
            spriteList: spriteList,
            worldX: this._terrainWorldPosition.x,
            worldY: this._terrainWorldPosition.y,
            listIndex: this._terrainVisualList.length,
            isCulled: false,
        };
        for (let index = 0; index < spriteList.length; index++) {
            spriteList[index].enabled = true;
        }
        this._terrainVisualMap.set(node, record);
        this._terrainVisualList.push(record);
        this._terrainCullingDirty = true;
    }

    /** 注销程序化地形表现并恢复对象池节点渲染状态 */
    public unregisterTerrainVisual(node: Node) {
        const record = this._terrainVisualMap.get(node);
        if (record === undefined) {
            throw new Error(`[BattleVisualCullingSystem] 注销未注册的地形表现: node=${node.name}`);
        }
        for (let index = 0; index < record.spriteList.length; index++) {
            record.spriteList[index].enabled = true;
        }
        /** 列表末尾记录 */
        const lastRecord = this._terrainVisualList[this._terrainVisualList.length - 1];
        this._terrainVisualList[record.listIndex] = lastRecord;
        lastRecord.listIndex = record.listIndex;
        this._terrainVisualList.pop();
        this._terrainVisualMap.delete(node);
        this._terrainCullingDirty = true;
    }

    /** 玩家移动或地形列表变化后按需刷新静态地形裁剪 */
    private refreshTerrainVisualStateIfNeeded(halfCameraWidth: number, halfCameraHeight: number) {
        const offsetX = this._heroWorldPosition.x - this._lastTerrainCullingHeroPosition.x;
        const offsetY = this._heroWorldPosition.y - this._lastTerrainCullingHeroPosition.y;
        const movementThresholdSq = this._terrainCullingMovementThreshold * this._terrainCullingMovementThreshold;
        if (!this._terrainCullingDirty && offsetX * offsetX + offsetY * offsetY < movementThresholdSq) {
            return;
        }
        this.refreshTerrainVisualState(halfCameraWidth, halfCameraHeight);
        this._lastTerrainCullingHeroPosition.set(this._heroWorldPosition);
        this._terrainCullingDirty = false;
    }

    /** 刷新程序化地形的镜头外表现状态 */
    private refreshTerrainVisualState(halfCameraWidth: number, halfCameraHeight: number) {
        for (let recordIndex = 0; recordIndex < this._terrainVisualList.length; recordIndex++) {
            /** 当前地形表现记录 */
            const record = this._terrainVisualList[recordIndex];
            const isCulled = Math.abs(record.worldX - this._cameraWorldPosition.x) > halfCameraWidth
                || Math.abs(record.worldY - this._cameraWorldPosition.y) > halfCameraHeight;
            if (record.isCulled === isCulled) {
                continue;
            }
            record.isCulled = isCulled;
            for (let spriteIndex = 0; spriteIndex < record.spriteList.length; spriteIndex++) {
                record.spriteList[spriteIndex].enabled = !isCulled;
            }
        }
    }
}
