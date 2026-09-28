import { _decorator, BoxCollider2D, CircleCollider2D, Collider2D, Component, Node, Vec3 } from 'cc';
import app from '../../../app';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleSpatialHashChannel, BattleSpatialHashSystem } from './battleSpatialHashSystem';
import { MONSTER_PERFORMANCE_PROFILE_ENABLED, MonsterPerformanceProfile } from './monsterPerformanceProfile';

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

/** 单位受击区域类型 */
export enum BattleUnitHitShapeType {
    /** 圆形受击区域 */
    CIRCLE = 'circle',
    /** 矩形受击区域 */
    BOX = 'box',
}

/** 单位受击区域模板 */
export interface BattleUnitHitShape {
    /** 受击区域类型 */
    type: BattleUnitHitShapeType;
    /** 相对单位根节点的横向偏移 */
    offsetX: number;
    /** 相对单位根节点的纵向偏移 */
    offsetY: number;
    /** 圆形受击区域半径 */
    radius: number;
    /** 矩形受击区域宽度 */
    width: number;
    /** 矩形受击区域高度 */
    height: number;
}

/** 弹丸线段命中结果 */
export interface BulletSegmentHitResult {
    /** 命中的单位运行时数据 */
    runtime: BattleUnitRuntime | null;
    /** 命中点在线段中的进度 */
    progress: number;
    /** 实际命中世界坐标 */
    impactWorldPosition: Vec3;
}

/** 单位受击区域运行时引用 */
interface BattleUnitHitAreaRuntime {
    /** 受击区域节点 */
    node: Node;
    /** 受击区域模板 */
    hitShape: BattleUnitHitShape;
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
    /** 单位身体锚点缓存 */
    body: Node;
    /** 受击区域模板，空表示沿用身体锚点判定 */
    hitShape: BattleUnitHitShape | null;
    /** 受击区域节点，空表示沿用身体锚点判定 */
    hitAreaNode: Node | null;
    /** 单位世界坐标缓存 */
    worldPosition: Vec3;
    /** 是否启用世界坐标缓存 */
    useWorldPositionCache: boolean;
    /** 随单位世界坐标同步的节点列表 */
    positionSyncNodes: Node[];
    /** 受击区域的最大世界延伸半径 */
    targetSpatialRadius: number;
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
    /** 本局通用空间哈希，销毁阶段不能再依赖已重置的 CombatData */
    private _battleSpatialHashSystem: BattleSpatialHashSystem = null;

    /** 自增单位编号 */
    private _nextUnitId: number = 1;

    /** 全量单位表 */
    private _unitMap: Map<number, BattleUnitRuntime> = new Map();

    /** 节点 uuid 到单位编号映射 */
    private _nodeUnitIdMap: Map<string, number> = new Map();

    /** 类型索引表 */
    private _unitTypeMap: Map<BattleUnitType, Map<number, BattleUnitRuntime>> = new Map();

    /** 按单位配置键缓存的受击区域模板 */
    private _unitHitShapeMap: Map<string, BattleUnitHitShape> = new Map();

    /** 索敌锚点世界坐标复用缓存 */
    private _targetSpatialWorldPosition: Vec3 = new Vec3();

    /** 受击区域缩放复用缓存 */
    private _targetSpatialScale: Vec3 = new Vec3();

    /** 受击区域世界坐标复用缓存 */
    private _targetHitAreaWorldPosition: Vec3 = new Vec3();

    /** 最近目标查询坐标复用缓存 */
    private _nearestTargetWorldPosition: Vec3 = new Vec3();

    /** 发起索敌单位的世界坐标复用缓存 */
    private _nearestSelfWorldPosition: Vec3 = new Vec3();

    /** 最近目标空间哈希候选列表复用缓存 */
    private _nearestCandidateRuntimeList: BattleUnitRuntime[] = [];

    /** 当前战斗内受击区域最大世界延伸半径 */
    private _maxTargetSpatialRadius: number = 0;

    public initUI(data?: any) {
        super.initUI(data);
        const battleSpatialHashSystem = app.combatData.battleSpatialHashSystem;
        if (battleSpatialHashSystem === null) {
            throw new Error('[UnitRegistrySystem] 初始化失败：战斗空间哈希系统不存在');
        }
        this._battleSpatialHashSystem = battleSpatialHashSystem;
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
     * @param body 单位身体锚点
     */
    public registerUnit(
        node: Node,
        unitType: BattleUnitType,
        campId: number,
        controller: Component,
        stats: any,
        move: any,
        body: Node,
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
            body: body,
            hitShape: null,
            hitAreaNode: null,
            worldPosition: null,
            useWorldPositionCache: false,
            positionSyncNodes: [],
            targetSpatialRadius: 0,
        };

        const hitAreaRuntime = this._resolveUnitHitArea(node, unitType, controller);
        if (hitAreaRuntime !== null) {
            runtime.hitShape = hitAreaRuntime.hitShape;
            runtime.hitAreaNode = hitAreaRuntime.node;
        }

        this._unitMap.set(unitId, runtime);
        this._nodeUnitIdMap.set(nodeUuid, unitId);
        this._getTypeBucket(unitType).set(unitId, runtime);
        /** 单位初始世界坐标 */
        const initialWorldPosition = node.getWorldPosition();
        this._updateRuntimeSpatialBucket(runtime, initialWorldPosition);
        this._updateRuntimeTargetSpatialBucket(runtime, initialWorldPosition);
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
        this._battleSpatialHashSystem.unregister(BattleSpatialHashChannel.UNIT, runtime.unitId);
        this._battleSpatialHashSystem.unregister(BattleSpatialHashChannel.UNIT_RVO, runtime.unitId);
        this._battleSpatialHashSystem.unregister(BattleSpatialHashChannel.UNIT_TARGET, runtime.unitId);
        if (runtime.campId !== 2) {
            this._battleSpatialHashSystem.unregister(BattleSpatialHashChannel.ENEMY_OPPONENT_TARGET, runtime.unitId);
        }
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
     * 按节点获取缓存的身体锚点节点
     * @param node 单位节点
     */
    public getBodyByNode(node: Node) {
        const runtime = this.getUnitByNode(node);
        if (runtime === null) {
            throw new Error('[UnitRegistrySystem] 获取 body 失败：节点未注册到单位系统');
        }

        return runtime.body;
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

        this._updateRuntimeWorldPosition(runtime, worldPosition);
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

        this._updateRuntimeWorldPosition(runtime, worldPosition);
    }

    /** 已绑定运行时的移动单位直接同步世界坐标，省去每帧按节点查表 */
    public updateUnitWorldPositionByRuntime(runtime: BattleUnitRuntime, worldPosition: Vec3) {
        /** 空间索引维护开始时间，仅采样时读取 */
        const startTime = MONSTER_PERFORMANCE_PROFILE_ENABLED ? performance.now() : 0;
        this._updateRuntimeWorldPosition(runtime, worldPosition);
        if (MONSTER_PERFORMANCE_PROFILE_ENABLED) {
            MonsterPerformanceProfile.recordRegistry(performance.now() - startTime);
        }
    }

    /**
     * 注册随单位世界坐标同步的节点
     * @param unitNode 单位节点
     * @param syncNodes 需要同步坐标的节点列表
     */
    public registerUnitPositionSyncNodes(unitNode: Node, syncNodes: Node[]) {
        const runtime = this.getUnitByNode(unitNode);
        if (runtime === null) {
            throw new Error('[UnitRegistrySystem] 注册坐标同步节点失败：单位尚未注册');
        }

        for (let i = 0; i < syncNodes.length; i++) {
            runtime.positionSyncNodes.push(syncNodes[i]);
        }
        /** 单位当前世界坐标 */
        const worldPosition = this.getUnitWorldPositionByNode(unitNode);
        this._syncRuntimePositionNodes(runtime, worldPosition);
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

    /** 更新单位坐标缓存、空间索引及坐标同步节点 */
    private _updateRuntimeWorldPosition(runtime: BattleUnitRuntime, worldPosition: Vec3) {
        if (runtime.worldPosition === null) {
            runtime.worldPosition = new Vec3();
        }
        runtime.worldPosition.set(worldPosition);
        runtime.useWorldPositionCache = true;
        this._updateRuntimeSpatialBucket(runtime, worldPosition);
        this._updateRuntimeTargetSpatialBucket(runtime, worldPosition);
        this._syncRuntimePositionNodes(runtime, worldPosition);
    }

    /** 将单位世界坐标同步到已登记节点 */
    private _syncRuntimePositionNodes(runtime: BattleUnitRuntime, worldPosition: Vec3) {
        /** 当前单位登记的坐标同步节点 */
        const syncNodes = runtime.positionSyncNodes;
        for (let i = 0; i < syncNodes.length; i++) {
            syncNodes[i].setWorldPosition(worldPosition);
        }
    }

    /**
     * 获取指定类型的全部单位
     * 返回新数组，避免外部直接改内部索引
     */
    public getUnitsByType(unitType: BattleUnitType) {
        return Array.from(this._getTypeBucket(unitType).values());
    }

    /**
     * 获取指定矩形粗筛范围内的同类型单位
     * @param centerWorldPosition 查询中心世界坐标
     * @param radius 查询半径
     * @param unitType 单位类型
     * @param result 调用方复用的结果列表
     */
    public getUnitsByTypeNearWorldPosition(
        centerWorldPosition: Vec3,
        radius: number,
        unitType: BattleUnitType,
        result: BattleUnitRuntime[],
    ) {
        this._battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.UNIT,
            centerWorldPosition.x - radius,
            centerWorldPosition.y - radius,
            centerWorldPosition.x + radius,
            centerWorldPosition.y + radius,
            result,
        );
        let writeIndex = 0;
        for (let i = 0; i < result.length; i++) {
            const runtime = result[i];
            if (runtime.unitType === unitType) {
                result[writeIndex] = runtime;
                writeIndex += 1;
            }
        }
        result.length = writeIndex;
        return result;
    }

    /** 获取避让半径附近的同类单位，沿用调用方复用的结果列表 */
    public getRvoNeighborsNearWorldPosition(
        centerWorldPosition: Vec3,
        radius: number,
        unitType: BattleUnitType,
        result: BattleUnitRuntime[],
    ) {
        this._battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.UNIT_RVO,
            centerWorldPosition.x - radius,
            centerWorldPosition.y - radius,
            centerWorldPosition.x + radius,
            centerWorldPosition.y + radius,
            result,
        );
        let writeIndex = 0;
        for (let i = 0; i < result.length; i++) {
            const runtime = result[i];
            if (runtime.unitType === unitType) {
                result[writeIndex] = runtime;
                writeIndex += 1;
            }
        }
        result.length = writeIndex;
        return result;
    }

    /**
     * 获取指定圆形范围内的受击锚点单位
     * 返回结果按单位注册顺序排列，保证同距离目标的原有选择顺序不变。
     * @param centerWorldPosition 查询中心世界坐标
     * @param radius 查询半径
     * @param out 可复用的结果容器
     */
    public getUnitsNearTargetWorldPosition(
        centerWorldPosition: Vec3,
        radius: number,
        out?: BattleUnitRuntime[],
    ) {
        return this.getUnitsNearTargetWorldBounds(
            centerWorldPosition.x - radius,
            centerWorldPosition.y - radius,
            centerWorldPosition.x + radius,
            centerWorldPosition.y + radius,
            out,
        );
    }

    /**
     * 获取指定世界矩形范围附近的受击锚点单位
     * 查询边界会自动扩展当前最大受击区域尺寸，避免粗筛漏掉边缘相交目标。
     * @param minX 查询矩形最小横坐标
     * @param minY 查询矩形最小纵坐标
     * @param maxX 查询矩形最大横坐标
     * @param maxY 查询矩形最大纵坐标
     * @param out 可复用的结果容器
     */
    public getUnitsNearTargetWorldBounds(
        minX: number,
        minY: number,
        maxX: number,
        maxY: number,
        out?: BattleUnitRuntime[],
    ) {
        const expandedMinX = minX - this._maxTargetSpatialRadius;
        const expandedMinY = minY - this._maxTargetSpatialRadius;
        const expandedMaxX = maxX + this._maxTargetSpatialRadius;
        const expandedMaxY = maxY + this._maxTargetSpatialRadius;
        /** 空间哈希查询结果，可由高频调用方传入复用 */
        const result = out === undefined ? [] : out;
        result.length = 0;
        this._battleSpatialHashSystem.queryWorldBounds(
            BattleSpatialHashChannel.UNIT_TARGET,
            expandedMinX,
            expandedMinY,
            expandedMaxX,
            expandedMaxY,
            result,
        );

        result.sort((left, right) => left.unitId - right.unitId);
        return result;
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
        /** 本次索敌开始时间，仅开启采样时读取 */
        const startTime = MONSTER_PERFORMANCE_PROFILE_ENABLED ? performance.now() : 0;
        const selfRuntime = this.getUnitByNode(node);
        if (selfRuntime === null) {
            throw new Error('[UnitRegistrySystem] 查询最近敌人失败：节点未注册到单位系统');
        }

        const selfPosition = this._nearestSelfWorldPosition;
        if (selfRuntime.body) {
            selfRuntime.body.getWorldPosition(selfPosition);
        } else {
            this.getUnitWorldPositionByNode(node, selfPosition);
        }

        const targetPosition = this._nearestTargetWorldPosition;
        let nearestNode: Node = null;
        /** 当前最佳目标距离平方 */
        let nearestDistanceSq = maxDistance * maxDistance;
        /** 同距离候选按单位编号保持原有选择顺序 */
        let nearestUnitId = 0;

        /** 当前索敌范围内的可攻击候选 */
        const nearbyUnitList = this.queryNearestTargetCandidates(selfPosition, maxDistance, selfRuntime.campId);
        for (const targetRuntime of nearbyUnitList) {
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

            if (targetRuntime.body) {
                targetRuntime.body.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }

            /** 当前候选与发起者的距离平方 */
            const distanceSq = Vec3.squaredDistance(selfPosition, targetPosition);
            if (distanceSq > nearestDistanceSq || (distanceSq === nearestDistanceSq && targetRuntime.unitId < nearestUnitId)) {
                continue;
            }

            nearestDistanceSq = distanceSq;
            nearestUnitId = targetRuntime.unitId;
            nearestNode = targetRuntime.node;
        }

        if (MONSTER_PERFORMANCE_PROFILE_ENABLED) {
            MonsterPerformanceProfile.recordTarget(performance.now() - startTime);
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
        /** 本次按坐标索敌开始时间，仅开启采样时读取 */
        const startTime = MONSTER_PERFORMANCE_PROFILE_ENABLED ? performance.now() : 0;
        const targetPosition = this._nearestTargetWorldPosition;
        let nearestNode: Node = null;
        /** 当前最佳目标距离平方 */
        let nearestDistanceSq = maxDistance * maxDistance;
        /** 同距离候选按单位编号保持原有选择顺序 */
        let nearestUnitId = 0;

        /** 当前索敌范围内的可攻击候选 */
        const nearbyUnitList = this.queryNearestTargetCandidates(centerWorldPosition, maxDistance, selfCampId);
        for (const targetRuntime of nearbyUnitList) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === selfCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (targetRuntime.body) {
                targetRuntime.body.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }

            /** 当前候选与查询中心的距离平方 */
            const distanceSq = Vec3.squaredDistance(centerWorldPosition, targetPosition);
            if (distanceSq > nearestDistanceSq || (distanceSq === nearestDistanceSq && targetRuntime.unitId < nearestUnitId)) {
                continue;
            }

            nearestDistanceSq = distanceSq;
            nearestUnitId = targetRuntime.unitId;
            nearestNode = targetRuntime.node;
        }

        if (MONSTER_PERFORMANCE_PROFILE_ENABLED) {
            MonsterPerformanceProfile.recordTarget(performance.now() - startTime);
        }
        return nearestNode;
    }

    /** 查询可攻击目标；敌方单位跳过数量最多的同阵营空间桶 */
    private queryNearestTargetCandidates(centerWorldPosition: Vec3, radius: number, selfCampId: number) {
        /** 包含受击区域延伸半径的查询半径 */
        const expandedRadius = radius + this._maxTargetSpatialRadius;
        /** 敌方单位使用只含可攻击阵营的索引通道 */
        const channel = selfCampId === 2
            ? BattleSpatialHashChannel.ENEMY_OPPONENT_TARGET
            : BattleSpatialHashChannel.UNIT_TARGET;
        this._battleSpatialHashSystem.queryWorldBounds(
            channel,
            centerWorldPosition.x - expandedRadius,
            centerWorldPosition.y - expandedRadius,
            centerWorldPosition.x + expandedRadius,
            centerWorldPosition.y + expandedRadius,
            this._nearestCandidateRuntimeList,
        );
        return this._nearestCandidateRuntimeList;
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

        const nearbyUnitList = this.getUnitsNearTargetWorldPosition(bulletPosition, hitRadius);
        for (const targetRuntime of nearbyUnitList) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === bulletCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (targetRuntime.body) {
                targetRuntime.body.getWorldPosition(targetPosition);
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
     * 沿弹丸本帧移动线段查找最先命中的敌方单位
     * @param startWorldPosition 本帧移动起点世界坐标
     * @param endWorldPosition 本帧移动终点世界坐标
     * @param bulletCampId 弹丸所属阵营
     * @param hitRadius 命中半径
     * @param ignoredUnitId 需要忽略的单位编号，0 表示不忽略
     * @param hitResult 弹丸线段命中结果写入对象
     */
    public findFirstHitTargetByBulletSegment(
        startWorldPosition: Vec3,
        endWorldPosition: Vec3,
        bulletCampId: number,
        hitRadius: number,
        ignoredUnitId: number,
        hitResult: BulletSegmentHitResult,
    ) {
        const targetPosition = new Vec3();
        const targetScale = this._targetSpatialScale;
        let firstRuntime: BattleUnitRuntime = null;
        let firstProgress = Number.MAX_VALUE;

        hitResult.runtime = null;
        hitResult.progress = 0;

        const nearbyUnitList = this.getUnitsNearTargetWorldBounds(
            Math.min(startWorldPosition.x, endWorldPosition.x) - hitRadius,
            Math.min(startWorldPosition.y, endWorldPosition.y) - hitRadius,
            Math.max(startWorldPosition.x, endWorldPosition.x) + hitRadius,
            Math.max(startWorldPosition.y, endWorldPosition.y) + hitRadius,
        );
        for (const targetRuntime of nearbyUnitList) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === bulletCampId) {
                continue;
            }

            if (targetRuntime.unitId === ignoredUnitId) {
                continue;
            }

            const hitProgress = this._getRuntimeSegmentHitProgress(
                startWorldPosition,
                endWorldPosition,
                targetRuntime,
                targetPosition,
                targetScale,
                hitRadius,
            );
            if (hitProgress < 0 || hitProgress >= firstProgress) {
                continue;
            }

            firstRuntime = targetRuntime;
            firstProgress = hitProgress;
        }

        if (firstRuntime !== null) {
            hitResult.runtime = firstRuntime;
            hitResult.progress = firstProgress;
            hitResult.impactWorldPosition.set(
                startWorldPosition.x + (endWorldPosition.x - startWorldPosition.x) * firstProgress,
                startWorldPosition.y + (endWorldPosition.y - startWorldPosition.y) * firstProgress,
                startWorldPosition.z + (endWorldPosition.z - startWorldPosition.z) * firstProgress,
            );
        }

        return firstRuntime;
    }

    /**
     * 查找与弹丸本帧移动线段相交的全部敌方单位
     * @param startWorldPosition 本帧移动起点世界坐标
     * @param endWorldPosition 本帧移动终点世界坐标
     * @param bulletCampId 弹丸所属阵营
     * @param hitRadius 命中半径
     * @param outHitRuntimeList 命中结果复用容器
     * @param outNearbyRuntimeList 空间哈希候选复用容器
     * @param targetPosition 目标坐标复用缓存
     * @param targetScale 目标缩放复用缓存
     */
    public findTargetsInBulletSegment(
        startWorldPosition: Vec3,
        endWorldPosition: Vec3,
        bulletCampId: number,
        hitRadius: number,
        outHitRuntimeList?: BattleUnitRuntime[],
        outNearbyRuntimeList?: BattleUnitRuntime[],
        targetPosition?: Vec3,
        targetScale?: Vec3,
    ) {
        /** 当前目标坐标缓存 */
        const targetPositionCache = targetPosition === undefined ? new Vec3() : targetPosition;
        /** 当前目标缩放缓存 */
        const targetScaleCache = targetScale === undefined ? new Vec3() : targetScale;
        /** 当前命中结果缓存 */
        const result = outHitRuntimeList === undefined ? [] : outHitRuntimeList;
        result.length = 0;

        /** 当前空间哈希候选缓存 */
        const nearbyUnitList = this.getUnitsNearTargetWorldBounds(
            Math.min(startWorldPosition.x, endWorldPosition.x) - hitRadius,
            Math.min(startWorldPosition.y, endWorldPosition.y) - hitRadius,
            Math.max(startWorldPosition.x, endWorldPosition.x) + hitRadius,
            Math.max(startWorldPosition.y, endWorldPosition.y) + hitRadius,
            outNearbyRuntimeList,
        );
        for (const targetRuntime of nearbyUnitList) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === bulletCampId) {
                continue;
            }

            const hitProgress = this._getRuntimeSegmentHitProgress(
                startWorldPosition,
                endWorldPosition,
                targetRuntime,
                targetPositionCache,
                targetScaleCache,
                hitRadius,
            );
            if (hitProgress >= 0) {
                result.push(targetRuntime);
            }
        }

        return result;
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
        const targetScale = new Vec3();
        const result: BattleUnitRuntime[] = [];

        const nearbyUnitList = this.getUnitsNearTargetWorldPosition(centerWorldPosition, hitRadius);
        for (const targetRuntime of nearbyUnitList) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === sourceCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (this._isRuntimeIntersectCircleRange(
                centerWorldPosition,
                hitRadius,
                targetRuntime,
                targetPosition,
                targetScale,
            )) {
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
        const targetScale = new Vec3();
        const result: BattleUnitRuntime[] = [];
        const halfWidth = hitWidth * 0.5;
        const rightDirection = new Vec3(-forwardDirection.y, forwardDirection.x, 0);

        const endWorldPositionX = centerWorldPosition.x + forwardDirection.x * hitLength;
        const endWorldPositionY = centerWorldPosition.y + forwardDirection.y * hitLength;
        const lateralOffsetX = rightDirection.x * halfWidth;
        const lateralOffsetY = rightDirection.y * halfWidth;
        const nearbyUnitList = this.getUnitsNearTargetWorldBounds(
            Math.min(centerWorldPosition.x + lateralOffsetX, centerWorldPosition.x - lateralOffsetX, endWorldPositionX + lateralOffsetX, endWorldPositionX - lateralOffsetX),
            Math.min(centerWorldPosition.y + lateralOffsetY, centerWorldPosition.y - lateralOffsetY, endWorldPositionY + lateralOffsetY, endWorldPositionY - lateralOffsetY),
            Math.max(centerWorldPosition.x + lateralOffsetX, centerWorldPosition.x - lateralOffsetX, endWorldPositionX + lateralOffsetX, endWorldPositionX - lateralOffsetX),
            Math.max(centerWorldPosition.y + lateralOffsetY, centerWorldPosition.y - lateralOffsetY, endWorldPositionY + lateralOffsetY, endWorldPositionY - lateralOffsetY),
        );
        for (const targetRuntime of nearbyUnitList) {
            if (!this._isRuntimeTargetable(targetRuntime)) {
                continue;
            }

            if (targetRuntime.campId === bulletCampId) {
                continue;
            }

            if (!targetRuntime.node.active) {
                continue;
            }

            if (this._isRuntimeIntersectForwardRect(
                centerWorldPosition,
                forwardDirection,
                rightDirection,
                hitLength,
                halfWidth,
                targetRuntime,
                targetPosition,
                targetScale,
            )) {
                result.push(targetRuntime);
            }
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
    public clearAllUnits(shouldClearSpatialHash: boolean = true) {
        this._unitMap.clear();
        this._nodeUnitIdMap.clear();
        this._unitHitShapeMap.clear();
        if (shouldClearSpatialHash) {
            this._battleSpatialHashSystem.clearChannel(BattleSpatialHashChannel.UNIT);
            this._battleSpatialHashSystem.clearChannel(BattleSpatialHashChannel.UNIT_RVO);
            this._battleSpatialHashSystem.clearChannel(BattleSpatialHashChannel.UNIT_TARGET);
            this._battleSpatialHashSystem.clearChannel(BattleSpatialHashChannel.ENEMY_OPPONENT_TARGET);
        }
        this._maxTargetSpatialRadius = 0;

        const typeBuckets = this._unitTypeMap.values();
        for (const bucket of typeBuckets) {
            bucket.clear();
        }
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
     * 读取单位朝向节点下的 hitArea 受击区域，并按配置键复用形状模板
     * 碰撞组件只提供编辑数据，运行时不参与 Cocos 物理系统。
     */
    private _resolveUnitHitArea(node: Node, unitType: BattleUnitType, controller: Component) {
        if (unitType !== BattleUnitType.ENEMY && unitType !== BattleUnitType.NEUTRAL && unitType !== BattleUnitType.HERO) {
            return null;
        }

        /** 当前单位朝向节点 */
        let facingNode: Node;
        /** 当前单位配置键 */
        let unitKey: string;
        if (unitType === BattleUnitType.HERO) {
            const heroController = controller as Component & {
                heroData: { key: string };
                views: Record<string, Node>;
            };
            facingNode = heroController.views['hitArea'];
            unitKey = heroController.heroData.key;
        } else {
            facingNode = node.getChildByName('enemy');
            const unitController = controller as Component & { unitData: { key: string } };
            unitKey = unitController.unitData.key;
        }

        /** 当前单位受击区域节点 */
        const hitAreaNode = unitType === BattleUnitType.HERO
            ? facingNode
            : facingNode.getChildByName('hitArea');
        const colliderList = hitAreaNode.getComponents(Collider2D);
        if (colliderList.length !== 1) {
            throw new Error(`[UnitRegistrySystem] 单位受击节点必须且只能配置一个碰撞体: unitNode=${node.name}, count=${colliderList.length}`);
        }

        /** 当前单位受击碰撞体 */
        const collider = colliderList[0];
        collider.enabled = false;

        let hitShape = this._unitHitShapeMap.get(unitKey);
        if (hitShape === undefined) {
            hitShape = this._buildUnitHitShape(collider, unitKey, hitAreaNode);
            this._unitHitShapeMap.set(unitKey, hitShape);
        }

        return {
            node: hitAreaNode,
            hitShape: hitShape,
        };
    }

    /** 从编辑器碰撞组件构建受击区域模板 */
    private _buildUnitHitShape(collider: Collider2D, unitKey: string, hitAreaNode: Node) {
        if (collider instanceof CircleCollider2D) {
            if (collider.radius <= 0) {
                throw new Error(`[UnitRegistrySystem] 圆形受击碰撞体半径必须大于0: unit=${unitKey}, node=${hitAreaNode.name}`);
            }
            return {
                type: BattleUnitHitShapeType.CIRCLE,
                offsetX: collider.offset.x,
                offsetY: collider.offset.y,
                radius: collider.radius,
                width: 0,
                height: 0,
            };
        }

        if (collider instanceof BoxCollider2D) {
            if (collider.size.width <= 0 || collider.size.height <= 0) {
                throw new Error(`[UnitRegistrySystem] 矩形受击碰撞体尺寸必须大于0: unit=${unitKey}, node=${hitAreaNode.name}`);
            }
            return {
                type: BattleUnitHitShapeType.BOX,
                offsetX: collider.offset.x,
                offsetY: collider.offset.y,
                radius: 0,
                width: collider.size.width,
                height: collider.size.height,
            };
        }

        throw new Error(`[UnitRegistrySystem] 仅支持 CircleCollider2D 或 BoxCollider2D 受击碰撞体: unit=${unitKey}, node=${hitAreaNode.name}, collider=${collider.constructor.name}`);
    }

    /** 根据单位受击区域计算弹丸线段命中进度 */
    private _getRuntimeSegmentHitProgress(
        startWorldPosition: Vec3,
        endWorldPosition: Vec3,
        targetRuntime: BattleUnitRuntime,
        targetPosition: Vec3,
        targetScale: Vec3,
        hitRadius: number,
    ) {
        const hitShape = targetRuntime.hitShape;
        if (hitShape === null) {
            if (targetRuntime.body) {
                targetRuntime.body.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }
            return this._getSegmentHitProgress(startWorldPosition, endWorldPosition, targetPosition, hitRadius);
        }

        targetRuntime.hitAreaNode.getWorldPosition(targetPosition);
        targetRuntime.hitAreaNode.getWorldScale(targetScale);
        targetPosition.x += hitShape.offsetX * targetScale.x;
        targetPosition.y += hitShape.offsetY * targetScale.y;

        if (hitShape.type === BattleUnitHitShapeType.CIRCLE) {
            const scale = Math.max(Math.abs(targetScale.x), Math.abs(targetScale.y));
            return this._getSegmentHitProgress(
                startWorldPosition,
                endWorldPosition,
                targetPosition,
                hitRadius + hitShape.radius * scale,
            );
        }

        return this._getSegmentBoxHitProgress(
            startWorldPosition,
            endWorldPosition,
            targetPosition,
            Math.abs(hitShape.width * targetScale.x) * 0.5 + hitRadius,
            Math.abs(hitShape.height * targetScale.y) * 0.5 + hitRadius,
        );
    }

    /** 判断单位受击区域是否与圆形范围相交 */
    private _isRuntimeIntersectCircleRange(
        centerWorldPosition: Vec3,
        hitRadius: number,
        targetRuntime: BattleUnitRuntime,
        targetPosition: Vec3,
        targetScale: Vec3,
    ) {
        const hitShape = targetRuntime.hitShape;
        if (hitShape === null) {
            if (targetRuntime.body) {
                targetRuntime.body.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }
            return Vec3.distance(centerWorldPosition, targetPosition) <= hitRadius;
        }

        targetRuntime.hitAreaNode.getWorldPosition(targetPosition);
        targetRuntime.hitAreaNode.getWorldScale(targetScale);
        targetPosition.x += hitShape.offsetX * targetScale.x;
        targetPosition.y += hitShape.offsetY * targetScale.y;

        if (hitShape.type === BattleUnitHitShapeType.CIRCLE) {
            const scale = Math.max(Math.abs(targetScale.x), Math.abs(targetScale.y));
            return Vec3.distance(centerWorldPosition, targetPosition) <= hitRadius + hitShape.radius * scale;
        }

        const halfWidth = Math.abs(hitShape.width * targetScale.x) * 0.5;
        const halfHeight = Math.abs(hitShape.height * targetScale.y) * 0.5;
        const nearestX = Math.max(targetPosition.x - halfWidth, Math.min(centerWorldPosition.x, targetPosition.x + halfWidth));
        const nearestY = Math.max(targetPosition.y - halfHeight, Math.min(centerWorldPosition.y, targetPosition.y + halfHeight));
        const distanceX = centerWorldPosition.x - nearestX;
        const distanceY = centerWorldPosition.y - nearestY;
        return distanceX * distanceX + distanceY * distanceY <= hitRadius * hitRadius;
    }

    /** 判断单位受击区域是否与前向矩形范围相交 */
    private _isRuntimeIntersectForwardRect(
        centerWorldPosition: Vec3,
        forwardDirection: Vec3,
        rightDirection: Vec3,
        hitLength: number,
        halfWidth: number,
        targetRuntime: BattleUnitRuntime,
        targetPosition: Vec3,
        targetScale: Vec3,
    ) {
        const hitShape = targetRuntime.hitShape;
        if (hitShape === null) {
            if (targetRuntime.body) {
                targetRuntime.body.getWorldPosition(targetPosition);
            } else {
                this.getUnitWorldPositionByNode(targetRuntime.node, targetPosition);
            }
            const offsetX = targetPosition.x - centerWorldPosition.x;
            const offsetY = targetPosition.y - centerWorldPosition.y;
            const forwardDistance = offsetX * forwardDirection.x + offsetY * forwardDirection.y;
            const lateralDistance = Math.abs(offsetX * rightDirection.x + offsetY * rightDirection.y);
            return forwardDistance >= 0 && forwardDistance <= hitLength && lateralDistance <= halfWidth;
        }

        targetRuntime.hitAreaNode.getWorldPosition(targetPosition);
        targetRuntime.hitAreaNode.getWorldScale(targetScale);
        targetPosition.x += hitShape.offsetX * targetScale.x;
        targetPosition.y += hitShape.offsetY * targetScale.y;

        const offsetX = targetPosition.x - centerWorldPosition.x;
        const offsetY = targetPosition.y - centerWorldPosition.y;
        const forwardDistance = offsetX * forwardDirection.x + offsetY * forwardDirection.y;
        const lateralDistance = offsetX * rightDirection.x + offsetY * rightDirection.y;
        if (hitShape.type === BattleUnitHitShapeType.CIRCLE) {
            const scale = Math.max(Math.abs(targetScale.x), Math.abs(targetScale.y));
            const radius = hitShape.radius * scale;
            const nearestForward = Math.max(0, Math.min(forwardDistance, hitLength));
            const nearestLateral = Math.max(-halfWidth, Math.min(lateralDistance, halfWidth));
            const distanceForward = forwardDistance - nearestForward;
            const distanceLateral = lateralDistance - nearestLateral;
            return distanceForward * distanceForward + distanceLateral * distanceLateral <= radius * radius;
        }

        const halfTargetWidth = Math.abs(hitShape.width * targetScale.x) * 0.5;
        const halfTargetHeight = Math.abs(hitShape.height * targetScale.y) * 0.5;
        const rectCenterOffsetX = forwardDirection.x * hitLength * 0.5;
        const rectCenterOffsetY = forwardDirection.y * hitLength * 0.5;
        const centerOffsetX = targetPosition.x - centerWorldPosition.x - rectCenterOffsetX;
        const centerOffsetY = targetPosition.y - centerWorldPosition.y - rectCenterOffsetY;
        const halfLength = hitLength * 0.5;
        const targetProjectionOnForward = halfTargetWidth * Math.abs(forwardDirection.x) + halfTargetHeight * Math.abs(forwardDirection.y);
        if (Math.abs(centerOffsetX * forwardDirection.x + centerOffsetY * forwardDirection.y) > halfLength + targetProjectionOnForward) {
            return false;
        }
        const targetProjectionOnRight = halfTargetWidth * Math.abs(rightDirection.x) + halfTargetHeight * Math.abs(rightDirection.y);
        if (Math.abs(centerOffsetX * rightDirection.x + centerOffsetY * rightDirection.y) > halfWidth + targetProjectionOnRight) {
            return false;
        }
        const rectProjectionOnX = halfLength * Math.abs(forwardDirection.x) + halfWidth * Math.abs(rightDirection.x);
        if (Math.abs(centerOffsetX) > rectProjectionOnX + halfTargetWidth) {
            return false;
        }
        const rectProjectionOnY = halfLength * Math.abs(forwardDirection.y) + halfWidth * Math.abs(rightDirection.y);
        return Math.abs(centerOffsetY) <= rectProjectionOnY + halfTargetHeight;
    }

    /** 获取线段与扩张矩形首次相交进度，未命中返回 -1 */
    private _getSegmentBoxHitProgress(
        startWorldPosition: Vec3,
        endWorldPosition: Vec3,
        centerWorldPosition: Vec3,
        halfWidth: number,
        halfHeight: number,
    ) {
        const segmentX = endWorldPosition.x - startWorldPosition.x;
        const segmentY = endWorldPosition.y - startWorldPosition.y;
        const minX = centerWorldPosition.x - halfWidth;
        const maxX = centerWorldPosition.x + halfWidth;
        const minY = centerWorldPosition.y - halfHeight;
        const maxY = centerWorldPosition.y + halfHeight;
        let enterProgress = 0;
        let exitProgress = 1;

        if (segmentX === 0) {
            if (startWorldPosition.x < minX || startWorldPosition.x > maxX) {
                return -1;
            }
        } else {
            let firstProgress = (minX - startWorldPosition.x) / segmentX;
            let lastProgress = (maxX - startWorldPosition.x) / segmentX;
            if (firstProgress > lastProgress) {
                const tempProgress = firstProgress;
                firstProgress = lastProgress;
                lastProgress = tempProgress;
            }
            enterProgress = Math.max(enterProgress, firstProgress);
            exitProgress = Math.min(exitProgress, lastProgress);
            if (enterProgress > exitProgress) {
                return -1;
            }
        }

        if (segmentY === 0) {
            if (startWorldPosition.y < minY || startWorldPosition.y > maxY) {
                return -1;
            }
        } else {
            let firstProgress = (minY - startWorldPosition.y) / segmentY;
            let lastProgress = (maxY - startWorldPosition.y) / segmentY;
            if (firstProgress > lastProgress) {
                const tempProgress = firstProgress;
                firstProgress = lastProgress;
                lastProgress = tempProgress;
            }
            enterProgress = Math.max(enterProgress, firstProgress);
            exitProgress = Math.min(exitProgress, lastProgress);
            if (enterProgress > exitProgress) {
                return -1;
            }
        }

        return enterProgress;
    }

    /**
     * 获取目标点在线段胶囊命中范围内的投影进度，未命中返回 -1
     * @param startWorldPosition 线段起点世界坐标
     * @param endWorldPosition 线段终点世界坐标
     * @param targetWorldPosition 目标世界坐标
     * @param hitRadius 命中半径
     */
    private _getSegmentHitProgress(
        startWorldPosition: Vec3,
        endWorldPosition: Vec3,
        targetWorldPosition: Vec3,
        hitRadius: number,
    ) {
        const segmentX = endWorldPosition.x - startWorldPosition.x;
        const segmentY = endWorldPosition.y - startWorldPosition.y;
        const segmentZ = endWorldPosition.z - startWorldPosition.z;
        const segmentLengthSqr = segmentX * segmentX + segmentY * segmentY + segmentZ * segmentZ;
        const targetOffsetX = targetWorldPosition.x - startWorldPosition.x;
        const targetOffsetY = targetWorldPosition.y - startWorldPosition.y;
        const targetOffsetZ = targetWorldPosition.z - startWorldPosition.z;
        let progress = 0;

        if (segmentLengthSqr > 0) {
            progress = (targetOffsetX * segmentX + targetOffsetY * segmentY + targetOffsetZ * segmentZ) / segmentLengthSqr;
            if (progress < 0) {
                progress = 0;
            } else if (progress > 1) {
                progress = 1;
            }
        }

        const closestX = startWorldPosition.x + segmentX * progress;
        const closestY = startWorldPosition.y + segmentY * progress;
        const closestZ = startWorldPosition.z + segmentZ * progress;
        const distanceX = targetWorldPosition.x - closestX;
        const distanceY = targetWorldPosition.y - closestY;
        const distanceZ = targetWorldPosition.z - closestZ;
        const distanceSqr = distanceX * distanceX + distanceY * distanceY + distanceZ * distanceZ;
        if (distanceSqr > hitRadius * hitRadius) {
            return -1;
        }

        return progress;
    }

    /** 按世界坐标更新单位所在的空间哈希桶，仅跨格时调整桶成员 */
    private _updateRuntimeSpatialBucket(runtime: BattleUnitRuntime, worldPosition: Vec3) {
        this._battleSpatialHashSystem.updateWorldPosition(
            BattleSpatialHashChannel.UNIT,
            runtime.unitId,
            runtime,
            worldPosition,
        );
        this._battleSpatialHashSystem.updateWorldPosition(
            BattleSpatialHashChannel.UNIT_RVO,
            runtime.unitId,
            runtime,
            worldPosition,
        );
    }

    /** 按受击锚点坐标更新单位所在的目标空间哈希桶 */
    private _updateRuntimeTargetSpatialBucket(runtime: BattleUnitRuntime, fallbackWorldPosition: Vec3) {
        const targetPosition = this._targetSpatialWorldPosition;
        if (runtime.body) {
            runtime.body.getWorldPosition(targetPosition);
        } else {
            targetPosition.set(fallbackWorldPosition);
        }
        this._updateRuntimeTargetSpatialRadius(runtime, targetPosition);

        this._battleSpatialHashSystem.updateWorldPosition(
            BattleSpatialHashChannel.UNIT_TARGET,
            runtime.unitId,
            runtime,
            targetPosition,
        );
        if (runtime.campId !== 2) {
            this._battleSpatialHashSystem.updateWorldPosition(
                BattleSpatialHashChannel.ENEMY_OPPONENT_TARGET,
                runtime.unitId,
                runtime,
                targetPosition,
            );
        }
    }

    /** 更新单位受击区域的世界延伸半径，用于扩大空间粗筛边界 */
    private _updateRuntimeTargetSpatialRadius(runtime: BattleUnitRuntime, targetAnchorWorldPosition: Vec3) {
        const hitShape = runtime.hitShape;
        if (hitShape === null) {
            runtime.targetSpatialRadius = 0;
            return;
        }

        const targetScale = this._targetSpatialScale;
        runtime.hitAreaNode.getWorldScale(targetScale);
        const hitAreaWorldPosition = runtime.hitAreaNode.getWorldPosition(this._targetHitAreaWorldPosition);
        const hitAreaOffsetX = hitAreaWorldPosition.x - targetAnchorWorldPosition.x;
        const hitAreaOffsetY = hitAreaWorldPosition.y - targetAnchorWorldPosition.y;
        const offsetRadius = Math.sqrt(
            (hitAreaOffsetX + hitShape.offsetX * targetScale.x) * (hitAreaOffsetX + hitShape.offsetX * targetScale.x)
            + (hitAreaOffsetY + hitShape.offsetY * targetScale.y) * (hitAreaOffsetY + hitShape.offsetY * targetScale.y),
        );
        let shapeRadius: number;
        if (hitShape.type === BattleUnitHitShapeType.CIRCLE) {
            shapeRadius = hitShape.radius * Math.max(Math.abs(targetScale.x), Math.abs(targetScale.y));
        } else {
            const halfWidth = hitShape.width * targetScale.x * 0.5;
            const halfHeight = hitShape.height * targetScale.y * 0.5;
            shapeRadius = Math.sqrt(halfWidth * halfWidth + halfHeight * halfHeight);
        }
        runtime.targetSpatialRadius = offsetRadius + shapeRadius;
        if (runtime.targetSpatialRadius > this._maxTargetSpatialRadius) {
            this._maxTargetSpatialRadius = runtime.targetSpatialRadius;
        }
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
