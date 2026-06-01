import { _decorator, Component, Node, Vec3 } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/**
 * 单位类型
 */
export enum BattleUnitType {
    /** 玩家 */
    HERO = 'hero',
    /** 敌人 */
    ENEMY = 'enemy',
    /** 友军 */
    ALLY = 'ally',
    /** 建筑 */
    BUILDING = 'building',
}

/**
 * 单位运行时缓存
 */
export interface BattleUnitRuntime {
    /** 单位唯一编号 */
    unitId: number;
    /** 单位节点 */
    node: Node;
    /** 单位类型 */
    unitType: BattleUnitType;
    /** 阵营编号 */
    campId: number;
    /** 控制器脚本缓存 */
    controller: Component;
    /** 数值脚本缓存 */
    stats: any;
    /** 移动脚本缓存 */
    move: any;
    /** 受击判定位置缓存 */
    damagePos: Node;
    /** 单位世界坐标缓存 */
    worldPosition: Vec3;
    /** 是否启用世界坐标缓存 */
    useWorldPositionCache: boolean;
}

/**
 * 局内单位注册系统
 *
 * 用途
 * - 维护当前战斗局的全部单位索引；
 * - 提供按 unitId、按节点 uuid、按类型的快速访问；
 * - 缓存控制器与数值脚本，避免高频战斗链路重复 getComponent。
 */
@ccclass('UnitRegistrySystem')
export class UnitRegistrySystem extends BaseWindow {
    /** 自增单位编号 */
    private _nextUnitId: number = 1;

    /** 全量单位表 */
    private _unitMap: Map<number, BattleUnitRuntime> = new Map();

    /** 节点 uuid 到单位编号映射 */
    private _nodeUnitIdMap: Map<string, number> = new Map();

    /** 类型索引表 */
    private _unitTypeMap: Map<BattleUnitType, Map<number, BattleUnitRuntime>> = new Map();

    public initUI(data?: any): void {
        super.initUI(data);
        this._ensureTypeBuckets();
    }

    /**
     * 注册单位
     * @param node 单位节点
     * @param unitType 单位类型
     * @param campId 阵营编号
     * @param controller 控制器脚本
     * @param stats 数值脚本
     * @param move 移动脚本
     * @param damagePos 受击判定位置
     */
    public registerUnit(
        node: Node,
        unitType: BattleUnitType,
        campId: number,
        controller: Component,
        stats: any,
        move: any,
        damagePos: Node,
    ): BattleUnitRuntime {
        const nodeUuid = node.uuid;
        const oldUnitId = this._nodeUnitIdMap.get(nodeUuid);
        if (oldUnitId !== undefined) {
            this.unregisterUnit(oldUnitId);
        }

        const unitId = this._nextUnitId;
        this._nextUnitId += 1;

        /** 单位运行时缓存 */
        const runtime: BattleUnitRuntime = {
            unitId: unitId,
            node: node,
            unitType: unitType,
            campId: campId,
            controller: controller,
            stats: stats,
            move: move,
            damagePos: damagePos,
            worldPosition: null,
            useWorldPositionCache: false,
        };

        this._unitMap.set(unitId, runtime);
        this._nodeUnitIdMap.set(nodeUuid, unitId);
        this._getTypeBucket(unitType).set(unitId, runtime);
        return runtime;
    }

    /**
     * 注销单位
     * @param unitId 单位编号
     */
    public unregisterUnit(unitId: number): void {
        const runtime = this._unitMap.get(unitId);
        if (runtime === undefined) {
            return;
        }

        this._unitMap.delete(unitId);
        this._nodeUnitIdMap.delete(runtime.node.uuid);
        this._getTypeBucket(runtime.unitType).delete(unitId);
    }

    /**
     * 按节点注销单位
     * @param node 单位节点
     */
    public unregisterUnitByNode(node: Node): void {
        const unitId = this._nodeUnitIdMap.get(node.uuid);
        if (unitId === undefined) {
            return;
        }

        this.unregisterUnit(unitId);
    }

    /**
     * 获取单位缓存
     * @param unitId 单位编号
     */
    public getUnit(unitId: number): BattleUnitRuntime {
        return this._unitMap.get(unitId);
    }

    /**
     * 按节点获取单位缓存
     * @param node 单位节点
     */
    public getUnitByNode(node: Node): BattleUnitRuntime {
        const unitId = this._nodeUnitIdMap.get(node.uuid);
        if (unitId === undefined) {
            return null;
        }

        return this._unitMap.get(unitId);
    }

    /**
     * 更新单位世界坐标缓存
     * @param unitId 单位编号
     * @param worldPosition 最新世界坐标
     */
    public updateUnitWorldPosition(unitId: number, worldPosition: Vec3): void {
        const runtime = this._unitMap.get(unitId);
        if (runtime === undefined) {
            return;
        }

        if (runtime.worldPosition === null) {
            runtime.worldPosition = new Vec3();
        }
        runtime.worldPosition.set(worldPosition);
        runtime.useWorldPositionCache = true;
    }

    /**
     * 按节点更新单位世界坐标缓存
     * @param node 单位节点
     * @param worldPosition 最新世界坐标
     */
    public updateUnitWorldPositionByNode(node: Node, worldPosition: Vec3): void {
        const runtime = this.getUnitByNode(node);
        if (runtime === null) {
            return;
        }

        if (runtime.worldPosition === null) {
            runtime.worldPosition = new Vec3();
        }
        runtime.worldPosition.set(worldPosition);
        runtime.useWorldPositionCache = true;
    }

    /**
     * 获取单位当前世界坐标
     * 已启用缓存则直接返回缓存，否则退回节点实时坐标
     * @param node 单位节点
     * @param out 外部复用坐标
     */
    public getUnitWorldPositionByNode(node: Node, out?: Vec3): Vec3 {
        const runtime = this.getUnitByNode(node);
        if (runtime === null) {
            if (out !== undefined) {
                return node.getWorldPosition(out);
            }
            return node.getWorldPosition();
        }

        if (runtime.useWorldPositionCache) {
            if (out !== undefined) {
                out.set(runtime.worldPosition);
                return out;
            }
            return runtime.worldPosition;
        }

        if (out !== undefined) {
            return node.getWorldPosition(out);
        }
        return node.getWorldPosition();
    }

    /**
     * 获取指定类型的全部单位
     * 返回新数组，避免外部直接改内部索引
     */
    public getUnitsByType(unitType: BattleUnitType): BattleUnitRuntime[] {
        return Array.from(this._getTypeBucket(unitType).values());
    }

    /**
     * 判断单位是否已注册
     * @param unitId 单位编号
     */
    public hasUnit(unitId: number): boolean {
        return this._unitMap.has(unitId);
    }

    /**
     * 获取当前单位总数
     */
    public get unitCount(): number {
        return this._unitMap.size;
    }

    /**
     * 清空整局缓存
     */
    public clearAllUnits(): void {
        this._unitMap.clear();
        this._nodeUnitIdMap.clear();

        const typeBuckets = this._unitTypeMap.values();
        for (const bucket of typeBuckets) {
            bucket.clear();
        }
    }

    protected onDestroy(): void {
        this.clearAllUnits();
    }

    /**
     * 预创建类型索引桶
     */
    private _ensureTypeBuckets(): void {
        this._getTypeBucket(BattleUnitType.HERO);
        this._getTypeBucket(BattleUnitType.ENEMY);
        this._getTypeBucket(BattleUnitType.ALLY);
        this._getTypeBucket(BattleUnitType.BUILDING);
    }

    /**
     * 获取类型索引桶
     * @param unitType 单位类型
     */
    private _getTypeBucket(unitType: BattleUnitType): Map<number, BattleUnitRuntime> {
        let bucket = this._unitTypeMap.get(unitType);
        if (bucket === undefined) {
            bucket = new Map<number, BattleUnitRuntime>();
            this._unitTypeMap.set(unitType, bucket);
        }
        return bucket;
    }
}
