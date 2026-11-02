/**
 * ObjectPoolManager - 全局对象池管理器（组件版）
 *
 * 当前职责：
 * - 管理对象池配置映射
 * - 支持编辑器静态配置对象池
 * - 支持运行时动态注册对象池
 * - 提供对象创建与回收能力
 * - 注册时按帧后台预热，避免一次性实例化造成卡顿
 *
 * 用法示例：
 * 1) 在场景中创建节点并挂载 ObjectPoolManager 组件
 * 2) 在编辑器中配置 poolItemConfigs 数组，或运行时调用 registerConfig / registerConfigByPath 注册
 * 3) AppBoot 中初始化：app.objectPoolMgr = this.node.getComponent(ObjectPoolManager)
 * 4) 通过 spawnAndInit 创建对象，通过 recycle 回收到对象池
 *
 * 公开接口说明：
 * - init：初始化配置映射，通常由启动流程调用一次
 * - registerConfig：运行时直接使用 Prefab 注册对象池配置，可指定预热数量、最大容量、脚本类名
 * - registerConfigByPath：运行时通过资源路径加载 Prefab 后注册对象池配置
 * - spawnAndInit：从对象池取出节点，若池为空则实例化，并自动调用缓存脚本的 initUI
     * - spawnEffectAndRecycle：创建特效节点并播放节点树内全部默认动画，按最长时长自动回收
     * - recycle：将节点回收到对象池；若超过最大容量则直接销毁
     * - clearBattleRuntimeState：切换战斗时清理旧局任务与失效活跃引用，保留可复用池节点
     * - clearAllPools：清空对象池缓存节点、后台预热队列与运行时缓存；可选连配置一起清空
 *
 * 设计约束：
 * - 当前只负责对象池本身，不处理粒子播放逻辑
 * - 预热默认走后台分帧装填，每帧处理一个实例
 */
import { _decorator, Component, Node, NodePool, Vec3, instantiate, Animation, Prefab, js } from 'cc';
import app from '../../app';
import { PoolCapacityPolicy, PoolItemConfig } from './poolItemConfig';
import { BattleFrameScheduler, BattleFrameTaskCategory } from '../../game/battle/systems/battleFrameScheduler';

const { ccclass, property } = _decorator;

type PoolItemKey = string;

/** 对象池满载时回收最早活跃节点的业务处理器 */
type FullPoolRecycleHandler = (key: PoolItemKey, oldestActiveNode: Node) => boolean;

/** 等待分帧取用对象池的请求 */
interface PoolSpawnRequest {
    /** 对象池键名 */
    key: PoolItemKey;
    /** 初始化数据 */
    data: any;
    /** 目标父节点 */
    parent: Node;
    /** 目标世界坐标 */
    position: Vec3;
    /** 成功取到节点后的回调 */
    resolve: (node: Node) => void;
}

@ccclass('ObjectPoolManager')
export class ObjectPoolManager extends Component {
    /**
     * 对象池配置列表（预制体需手动拖拽）
     *
     * 用途：
     * - 配置编辑器内静态对象池内容
     * - 启动时由 init / onLoad 构建为运行时 Map
     *
     * 提示：首次添加组件后，可右键组件标题选择"重置"来填充预设配置
     */
    @property({
        type: [PoolItemConfig],
        displayName: "对象池配置列表",
        tooltip: "在此配置所有需要对象池管理的对象（如子弹/UI表现）。首次使用可右键组件选择【重置】来填充预设配置"
    })
    public poolItemConfigs: PoolItemConfig[] = [];

    /**
     * 编辑器重置时调用：填充预设配置项
     *
     * 作用：
     * - 方便首次挂载组件时快速生成示例配置
     *
     * 使用方法：在编辑器中右键组件标题 -> 重置
     */
    resetInEditor() {
        if (this.poolItemConfigs.length === 0) {
            this.poolItemConfigs = this._createDefaultConfigs();
        }
    }

    /**
     * 创建预设配置项（预制体为空，需手动拖拽）
     *
     * 作用：
     * - 生成编辑器示例项
     * - 仅用于初始化默认展示，不参与动态注册流程
     */
    private _createDefaultConfigs() {
        const configs: Array<{ desc: string; key: string; warm: number; max: number }> = [
            { desc: "金币", key: "gold", warm: 20, max: 100 },
        ];

        return configs.map(cfg => {
            const item = new PoolItemConfig();
            item.description = cfg.desc;
            item.key = cfg.key;
            item.warmCount = cfg.warm;
            item.maxCount = cfg.max;
            return item;
        });
    }

    /** 对象池映射：key -> NodePool */
    private _pools: Map<PoolItemKey, NodePool> = new Map();

    /** 配置映射：key -> PoolItemConfig（运行时构建，加速查找） */
    private _configMap: Map<PoolItemKey, PoolItemConfig> = new Map();

    /** 组件缓存：避免频繁 getComponent */
    private _animationCache: WeakMap<Node, Animation | null> = new WeakMap();
    /** 节点树动画列表缓存：避免重复递归扫描 */
    private _animationListCache: WeakMap<Node, Animation[]> = new WeakMap();
    /** 池对象脚本缓存：避免重复查找或重复挂载 */
    private _scriptCache: WeakMap<Node, Component | null> = new WeakMap();
    /** 自动回收令牌缓存：避免同一节点重复回收 */
    private _autoRecycleTokenCache: WeakMap<Node, number> = new WeakMap();
    /** 分帧预热任务队列 */
    private _warmQueue: Array<() => void> = [];
    /** 分帧预热任务是否正在执行 */
    private _isWarmQueueRunning = false;
    /** 加载流程是否正在独占消费预热队列 */
    private _isBlockingWarmupRunning = false;
    /** 分帧预热队列版本号，用于中断旧任务 */
    private _warmQueueVersion = 0;
    /** 自动回收令牌自增序号 */
    private _autoRecycleTokenSeed = 0;
    /** 当前绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 每帧最多预热的对象数量 */
    private readonly _warmTaskCountPerFrame: number = 5;
    /** 每帧最多处理的运行时取池请求数量 */
    private readonly _spawnRequestCountPerFrame: number = 20;
    /** 等待分帧取用对象池的请求队列 */
    private _spawnRequestQueue: PoolSpawnRequest[] = [];
    /** 已出池节点列表，队首为最早出池的节点 */
    private _activeNodeListMap: Map<PoolItemKey, Node[]> = new Map();
    /** 对象池满载回收处理器列表 */
    private _fullPoolRecycleHandlerSet: Set<FullPoolRecycleHandler> = new Set();

    /**
     * 绑定战斗分帧调度器，使对象池预热与战斗任务统一按帧轮询。
     * 场景外的预热仍保留原有逐帧队列，确保启动阶段可正常工作。
     */
    public bindBattleFrameScheduler(battleFrameScheduler: BattleFrameScheduler) {
        this._battleFrameScheduler = battleFrameScheduler;
        this._warmQueueVersion += 1;
        this._isWarmQueueRunning = false;
        battleFrameScheduler.registerTask(BattleFrameTaskCategory.POOL_WARMUP, this);
    }

    /**
     * 注册对象池满载时的业务回收处理器
     *
     * 掉落物等带有业务注册状态的节点不能由对象池直接覆盖，
     * 需先由业务侧注销相关索引并回收到对象池。
     */
    public registerFullPoolRecycleHandler(handler: FullPoolRecycleHandler) {
        this._fullPoolRecycleHandlerSet.add(handler);
    }

    /** 注销对象池满载时的业务回收处理器 */
    public unregisterFullPoolRecycleHandler(handler: FullPoolRecycleHandler) {
        this._fullPoolRecycleHandlerSet.delete(handler);
    }

    /** 执行一个对象池预热任务 */
    public processFrameTask() {
        this._processSpawnRequestQueue();
        if (this._isBlockingWarmupRunning) {
            return;
        }
        for (let i = 0; i < this._warmTaskCountPerFrame; i++) {
            if (this._warmQueue.length <= 0) {
                return;
            }
            const warmTask = this._warmQueue.shift();
            if (warmTask === undefined) {
                throw new Error('[ObjectPoolManager] 预热队列长度与任务内容不一致');
            }
            warmTask();
        }
    }

    /**
     * 初始化：构建配置映射
     *
     * 作用：
     * - 将编辑器中的数组配置转成运行时 Map
     * - 供后续 spawnAndInit / recycle 快速查找
     *
     * 调用时机：
     * - 由 AppBoot 调用
     * - 或在 onLoad 中自动调用
     */
    public init() {
        this._buildConfigMap();
    }

    protected onLoad() {
        this._buildConfigMap();
    }

    /** 判断指定对象池配置是否已注册 */
    public hasConfig(key: PoolItemKey) {
        return this._configMap.has(key);
    }

    /**
     * 构建配置映射：将数组转为 Map，加速运行时查找
     *
     * 作用：
     * - 只处理当前 poolItemConfigs 中有效的 key + prefab 配置
     * - 对缺失 prefab 的配置输出警告，便于排查
     */
    private _buildConfigMap() {
        this._configMap.clear();
        for (const config of this.poolItemConfigs) {
            if (config.key && config.prefab) {
                config.warmCount = Math.min(config.maxCount, Math.max(0, config.warmCount));
                this._configMap.set(config.key, config);
            }
        }
    }

    /**
     * 运行时注册对象池配置
     *
     * @param key 对象池键名
     * @param prefab 预制体资源
     * @param warmCount 预热数量
     * @param maxCount 最大容量
     * @param scriptName 自动挂载的脚本类名
     *
     * 作用：
     * - 在代码运行期间动态补充新的对象池配置
     * - 注册成功后可立即通过 key 使用 spawnAndInit
     * - 若 warmCount 大于 0，仅补齐到目标预热数量
     */
    public registerConfig(
        key: PoolItemKey,
        prefab: Prefab,
        warmCount: number = 0,
        maxCount: number = 50,
        scriptName: string = "",
        capacityPolicy: PoolCapacityPolicy = PoolCapacityPolicy.CACHE_ONLY,
    ) {
        const safeKey = key.trim();
        if (!safeKey) {
            return;
        }
        if (!prefab) {
            return;
        }
        const safeMaxCount = Math.max(1, maxCount);
        const safeWarmCount = Math.min(safeMaxCount, Math.max(0, warmCount));
        const safeScriptName = scriptName.trim();
        let config = this._configMap.get(safeKey);
        if (!config) {
            config = new PoolItemConfig();
            this.poolItemConfigs.push(config);
        }

        config.key = safeKey;
        config.prefab = prefab;
        config.warmCount = safeWarmCount;
        config.maxCount = safeMaxCount;
        config.scriptName = safeScriptName;
        config.capacityPolicy = capacityPolicy;

        this._configMap.set(safeKey, config);

        if (safeWarmCount > 0) {
            this._enqueueWarmTasks(safeKey, prefab, safeWarmCount, safeScriptName);
        }
    }

    /**
     * 按资源路径动态注册对象池配置
     *
     * @param key 对象池键名
     * @param prefabPath 预制体路径
     * @param warmCount 预热数量
     * @param maxCount 最大容量
     * @param bundleName 资源包名，留空表示从 resources 加载
     * @param scriptName 自动挂载的脚本类名
     *
     * 作用：
     * - 先通过 LoadResMgr 加载 Prefab
     * - 再复用 registerConfig 完成配置注册与后台预热
     */
    public async registerConfigByPath(
        key: PoolItemKey,
        prefabPath: string,
        warmCount: number = 0,
        maxCount: number = 50,
        bundleName: string = "",
        scriptName: string = "",
        capacityPolicy: PoolCapacityPolicy = PoolCapacityPolicy.CACHE_ONLY,
    ) {
        const safePath = prefabPath.trim();
        if (!safePath) {
            return;
        }
        const prefab = await app.loadResMgr.loadAsset<Prefab>(safePath, Prefab, bundleName);
        this.registerConfig(key, prefab, warmCount, maxCount, scriptName, capacityPolicy);
    }

    /**
     * 取出实例并自动分发初始化数据到业务脚本
     *
     * @param key 对象池键名
     * @param data 业务数据
     * @param parent 父节点
     * @param position 节点位置
     *
     * 作用：
     * - 优先从对象池复用节点
     * - 若池中没有可用节点，则按配置直接实例化
     * - 自动设置父节点、位置
     * - 不默认改 active，显示状态完全交给业务侧控制
     * - 若节点缓存了脚本组件，则默认调用该脚本的 initUI(data)
     */
    public async spawnAndInit(key: PoolItemKey,data?: any,parent?:Node, position?:Vec3,) {
        if (this._battleFrameScheduler === null || !app.commonModel.gameStatus) {
            return this._spawnAndInitImmediately(key, data, parent, position);
        }
        return new Promise<Node>((resolve) => {
            this._spawnRequestQueue.push({
                key: key,
                data: data,
                parent: parent,
                position: position,
                resolve: resolve,
            });
        });
    }

    /** 获取对象池节点已缓存的脚本组件 */
    public getCachedScript<T extends Component>(node: Node) {
        const script = this._scriptCache.get(node);
        if (script === undefined || script === null) {
            throw new Error(`[ObjectPoolManager] 对象池节点未缓存脚本组件: node=${node.name}`);
        }
        return script as T;
    }

    /**
     * 创建特效并按最长默认动画时长自动回收
     *
     * @param key 对象池键名
     * @param parent 父节点
     * @param position 节点位置
     *
     * 作用：
     * - 复用 spawnAndInit 生成或复用特效节点
     * - 播放节点及其子节点上的全部 Animation 默认动画
     * - 以最长动画时长为准，在播放结束后统一回收节点
     */
    public async spawnEffectAndRecycle(key: PoolItemKey, parent?: Node, position?: Vec3, scale: number = 1) {
        const node = await this.spawnAndInit(key, undefined, parent, position);
        node.active = true;
        node.setScale(scale, scale, scale);
        const longestDuration = this._playAllDefaultAnimations(node);
        const recycleToken = this._createAutoRecycleToken(node);
        this.scheduleOnce(() => {
            this._tryAutoRecycle(key, node, recycleToken);
        }, longestDuration);
        return node;
    }

    /**
     * 回收实例到对象池
     *
     * @param key 对象池键名
     * @param node 待回收的节点
     *
     * 作用：
     * - 回收前统一停止节点及其子节点上的 Animation
     * - 若对象池已达到最大容量，则不回池而是直接销毁
     * - 否则禁用节点并放回对象池，供下次复用
     */
    public recycle(key: PoolItemKey, node: Node) {
        if (!node) return;
        if (!node.isValid) {
            return;
        }
        this._invalidateAutoRecycleToken(node);
        this._removeActiveNode(key, node);

        const config = this._configMap.get(key);
        const pool = this._ensurePool(key);

        // 检查是否超出最大容量
        if (config && pool.size() >= config.maxCount) {
            // 超出最大容量，直接销毁
            node.destroy();
            return;
        }

        // 停止所有动画
        this._stopAllAnimations(node);

        // 禁用节点
        node.active = false;
        // 放回对象池
        pool.put(node);
    }

    /** 立即从对象池取出节点，用于同步地图生成 */
    public spawnImmediately(key: PoolItemKey, parent: Node, data?: any) {
        return this._spawnAndInitImmediately(key, data, parent);
    }

    /**
     * 清理当前战斗关联的对象池运行时状态
     *
     * 作用：
     * - 丢弃旧战斗尚未执行的取池请求，避免新关卡向已销毁的旧父节点挂载对象；
     * - 取消旧战斗遗留的预热任务，下一关会按目标预热数量重新查缺补漏；
     * - 清理活跃列表中的失效节点引用，避免旧关卡独有对象池键长期持有已销毁节点；
     * - 保留已回收的池节点和对象池配置，供直接下一关复用。
     */
    public clearBattleRuntimeState() {
        this._spawnRequestQueue.length = 0;
        this._warmQueue.length = 0;
        this._warmQueueVersion++;
        this._isWarmQueueRunning = false;
        this._isBlockingWarmupRunning = false;
        this._battleFrameScheduler = null;
        this._clearInvalidActiveNodeReferences();
    }

    /**
     * 清空整个对象池运行时数据
     *
     * @param clearConfigs 是否连配置一起清空
     *
     * 作用：
     * - 销毁所有已回收到池中的缓存节点
     * - 清空后台分帧预热队列，停止继续装填
     * - 重置运行时缓存，避免场景切换后继续持有旧引用
     * - 可选清空当前配置，适用于彻底重建对象池的场景
     */
    public clearAllPools(clearConfigs: boolean = false) {
        for (const pool of this._pools.values()) {
            pool.clear();
        }

        this._pools.clear();
        this.clearBattleRuntimeState();
        this._activeNodeListMap.clear();
        this._animationCache = new WeakMap();
        this._animationListCache = new WeakMap();
        this._scriptCache = new WeakMap();
        this._autoRecycleTokenCache = new WeakMap();
        this._autoRecycleTokenSeed = 0;

        if (clearConfigs) {
            this.poolItemConfigs.length = 0;
            this._configMap.clear();
            return;
        }

        this._buildConfigMap();
    }

    // ==================== 私有方法 ====================

    private _ensurePool(key: PoolItemKey) {
        let pool = this._pools.get(key);
        if (!pool) {
            pool = new NodePool();
            this._pools.set(key, pool);
        }
        return pool;
    }

    /**
     * 将预热任务压入全局队列，默认每帧处理一个实例
     *
     * 作用：
     * - 把同步实例化拆散到多帧执行
     * - 减少一次性装填大量对象时的主线程尖峰
     */
    private _enqueueWarmTasks(key: PoolItemKey, prefab: Prefab, warmCount: number, scriptName: string) {
        /** 当前对象池 */
        const pool = this._ensurePool(key);
        /** 当前已存在的缓存与出池实例总数 */
        const currentNodeCount = this._getTotalNodeCount(key, pool);
        /** 本次需要补齐的预热数量 */
        const missingWarmCount = Math.max(0, warmCount - currentNodeCount);
        for (let i = 0; i < missingWarmCount; i++) {
            this._warmQueue.push(() => {
                const pool = this._ensurePool(key);
                const config = this._configMap.get(key);
                if (config === undefined) {
                    throw new Error(`[ObjectPoolManager] 对象池配置不存在: key=${key}`);
                }
                const warmTargetCount = Math.min(config.maxCount, config.warmCount);
                if (this._getTotalNodeCount(key, pool) >= warmTargetCount) {
                    return;
                }
                const node = instantiate(prefab);
                this._ensurePoolScript(node, scriptName);
                pool.put(node);
            });
        }

        if (this._battleFrameScheduler !== null) {
            return;
        }
        if (!this._isWarmQueueRunning) {
            this._runWarmQueue(this._warmQueueVersion);
        }
    }

    /** 分帧处理运行时取池请求，优先保证已发起的战斗表现尽快完成 */
    private _processSpawnRequestQueue() {
        let processCount = 0;
        let queueIndex = 0;
        while (queueIndex < this._spawnRequestQueue.length && processCount < this._spawnRequestCountPerFrame) {
            /** 当前等待处理的取池请求 */
            const request = this._spawnRequestQueue[queueIndex];
            /** 当前请求是否已成功取到节点 */
            const node = this._trySpawnAndInit(request.key, request.data, request.parent, request.position);
            if (node === null) {
                queueIndex += 1;
                continue;
            }
            this._spawnRequestQueue.splice(queueIndex, 1);
            request.resolve(node);
            processCount += 1;
        }
    }

    /** 立即执行一次对象池取用；返回 null 表示关键对象正在等待回收节点 */
    private _trySpawnAndInit(key: PoolItemKey, data?: any, parent?: Node, position?: Vec3) {
        const pool = this._ensurePool(key);
        const config = this._configMap.get(key);
        if (config === undefined) {
            throw new Error(`[ObjectPoolManager] 对象池配置不存在: key=${key}`);
        }
        /** 当前取出的对象池节点 */
        let node: Node;
        if (pool.size() > 0) {
            node = pool.get();
        } else if (config.capacityPolicy === PoolCapacityPolicy.CACHE_ONLY || this._getTotalNodeCount(key, pool) < config.maxCount) {
            node = instantiate(config.prefab);
            this._ensurePoolScript(node, config.scriptName);
        } else if (config.capacityPolicy === PoolCapacityPolicy.REUSE_OLDEST) {
            node = this._getOldestActiveNode(key);
            this._invalidateAutoRecycleToken(node);
            this._stopAllAnimations(node);
        } else if (config.capacityPolicy === PoolCapacityPolicy.BUSINESS_RECYCLE && this._tryRecycleOldestActiveNodeForFullPool(key, pool)) {
            node = pool.get();
        } else {
            return null;
        }

        this._addActiveNode(key, node);
        node.parent = parent ?? app.uiMgr.topWindowNode;
        position ? node.setWorldPosition(position) : node.setPosition(0, 0, 0);
        this._dispatchInitData(node, data);
        return node;
    }

    /** 非战斗运行阶段直接完成对象池取用 */
    private _spawnAndInitImmediately(key: PoolItemKey, data?: any, parent?: Node, position?: Vec3) {
        const node = this._trySpawnAndInit(key, data, parent, position);
        if (node === null) {
            throw new Error(`[ObjectPoolManager] 对象池已达到总实例上限且没有可复用节点: key=${key}`);
        }
        return node;
    }

    /**
     * 尝试通过业务处理器回收最早活跃节点
     *
     * 业务处理器负责先清理业务索引，再调用 recycle 将节点放回空闲池。
     */
    private _tryRecycleOldestActiveNodeForFullPool(key: PoolItemKey, pool: NodePool) {
        const activeNodeList = this._getActiveNodeList(key);
        const oldestActiveNode = activeNodeList[0];
        if (oldestActiveNode === undefined) {
            return false;
        }
        for (const handler of this._fullPoolRecycleHandlerSet) {
            if (!handler(key, oldestActiveNode)) {
                continue;
            }
            if (pool.size() <= 0) {
                throw new Error(`[ObjectPoolManager] 满载回收处理器未回收节点: key=${key}`);
            }
            return true;
        }
        return false;
    }

    /** 取得最早出池的活跃节点 */
    private _getOldestActiveNode(key: PoolItemKey) {
        const activeNodeList = this._getActiveNodeList(key);
        const node = activeNodeList.shift();
        if (node === undefined) {
            throw new Error(`[ObjectPoolManager] 对象池没有可复用的活跃节点: key=${key}`);
        }
        return node;
    }

    /** 登记节点为活跃对象 */
    private _addActiveNode(key: PoolItemKey, node: Node) {
        const activeNodeList = this._getActiveNodeList(key);
        const existingIndex = activeNodeList.indexOf(node);
        if (existingIndex >= 0) {
            activeNodeList.splice(existingIndex, 1);
        }
        activeNodeList.push(node);
    }

    /** 移除已回收节点的活跃记录 */
    private _removeActiveNode(key: PoolItemKey, node: Node) {
        const activeNodeList = this._getActiveNodeList(key);
        const activeIndex = activeNodeList.indexOf(node);
        if (activeIndex >= 0) {
            activeNodeList.splice(activeIndex, 1);
        }
    }

    /** 获取并清理指定对象池的活跃节点列表 */
    private _getActiveNodeList(key: PoolItemKey) {
        let activeNodeList = this._activeNodeListMap.get(key);
        if (activeNodeList === undefined) {
            activeNodeList = [];
            this._activeNodeListMap.set(key, activeNodeList);
        }
        for (let i = activeNodeList.length - 1; i >= 0; i--) {
            if (!activeNodeList[i].isValid) {
                activeNodeList.splice(i, 1);
            }
        }
        return activeNodeList;
    }

    /** 清理全部对象池键下已销毁的活跃节点引用 */
    private _clearInvalidActiveNodeReferences() {
        for (const [key, activeNodeList] of this._activeNodeListMap.entries()) {
            for (let i = activeNodeList.length - 1; i >= 0; i--) {
                if (!activeNodeList[i].isValid) {
                    activeNodeList.splice(i, 1);
                }
            }
            if (activeNodeList.length <= 0) {
                this._activeNodeListMap.delete(key);
            }
        }
    }

    /** 进入战斗前完成全部已注册对象池的预热，包含加载后段新增的技能与怪物池 */
    public waitForAllRegisteredPoolWarmup(onProgress: (completedCount: number, totalCount: number) => void) {
        return this.waitForRegisteredPoolWarmup(Array.from(this._configMap.keys()), onProgress);
    }

    /** 加载界面期间同步完成预热目标，战斗运行期间仍由调度器分帧预热 */
    public async waitForRegisteredPoolWarmup(
        keyList: readonly PoolItemKey[],
        onProgress: (completedCount: number, totalCount: number) => void,
    ) {
        /** 指定对象池预热目标总数 */
        let totalCount = 0;
        for (let index = 0; index < keyList.length; index++) {
            const config = this._configMap.get(keyList[index]);
            if (config === undefined) {
                throw new Error(`[ObjectPoolManager] 等待预热的对象池配置不存在: key=${keyList[index]}`);
            }
            totalCount += Math.min(config.maxCount, config.warmCount);
        }

        if (this._isBlockingWarmupRunning) {
            throw new Error('[ObjectPoolManager] 已存在阻塞加载流程的对象池预热任务');
        }
        this._isBlockingWarmupRunning = true;
        try {
            while (true) {
                /** 当前已完成预热数量 */
                let completedCount = 0;
                for (let index = 0; index < keyList.length; index++) {
                    const key = keyList[index];
                    const config = this._configMap.get(key);
                    if (config === undefined) {
                        throw new Error(`[ObjectPoolManager] 预热过程中对象池配置丢失: key=${key}`);
                    }
                    const pool = this._ensurePool(key);
                    completedCount += Math.min(this._getTotalNodeCount(key, pool), Math.min(config.maxCount, config.warmCount));
                }
                onProgress(completedCount, totalCount);
                if (completedCount >= totalCount) {
                    return;
                }

                /** 本轮已处理预热任务数 */
                let processCount = 0;
                while (this._warmQueue.length > 0) {
                    const warmTask = this._warmQueue.shift();
                    if (warmTask === undefined) {
                        throw new Error('[ObjectPoolManager] 预热队列长度与任务内容不一致');
                    }
                    warmTask();
                    processCount += 1;
                }
                if (processCount === 0) {
                    throw new Error('[ObjectPoolManager] 指定对象池未达到预热目标，但预热队列已经为空');
                }
            }
        } finally {
            this._isBlockingWarmupRunning = false;
        }
    }

    /** 获取对象池当前空闲与活跃节点总数 */
    private _getTotalNodeCount(key: PoolItemKey, pool: NodePool) {
        return pool.size() + this._getActiveNodeList(key).length;
    }

    /**
     * 按配置将 data 分发给节点脚本
     *
     * 作用：
     * - 若节点缓存了脚本组件，则默认调用其 initUI
     * - 若未缓存脚本组件，则直接跳过初始化
     */
    private _dispatchInitData(node: Node, data?: any) {
        const target = this._scriptCache.get(node);
        if (!target) {
            return;
        }
        this._tryCallMethod(target, "initUI", data);
    }

    /**
     * 确保池对象挂载目标脚本并建立缓存
     *
     * 作用：
     * - 预热阶段提前补齐脚本，降低 spawnAndInit 时的查找与挂载开销
     * - 池空时临时实例化的新节点也保持同一行为
     */
    private _ensurePoolScript(node: Node, scriptName: string) {
        const safeScriptName = scriptName.trim();
        if (!safeScriptName) {
            this._scriptCache.set(node, null);
            return;
        }

        const scriptCtor = js.getClassByName(safeScriptName) as new () => Component;
        if (!scriptCtor) {
            this._scriptCache.set(node, null);
            return;
        }

        let script = node.getComponent(scriptCtor);
        if (!script) {
            script = node.addComponent(scriptCtor);
        }
        this._scriptCache.set(node, script);
    }

    /**
     * 反射调用组件方法，调用失败时不中断流程
     *
     * 作用：
     * - 依次尝试节点上的组件
     * - 某个组件存在目标方法且调用成功后，立即返回成功
     */
    private _tryCallMethod(target: Component, methodName: string, arg?: any) {
        const callable = (target as any)[methodName];
        if (typeof callable !== "function") {
            return false;
        }
        try {
            callable.call(target, arg);
            return true;
        } catch (e) {
            console.warn(`[ObjectPoolManager] 调用方法失败: ${target.name}.${methodName}`, e);
            return false;
        }
    }

    /**
     * 后台分帧执行预热任务，避免瞬时实例化卡顿
     *
     * 作用：
     * - 全局串行消费预热队列
     * - 每次只处理一个实例，处理完等待下一帧再继续
     */
    private async _runWarmQueue(queueVersion: number) {
        this._isWarmQueueRunning = true;

        while (this._warmQueue.length > 0 && this._warmQueueVersion === queueVersion) {
            const warmTask = this._warmQueue.shift();
            if (warmTask) {
                warmTask();
            }
            await this._waitNextFrame();
        }

        if (this._warmQueueVersion === queueVersion) {
            this._isWarmQueueRunning = false;
        }
    }

    /**
     * 等待下一帧，确保预热任务按帧分散执行
     *
     * 作用：
     * - 复用 Cocos 的 scheduleOnce 把后续预热任务延后到下一帧
     */
    private _waitNextFrame() {
        return new Promise<void>((resolve) => {
            this.scheduleOnce(() => {
                resolve();
            }, 0);
        });
    }

    /**
     * 播放节点树内全部默认动画，并返回最长时长
     *
     * 作用：
     * - 使用节点树动画缓存，避免重复递归扫描
     * - 按全部 Animation 的默认片段计算统一回收时机
     */
    private _playAllDefaultAnimations(rootNode: Node) {
        const animationList = this._getAnimationList(rootNode);
        if (animationList.length === 0) {
            throw new Error(`[ObjectPoolManager] 特效节点缺少 Animation 组件，keyNode=${rootNode.name}`);
        }

        let longestDuration = 0;
        for (let i = 0; i < animationList.length; i++) {
            const animation = animationList[i];
            const duration = this._playDefaultAnimationAndGetDuration(animation);
            if (duration > longestDuration) {
                longestDuration = duration;
            }
        }

        return longestDuration;
    }

    /**
     * 读取并缓存节点树内全部动画组件
     *
     * 作用：
     * - 首次递归收集整棵节点树上的 Animation
     * - 后续对象复用时直接复用缓存结果
     */
    private _getAnimationList(rootNode: Node) {
        const cachedAnimationList = this._animationListCache.get(rootNode);
        if (cachedAnimationList) {
            return cachedAnimationList;
        }

        /** 当前节点树动画列表 */
        const animationList: Animation[] = [];
        this._collectAnimations(rootNode, animationList);
        this._animationListCache.set(rootNode, animationList);
        return animationList;
    }

    /**
     * 递归收集节点树上的动画组件
     *
     * 作用：
     * - 复用单节点动画缓存，减少重复 getComponent
     * - 将全部 Animation 聚合到同一个数组，供批量播放
     */
    private _collectAnimations(node: Node, animationList: Animation[]) {
        const animation = this._getNodeAnimation(node);
        if (animation !== null) {
            animationList.push(animation);
        }

        for (let i = 0; i < node.children.length; i++) {
            this._collectAnimations(node.children[i], animationList);
        }
    }

    /**
     * 播放默认动画并返回播放时长
     *
     * 作用：
     * - 统一用默认片段作为特效生命周期依据
     * - 若配置缺少默认片段，则直接暴露错误
     */
    private _playDefaultAnimationAndGetDuration(animation: Animation) {
        const defaultClip = animation.defaultClip;
        if (defaultClip === null) {
            throw new Error(`[ObjectPoolManager] Animation 缺少 defaultClip，node=${animation.node.name}`);
        }

        animation.play();
        const animationState = animation.getState(defaultClip.name);
        if (animationState === null) {
            return defaultClip.duration;
        }

        const playSpeed = Math.abs(animationState.speed);
        if (playSpeed <= 0) {
            return animationState.duration;
        }

        return animationState.duration / playSpeed;
    }

    /**
     * 生成自动回收令牌
     *
     * 作用：
     * - 每次播放特效时刷新令牌
     * - 用于拦截旧回调对已复用节点的重复回收
     */
    private _createAutoRecycleToken(node: Node) {
        this._autoRecycleTokenSeed++;
        const recycleToken = this._autoRecycleTokenSeed;
        this._autoRecycleTokenCache.set(node, recycleToken);
        return recycleToken;
    }

    /**
     * 使节点当前自动回收令牌失效
     *
     * 作用：
     * - 手动回收或提前回收时，阻断旧的延时回收回调
     */
    private _invalidateAutoRecycleToken(node: Node) {
        this._autoRecycleTokenSeed++;
        this._autoRecycleTokenCache.set(node, this._autoRecycleTokenSeed);
    }

    /**
     * 尝试执行自动回收
     *
     * 作用：
     * - 仅允许最新令牌触发回收
     * - 避免旧的延时回调回收已重新出池的节点
     */
    private _tryAutoRecycle(key: PoolItemKey, node: Node, recycleToken: number) {
        const currentRecycleToken = this._autoRecycleTokenCache.get(node);
        if (currentRecycleToken !== recycleToken) {
            return;
        }
        this.recycle(key, node);
    }

    /**
     * 停止节点及其子节点上的 Animation
     *
     * 作用：
     * - 回收前清理动画播放状态
     * - 避免对象复用时继承上一次的播放进度
     */
    private _stopAllAnimations(node: Node) {
        if (!node) return;
        if (!node.isValid) {
            return;
        }

        const animation = this._getNodeAnimation(node);
        if (animation !== null && animation.isValid) {
            animation.stop();
        }

        for (let i = 0; i < node.children.length; i++) {
            this._stopAllAnimations(node.children[i]);
        }
    }

    /**
     * 读取单节点动画组件并建立缓存
     *
     * 作用：
     * - 统一管理单节点 Animation 查询
     * - 为停止动画与递归收集复用同一份缓存
     */
    private _getNodeAnimation(node: Node) {
        let animation = this._animationCache.get(node);
        if (animation === undefined) {
            animation = node.getComponent(Animation);
            this._animationCache.set(node, animation);
        }
        return animation;
    }
}
