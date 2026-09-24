import { _decorator, Component, Node, Vec3 } from 'cc';
import { FlowFieldState, FlowPatchState, FlowQueryStatus, ILocalFlowField, MonsterNavigationMode, NavigationChangeVisitor } from './localFlowFieldTypes';

const { ccclass } = _decorator;

const CELL_SIZE = 32;
const GRID_WIDTH = 64;
const GRID_HEIGHT = 64;
const CELL_COUNT = GRID_WIDTH * GRID_HEIGHT;
const HALF_GRID_WIDTH = GRID_WIDTH >> 1;
const HALF_GRID_HEIGHT = GRID_HEIGHT >> 1;
const RECENTER_THRESHOLD_CELLS = 4;
const ENTER_MARGIN_CELLS = 4;
const EXIT_MARGIN_CELLS = 2;
const TARGET_RECOVERY_MAX_RADIUS = 4;
const RECOVERY_MAX_RADIUS = 6;
const NAV_AGENT_RADIUS = 15;
const BLOCKED = 0;
const NORMAL_COST = 1;
const UNREACHABLE = 0xffff;
const ORTHOGONAL_COST = 10;
const DIAGONAL_COST = 14;
const PROFILE_SAMPLE_COUNT = 256;
const PATCH_RADIUS_CELLS = 6;
const PATCH_MAX_TARGET_DISTANCE_CELLS = 4;

/** 局部流场读取的地图导航数据源 */
interface LocalFlowNavigationSource {
    /** 当前障碍数据版本 */
    readonly navigationRevision: number;
    /** 判断标准导航体能否占据世界坐标 */
    isWorldPositionWalkable(worldPosition: Vec3, radius: number): boolean;
}

/** 支持按世界范围报告变化的动态导航数据源 */
interface RegionalLocalFlowNavigationSource extends LocalFlowNavigationSource {
    /** 访问并清空累计的导航变化范围 */
    consumeNavigationChanges(visitor: NavigationChangeVisitor): boolean;
}

const DIRECTION_X = new Int8Array([0, 0, 1, 1, 1, 0, -1, -1, -1]);
const DIRECTION_Y = new Int8Array([0, 1, 1, 0, -1, -1, -1, 0, 1]);
/** 流场世界方向横向分量，斜向已归一化 */
const WORLD_DIRECTION_X = new Float32Array([
    0, 0, 0.70710678, 1, 0.70710678, 0, -0.70710678, -1, -0.70710678,
]);
/** 流场世界方向纵向分量，斜向已归一化 */
const WORLD_DIRECTION_Y = new Float32Array([
    0, 1, 0.70710678, 0, -0.70710678, -1, -0.70710678, 0, 0.70710678,
]);

/** 局部流场低开销性能统计 */
export interface LocalFlowFieldProfile {
    /** 流场重建次数 */
    flowRebuildCount: number;
    /** Cost 全量刷新次数 */
    costRebuildCount: number;
    /** 最近一次总重建耗时 */
    lastRebuildMs: number;
    /** 历史最大总重建耗时 */
    maxRebuildMs: number;
    /** 最近一组样本的 P95 重建耗时 */
    p95RebuildMs: number;
    /** 最近一组样本的 P99 重建耗时 */
    p99RebuildMs: number;
    /** 最近一次 Cost 构建耗时 */
    lastCostBuildMs: number;
    /** 最近一次 Integration 构建耗时 */
    lastIntegrationBuildMs: number;
    /** 最近一次 Direction 构建耗时 */
    lastDirectionBuildMs: number;
    /** Recovery 尝试次数 */
    recoveryAttemptCount: number;
    /** Recovery 成功次数 */
    recoverySuccessCount: number;
    /** Recovery 失败次数 */
    recoveryFailedCount: number;
    /** 当前直接追击怪物数量 */
    directMonsterCount: number;
    /** 当前流场导航怪物数量 */
    activeFlowMonsterCount: number;
    /** 当前脱困中怪物数量 */
    recoverMonsterCount: number;
    /** 当前脱困失败怪物数量 */
    recoverFailedMonsterCount: number;
    /** 查询到非法格的累计次数 */
    invalidCellCount: number;
    /** 局部方向修补构建次数 */
    patchBuildCount: number;
    /** 局部方向修补成功次数 */
    patchSuccessCount: number;
    /** 局部方向修补回退全量重建次数 */
    patchFallbackCount: number;
    /** 最近一次局部方向修补耗时 */
    lastPatchBuildMs: number;
    /** 历史最大局部方向修补耗时 */
    maxPatchBuildMs: number;
    /** 最近一次局部方向修补覆盖格数 */
    lastPatchCellCount: number;
    /** 局部方向修补平均覆盖格数 */
    averagePatchCellCount: number;
    /** 最近一次 Base Target 与 Current Target 的格距 */
    baseTargetDistanceCells: number;
}

/** 玩家中心 64×64 局部流场，所有普通怪共享同一份导航数据 */
@ccclass('LocalFlowFieldManager')
export class LocalFlowFieldManager extends Component implements ILocalFlowField {
    /** 当前流场状态 */
    private _state: FlowFieldState = FlowFieldState.UNINITIALIZED;
    /** 地图静态导航数据源 */
    private _navigationSource: LocalFlowNavigationSource = null;
    /** 支持区域变化通知的动态导航数据源 */
    private _regionalNavigationSource: RegionalLocalFlowNavigationSource = null;
    /** 玩家节点 */
    private _heroNode: Node = null;
    /** Cost 数据 */
    private _costField: Uint8Array = new Uint8Array(CELL_COUNT);
    /** 窗口平移时承接新布局的 Cost 缓冲 */
    private _costBuffer: Uint8Array = new Uint8Array(CELL_COUNT);
    /** 对应 Base Target 的权威积分距离数据 */
    private readonly _integrationField: Uint16Array = new Uint16Array(CELL_COUNT);
    /** 对应 Base Target 的权威方向编码 */
    private readonly _directionField: Uint8Array = new Uint8Array(CELL_COUNT);
    /** 对应 Current Target 的局部修补积分数据 */
    private readonly _patchIntegrationField: Uint16Array = new Uint16Array(CELL_COUNT);
    /** 对应 Current Target 的局部修补方向编码 */
    private readonly _patchDirectionField: Uint8Array = new Uint8Array(CELL_COUNT);
    /** 当前格是否存在有效局部修补方向 */
    private readonly _patchValidField: Uint8Array = new Uint8Array(CELL_COUNT);
    /** Patch 路径校验访问标记 */
    private readonly _patchTraceVisited: Uint8Array = new Uint8Array(CELL_COUNT);
    /** 二叉堆中的格子编号 */
    private readonly _heapCell: Uint16Array = new Uint16Array(CELL_COUNT);
    /** 二叉堆中的积分值 */
    private readonly _heapCost: Uint16Array = new Uint16Array(CELL_COUNT);
    /** 每个格子当前在堆中的位置 */
    private readonly _heapPosition: Int16Array = new Int16Array(CELL_COUNT);
    /** Recovery 搜索队列 */
    private readonly _recoveryQueue: Uint16Array = new Uint16Array(CELL_COUNT);
    /** Recovery 访问代次 */
    private readonly _recoveryVisited: Uint16Array = new Uint16Array(CELL_COUNT);
    /** 重建耗时环形样本 */
    private readonly _profileSamples: Float32Array = new Float32Array(PROFILE_SAMPLE_COUNT);
    /** 百分位计算工作区 */
    private readonly _profileWorkingSamples: Float32Array = new Float32Array(PROFILE_SAMPLE_COUNT);
    /** 玩家世界坐标缓存 */
    private readonly _heroWorldPosition: Vec3 = new Vec3();
    /** Cost 查询世界坐标缓存 */
    private readonly _queryWorldPosition: Vec3 = new Vec3();
    /** 窗口世界格原点 X */
    private _originWorldCellX: number = 0;
    /** 窗口世界格原点 Y */
    private _originWorldCellY: number = 0;
    /** 上次玩家世界格 X */
    private _playerWorldCellX: number = 0;
    /** 上次玩家世界格 Y */
    private _playerWorldCellY: number = 0;
    /** 当前玩家解析后的目标局部格 X */
    private _currentTargetLocalX: number = -1;
    /** 当前玩家解析后的目标局部格 Y */
    private _currentTargetLocalY: number = -1;
    /** 最近一次全量重建使用的目标局部格 X */
    private _baseTargetLocalX: number = -1;
    /** 最近一次全量重建使用的目标局部格 Y */
    private _baseTargetLocalY: number = -1;
    /** 当前局部修补状态 */
    private _patchState: FlowPatchState = FlowPatchState.NONE;
    /** Patch 区域最小 X */
    private _patchMinX: number = 0;
    /** Patch 区域最大 X */
    private _patchMaxX: number = -1;
    /** Patch 区域最小 Y */
    private _patchMinY: number = 0;
    /** Patch 区域最大 Y */
    private _patchMaxY: number = -1;
    /** 上次读取的地图导航版本 */
    private _navigationRevision: number = -1;
    /** 本次窗口原点横向移动格数 */
    private _windowShiftX: number = 0;
    /** 本次窗口原点纵向移动格数 */
    private _windowShiftY: number = 0;
    /** 是否必须完整读取 Cost */
    private _fullCostRebuild: boolean = true;
    /** 待刷新的 Cost 局部范围最小 X */
    private _dirtyCostMinX: number = GRID_WIDTH;
    /** 待刷新的 Cost 局部范围最大 X */
    private _dirtyCostMaxX: number = -1;
    /** 待刷新的 Cost 局部范围最小 Y */
    private _dirtyCostMinY: number = GRID_HEIGHT;
    /** 待刷新的 Cost 局部范围最大 Y */
    private _dirtyCostMaxY: number = -1;
    /** Cost 是否已有可复用数据 */
    private _costInitialized: boolean = false;
    /** 二叉堆当前数量 */
    private _heapCount: number = 0;
    /** Recovery 当前访问代次 */
    private _recoveryGeneration: number = 0;
    /** 性能样本写入位置 */
    private _profileSampleIndex: number = 0;
    /** 是否需要刷新目标 */
    private _targetDirty: boolean = true;
    /** 是否需要刷新 Cost */
    private _costDirty: boolean = true;
    /** 性能统计 */
    private readonly _profile: LocalFlowFieldProfile = {
        flowRebuildCount: 0,
        costRebuildCount: 0,
        lastRebuildMs: 0,
        maxRebuildMs: 0,
        p95RebuildMs: 0,
        p99RebuildMs: 0,
        lastCostBuildMs: 0,
        lastIntegrationBuildMs: 0,
        lastDirectionBuildMs: 0,
        recoveryAttemptCount: 0,
        recoverySuccessCount: 0,
        recoveryFailedCount: 0,
        directMonsterCount: 0,
        activeFlowMonsterCount: 0,
        recoverMonsterCount: 0,
        recoverFailedMonsterCount: 0,
        invalidCellCount: 0,
        patchBuildCount: 0,
        patchSuccessCount: 0,
        patchFallbackCount: 0,
        lastPatchBuildMs: 0,
        maxPatchBuildMs: 0,
        lastPatchCellCount: 0,
        averagePatchCellCount: 0,
        baseTargetDistanceCells: 0,
    };

    /** 动态导航变化访问器，避免消费变化范围时创建临时闭包 */
    private readonly _navigationChangeVisitor: NavigationChangeVisitor = (
        full: boolean,
        minX: number,
        maxX: number,
        minY: number,
        maxY: number,
    ) => {
        this.markCostDirtyByWorldBounds(full, minX, maxX, minY, maxY);
    };

    /** 当前流场状态 */
    public get state() {
        return this._state;
    }

    /** 当前性能统计 */
    public get profile() {
        return this._profile;
    }

    /** 当前局部方向修补状态 */
    public get patchState() {
        return this._patchState;
    }

    /** 绑定地图数据源与玩家 */
    public initialize(navigationSource: LocalFlowNavigationSource, heroNode: Node, useRegionalNavigationChanges: boolean = false) {
        this._navigationSource = navigationSource;
        this._regionalNavigationSource = useRegionalNavigationChanges
            ? navigationSource as RegionalLocalFlowNavigationSource
            : null;
        this._heroNode = heroNode;
        heroNode.getWorldPosition(this._heroWorldPosition);
        this._playerWorldCellX = Math.floor(this._heroWorldPosition.x / CELL_SIZE);
        this._playerWorldCellY = Math.floor(this._heroWorldPosition.y / CELL_SIZE);
        this._originWorldCellX = this._playerWorldCellX - HALF_GRID_WIDTH;
        this._originWorldCellY = this._playerWorldCellY - HALF_GRID_HEIGHT;
        this._navigationRevision = navigationSource.navigationRevision;
        if (this._regionalNavigationSource !== null) {
            this._regionalNavigationSource.consumeNavigationChanges(this._navigationChangeVisitor);
        }
        this._targetDirty = true;
        this._costDirty = true;
        this._fullCostRebuild = true;
        this.rebuildIfDirty();
    }

    protected update() {
        this._heroNode.getWorldPosition(this._heroWorldPosition);
        const playerWorldCellX = Math.floor(this._heroWorldPosition.x / CELL_SIZE);
        const playerWorldCellY = Math.floor(this._heroWorldPosition.y / CELL_SIZE);
        if (playerWorldCellX !== this._playerWorldCellX || playerWorldCellY !== this._playerWorldCellY) {
            this._playerWorldCellX = playerWorldCellX;
            this._playerWorldCellY = playerWorldCellY;
            this._targetDirty = true;
        }

        const centerWorldCellX = this._originWorldCellX + HALF_GRID_WIDTH;
        const centerWorldCellY = this._originWorldCellY + HALF_GRID_HEIGHT;
        if (Math.abs(playerWorldCellX - centerWorldCellX) > RECENTER_THRESHOLD_CELLS
            || Math.abs(playerWorldCellY - centerWorldCellY) > RECENTER_THRESHOLD_CELLS) {
            const nextOriginWorldCellX = playerWorldCellX - HALF_GRID_WIDTH;
            const nextOriginWorldCellY = playerWorldCellY - HALF_GRID_HEIGHT;
            this._windowShiftX = nextOriginWorldCellX - this._originWorldCellX;
            this._windowShiftY = nextOriginWorldCellY - this._originWorldCellY;
            this._originWorldCellX = nextOriginWorldCellX;
            this._originWorldCellY = nextOriginWorldCellY;
            this._costDirty = true;
            this._targetDirty = true;
        }

        if (this._navigationRevision !== this._navigationSource.navigationRevision) {
            this._navigationRevision = this._navigationSource.navigationRevision;
            if (this._regionalNavigationSource === null) {
                this._costDirty = true;
                this._fullCostRebuild = true;
            } else if (!this._regionalNavigationSource.consumeNavigationChanges(this._navigationChangeVisitor)) {
                throw new Error('[LocalFlowFieldManager] 导航版本变化但缺少区域变化数据');
            }
        }
        this.rebuildIfDirty();
    }

    /** 按障碍世界范围标记需要重新采样的 Cost 格 */
    private markCostDirtyByWorldBounds(full: boolean, minX: number, maxX: number, minY: number, maxY: number) {
        if (full) {
            this._costDirty = true;
            this._fullCostRebuild = true;
            return;
        }
        /** 障碍体积变化会影响的局部格最小 X */
        const localMinX = Math.floor((minX - NAV_AGENT_RADIUS) / CELL_SIZE) - this._originWorldCellX;
        /** 障碍体积变化会影响的局部格最大 X */
        const localMaxX = Math.floor((maxX + NAV_AGENT_RADIUS) / CELL_SIZE) - this._originWorldCellX;
        /** 障碍体积变化会影响的局部格最小 Y */
        const localMinY = Math.floor((minY - NAV_AGENT_RADIUS) / CELL_SIZE) - this._originWorldCellY;
        /** 障碍体积变化会影响的局部格最大 Y */
        const localMaxY = Math.floor((maxY + NAV_AGENT_RADIUS) / CELL_SIZE) - this._originWorldCellY;
        if (localMaxX < 0 || localMinX >= GRID_WIDTH || localMaxY < 0 || localMinY >= GRID_HEIGHT) {
            return;
        }
        this._dirtyCostMinX = Math.min(this._dirtyCostMinX, Math.max(0, localMinX));
        this._dirtyCostMaxX = Math.max(this._dirtyCostMaxX, Math.min(GRID_WIDTH - 1, localMaxX));
        this._dirtyCostMinY = Math.min(this._dirtyCostMinY, Math.max(0, localMinY));
        this._dirtyCostMaxY = Math.max(this._dirtyCostMaxY, Math.min(GRID_HEIGHT - 1, localMaxY));
        this._costDirty = true;
    }

    /** 判断世界坐标是否进入内层接管矩形 */
    public shouldEnter(worldPosition: Vec3) {
        const localX = Math.floor(worldPosition.x / CELL_SIZE) - this._originWorldCellX;
        const localY = Math.floor(worldPosition.y / CELL_SIZE) - this._originWorldCellY;
        return localX >= ENTER_MARGIN_CELLS && localX < GRID_WIDTH - ENTER_MARGIN_CELLS
            && localY >= ENTER_MARGIN_CELLS && localY < GRID_HEIGHT - ENTER_MARGIN_CELLS;
    }

    /** 判断世界坐标是否离开外层保持矩形 */
    public shouldExit(worldPosition: Vec3) {
        const localX = Math.floor(worldPosition.x / CELL_SIZE) - this._originWorldCellX;
        const localY = Math.floor(worldPosition.y / CELL_SIZE) - this._originWorldCellY;
        return localX < EXIT_MARGIN_CELLS || localX >= GRID_WIDTH - EXIT_MARGIN_CELLS
            || localY < EXIT_MARGIN_CELLS || localY >= GRID_HEIGHT - EXIT_MARGIN_CELLS;
    }

    /** 判断移动目标是否仍是当前玩家所在格 */
    public isCurrentTarget(targetWorldPosition: Vec3) {
        return Math.floor(targetWorldPosition.x / CELL_SIZE) === this._playerWorldCellX
            && Math.floor(targetWorldPosition.y / CELL_SIZE) === this._playerWorldCellY;
    }

    /** 判断位置是否位于可走且可达格 */
    public isWalkableAndReachable(worldPosition: Vec3) {
        const index = this.worldPositionToIndex(worldPosition);
        return index >= 0 && this._costField[index] !== BLOCKED && this._integrationField[index] !== UNREACHABLE;
    }

    /** 查询指定世界坐标的流场方向 */
    public queryDirection(worldPosition: Vec3, outDirection: Vec3) {
        outDirection.set(0, 0, 0);
        if (this._state !== FlowFieldState.READY) {
            return FlowQueryStatus.FLOW_NOT_READY;
        }
        const localX = Math.floor(worldPosition.x / CELL_SIZE) - this._originWorldCellX;
        const localY = Math.floor(worldPosition.y / CELL_SIZE) - this._originWorldCellY;
        if (!this.isInsideLocal(localX, localY)) {
            return FlowQueryStatus.OUTSIDE;
        }
        const index = this.localCellToIndex(localX, localY);
        if (this._costField[index] === BLOCKED) {
            this._profile.invalidCellCount += 1;
            return FlowQueryStatus.BLOCKED;
        }
        if (this._integrationField[index] === UNREACHABLE) {
            this._profile.invalidCellCount += 1;
            return FlowQueryStatus.UNREACHABLE;
        }
        if (localX === this._currentTargetLocalX && localY === this._currentTargetLocalY) {
            return FlowQueryStatus.AT_TARGET;
        }
        const directionCode = this._patchState === FlowPatchState.READY && this._patchValidField[index] !== 0
            ? this._patchDirectionField[index]
            : this._directionField[index];
        if (directionCode <= 0 || directionCode > 8) {
            return FlowQueryStatus.INVALID;
        }
        outDirection.set(WORLD_DIRECTION_X[directionCode], WORLD_DIRECTION_Y[directionCode], 0);
        return FlowQueryStatus.VALID_DIRECTION;
    }

    /** 注册一个普通怪导航状态 */
    public registerMonsterMode(mode: MonsterNavigationMode) {
        this.changeModeCount(mode, 1);
    }

    /** 注销一个普通怪导航状态 */
    public unregisterMonsterMode(mode: MonsterNavigationMode) {
        this.changeModeCount(mode, -1);
    }

    /** 记录普通怪导航状态切换 */
    public changeMonsterMode(previousMode: MonsterNavigationMode, nextMode: MonsterNavigationMode) {
        if (previousMode === nextMode) {
            return;
        }
        this.changeModeCount(previousMode, -1);
        this.changeModeCount(nextMode, 1);
    }

    /** 在有限窗口范围内查找最近的可走且可达格 */
    public findNearestValidPosition(worldPosition: Vec3, outPosition: Vec3) {
        this._profile.recoveryAttemptCount += 1;
        const startLocalX = Math.floor(worldPosition.x / CELL_SIZE) - this._originWorldCellX;
        const startLocalY = Math.floor(worldPosition.y / CELL_SIZE) - this._originWorldCellY;
        if (!this.isInsideLocal(startLocalX, startLocalY)) {
            this._profile.recoveryFailedCount += 1;
            return false;
        }

        this._recoveryGeneration += 1;
        if (this._recoveryGeneration >= UNREACHABLE) {
            this._recoveryVisited.fill(0);
            this._recoveryGeneration = 1;
        }
        const generation = this._recoveryGeneration;
        let head = 0;
        let tail = 0;
        const startIndex = this.localCellToIndex(startLocalX, startLocalY);
        this._recoveryQueue[tail++] = startIndex;
        this._recoveryVisited[startIndex] = generation;

        while (head < tail) {
            const index = this._recoveryQueue[head++];
            const localX = index % GRID_WIDTH;
            const localY = Math.floor(index / GRID_WIDTH);
            if (Math.max(Math.abs(localX - startLocalX), Math.abs(localY - startLocalY)) > RECOVERY_MAX_RADIUS) {
                continue;
            }
            if (this._costField[index] !== BLOCKED && this._integrationField[index] !== UNREACHABLE) {
                outPosition.set(
                    (this._originWorldCellX + localX + 0.5) * CELL_SIZE,
                    (this._originWorldCellY + localY + 0.5) * CELL_SIZE,
                    worldPosition.z,
                );
                this._profile.recoverySuccessCount += 1;
                return true;
            }
            for (let direction = 1; direction <= 8; direction++) {
                const nextX = localX + DIRECTION_X[direction];
                const nextY = localY + DIRECTION_Y[direction];
                if (!this.isInsideLocal(nextX, nextY)) {
                    continue;
                }
                const nextIndex = this.localCellToIndex(nextX, nextY);
                if (this._recoveryVisited[nextIndex] === generation) {
                    continue;
                }
                this._recoveryVisited[nextIndex] = generation;
                this._recoveryQueue[tail++] = nextIndex;
            }
        }
        this._profile.recoveryFailedCount += 1;
        return false;
    }

    /** 按 Dirty 状态同步重建流场 */
    private rebuildIfDirty() {
        if (!this._targetDirty && !this._costDirty) {
            return;
        }
        const costWasDirty = this._costDirty;
        if (this._costDirty) {
            const costStart = performance.now();
            this.rebuildCostField();
            this._profile.lastCostBuildMs = performance.now() - costStart;
            this._profile.costRebuildCount += 1;
        }
        if (!this.resolveTargetCell()) {
            this._state = FlowFieldState.INVALID_TARGET;
            this._costDirty = false;
            this._targetDirty = false;
            console.warn('[LocalFlowFieldManager] 玩家附近不存在合法流场目标格');
            return;
        }
        this._costDirty = false;
        this._targetDirty = false;
        if (!costWasDirty && this._state === FlowFieldState.READY
            && this._currentTargetLocalX === this._baseTargetLocalX
            && this._currentTargetLocalY === this._baseTargetLocalY) {
            this.clearPatch();
            this._profile.baseTargetDistanceCells = 0;
            return;
        }
        if (!costWasDirty && this._state === FlowFieldState.READY && this.canBuildPatch()) {
            if (this.rebuildPatch()) {
                return;
            }
            this._profile.patchFallbackCount += 1;
        }
        this.rebuildBaseFlow();
    }

    /** 全量重建权威 Base Integration 与 Base Direction */
    private rebuildBaseFlow() {
        const rebuildStart = performance.now();
        this._state = FlowFieldState.BUILDING;
        this.clearPatch();
        const integrationStart = performance.now();
        this.rebuildIntegrationField();
        this._profile.lastIntegrationBuildMs = performance.now() - integrationStart;
        const directionStart = performance.now();
        this.rebuildDirectionField();
        this._profile.lastDirectionBuildMs = performance.now() - directionStart;
        this._baseTargetLocalX = this._currentTargetLocalX;
        this._baseTargetLocalY = this._currentTargetLocalY;
        this._state = FlowFieldState.READY;
        const rebuildMs = performance.now() - rebuildStart;
        this._profile.lastRebuildMs = rebuildMs;
        this._profile.maxRebuildMs = Math.max(this._profile.maxRebuildMs, rebuildMs);
        this._profile.flowRebuildCount += 1;
        this._profileSamples[this._profileSampleIndex] = rebuildMs;
        this._profileSampleIndex = (this._profileSampleIndex + 1) % PROFILE_SAMPLE_COUNT;
        if (this._profileSampleIndex === 0) {
            this.updateProfilePercentiles();
        }
    }

    /** 全量读取当前窗口的导航 Cost */
    private rebuildCostField() {
        if (this._costInitialized && !this._fullCostRebuild) {
            if (this._windowShiftX !== 0 || this._windowShiftY !== 0) {
                if (Math.abs(this._windowShiftX) < GRID_WIDTH && Math.abs(this._windowShiftY) < GRID_HEIGHT) {
                    this.rebuildShiftedCostField();
                } else {
                    this.rebuildFullCostField();
                    return;
                }
            }
            this.rebuildDirtyCostField();
            this.resetCostDirtyRange();
            this._windowShiftX = 0;
            this._windowShiftY = 0;
            return;
        }
        this.rebuildFullCostField();
    }

    /** 全量读取当前窗口的导航 Cost */
    private rebuildFullCostField() {
        for (let localY = 0; localY < GRID_HEIGHT; localY++) {
            const worldY = (this._originWorldCellY + localY + 0.5) * CELL_SIZE;
            for (let localX = 0; localX < GRID_WIDTH; localX++) {
                const worldX = (this._originWorldCellX + localX + 0.5) * CELL_SIZE;
                this._queryWorldPosition.set(worldX, worldY, 0);
                const index = this.localCellToIndex(localX, localY);
                this._costField[index] = this._navigationSource.isWorldPositionWalkable(
                    this._queryWorldPosition,
                    NAV_AGENT_RADIUS,
                ) ? NORMAL_COST : BLOCKED;
            }
        }
        this._costInitialized = true;
        this._fullCostRebuild = false;
        this.resetCostDirtyRange();
        this._windowShiftX = 0;
        this._windowShiftY = 0;
    }

    /** 只重新采样障碍变化覆盖的 Cost 格 */
    private rebuildDirtyCostField() {
        if (this._dirtyCostMaxX < this._dirtyCostMinX || this._dirtyCostMaxY < this._dirtyCostMinY) {
            return;
        }
        for (let localY = this._dirtyCostMinY; localY <= this._dirtyCostMaxY; localY++) {
            const worldY = (this._originWorldCellY + localY + 0.5) * CELL_SIZE;
            for (let localX = this._dirtyCostMinX; localX <= this._dirtyCostMaxX; localX++) {
                const worldX = (this._originWorldCellX + localX + 0.5) * CELL_SIZE;
                this._queryWorldPosition.set(worldX, worldY, 0);
                this._costField[this.localCellToIndex(localX, localY)] = this._navigationSource.isWorldPositionWalkable(
                    this._queryWorldPosition,
                    NAV_AGENT_RADIUS,
                ) ? NORMAL_COST : BLOCKED;
            }
        }
    }

    /** 清空 Cost 局部脏范围 */
    private resetCostDirtyRange() {
        this._dirtyCostMinX = GRID_WIDTH;
        this._dirtyCostMaxX = -1;
        this._dirtyCostMinY = GRID_HEIGHT;
        this._dirtyCostMaxY = -1;
    }

    /** 复用窗口重叠区域，只查询新进入的行列 */
    private rebuildShiftedCostField() {
        for (let localY = 0; localY < GRID_HEIGHT; localY++) {
            const oldLocalY = localY + this._windowShiftY;
            const worldY = (this._originWorldCellY + localY + 0.5) * CELL_SIZE;
            for (let localX = 0; localX < GRID_WIDTH; localX++) {
                const newIndex = this.localCellToIndex(localX, localY);
                const oldLocalX = localX + this._windowShiftX;
                if (this.isInsideLocal(oldLocalX, oldLocalY)) {
                    this._costBuffer[newIndex] = this._costField[this.localCellToIndex(oldLocalX, oldLocalY)];
                    continue;
                }
                const worldX = (this._originWorldCellX + localX + 0.5) * CELL_SIZE;
                this._queryWorldPosition.set(worldX, worldY, 0);
                this._costBuffer[newIndex] = this._navigationSource.isWorldPositionWalkable(
                    this._queryWorldPosition,
                    NAV_AGENT_RADIUS,
                ) ? NORMAL_COST : BLOCKED;
            }
        }
        const oldCostField = this._costField;
        this._costField = this._costBuffer;
        this._costBuffer = oldCostField;
    }

    /** 解析玩家所在格或附近最近合法目标格 */
    private resolveTargetCell() {
        const playerLocalX = this._playerWorldCellX - this._originWorldCellX;
        const playerLocalY = this._playerWorldCellY - this._originWorldCellY;
        if (this.isInsideLocal(playerLocalX, playerLocalY)) {
            const playerIndex = this.localCellToIndex(playerLocalX, playerLocalY);
            if (this._costField[playerIndex] !== BLOCKED) {
                this._currentTargetLocalX = playerLocalX;
                this._currentTargetLocalY = playerLocalY;
                return true;
            }
        }
        for (let radius = 1; radius <= TARGET_RECOVERY_MAX_RADIUS; radius++) {
            for (let offsetY = -radius; offsetY <= radius; offsetY++) {
                for (let offsetX = -radius; offsetX <= radius; offsetX++) {
                    if (Math.max(Math.abs(offsetX), Math.abs(offsetY)) !== radius) {
                        continue;
                    }
                    const localX = playerLocalX + offsetX;
                    const localY = playerLocalY + offsetY;
                    if (!this.isInsideLocal(localX, localY)) {
                        continue;
                    }
                    if (this._costField[this.localCellToIndex(localX, localY)] !== BLOCKED) {
                        this._currentTargetLocalX = localX;
                        this._currentTargetLocalY = localY;
                        return true;
                    }
                }
            }
        }
        this._currentTargetLocalX = -1;
        this._currentTargetLocalY = -1;
        return false;
    }

    /** 判断本次仅 Target 变化是否允许尝试局部方向修补 */
    private canBuildPatch() {
        if (this._baseTargetLocalX < 0 || this._baseTargetLocalY < 0) {
            return false;
        }
        const targetDistance = Math.max(
            Math.abs(this._currentTargetLocalX - this._baseTargetLocalX),
            Math.abs(this._currentTargetLocalY - this._baseTargetLocalY),
        );
        this._profile.baseTargetDistanceCells = targetDistance;
        return targetDistance > 0 && targetDistance <= PATCH_MAX_TARGET_DISTANCE_CELLS;
    }

    /** 构建 Current Target 周围的局部方向修补 */
    private rebuildPatch() {
        const patchStart = performance.now();
        this._patchState = FlowPatchState.BUILDING;
        this._profile.patchBuildCount += 1;
        this._patchMinX = Math.max(
            0,
            Math.min(this._baseTargetLocalX, this._currentTargetLocalX) - PATCH_RADIUS_CELLS,
        );
        this._patchMaxX = Math.min(
            GRID_WIDTH - 1,
            Math.max(this._baseTargetLocalX, this._currentTargetLocalX) + PATCH_RADIUS_CELLS,
        );
        this._patchMinY = Math.max(
            0,
            Math.min(this._baseTargetLocalY, this._currentTargetLocalY) - PATCH_RADIUS_CELLS,
        );
        this._patchMaxY = Math.min(
            GRID_HEIGHT - 1,
            Math.max(this._baseTargetLocalY, this._currentTargetLocalY) + PATCH_RADIUS_CELLS,
        );
        this._patchValidField.fill(0);
        this._patchDirectionField.fill(0);
        this._patchIntegrationField.fill(UNREACHABLE);
        this.rebuildPatchIntegration();
        this.rebuildPatchDirection();
        const patchCellCount = (this._patchMaxX - this._patchMinX + 1) * (this._patchMaxY - this._patchMinY + 1);
        this._profile.lastPatchCellCount = patchCellCount;
        if (!this.validatePatchConnection()) {
            this._patchState = FlowPatchState.FAILED;
            this.recordPatchBuildTime(patchStart);
            return false;
        }
        this._patchState = FlowPatchState.READY;
        this._profile.patchSuccessCount += 1;
        this._profile.averagePatchCellCount += (
            patchCellCount - this._profile.averagePatchCellCount
        ) / this._profile.patchSuccessCount;
        this.recordPatchBuildTime(patchStart);
        return true;
    }

    /** 在 Patch Region 内构建到 Current Target 的积分场 */
    private rebuildPatchIntegration() {
        this._heapPosition.fill(-1);
        this._heapCount = 0;
        const targetIndex = this.localCellToIndex(this._currentTargetLocalX, this._currentTargetLocalY);
        this._patchIntegrationField[targetIndex] = 0;
        this.pushOrDecreaseHeap(targetIndex, 0);
        while (this._heapCount > 0) {
            const currentIndex = this.popHeap();
            const currentCost = this._patchIntegrationField[currentIndex];
            const currentX = currentIndex % GRID_WIDTH;
            const currentY = Math.floor(currentIndex / GRID_WIDTH);
            for (let direction = 1; direction <= 8; direction++) {
                const nextX = currentX + DIRECTION_X[direction];
                const nextY = currentY + DIRECTION_Y[direction];
                if (!this.isInsidePatch(nextX, nextY)
                    || !this.canMoveBetween(currentX, currentY, nextX, nextY)) {
                    continue;
                }
                const nextIndex = this.localCellToIndex(nextX, nextY);
                const moveCost = DIRECTION_X[direction] === 0 || DIRECTION_Y[direction] === 0
                    ? ORTHOGONAL_COST
                    : DIAGONAL_COST;
                const nextCost = currentCost + moveCost * this._costField[nextIndex];
                if (nextCost >= this._patchIntegrationField[nextIndex]) {
                    continue;
                }
                this._patchIntegrationField[nextIndex] = nextCost;
                this.pushOrDecreaseHeap(nextIndex, nextCost);
            }
        }
    }

    /** 根据局部积分场生成 Patch Direction */
    private rebuildPatchDirection() {
        for (let localY = this._patchMinY; localY <= this._patchMaxY; localY++) {
            for (let localX = this._patchMinX; localX <= this._patchMaxX; localX++) {
                const index = this.localCellToIndex(localX, localY);
                const currentCost = this._patchIntegrationField[index];
                if (currentCost === UNREACHABLE || this._costField[index] === BLOCKED) {
                    continue;
                }
                this._patchValidField[index] = 1;
                if (currentCost === 0) {
                    continue;
                }
                let bestTotalCost = Number.MAX_SAFE_INTEGER;
                let bestDirection = 0;
                for (let direction = 1; direction <= 8; direction++) {
                    const nextX = localX + DIRECTION_X[direction];
                    const nextY = localY + DIRECTION_Y[direction];
                    if (!this.isInsidePatch(nextX, nextY)
                        || !this.canMoveBetween(localX, localY, nextX, nextY)) {
                        continue;
                    }
                    const nextCost = this._patchIntegrationField[this.localCellToIndex(nextX, nextY)];
                    if (nextCost === UNREACHABLE) {
                        continue;
                    }
                    const moveCost = DIRECTION_X[direction] === 0 || DIRECTION_Y[direction] === 0
                        ? ORTHOGONAL_COST
                        : DIAGONAL_COST;
                    const totalCost = nextCost + moveCost * this._costField[index];
                    if (totalCost < bestTotalCost) {
                        bestTotalCost = totalCost;
                        bestDirection = direction;
                    }
                }
                this._patchDirectionField[index] = bestDirection;
            }
        }
    }

    /** 校验 Base Flow 进入 Patch 后能够稳定抵达 Current Target */
    private validatePatchConnection() {
        const baseTargetIndex = this.localCellToIndex(this._baseTargetLocalX, this._baseTargetLocalY);
        if (this._patchValidField[baseTargetIndex] === 0) {
            return false;
        }
        if (!this.validatePatchBoundaryEntries()) {
            return false;
        }
        this._patchTraceVisited.fill(0);
        let localX = this._baseTargetLocalX;
        let localY = this._baseTargetLocalY;
        const maxTraceSteps = (this._patchMaxX - this._patchMinX + 1)
            * (this._patchMaxY - this._patchMinY + 1);
        for (let step = 0; step <= maxTraceSteps; step++) {
            if (localX === this._currentTargetLocalX && localY === this._currentTargetLocalY) {
                return true;
            }
            const index = this.localCellToIndex(localX, localY);
            if (this._patchTraceVisited[index] !== 0) {
                return false;
            }
            this._patchTraceVisited[index] = 1;
            const direction = this._patchDirectionField[index];
            if (direction <= 0 || direction > 8) {
                return false;
            }
            localX += DIRECTION_X[direction];
            localY += DIRECTION_Y[direction];
            if (!this.isInsidePatch(localX, localY)) {
                return false;
            }
        }
        return false;
    }

    /** 校验所有从 Base Flow 进入 Patch 的边界入口均可被接管 */
    private validatePatchBoundaryEntries() {
        const outerMinX = Math.max(0, this._patchMinX - 1);
        const outerMaxX = Math.min(GRID_WIDTH - 1, this._patchMaxX + 1);
        const outerMinY = Math.max(0, this._patchMinY - 1);
        const outerMaxY = Math.min(GRID_HEIGHT - 1, this._patchMaxY + 1);
        for (let localY = outerMinY; localY <= outerMaxY; localY++) {
            for (let localX = outerMinX; localX <= outerMaxX; localX++) {
                if (this.isInsidePatch(localX, localY)) {
                    continue;
                }
                const index = this.localCellToIndex(localX, localY);
                const direction = this._directionField[index];
                if (direction <= 0 || direction > 8 || this._integrationField[index] === UNREACHABLE) {
                    continue;
                }
                const nextX = localX + DIRECTION_X[direction];
                const nextY = localY + DIRECTION_Y[direction];
                if (this.isInsidePatch(nextX, nextY)
                    && this._patchValidField[this.localCellToIndex(nextX, nextY)] === 0) {
                    return false;
                }
            }
        }
        return true;
    }

    /** 清空局部方向修补 */
    private clearPatch() {
        this._patchState = FlowPatchState.NONE;
        this._patchValidField.fill(0);
        this._patchMinX = 0;
        this._patchMaxX = -1;
        this._patchMinY = 0;
        this._patchMaxY = -1;
    }

    /** 记录一次局部方向修补耗时 */
    private recordPatchBuildTime(patchStart: number) {
        const patchBuildMs = performance.now() - patchStart;
        this._profile.lastPatchBuildMs = patchBuildMs;
        this._profile.maxPatchBuildMs = Math.max(this._profile.maxPatchBuildMs, patchBuildMs);
    }

    /** 判断局部格是否位于当前 Patch Region */
    private isInsidePatch(localX: number, localY: number) {
        return localX >= this._patchMinX && localX <= this._patchMaxX
            && localY >= this._patchMinY && localY <= this._patchMaxY;
    }

    /** 使用无分配二叉堆构建带权积分场 */
    private rebuildIntegrationField() {
        this._integrationField.fill(UNREACHABLE);
        this._heapPosition.fill(-1);
        this._heapCount = 0;
        const targetIndex = this.localCellToIndex(this._currentTargetLocalX, this._currentTargetLocalY);
        this._integrationField[targetIndex] = 0;
        this.pushOrDecreaseHeap(targetIndex, 0);

        while (this._heapCount > 0) {
            const currentIndex = this.popHeap();
            const currentCost = this._integrationField[currentIndex];
            const currentX = currentIndex % GRID_WIDTH;
            const currentY = Math.floor(currentIndex / GRID_WIDTH);
            for (let direction = 1; direction <= 8; direction++) {
                const nextX = currentX + DIRECTION_X[direction];
                const nextY = currentY + DIRECTION_Y[direction];
                if (!this.canMoveBetween(currentX, currentY, nextX, nextY)) {
                    continue;
                }
                const nextIndex = this.localCellToIndex(nextX, nextY);
                const moveCost = DIRECTION_X[direction] === 0 || DIRECTION_Y[direction] === 0
                    ? ORTHOGONAL_COST
                    : DIAGONAL_COST;
                const nextCost = currentCost + moveCost * this._costField[nextIndex];
                if (nextCost >= this._integrationField[nextIndex]) {
                    continue;
                }
                this._integrationField[nextIndex] = nextCost;
                this.pushOrDecreaseHeap(nextIndex, nextCost);
            }
        }
    }

    /** 按积分下降方向生成方向场 */
    private rebuildDirectionField() {
        this._directionField.fill(0);
        for (let localY = 0; localY < GRID_HEIGHT; localY++) {
            for (let localX = 0; localX < GRID_WIDTH; localX++) {
                const index = this.localCellToIndex(localX, localY);
                const currentCost = this._integrationField[index];
                if (this._costField[index] === BLOCKED || currentCost === UNREACHABLE || currentCost === 0) {
                    continue;
                }
                let bestTotalCost = Number.MAX_SAFE_INTEGER;
                let bestDirection = 0;
                for (let direction = 1; direction <= 8; direction++) {
                    const nextX = localX + DIRECTION_X[direction];
                    const nextY = localY + DIRECTION_Y[direction];
                    if (!this.canMoveBetween(localX, localY, nextX, nextY)) {
                        continue;
                    }
                    const nextCost = this._integrationField[this.localCellToIndex(nextX, nextY)];
                    if (nextCost === UNREACHABLE) {
                        continue;
                    }
                    const moveCost = DIRECTION_X[direction] === 0 || DIRECTION_Y[direction] === 0
                        ? ORTHOGONAL_COST
                        : DIAGONAL_COST;
                    const totalCost = nextCost + moveCost * this._costField[index];
                    if (totalCost < bestTotalCost) {
                        bestTotalCost = totalCost;
                        bestDirection = direction;
                    }
                }
                this._directionField[index] = bestDirection;
            }
        }
    }

    /** 检查八方向邻接与斜向穿角 */
    private canMoveBetween(fromX: number, fromY: number, toX: number, toY: number) {
        if (!this.isInsideLocal(toX, toY)) {
            return false;
        }
        if (this._costField[this.localCellToIndex(toX, toY)] === BLOCKED) {
            return false;
        }
        const deltaX = toX - fromX;
        const deltaY = toY - fromY;
        if (deltaX === 0 || deltaY === 0) {
            return true;
        }
        return this._costField[this.localCellToIndex(fromX + deltaX, fromY)] !== BLOCKED
            && this._costField[this.localCellToIndex(fromX, fromY + deltaY)] !== BLOCKED;
    }

    /** 插入格子或降低其堆权重 */
    private pushOrDecreaseHeap(cellIndex: number, cost: number) {
        let heapIndex = this._heapPosition[cellIndex];
        if (heapIndex < 0) {
            heapIndex = this._heapCount;
            this._heapCount += 1;
            this._heapCell[heapIndex] = cellIndex;
            this._heapPosition[cellIndex] = heapIndex;
        }
        this._heapCost[heapIndex] = cost;
        while (heapIndex > 0) {
            const parentIndex = (heapIndex - 1) >> 1;
            if (this._heapCost[parentIndex] <= cost) {
                break;
            }
            this.swapHeap(heapIndex, parentIndex);
            heapIndex = parentIndex;
        }
    }

    /** 弹出积分最小格 */
    private popHeap() {
        const cellIndex = this._heapCell[0];
        this._heapPosition[cellIndex] = -1;
        this._heapCount -= 1;
        if (this._heapCount <= 0) {
            return cellIndex;
        }
        const lastCell = this._heapCell[this._heapCount];
        const lastCost = this._heapCost[this._heapCount];
        this._heapCell[0] = lastCell;
        this._heapCost[0] = lastCost;
        this._heapPosition[lastCell] = 0;
        let heapIndex = 0;
        while (true) {
            const leftIndex = heapIndex * 2 + 1;
            if (leftIndex >= this._heapCount) {
                break;
            }
            const rightIndex = leftIndex + 1;
            let childIndex = leftIndex;
            if (rightIndex < this._heapCount && this._heapCost[rightIndex] < this._heapCost[leftIndex]) {
                childIndex = rightIndex;
            }
            if (this._heapCost[heapIndex] <= this._heapCost[childIndex]) {
                break;
            }
            this.swapHeap(heapIndex, childIndex);
            heapIndex = childIndex;
        }
        return cellIndex;
    }

    /** 交换二叉堆节点 */
    private swapHeap(firstIndex: number, secondIndex: number) {
        const firstCell = this._heapCell[firstIndex];
        const firstCost = this._heapCost[firstIndex];
        const secondCell = this._heapCell[secondIndex];
        this._heapCell[firstIndex] = secondCell;
        this._heapCost[firstIndex] = this._heapCost[secondIndex];
        this._heapPosition[secondCell] = firstIndex;
        this._heapCell[secondIndex] = firstCell;
        this._heapCost[secondIndex] = firstCost;
        this._heapPosition[firstCell] = secondIndex;
    }

    /** 世界坐标转换为当前窗口数组下标 */
    private worldPositionToIndex(worldPosition: Vec3) {
        const localX = Math.floor(worldPosition.x / CELL_SIZE) - this._originWorldCellX;
        const localY = Math.floor(worldPosition.y / CELL_SIZE) - this._originWorldCellY;
        if (!this.isInsideLocal(localX, localY)) {
            return -1;
        }
        return this.localCellToIndex(localX, localY);
    }

    /** 局部格转换为连续数组下标 */
    private localCellToIndex(localX: number, localY: number) {
        return localY * GRID_WIDTH + localX;
    }

    /** 判断局部格是否位于流场窗口内 */
    private isInsideLocal(localX: number, localY: number) {
        return localX >= 0 && localX < GRID_WIDTH && localY >= 0 && localY < GRID_HEIGHT;
    }

    /** 调整指定导航模式的实时数量 */
    private changeModeCount(mode: MonsterNavigationMode, delta: number) {
        if (mode === MonsterNavigationMode.DIRECT) {
            this._profile.directMonsterCount += delta;
            return;
        }
        if (mode === MonsterNavigationMode.FLOW) {
            this._profile.activeFlowMonsterCount += delta;
            return;
        }
        if (mode === MonsterNavigationMode.RECOVER) {
            this._profile.recoverMonsterCount += delta;
            return;
        }
        this._profile.recoverFailedMonsterCount += delta;
    }

    /** 使用预分配工作区低频计算重建耗时百分位 */
    private updateProfilePercentiles() {
        this._profileWorkingSamples.set(this._profileSamples);
        this._profileWorkingSamples.sort();
        this._profile.p95RebuildMs = this._profileWorkingSamples[Math.floor((PROFILE_SAMPLE_COUNT - 1) * 0.95)];
        this._profile.p99RebuildMs = this._profileWorkingSamples[Math.floor((PROFILE_SAMPLE_COUNT - 1) * 0.99)];
    }
}
