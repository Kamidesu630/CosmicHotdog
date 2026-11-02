import { Asset, assetManager, SpriteFrame, resources, error, AssetManager } from 'cc';
import { BaseMgr } from '../base/baseMgr';

export class LoadResMgr extends BaseMgr {
    /** 资源包容器 */
    private _bundleMap: { [key: number | string]: AssetManager.Bundle } = Object.create(null);
    /** bundle 加载任务缓存（避免并发重复加载） */
    private _bundleLoadingTaskMap: { [key: number | string]: Promise<AssetManager.Bundle> } = Object.create(null);
    /** 资源缓存容器 */
    private _resMap: { [key: number | string]: Asset | Asset[] } = Object.create(null);
    /** 资源加载任务缓存（避免预热与前台请求重复加载同一资源） */
    private _resLoadingTaskMap: { [key: number | string]: Promise<Asset> } = Object.create(null);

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

        const loadTask = this.doLoadBundle(safeBundleName);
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

    /** 底层单次 bundle 加载 */
    private async doLoadBundle(bundleName: string): Promise<AssetManager.Bundle> {
        /** 分包真实加载起点，命中内存缓存时不进入此方法 */
        const loadStartMs = Date.now();
        return new Promise((resolve, reject) => {
            assetManager.loadBundle(bundleName, null, (err, bundle) => {
                if (err || !bundle) {
                    reject(err);
                    return;
                }
                console.log(`[分包耗时] ${bundleName}：${Date.now() - loadStartMs}ms（含平台加载及解压，不含后续资源实例化）`);
                resolve(bundle);
            });
        });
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
     * - 传 bundleName：仅从指定 bundle 加载
     * - 不传 bundleName：仅从 resources 加载
     */
    public async loadAsset<T extends Asset>(url: string, type?: typeof Asset, bundleName?: string): Promise<T> {
        const cacheKey = this.getResCacheKey(url, bundleName);
        if (this._resMap[cacheKey]) {
            return this._resMap[cacheKey] as T;
        }

        const loadingTask = this._resLoadingTaskMap[cacheKey];
        if (loadingTask) {
            return loadingTask as Promise<T>;
        }

        /** 当前资源的单次加载任务 */
        const currentLoadingTask = bundleName && bundleName.length > 0
            ? this.doLoadAssetFromBundle<T>(url, type || Asset, bundleName)
            : this.loadFromResources<T>(url, type);
        this._resLoadingTaskMap[cacheKey] = currentLoadingTask as Promise<Asset>;
        try {
            const resource = await currentLoadingTask;
            this._resMap[cacheKey] = resource;
            return resource;
        }
        finally {
            delete this._resLoadingTaskMap[cacheKey];
        }
    }

    /** 加载 bundle 资源 */
    public async loadImgRes(bundleName: string, url: string, type: typeof Asset): Promise<Asset> {
        return this.loadAsset(url, type, bundleName);
    }

    /** 预热指定分包目录下的全部同类型资源。 */
    public async preloadBundleDir<T extends Asset>(bundleName: string, dir: string, type: typeof Asset): Promise<T[]> {
        const bundle = await this.loadBundle(bundleName);
        return new Promise<T[]>((resolve, reject) => {
            bundle.loadDir(dir, type, (err, assets) => {
                if (err) {
                    reject(err);
                    return;
                }
                resolve(assets as T[]);
            });
        });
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
