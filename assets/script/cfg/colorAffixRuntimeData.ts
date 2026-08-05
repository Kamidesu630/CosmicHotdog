import { DataConfig } from './dataConfig';

/** 彩词条运行时数据 */
export interface ColorAffixRuntime {
    /** 彩词条编号 */
    affixId: number;
    /** 彩词条名称 */
    name: string;
    /** 稳定键 */
    entryKey: string;
    /** 图标分包 */
    bundle: string;
    /** 图标路径 */
    icon: string;
    /** 混池抽取权重 */
    weight: number;
    /** 是否默认解锁 */
    defaultUnlocked: boolean;
    /** 展示描述 */
    description: string;
    /** 效果键 */
    effectKey: string;
    /** 可配置参数列表 */
    paramList: number[];
}

/** 解析彩词条描述中的参数占位符 */
export function resolveColorAffixDescription(colorAffixRuntime: ColorAffixRuntime) {
    return colorAffixRuntime.description.replace(/\{paramList\[(\d+)\]\}/g, (placeholderText, indexText) => {
        const paramIndex = Number(indexText);
        const paramValue = colorAffixRuntime.paramList[paramIndex];
        if (!Number.isFinite(paramValue)) {
            throw new Error(`[ColorAffixRuntimeData] 描述参数不存在: affixId=${colorAffixRuntime.affixId}, placeholder=${placeholderText}`);
        }
        return `<color=#FFE000>${paramValue}</color>`;
    });
}

/** 彩词条运行时整理器 */
export class ColorAffixRuntimeData {
    /** 配置缓存中心 */
    private _dataConfig: DataConfig;
    /** 是否完成初始化 */
    private _isReady: boolean = false;
    /** 彩词条列表 */
    private _runtimeList: ColorAffixRuntime[] = [];
    /** 彩词条索引 */
    private _runtimeMap: Map<number, ColorAffixRuntime> = new Map();

    constructor(dataConfig: DataConfig) {
        this._dataConfig = dataConfig;
    }

    /** 确保初始化完成 */
    public async ensureInitialized() {
        if (this._isReady) {
            return;
        }
        await this._dataConfig.ensureLoaded();
        const table = this._dataConfig.getTable<Record<string, ColorAffixRuntime>>('colorAffixData');
        const idList = Object.keys(table).map(Number).sort((left, right) => left - right);
        for (let i = 0; i < idList.length; i++) {
            const affixId = idList[i];
            const runtime = table[String(affixId)];
            if (!Number.isFinite(affixId) || affixId <= 0 || !runtime || runtime.paramList.length <= 0) {
                throw new Error(`[ColorAffixRuntimeData] 彩词条配置非法: affixId=${affixId}`);
            }
            if (typeof runtime.defaultUnlocked !== 'boolean') {
                throw new Error(`[ColorAffixRuntimeData] 彩词条默认解锁字段非法: affixId=${affixId}, defaultUnlocked=${runtime.defaultUnlocked}`);
            }
            runtime.affixId = affixId;
            this._runtimeList.push(runtime);
            this._runtimeMap.set(affixId, runtime);
        }
        this._isReady = true;
    }

    /** 获取全部彩词条 */
    public get runtimeList() {
        this.ensureReadySync();
        return this._runtimeList;
    }

    /** 获取单条彩词条 */
    public getRuntime(affixId: number) {
        this.ensureReadySync();
        const runtime = this._runtimeMap.get(affixId | 0);
        if (runtime === undefined) {
            throw new Error(`[ColorAffixRuntimeData] 彩词条不存在: affixId=${affixId}`);
        }
        return runtime;
    }

    /** 确保已初始化 */
    private ensureReadySync() {
        if (!this._isReady) {
            throw new Error('[ColorAffixRuntimeData] 尚未初始化');
        }
    }
}
