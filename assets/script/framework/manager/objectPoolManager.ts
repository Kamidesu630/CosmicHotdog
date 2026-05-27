/**
 * ObjectPoolManager - 全局对象池管理器（组件版）
 *
 * 重构说明：
 * - 从纯代码类改为 Component，支持编辑器可视化配置
 * - 移除硬编码配置，改为拖拽预制体 + 自定义参数
 * - 通过 AppBoot 初始化时赋值：app.objectPoolMgr = this.node.getComponent(ObjectPoolManager)
 *
 * 用法示例：
 * 1) 在场景中创建节点并挂载 ObjectPoolManager 组件
 * 2) 在编辑器中配置 poolItemConfigs 数组（拖拽预制体、设置 key、预加载数量等）
 * 3) AppBoot 中初始化：app.objectPoolMgr = this.node.getComponent(ObjectPoolManager)
 * 4) 代码中使用：
 *    const bullet = await app.objectPoolMgr.spawnAndInit('bullet_yellow', { speed: 20 });
 *    app.objectPoolMgr.recycle('bullet_yellow', bullet);
 */
import { _decorator, Component, Node, NodePool, Prefab, Vec3, instantiate, Animation, ParticleSystem } from 'cc';
import { PoolItemConfig } from './effectConfigItem';
import app from '../../app';

const { ccclass, property } = _decorator;

type PoolItemKey = string;

interface PlayOptions {
    /** 指定父节点（默认挂到 app.combatData.sceneNodeSave） */
    parent?: Node;
    /** 以世界坐标放置 */
    worldPosition?: Vec3;
    /** 跟随某个节点播放 */
    attachTo?: Node;
    /** 强制回收延时（毫秒） */
    reuseDurationMs?: number;
    /** 播放完成、回收前触发 */
    onComplete?: () => void;
}

@ccclass('ObjectPoolManager')
export class ObjectPoolManager extends Component {
    /**
     * 对象池配置列表（预制体需手动拖拽）
     *
     * 提示：首次添加组件后，可右键组件标题选择"重置"来填充预设配置
     */
    @property({
        type: [PoolItemConfig],
        displayName: "对象池配置列表",
        tooltip: "在此配置所有需要对象池管理的对象（如子弹/UI表现）。首次使用可右键组件选择【重置】来填充预设配置"
    })
    public poolItemConfigs: PoolItemConfig[] = [];

    /** 兼容旧字段：历史序列化数据可能写在 effectConfigs 中 */
    @property({
        type: [PoolItemConfig],
        visible: false
    })
    public effectConfigs: PoolItemConfig[] = [];

    /**
     * 编辑器重置时调用：填充预设配置项
     * 使用方法：在编辑器中右键组件标题 -> 重置
     */
    resetInEditor(): void {
        if (this._getConfigList().length === 0) {
            this.poolItemConfigs = this._createDefaultConfigs();
        }
    }

    /**
     * 创建预设配置项（预制体为空，需手动拖拽）
     */
    private _createDefaultConfigs(): PoolItemConfig[] {
        const configs: Array<{ desc: string; key: string; warm: number; max: number }> = [
            { desc: "金币", key: "gold", warm: 20, max: 300 },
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

    /** 记录每个对象池键已预热的实例数量 */
    private _loadedCount: Map<PoolItemKey, number> = new Map();

    /** 组件缓存：避免频繁 getComponent */
    private _particleCache: WeakMap<Node, ParticleSystem | null> = new WeakMap();
    private _animationCache: WeakMap<Node, Animation | null> = new WeakMap();
    private _particlesCache: WeakMap<Node, ParticleSystem[]> = new WeakMap();
    private _particlesInChildrenCache: WeakMap<Node, ParticleSystem[]> = new WeakMap();
    /** 节点树是否包含粒子/动画组件缓存（用于回收阶段按需重置，避免无效递归） */
    private _hasParticleInTreeCache: WeakMap<Node, boolean> = new WeakMap();
    private _hasAnimationInTreeCache: WeakMap<Node, boolean> = new WeakMap();

    /**
     * 初始化：构建配置映射
     * 由 AppBoot 调用，或在 onLoad 中自动调用
     */
    public init(): void {
        this._upgradeLegacyConfigField();
        this._buildConfigMap();
    }

    protected onLoad(): void {
        this._upgradeLegacyConfigField();
        this._buildConfigMap();
    }

    /**
     * 构建配置映射：将数组转为 Map，加速运行时查找
     */
    private _buildConfigMap(): void {
        this._configMap.clear();
        for (const config of this._getConfigList()) {
            if (config.key && config.prefab) {
                this._configMap.set(config.key, config);
            } else if (config.key && !config.prefab) {
                console.warn(`[ObjectPoolManager] 配置项 "${config.key}" 缺少预制体`);
            }
        }
    }

    /**
     * 快速预热：加载 1/4 数量的对象实例（启动时使用）
     * @param instancesPerFrame 每帧创建的实例数量
     */
    public async preloadMinimal(instancesPerFrame: number = 10): Promise<void> {
        const warmTasks: Array<() => Promise<void>> = [];

        for (const config of this._getConfigList()) {
            if (!config.key || !config.prefab) continue;

            const minWarm = Math.ceil(config.warmCount / 4);
            if (minWarm > 0) {
                for (let i = 0; i < minWarm; i++) {
                    warmTasks.push(async () => {
                        const pool = this._ensurePool(config.key);
                        const node = instantiate(config.prefab);
                        pool.put(node);

                        const loaded = this._loadedCount.get(config.key) || 0;
                        this._loadedCount.set(config.key, loaded + 1);
                    });
                }
            }
        }

        await this._runTasksInChunks(warmTasks, instancesPerFrame);
        // console.log(`[ObjectPoolManager] 快速预热完成，已加载 ${warmTasks.length} 个实例`);
    }

    /**
     * 后台缓慢预热：加载剩余 3/4 数量的对象实例
     * @param instancesPerFrame 每帧创建的实例数量
     */
    public async preloadRemaining(instancesPerFrame: number = 1): Promise<void> {
        const warmTasks: Array<() => Promise<void>> = [];

        for (const config of this._getConfigList()) {
            if (!config.key || !config.prefab) continue;

            const loaded = this._loadedCount.get(config.key) || 0;
            const remaining = config.warmCount - loaded;

            if (remaining > 0) {
                for (let i = 0; i < remaining; i++) {
                    warmTasks.push(async () => {
                        const pool = this._ensurePool(config.key);
                        const node = instantiate(config.prefab);
                        pool.put(node);

                        const currentLoaded = this._loadedCount.get(config.key) || 0;
                        this._loadedCount.set(config.key, currentLoaded + 1);
                    });
                }
            }
        }

        if (warmTasks.length > 0) {
            // console.log(`[ObjectPoolManager] 开始后台预热剩余 ${warmTasks.length} 个实例...`);
            await this._runTasksInChunks(warmTasks, instancesPerFrame);
            // console.log(`[ObjectPoolManager] 后台预热完成`);
        }
    }

    /**
     * 完整预热：一次性加载所有配置的预热数量
     * @param instancesPerFrame 每帧创建的实例数量
     */
    public async preloadDefaults(instancesPerFrame: number = 10): Promise<void> {
        const warmTasks: Array<() => Promise<void>> = [];

        for (const config of this._getConfigList()) {
            if (!config.key || !config.prefab || config.warmCount <= 0) continue;

            for (let i = 0; i < config.warmCount; i++) {
                warmTasks.push(async () => {
                    const pool = this._ensurePool(config.key);
                    const node = instantiate(config.prefab);
                    pool.put(node);
                });
            }
        }

        await this._runTasksInChunks(warmTasks, instancesPerFrame);
    }

    /**
     * 指定键预热
     * @param key 对象池键名
     * @param count 预热数量
     */
    public async warm(key: PoolItemKey, count: number): Promise<void> {
        const config = this._configMap.get(key);
        if (!config || !config.prefab) {
            throw new Error(`[ObjectPoolManager] warm: 未找到配置, key=${key}`);
        }

        const pool = this._ensurePool(key);
        for (let i = 0; i < count; i++) {
            const node = instantiate(config.prefab);
            pool.put(node);
        }
    }

    /**
     * 取出实例：从对象池获取；若池为空则实例化新节点
     * @param key 对象池键名
     * @returns Node 可复用节点实例
     */
    public async spawn(key: PoolItemKey): Promise<Node> {
        const pool = this._ensurePool(key);
        if (pool.size() > 0) {
            return pool.get();
        }

        const config = this._configMap.get(key);
        if (!config || !config.prefab) {
            throw new Error(`[ObjectPoolManager] spawn: 未找到配置, key=${key}`);
        }

        return instantiate(config.prefab);
    }

    /**
     * 取出实例并自动分发初始化数据到业务脚本
     * @param key 对象池键名
     * @param data 业务数据
     * @param parent 父节点
     * @param position 节点位置
     */
    public async spawnAndInit(key: PoolItemKey,data?: any,parent?:Node, position?:Vec3,): Promise<Node> {
        const node = await this.spawn(key);

        node.parent = parent ?? app.uiMgr.topWindowNode;
        position 
            ? node.setWorldPosition(position) 
            : node.setPosition(0, 0, 0);

        node.active = true;
        this._dispatchInitData(key, node, data);
        return node;
    }

    /**
     * 同步取出实例（仅当池中有实例时）
     * @param key 对象池键名
     * @returns Node | null
     */
    public spawnSync(key: PoolItemKey): Node | null {
        const pool = this._ensurePool(key);
        if (pool.size() > 0) {
            return pool.get();
        }

        const config = this._configMap.get(key);
        if (!config || !config.prefab) {
            console.warn(`[ObjectPoolManager] spawnSync: 未找到配置, key=${key}`);
            return null;
        }

        return instantiate(config.prefab);
    }

    /**
     * 回收实例到对象池
     * @param key 对象池键名
     * @param node 待回收的节点
     * @param noParticles 是否停止并重置所有粒子系统
     * @param noAnimation 是否停止所有动画
     */
    public recycle(key: PoolItemKey, node: Node): void {
        if (!node) return;

        this._dispatchRecycleHook(key, node);

        const config = this._configMap.get(key);
        const pool = this._ensurePool(key);

        // 检查是否超出最大容量
        if (config && pool.size() >= config.maxCount) {
            // 超出最大容量，直接销毁
            node.destroy();
            return;
        }

        // 停止并重置所有粒子系统
        this._stopAllParticles(node);
        
        // 停止所有动画
        this._stopAllAnimations(node);

        // 禁用节点
        node.active = false;
        // 放回对象池
        pool.put(node);
    }

    /**
     * 一次性播放对象并自动回收
     * @param key 对象池键名
     * @param opts 播放选项
     */
    public async playOneShot(key: PoolItemKey, opts: PlayOptions = {}): Promise<void> {
        const node = await this.spawn(key);
        const parent = opts.parent 
        if (parent) parent.addChild(node);

        if (opts.worldPosition) {
            node.setWorldPosition(opts.worldPosition);
        }
        if (opts.attachTo) {
            node.setWorldPosition(opts.attachTo.getWorldPosition());
        }

        node.active = true;

        // 播放粒子
        if (this._canUseParticleSystem()) {
            let particle = this._particleCache.get(node);
            if (particle === undefined) {
                particle = node.getComponent(ParticleSystem);
                this._particleCache.set(node, particle);
            }
            if (particle) {
                particle.play();
            }
        }

        // 播放动画
        let anim = this._animationCache.get(node);
        if (anim === undefined) {
            anim = node.getComponent(Animation);
            this._animationCache.set(node, anim);
        }
        if (anim && anim.defaultClip) {
            anim.play(anim.defaultClip.name);
        }

        const recycleDelayMs = this._estimateRecycleMs(node, opts.reuseDurationMs);
        await this._delay(recycleDelayMs);
        this.recycle(key, node);
        if (opts.onComplete) opts.onComplete();
    }

    /**
     * 播放对象（简化版）
     * @param key 对象池键名
     * @param node 参考节点（用于确定位置）
     * @param scale 节点缩放
     * @param PosY Y轴偏移
     * @param isParent 是否挂载到参考节点下
     */
    public async playPooledNode(key: string, node: Node, scale?: Vec3, PosY?: number, isParent?: boolean): Promise<void> {
        const worldPos = node.getWorldPosition().clone();
        const pooledNode = await this.spawn(key);

        if (isParent) {
            node.addChild(pooledNode);
        }
        //  else {
        //     app.combatData?.sceneNodeSave?.addChild(effect);
        // }

        if (PosY) {
            pooledNode.setWorldPosition(worldPos.x, worldPos.y + PosY, worldPos.z);
        } else {
            pooledNode.setWorldPosition(worldPos);
        }

        pooledNode.active = true;

        if (scale) {
            pooledNode.setScale(scale);
        }

        let particles: ParticleSystem[] = [];
        if (this._canUseParticleSystem()) {
            const cached = this._particlesInChildrenCache.get(pooledNode);
            if (cached === undefined) {
                particles = pooledNode.getComponentsInChildren(ParticleSystem);
                this._particlesInChildrenCache.set(pooledNode, particles);
            } else {
                particles = cached;
            }
        }

        if (particles.length > 0) {
            let maxDurationSec = 0.1;
            for (const ps of particles) {
                if (!ps) continue;
                ps.play();
                maxDurationSec = Math.max(maxDurationSec, Math.max(0.1, ps.duration));
            }
            const recycleDelayMs = Math.ceil(maxDurationSec * 1000);
            setTimeout(() => {
                if (!pooledNode || !pooledNode.isValid) {
                    return;
                }
                this.recycle(key, pooledNode);
            }, recycleDelayMs);
        } else {
            setTimeout(() => {
                if (!pooledNode || !pooledNode.isValid) {
                    return;
                }
                this.recycle(key, pooledNode);
            }, 1000);
        }
    }

    /**
     * 播放节点（不回收，仅隐藏）
     * @param pooledNode 节点
     */
    public playNodeNoRecycle(pooledNode: Node): void {
        pooledNode.active = true;

        let particles: ParticleSystem[] = [];
        if (this._canUseParticleSystem()) {
            const cached = this._particlesInChildrenCache.get(pooledNode);
            if (cached === undefined) {
                particles = pooledNode.getComponentsInChildren(ParticleSystem);
                this._particlesInChildrenCache.set(pooledNode, particles);
            } else {
                particles = cached;
            }
        }

        if (particles.length > 0) {
            let maxDurationSec = 0.1;
            for (const ps of particles) {
                if (!ps) continue;
                ps.play();
                maxDurationSec = Math.max(maxDurationSec, Math.max(0.1, ps.duration));
            }
            const recycleDelayMs = Math.ceil(maxDurationSec * 1000);
            setTimeout(() => {
                if (!pooledNode || !pooledNode.isValid) {
                    return;
                }
                pooledNode.active = false;
            }, recycleDelayMs);
        } else {
            setTimeout(() => {
                if (!pooledNode || !pooledNode.isValid) {
                    return;
                }
                pooledNode.active = false;
            }, 1000);
        }
    }

    /**
     * 获取指定 key 的已加载数量
     */
    public getLoadedCount(key: PoolItemKey): number {
        return this._loadedCount.get(key) || 0;
    }

    /**
     * 设置指定 key 的已加载数量
     */
    public setLoadedCount(key: PoolItemKey, count: number): void {
        this._loadedCount.set(key, count);
    }

    /**
     * 获取指定 key 的对象池当前大小
     */
    public getPoolSize(key: PoolItemKey): number {
        const pool = this._pools.get(key);
        return pool ? pool.size() : 0;
    }

    /**
     * 检查配置是否存在
     */
    public hasConfig(key: PoolItemKey): boolean {
        return this._configMap.has(key);
    }

    /**
     * 动态添加配置（运行时）
     */
    public addConfig(key: string, prefab: Prefab, warmCount: number = 0, maxCount: number = 50): void {
        const config = new PoolItemConfig();
        config.key = key;
        config.prefab = prefab;
        config.warmCount = warmCount;
        config.maxCount = maxCount;

        this.poolItemConfigs.push(config);
        this._configMap.set(key, config);
    }

    // ==================== 私有方法 ====================

    private _ensurePool(key: PoolItemKey): NodePool {
        let pool = this._pools.get(key);
        if (!pool) {
            pool = new NodePool();
            this._pools.set(key, pool);
        }
        return pool;
    }

    /** 获取当前生效配置列表：优先使用新字段；兼容回退旧字段 */
    private _getConfigList(): PoolItemConfig[] {
        return this.poolItemConfigs.length > 0 ? this.poolItemConfigs : this.effectConfigs;
    }

    /** 升级历史字段数据：将旧字段迁移到新字段，避免运行期重复判断 */
    private _upgradeLegacyConfigField(): void {
        if (this.poolItemConfigs.length === 0 && this.effectConfigs.length > 0) {
            this.poolItemConfigs = this.effectConfigs;
        }
    }

    /** 按配置将 data 分发给节点脚本 */
    private _dispatchInitData(key: PoolItemKey, node: Node, data?: any): void {
        const config = this._configMap.get(key);
        const methodName = (config?.initMethod || "initUI").trim();
        if (!methodName) {
            return;
        }

        const components = node.components;
        for (let i = 0; i < components.length; i++) {
            if (this._tryCallMethod(components[i], methodName, data)) {
                return;
            }
        }

        if (methodName !== "onPoolSpawn") {
            for (let i = 0; i < components.length; i++) {
                if (this._tryCallMethod(components[i], "onPoolSpawn", data)) {
                    return;
                }
            }
        }
    }

    /** 回收前触发配置脚本钩子 */
    private _dispatchRecycleHook(key: PoolItemKey, node: Node): void {
        const config = this._configMap.get(key);
        const methodName = (config?.recycleMethod || "").trim();
        if (!methodName) {
            return;
        }

        const components = node.components;
        for (let i = 0; i < components.length; i++) {
            if (this._tryCallMethod(components[i], methodName)) {
                return;
            }
        }
    }

    /** 反射调用组件方法，调用失败时不中断流程 */
    private _tryCallMethod(target: Component, methodName: string, arg?: any): boolean {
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

    private _stopAllParticles(node: Node): void {
        if (!node) return;

        if (this._canUseParticleSystem()) {
            let particles = this._particlesCache.get(node);
            if (particles === undefined) {
                particles = node.getComponents(ParticleSystem);
                this._particlesCache.set(node, particles as any);
            }
            if (particles && Array.isArray(particles)) {
                for (const ps of particles) {
                    if (ps) {
                        ps.stop();
                        ps.clear();
                    }
                }
            }
        }

        for (let i = 0; i < node.children.length; i++) {
            this._stopAllParticles(node.children[i]);
        }
    }

    private _stopAllAnimations(node: Node): void {
        if (!node) return;

        let anim = this._animationCache.get(node);
        if (anim === undefined) {
            anim = node.getComponent(Animation);
            this._animationCache.set(node, anim);
        }
        if (anim) {
            anim.stop();
        }

        for (let i = 0; i < node.children.length; i++) {
            this._stopAllAnimations(node.children[i]);
        }
    }

    /** 判断节点树是否包含任意粒子系统（带缓存） */
    private _hasParticleInTree(node: Node): boolean {
        if (!node) {
            return false;
        }
        const cached = this._hasParticleInTreeCache.get(node);
        if (cached !== undefined) {
            return cached;
        }

        if (!this._canUseParticleSystem()) {
            this._hasParticleInTreeCache.set(node, false);
            return false;
        }

        const selfHas = node.getComponent(ParticleSystem) !== null;
        if (selfHas) {
            this._hasParticleInTreeCache.set(node, true);
            return true;
        }

        for (let i = 0; i < node.children.length; i++) {
            if (this._hasParticleInTree(node.children[i])) {
                this._hasParticleInTreeCache.set(node, true);
                return true;
            }
        }

        this._hasParticleInTreeCache.set(node, false);
        return false;
    }

    /** 判断节点树是否包含任意动画组件（带缓存） */
    private _hasAnimationInTree(node: Node): boolean {
        if (!node) {
            return false;
        }
        const cached = this._hasAnimationInTreeCache.get(node);
        if (cached !== undefined) {
            return cached;
        }

        const selfHas = node.getComponent(Animation) !== null;
        if (selfHas) {
            this._hasAnimationInTreeCache.set(node, true);
            return true;
        }

        for (let i = 0; i < node.children.length; i++) {
            if (this._hasAnimationInTree(node.children[i])) {
                this._hasAnimationInTreeCache.set(node, true);
                return true;
            }
        }

        this._hasAnimationInTreeCache.set(node, false);
        return false;
    }

    private _estimateRecycleMs(node: Node, overrideMs?: number): number {
        if (overrideMs && overrideMs > 0) return overrideMs;

        if (this._canUseParticleSystem()) {
            let particle = this._particleCache.get(node);
            if (particle === undefined) {
                particle = node.getComponent(ParticleSystem);
                this._particleCache.set(node, particle);
            }
            if (particle) {
                const base = Math.max(0.1, particle.duration);
                return Math.ceil(base * 1000);
            }
        }

        let anim = this._animationCache.get(node);
        if (anim === undefined) {
            anim = node.getComponent(Animation);
            this._animationCache.set(node, anim);
        }
        if (anim && anim.defaultClip) {
            return Math.ceil(anim.defaultClip.duration * 1000);
        }

        return 1000;
    }

    private async _runTasksInChunks(tasks: Array<() => Promise<void>>, perFrame: number): Promise<void> {
        let index = 0;
        return new Promise(async (resolve) => {
            const step = async () => {
                const end = Math.min(index + perFrame, tasks.length);
                for (; index < end; index++) {
                    await tasks[index]();
                }
                if (index < tasks.length) {
                    requestAnimationFrame(() => {
                        step();
                    });
                } else {
                    resolve();
                }
            };
            step();
        });
    }

    private _delay(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    /** 粒子组件类型是否可用（2D 裁剪 3D 粒子后可能为 undefined） */
    private _canUseParticleSystem(): boolean {
        return typeof ParticleSystem !== "undefined" && ParticleSystem !== null;
    }
}
