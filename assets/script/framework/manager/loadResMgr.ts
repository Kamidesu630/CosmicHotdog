import { Asset, assetManager, SpriteFrame, resources, error, AssetManager } from 'cc';
import { BaseMgr } from '../base/baseMgr';
import { WindowConfig } from '../../cfg/windowConfig';

/** 示例：从 hero_1 分包加载 prefab/heroRoot 并实例化到当前节点 */
// private async loadHeroFromBundle(): Promise<void> {
//     const heroBundleName = 'hero_1';
//     const heroPrefabPath = 'prefab/heroRoot';
//     try {
//         await app.loadResMgr.loadBundle(heroBundleName);
//         const heroPrefab = await app.loadResMgr.loadAsset<Prefab>(heroPrefabPath, Prefab, heroBundleName);
//         const heroNode = instantiate(heroPrefab);
//         this.node.addChild(heroNode);
//         heroNode.setPosition(0, 0, 0);
//     }
//     catch (error) {
//         console.error('[PathfindingSystems] 加载 hero_1/prefab/heroRoot 失败', error);
//     }
// }

export class LoadResMgr extends BaseMgr {
    /** 资源包容器 */
    private _bundleMap: { [key: number | string]: AssetManager.Bundle } = Object.create(null);
    /** bundle 加载任务缓存（避免并发重复加载） */
    private _bundleLoadingTaskMap: { [key: number | string]: Promise<AssetManager.Bundle> } = Object.create(null);

    /** 资源容器 */
    private _resMap: { [key: number | string]: Asset | Asset[] } = Object.create(null);
    /** 自动判路候选 bundle 列表（运行时动态汇总）。 */
    private _autoBundleNameList: string[] = [];
    /** 窗口配置表（用于自动提取窗口资源路由规则）。 */
    private readonly _windowConfig: WindowConfig = new WindowConfig();
    /** 路径前缀到 bundle 映射（命中后优先走对应包） */
    private _bundleRouteRules: Array<{ prefix: string; bundleName: string }> = [
        { prefix: 'prefab/battleView/', bundleName: 'battleView' },
        { prefix: 'prefab/icon/', bundleName: 'battleView' },
        { prefix: 'img/icon_selectSkin_', bundleName: 'selectSkinWindow' },
        { prefix: 'icon_common_', bundleName: 'common' },
        { prefix: 'img/icon_personal_', bundleName: 'personalWindow' },
    ];

    constructor() {
        super();
        this.initAutoBundleRoutesFromWindowConfig();
    }

    /** 从窗口配置自动构建“路径前缀 -> bundle”规则，减少硬编码维护成本。 */
    private initAutoBundleRoutesFromWindowConfig() {
        const routeKeyMap: { [key: string]: boolean } = Object.create(null);
        const mergedRules: Array<{ prefix: string; bundleName: string }> = [];

        const appendRule = (prefixRaw: string, bundleNameRaw: string) => {
            const prefix = (prefixRaw || '').trim();
            const bundleName = (bundleNameRaw || '').trim();
            if (!prefix || !bundleName) {
                return;
            }
            const key = `${bundleName}::${prefix}`;
            if (routeKeyMap[key]) {
                return;
            }
            routeKeyMap[key] = true;
            mergedRules.push({ prefix, bundleName });
        };

        for (let i = 0; i < this._bundleRouteRules.length; i++) {
            const rule = this._bundleRouteRules[i];
            appendRule(rule.prefix, rule.bundleName);
        }

        const configList = this._windowConfig._configList;
        const eventKeyList = Object.keys(configList);
        for (let i = 0; i < eventKeyList.length; i++) {
            const config = configList[eventKeyList[i]];
            if (!config) {
                continue;
            }
            appendRule(config.prefabPath, config.bundleName || '');
        }

        this._bundleRouteRules = mergedRules;
        this.refreshAutoBundleNameList();
    }

    /** 动态刷新候选 bundle 名：路由规则 + 已加载 bundle。 */
    private refreshAutoBundleNameList() {
        const nameList: string[] = [];
        const addName = (rawName: string) => {
            const safeName = (rawName || '').trim();
            if (!safeName || nameList.indexOf(safeName) >= 0) {
                return;
            }
            nameList.push(safeName);
        };

        for (let i = 0; i < this._bundleRouteRules.length; i++) {
            addName(this._bundleRouteRules[i].bundleName);
        }

        const bundleCache = assetManager.bundles as any;
        if (bundleCache?.forEach) {
            bundleCache.forEach((bundle: AssetManager.Bundle) => {
                addName(bundle?.name || '');
            });
        }

        this._autoBundleNameList = nameList;
    }
    /** 生成资源缓存键（避免同路径在不同 bundle 下冲突） */
    private getResCacheKey(url: string, bundleName?: string): string {
        if (bundleName && bundleName.length > 0) {
            return `${bundleName}:${url}`;
        }
        return `resources:${url}`;
    }

    /** 加载 bundle */
    public async loadBundle(bundleName: string): Promise<AssetManager.Bundle> {
        const safeBundleName = (bundleName || '').trim();
        if (!safeBundleName) {
            throw new Error('[LoadResMgr] bundleName 不能为空');
        }
        if (this._bundleMap[safeBundleName]) {
            return this._bundleMap[safeBundleName];
        }
        if (this._bundleLoadingTaskMap[safeBundleName]) {
            return this._bundleLoadingTaskMap[safeBundleName];
        }

        const loadTask = this.loadBundleWithRetry(safeBundleName, Object.create(null));
        this._bundleLoadingTaskMap[safeBundleName] = loadTask;
        try {
            const bundle = await loadTask;
            this._bundleMap[safeBundleName] = bundle;
            return bundle;
        }
        finally {
            delete this._bundleLoadingTaskMap[safeBundleName];
        }
    }

    /** 带依赖重试的 bundle 加载 */
    private async loadBundleWithRetry(
        bundleName: string,
        loadedDependencyMap: { [bundleName: string]: boolean }
    ): Promise<AssetManager.Bundle> {
        try {
            return await this.doLoadBundle(bundleName);
        }
        catch (err) {
            const missingBundleName = this.parseMissingBundleName(err);
            const canRetry = !!missingBundleName
                && missingBundleName !== bundleName
                && !loadedDependencyMap[missingBundleName];
            if (!canRetry) {
                error('加载Bundle报错', err);
                throw err;
            }

            loadedDependencyMap[missingBundleName] = true;
            await this.loadBundle(missingBundleName);
            return this.loadBundleWithRetry(bundleName, loadedDependencyMap);
        }
    }

    /** 底层单次 bundle 加载 */
    private async doLoadBundle(bundleName: string): Promise<AssetManager.Bundle> {
        return new Promise((resolve, reject) => {
            assetManager.loadBundle(bundleName, null, (err, bundle) => {
                if (err || !bundle) {
                    reject(err);
                    return;
                }
                resolve(bundle);
            });
        });
    }

    /** 解析错误中的依赖包名（Please load bundle xxx first） */
    private parseMissingBundleName(err: unknown): string {
        if (!err) {
            return '';
        }

        const errText = typeof err === 'string'
            ? err
            : ((err as { message?: string }).message || String(err));
        const matchResult = errText.match(/Please\s+load\s+bundle\s+([^\s]+)\s+first/i);
        return matchResult?.[1] || '';
    }

    /** 加载 bundle 资源 */
    public async loadImgRes(bundleName: string, url: string, type: typeof Asset): Promise<Asset> {
        if (!this._bundleMap[bundleName]) {
            await this.loadBundle(bundleName);
        }
        return this.loadAsset(url, type, bundleName);
    }

    /** 底层单次资源加载（仅从指定 bundle 尝试，失败抛错） */
    private async doLoadAssetFromBundle<T extends Asset>(url: string, type: typeof Asset, bundleName: string): Promise<T> {
        const bundle = await this.loadBundle(bundleName);
        return new Promise<T>((resolve, reject) => {
            bundle.load(url, type || Asset, (err, res) => {
                if (err || !res) {
                    reject(err || new Error(`[LoadResMgr] bundle 资源不存在: ${bundleName}:${url}`));
                    return;
                }
                resolve(res as T);
            });
        });
    }

    /** 带依赖重试的 bundle 资源加载（失败返回 null） */
    private async tryLoadFromBundleWithRetry<T extends Asset>(
        url: string,
        type: typeof Asset,
        bundleName: string,
        loadedDependencyMap: { [bundleName: string]: boolean }
    ): Promise<T | null> {
        try {
            return await this.doLoadAssetFromBundle<T>(url, type, bundleName);
        }
        catch (err) {
            const missingBundleName = this.parseMissingBundleName(err);
            const canRetry = !!missingBundleName
                && missingBundleName !== bundleName
                && !loadedDependencyMap[missingBundleName];
            if (!canRetry) {
                return null;
            }

            loadedDependencyMap[missingBundleName] = true;
            await this.loadBundle(missingBundleName);
            return this.tryLoadFromBundleWithRetry<T>(url, type, bundleName, loadedDependencyMap);
        }
    }

    /** 仅尝试从指定 bundle 加载（失败返回 null，不抛错） */
    private async tryLoadFromBundle<T extends Asset>(url: string, type: typeof Asset, bundleName: string): Promise<T | null> {
        return this.tryLoadFromBundleWithRetry<T>(url, type, bundleName, Object.create(null));
    }

    /** 按路径推断优先候选 bundle 列表 */
    private getCandidateBundleNames(url: string): string[] {
        this.refreshAutoBundleNameList();
        const result: string[] = [];
        for (let i = 0; i < this._bundleRouteRules.length; i++) {
            const rule = this._bundleRouteRules[i];
            if (url.startsWith(rule.prefix) && result.indexOf(rule.bundleName) < 0) {
                result.push(rule.bundleName);
            }
        }

        for (let i = 0; i < this._autoBundleNameList.length; i++) {
            const name = this._autoBundleNameList[i];
            if (result.indexOf(name) < 0) {
                result.push(name);
            }
        }
        return result;
    }

    /** 从 resources 加载（失败抛错） */
    private async loadFromResources<T extends Asset>(url: string, type?: typeof Asset): Promise<T> {
        return new Promise((resolve, reject) => {
            resources.load(url, type || Asset, (err, res) => {
                if (err || !res) {
                    error('加载resources资源失败', err);
                    reject(err);
                    return;
                }
                resolve(res as T);
            });
        });
    }

    /**
     * 通用资源加载入口
     * - 传 bundleName：从指定 bundle 加载
     * - 不传 bundleName：自动判断 bundle，最终回退 resources
     */
    public async loadAsset<T extends Asset>(url: string, type?: typeof Asset, bundleName?: string): Promise<T> {
        const cacheKey = this.getResCacheKey(url, bundleName);
        if (this._resMap[cacheKey]) {
            return this._resMap[cacheKey] as T;
        }

        if (bundleName && bundleName.length > 0) {
            const bundleRes = await this.tryLoadFromBundle<T>(url, type || Asset, bundleName);
            if (bundleRes) {
                this._resMap[cacheKey] = bundleRes;
                return bundleRes;
            }

            const resRes = await this.loadFromResources<T>(url, type);
            this._resMap[this.getResCacheKey(url)] = resRes;
            return resRes;
        }

        const candidateBundleNameList = this.getCandidateBundleNames(url);
        for (let i = 0; i < candidateBundleNameList.length; i++) {
            const name = candidateBundleNameList[i];
            const candidateKey = this.getResCacheKey(url, name);
            if (this._resMap[candidateKey]) {
                return this._resMap[candidateKey] as T;
            }

            const bundleRes = await this.tryLoadFromBundle<T>(url, type || Asset, name);
            if (!bundleRes) {
                continue;
            }
            this._resMap[candidateKey] = bundleRes;
            return bundleRes;
        }

        const resRes = await this.loadFromResources<T>(url, type);
        this._resMap[this.getResCacheKey(url)] = resRes;
        return resRes;
    }

    /** 加载 resources 资源 */
    public async loadResources<T extends Asset>(url: string, type?: typeof Asset): Promise<T> {
        return this.loadAsset<T>(url, type);
    }

    /** 加载 SpriteFrame 资源 */
    public async loadSpriteFrame(url: string): Promise<SpriteFrame> {
        return this.loadAsset<SpriteFrame>(url, SpriteFrame);
    }

    /** 尝试加载 SpriteFrame（失败返回 null） */
    public async tryLoadSpriteFrame(url: string): Promise<SpriteFrame | null> {
        try {
            return await this.loadAsset<SpriteFrame>(url, SpriteFrame);
        }
        catch {
            return null;
        }
    }

    /** 预留：加载当前场景包内资源 */
    public async loadSceneBundleRes(url: string, type: typeof Asset): Promise<Asset> {
        return this.loadImgRes('scene', url, type);
    }
}



