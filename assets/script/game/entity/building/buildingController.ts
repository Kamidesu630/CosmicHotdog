import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { HospitalBuilding } from './hospitalBuilding';
import { TurretBuilding } from './turretBuilding';
import { CapturePointBuilding } from './capturePointBuilding';
import { BuildingMarker } from './buildingMarker';
import { BattleUnitType } from '../../battle/systems/unitRegistrySystem';
const { ccclass } = _decorator;

/**
 * 建筑类型
 */
export enum BuildingType {
    /** 医院 */
    HOSPITAL = 1,

    /** 炮塔 */
    TURRET = 5,

    /** 占点触发器 */
    TRIGGER = 99,
}

/**
 * 建筑数据
 * @param buildingId 建筑ID
 * @param name 建筑名称
 * @param buildingType 建筑类型
 * @param type 建筑类型ID
 * @param skillId 技能ID
 * @param maxHp 最大生命值
 * @param attack 攻击力
 * @param critRate 暴击率
 * @param critDamage 暴击伤害倍率
 * @param attackRange 攻击范围
 * @param attackInterval 攻击间隔
 * @param bulletNum 子弹数量
 * @param useBulletId 使用子弹ID
 * @param angle 子弹散射角度
 */
export class BuildingData {
    /** 建筑ID */
    public buildingId: number;
    /** 建筑名称 */
    public name: string;
    /** 建筑类型 */
    public buildingType: BuildingType = BuildingType.HOSPITAL;
    /** 建筑类型ID */
    public type: number;
    /**技能ID*/
    public skillId: number;
    /** 资源包名称 */
    public bundle: string;
    /** 预制体路径 */
    public prefab: string;
    /** 最大生命值 */
    public maxHp: number;
    /** 基础攻击力 */
    public attack: number;
    /** 基础暴击率（0~1） */
    public critRate: number;
    /** 基础暴击伤害倍率 */
    public critDamage: number;
    /** 攻击范围 */
    public attackRange: number;
    /** 攻击间隔（秒） */
    public attackInterval: number;
    /** 子弹数量 */
    public bulletNum: number;
    /** 使用子弹ID */
    public useBulletId: number;
    /** 子弹散射角度 */
    public angle: number;
    /** 占点圈半径 */
    public ring: number;
    /** 占点完成所需时长（秒） */
    public captureDuration: number;
    /** 是否不可被攻击索敌 */
    public invulnerable: boolean;
}

/**
 * 地图掉落实例生命周期控制器
 */
export interface BuildingMapDropLifeController {
    /** 暂停当前实例回收计时 */
    pauseRecycleTimer(): void;
    /** 立即结束当前实例并执行回收 */
    finishRecycle(): void;
}

/**
 * 建筑初始化参数
 */
export interface BuildingInitParams {
    /** 建筑标记组件 */
    marker: BuildingMarker;
    /** 建筑ID */
    buildingId: number;
    /** 寻路静态占地来源ID列表 */
    staticBlockSourceIdList: string[];
    /** 地图掉落实例生命周期控制器 */
    mapDropLifeController?: BuildingMapDropLifeController;
}

@ccclass('BuildingController')
export class BuildingController extends BaseWindow {
    /**建筑使用id*/
    public buildingId: number;

    /**建筑所属阵营*/
    public campId: number = 0;

    /**建筑数据*/
    public buildingData: BuildingData = null;
    /** 建筑标记组件 */
    public buildingMarker: BuildingMarker = null;
    /** 寻路静态占地来源ID列表 */
    public staticBlockSourceIdList: string[] = [];
    /** 地图掉落实例生命周期控制器 */
    public mapDropLifeController: BuildingMapDropLifeController = null;
    /** 是否已清理建筑占地 */
    private _hasClearedStaticBlock: boolean = false;
    /** 建筑单位编号 */
    private _unitId: number = 0;

    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?: BuildingInitParams){
        this.initBuildingData(data);
    }

    /**初始化建筑数据*/
    public initBuildingData(data: BuildingInitParams) {
        /** 当前建筑配置表 */
        const buildingTable = app.dataConfig.getTable<Record<string, BuildingData>>('buildingData');
        /** 当前建筑ID */
        const buildingId = data.buildingId;
        /** 当前建筑配置 */
        const buildingData = buildingTable[String(buildingId)];

        const configData = app.combatData.unitRegistrySystem.getUnitByNode(app.combatData.heroData.node);
        this.campId = configData.campId;

        this.buildingId = buildingId;
        this.buildingMarker = data.marker;
        this.staticBlockSourceIdList = data.staticBlockSourceIdList;
        this.mapDropLifeController = data.mapDropLifeController || null;
        this.buildingData = {
            ...buildingData,
            buildingType: buildingData.type as BuildingType,
        };
        /** 建筑恢复注册到全局单位系统；不可被攻击索敌由 invulnerable 配置统一控制 */
        this._registerBuildingUnit();
        this._initByType();
    }

    private _initByType() {
        switch (this.buildingData.buildingType) {
            case BuildingType.HOSPITAL:
                this.node.addComponent(HospitalBuilding).initUI(this);
                break;

            case BuildingType.TURRET:
                this.node.addComponent(TurretBuilding).initUI(this);
                break;

            case BuildingType.TRIGGER:
                this.node.addComponent(CapturePointBuilding).initUI(this);
                break;

            default:
                throw new Error(`[BuildingController] 不支持的建筑类型，buildingId=${this.buildingId}，type=${this.buildingData.buildingType}`);
        }
    }

    /**建筑毁灭*/
    public destroyBuilding() {
        this._clearStaticBlockArea();
        this.node.destroy();
    }

    /** 清理建筑静态占地 */
    private _clearStaticBlockArea() {
        if (this._hasClearedStaticBlock) {
            return;
        }
        for (let i = 0; i < this.staticBlockSourceIdList.length; i++) {
            /** 当前静态占地来源ID */
            const staticBlockSourceId = this.staticBlockSourceIdList[i];
            app.combatData.mapPathfindingSystems.removeStaticBlockBySource(staticBlockSourceId);
            app.combatData.playerCollisionSystem.unregisterObstacle(staticBlockSourceId);
        }
        this._hasClearedStaticBlock = true;
    }

    /** 注册建筑到单位系统 */
    private _registerBuildingUnit() {
        const runtime = app.combatData.unitRegistrySystem.registerUnit(
            this.node,
            BattleUnitType.BUILDING,
            this.campId,
            this,
            null,
            null,
            this.node,
        );
        this._unitId = runtime.unitId;
        app.combatData.sorting2DSystem.markSiblingOrderDirty();
    }

    protected onDestroy(): void {
        if (this._unitId <= 0) {
            return;
        }
        app.combatData.unitRegistrySystem.unregisterUnitByNode(this.node);
        this._unitId = 0;
    }
} 
