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
    /** 中立 */
    NEUTRAL = 'neutral',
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

    public initUI(data?: any) {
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
    ) {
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
    public unregisterUnit(unitId: number) {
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
    public unregisterUnitByNode(node: Node) {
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
    public getUnit(unitId: number) {
        return this._unitMap.get(unitId);
    }

    /**
     * 按节点获取单位缓存
     * @param node 单位节点
     */
    public getUnitByNode(node: Node) {
        const unitId = this._nodeUnitIdMap.get(node.uuid);
        if (unitId === undefined) {
            return null;
        }

        return this._unitMap.get(unitId);
    }

    /**
     * 按节点获取缓存的受击判定节点
     * @param node 单位节点
     */
    public getDamagePosByNode(node: Node) {
        const runtime = this.getUnitByNode(node);
        if (runtime === null) {
            throw new Error('[UnitRegistrySystem] 获取 damagePos 失败：节点未注册到单位系统');
        }

        return runtime.damagePos;
    }

    /**
     * 更新单位世界坐标缓存
     * @param unitId 单位编号
     * @param worldPosition 最新世界坐标
     */
    public updateUnitWorldPosition(unitId: number, worldPosition: Vec3) {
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
    public updateUnitWorldPositionByNode(node: Node, worldPosition: Vec3) {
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
    public getUnitsByType(unitType: BattleUnitType) {
        return Array.from(this._getTypeBucket(unitType).values());
    }

    /**
     * 获取当前全部单位
     * 返回新数组，避免外部直接改内部索引
     */
    public getAllUnits() {
        return Array.from(this._unitMap.values());
    }

    /**
     * 查找指定节点周围最近的非同阵营目标节点
     * @param node 发起查询的节点
     * @param maxDistance 最大搜索距离
     */
    public findNearestEnemyNode(node: Node, maxDistance: number) {
        const selfRuntime = this.getUnitByNode(node);
        if (selfRuntime === null) {
            throw new Error('[UnitRegistrySystem] 查询最近敌人失败：节点未注册到单位系统');
        }

        const selfPosition = new Vec3();
        if (selfRuntime.damagePos) {
            selfRuntime.damagePos.getWorldPosition(selfPosition);
        } else {
            this.getUnitWorldPositionByNode(node, selfPosition);
        }

        const targetPosition = new Vec3();
        let nearestNode: Node = null;
        let nearestDistance = maxDistance;

        const runtimeIterator = this._unitMap.values();
        for (const targetRuntime of runtimeIterator) {
            if (targetRuntime.node === node) {
                continue;
            }

            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === selfRuntime.campId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (targetRuntime.damagePos) {
                targetRuntime.damagePos.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }

            const distance = Vec3.distance(selfPosition, targetPosition);
            if (distance > nearestDistance) {
                continue;
            }

            nearestDistance = distance;
            nearestNode = targetRuntime.node;
        }

        return nearestNode;
    }

    /**
     * 按世界坐标查找最近敌人节点
     * @param centerWorldPosition 查询中心世界坐标
     * @param selfCampId 自身阵营编号
     * @param maxDistance 最大搜索距离
     */
    public findNearestEnemyNodeByPosition(centerWorldPosition: Vec3, selfCampId: number, maxDistance: number) {
        const targetPosition = new Vec3();
        let nearestNode: Node = null;
        let nearestDistance = maxDistance;

        const runtimeIterator = this._unitMap.values();
        for (const targetRuntime of runtimeIterator) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === selfCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (targetRuntime.damagePos) {
                targetRuntime.damagePos.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }

            const distance = Vec3.distance(centerWorldPosition, targetPosition);
            if (distance > nearestDistance) {
                continue;
            }

            nearestDistance = distance;
            nearestNode = targetRuntime.node;
        }

        return nearestNode;
    }

    /**
     * 子弹距离命中检测
     * @param bulletNode 子弹节点
     * @param bulletCampId 子弹所属阵营
     * @param hitRadius 判定范围
     */
    public findFirstHitTargetByBullet(bulletNode: Node, bulletCampId: number, hitRadius: number) {
        const bulletPosition = bulletNode.getWorldPosition();
        const targetPosition = new Vec3();

        const runtimeIterator = this._unitMap.values();
        for (const targetRuntime of runtimeIterator) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === bulletCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (targetRuntime.damagePos) {
                targetRuntime.damagePos.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }

            const distance = Vec3.distance(bulletPosition, targetPosition);
            if (distance <= hitRadius) {
                return targetRuntime;
            }
        }

        return null;
    }

    /**
     * 子弹范围伤害检测
     * @param centerNode 范围中心节点
     * @param bulletCampId 子弹所属阵营
     * @param hitRadius 判定范围
     */
    public findTargetsInRangeByBullet(centerNode: Node, bulletCampId: number, hitRadius: number) {
        const centerPosition = centerNode.getWorldPosition();
        return this.findTargetsInRangeByWorldPosition(centerPosition, bulletCampId, hitRadius);
    }

    /**
     * 按世界坐标执行圆形范围伤害检测
     * @param centerWorldPosition 范围中心世界坐标
     * @param sourceCampId 技能来源阵营
     * @param hitRadius 判定范围半径
     */
    public findTargetsInRangeByWorldPosition(centerWorldPosition: Vec3, sourceCampId: number, hitRadius: number) {
        const targetPosition = new Vec3();
        const result: BattleUnitRuntime[] = [];

        const runtimeIterator = this._unitMap.values();
        for (const targetRuntime of runtimeIterator) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === sourceCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (targetRuntime.damagePos) {
                targetRuntime.damagePos.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }

            const distance = Vec3.distance(centerWorldPosition, targetPosition);
            if (distance <= hitRadius) {
                result.push(targetRuntime);
            }
        }

        return result;
    }

    /**
     * 按前向矩形范围扫描子弹沿途目标
     * @param centerNode 扫描起点节点
     * @param bulletCampId 子弹所属阵营
     * @param forwardDirection 子弹当前前进方向，必须已归一化
     * @param hitLength 向前延伸长度
     * @param hitWidth 横向宽度
     */
    public findTargetsInForwardRectByBullet(
        centerNode: Node,
        bulletCampId: number,
        forwardDirection: Vec3,
        hitLength: number,
        hitWidth: number,
    ) {
        const centerPosition = centerNode.getWorldPosition();
        return this.findTargetsInForwardRectByWorldPosition(
            centerPosition,
            bulletCampId,
            forwardDirection,
            hitLength,
            hitWidth,
        );
    }

    /**
     * 按世界坐标前向矩形范围扫描目标
     * @param centerWorldPosition 扫描起点世界坐标
     * @param bulletCampId 子弹所属阵营
     * @param forwardDirection 前进方向，必须已归一化
     * @param hitLength 向前延伸长度
     * @param hitWidth 横向宽度
     */
    public findTargetsInForwardRectByWorldPosition(
        centerWorldPosition: Vec3,
        bulletCampId: number,
        forwardDirection: Vec3,
        hitLength: number,
        hitWidth: number,
    ) {
        const targetPosition = new Vec3();
        const result: BattleUnitRuntime[] = [];
        const halfWidth = hitWidth * 0.5;
        const rightDirection = new Vec3(-forwardDirection.y, forwardDirection.x, 0);

        const runtimeIterator = this._unitMap.values();
        for (const targetRuntime of runtimeIterator) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === bulletCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (targetRuntime.damagePos) {
                targetRuntime.damagePos.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }

            const offsetX = targetPosition.x - centerWorldPosition.x;
            const offsetY = targetPosition.y - centerWorldPosition.y;
            const forwardDistance = offsetX * forwardDirection.x + offsetY * forwardDirection.y;
            if (forwardDistance < 0 || forwardDistance > hitLength) {
                continue;
            }

            const lateralDistance = Math.abs(offsetX * rightDirection.x + offsetY * rightDirection.y);
            if (lateralDistance > halfWidth) {
                continue;
            }

            result.push(targetRuntime);
        }

        return result;
    }

    /**
     * 判断单位是否已注册
     * @param unitId 单位编号
     */
    public hasUnit(unitId: number) {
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
    public clearAllUnits() {
        this._unitMap.clear();
        this._nodeUnitIdMap.clear();

        const typeBuckets = this._unitTypeMap.values();
        for (const bucket of typeBuckets) {
            bucket.clear();
        }
    }

    protected onDestroy() {
        this.clearAllUnits();
    }

    /**
     * 预创建类型索引桶
     */
    private _ensureTypeBuckets() {
        this._getTypeBucket(BattleUnitType.HERO);
        this._getTypeBucket(BattleUnitType.ENEMY);
        this._getTypeBucket(BattleUnitType.ALLY);
        this._getTypeBucket(BattleUnitType.NEUTRAL);
        this._getTypeBucket(BattleUnitType.BUILDING);
    }

    /**
     * 获取类型索引桶
     * @param unitType 单位类型
     */
    private _getTypeBucket(unitType: BattleUnitType) {
        let bucket = this._unitTypeMap.get(unitType);
        if (bucket === undefined) {
            bucket = new Map<number, BattleUnitRuntime>();
            this._unitTypeMap.set(unitType, bucket);
        }
        return bucket;
    }

    /**
     * 判断运行时目标是否允许参与索敌与受击判定
     * 规则：
     * - 节点未激活时不可参与；
     * - 建筑配置 invulnerable=true 时，不允许被索敌或命中；
     * - 建筑未配置 invulnerable 或 invulnerable=false 时，允许参与索敌与命中；
     */
    private _isRuntimeTargetable(targetRuntime: BattleUnitRuntime) {
        if (!targetRuntime.node.active) {
            return false;
        }

        const controller = targetRuntime.controller as { buildingData?: { invulnerable?: unknown } };
        if (controller.buildingData) {
            return controller.buildingData.invulnerable !== true;
        }

        return true;
    }
}
