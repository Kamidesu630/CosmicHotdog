import { AnimationClip } from 'cc';
import { DataConfig, DataConfigRow } from '../../cfg/dataConfig';
import app from '../../app';
import { BaseMgr } from '../base/baseMgr';

interface SkinRow extends DataConfigRow {
    id?: number;
    animation?: string;
    startAnimation?: string;
}

/**
 * 皮肤 Bundle 管理器
 * - 启动后优先加载当前使用皮肤包
 * - 切换皮肤时按需加载目标皮肤包
 */
export class SkinBundleMgr extends BaseMgr {
    /** 已完成加载的 bundle 名缓存 */
    private _loadedBundleNameMap: { [bundleName: string]: boolean } = Object.create(null);
    /** 正在加载中的 bundle 任务缓存，避免并发重复请求 */
    private _loadingTaskMap: { [bundleName: string]: Promise<void> } = Object.create(null);
    /** 皮肤ID -> bundle名 缓存 */
    private _bundleNameBySkinId: { [skinId: string]: string } = Object.create(null);
    /** 皮肤动画缓存（key: clipName） */
    private _clipByNameMap: { [clipName: string]: AnimationClip } = Object.create(null);
    /** 动画加载任务缓存，避免重复并发加载 */
    private _clipLoadingTaskMap: { [clipName: string]: Promise<AnimationClip> } = Object.create(null);

    /** 预加载当前使用皮肤 bundle */
    public async preloadCurrentSkinBundle(): Promise<void> {
        const currentSkinId = Math.max(1, app.userModel.skin.currentSkinId | 0);
        await this.ensureSkinBundleLoadedById(currentSkinId);
    }

    /** 确保指定皮肤ID对应 bundle 已加载 */
    public async ensureSkinBundleLoadedById(skinId: number): Promise<void> {
        const safeSkinId = Math.max(1, skinId | 0);
        const bundleName = await this.getBundleNameBySkinId(safeSkinId);
        await this.ensureBundleLoaded(bundleName);
    }

    /** 确保指定皮肤ID对应动画 clip 已加载 */
    public async ensureSkinClipLoadedById(skinId: number): Promise<AnimationClip> {
        const clipName = await this.getBundleNameBySkinId(Math.max(1, skinId | 0));
        return this.ensureSkinClipLoadedByName(clipName);
    }

    /** 确保指定动画名对应 clip 已加载（默认 clipName 与 bundleName 同名） */
    public async ensureSkinClipLoadedByName(clipName: string): Promise<AnimationClip> {
        const safeClipName = (clipName || '').trim();
        if (!safeClipName) {
            throw new Error('[SkinBundleMgr] clipName 为空');
        }

        const cached = this._clipByNameMap[safeClipName];
        if (cached) {
            return cached;
        }

        const loadingTask = this._clipLoadingTaskMap[safeClipName];
        if (loadingTask) {
            return loadingTask;
        }

        const task = this.loadSkinClip(safeClipName).then((clip) => {
            this._clipByNameMap[safeClipName] = clip;
            delete this._clipLoadingTaskMap[safeClipName];
            return clip;
        }).catch((error) => {
            delete this._clipLoadingTaskMap[safeClipName];
            throw error;
        });
        this._clipLoadingTaskMap[safeClipName] = task;
        return task;
    }

    /** 根据皮肤ID读取 bundle 名（默认使用 animation 字段） */
    public async getBundleNameBySkinId(skinId: number): Promise<string> {
        const key = (skinId | 0).toString();
        const cached = this._bundleNameBySkinId[key];
        if (cached && cached.length > 0) {
            return cached;
        }

        await DataConfig.instance.ensureLoaded();
        const row = DataConfig.instance.tryGetRow<SkinRow>('skin', skinId);
        const bundleName = typeof row?.animation === 'string' ? row.animation.trim() : '';
        if (!bundleName) {
            throw new Error(`[SkinBundleMgr] 皮肤配置缺少 animation，无法定位 bundle: skinId=${skinId}`);
        }

        this._bundleNameBySkinId[key] = bundleName;
        return bundleName;
    }

    /** 根据皮肤ID读取启动页动画名（为空时返回默认动画名） */
    public async getStartAnimationNameBySkinId(skinId: number, defaultAnimationName: string = 'startCommonSkin'): Promise<string> {
        const safeDefaultAnimationName = (defaultAnimationName || 'startCommonSkin').trim() || 'startCommonSkin';
        await DataConfig.instance.ensureLoaded();
        const row = DataConfig.instance.tryGetRow<SkinRow>('skin', Math.max(1, skinId | 0));
        const startAnimationName = typeof row?.startAnimation === 'string' ? row.startAnimation.trim() : '';
        if (!startAnimationName) {
            return safeDefaultAnimationName;
        }
        return startAnimationName;
    }

    /** 确保指定 bundle 已加载 */
    private async ensureBundleLoaded(bundleName: string): Promise<void> {
        const safeBundleName = (bundleName || '').trim();
        if (!safeBundleName) {
            throw new Error('[SkinBundleMgr] bundleName 为空');
        }

        if (this._loadedBundleNameMap[safeBundleName]) {
            return;
        }

        const loadingTask = this._loadingTaskMap[safeBundleName];
        if (loadingTask) {
            return loadingTask;
        }

        const task = app.loadResMgr.loadBundle(safeBundleName).then(() => {
            this._loadedBundleNameMap[safeBundleName] = true;
            delete this._loadingTaskMap[safeBundleName];
        }).catch((error) => {
            delete this._loadingTaskMap[safeBundleName];
            throw error;
        });

        this._loadingTaskMap[safeBundleName] = task;
        return task;
    }

    /** 从皮肤 bundle 加载动画 clip（兼容路径差异） */
    private async loadSkinClip(clipName: string): Promise<AnimationClip> {
        await this.ensureBundleLoaded(clipName);

        const candidatePathList: string[] = [
            clipName,
            `${clipName}/${clipName}`,
            `animation/${clipName}`,
        ];

        for (let i = 0; i < candidatePathList.length; i++) {
            const path = candidatePathList[i];
            try {
                const clip = await app.loadResMgr.loadAsset<AnimationClip>(path, AnimationClip, clipName);
                if (clip) {
                    return clip;
                }
            }
            catch {
                // 继续尝试下一个候选路径。
            }
        }

        throw new Error(`[SkinBundleMgr] 加载皮肤动画失败: bundle=${clipName}, clip=${clipName}`);
    }
}
