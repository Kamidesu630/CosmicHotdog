import { Canvas, EventTouch, Node, Label, director, instantiate, Prefab, Touch, Vec3, assetManager, UIOpacity, isValid } from 'cc';
import app from '../../app';
import { ItemDesc, ItemDescData } from '../../game/common/itemDesc';
import { UITransform } from 'cc';
import { AppEventType } from '../../appEventType';
import { BaseMgr } from '../base/baseMgr';
import { WindowConfig } from '../../cfg/windowConfig';
import { BaseWindow } from '../base/baseWindow';
import { LoadingGameWindow } from '../../game/window/loadingGameWindow';

/** 共用描述框请求，各界面提供独立的世界坐标锚点 */
export interface ItemDescRequest extends ItemDescData {
    /** 发起展示的物品节点，用于同手势收起、复用及窗口关闭清理 */
    owner: Node;
    /** 气泡底部中心的世界坐标 */
    worldPosition: Vec3;
    /** 当前点击手势，程序主动展示时可不传 */
    event?: EventTouch;
}

/** 窗口创建及共用物品描述管理器 */
export class UIMgr extends BaseMgr {
    /** 全局共用的描述实例，场景销毁后按需重建 */
    private _itemDesc: ItemDesc = null;
    /** 首次加载任务，同期点击共享一次资源加载和实例创建 */
    private _itemDescLoading: Promise<ItemDesc> = null;
    /** 当前描述所属的物品节点，加载期间也记录以便取消 */
    private _itemDescOwner: Node = null;
    /** 展示请求序号，关闭或切换后使旧加载请求失效 */
    private _itemDescVersion = 0;
    /** 反复复用的描述层本地坐标 */
    private _itemDescPosition = new Vec3();
    /** 描述展开期间监听捕获事件的 Canvas 节点 */
    private _itemDescTouchRoots: Node[] = [];
    /** 关闭描述的完整手势，弱引用键避免关闭后继续持有窗口 */
    private _itemDescDismissTouches = new WeakMap<Node, Touch>();

    /** 按世界坐标展示共用描述，蒙版及按钮缩放不影响描述层 */
    public async showItemDesc(data: ItemDescRequest) {
        if (data.event !== undefined && this._itemDescDismissTouches.get(data.owner) === data.event.touch) {
            return false;
        }
        if (this._itemDescOwner === data.owner) {
            this.hideItemDesc(data.owner);
            return false;
        }
        this.hideItemDesc();
        this._itemDescDismissTouches.delete(data.owner);
        this._itemDescOwner = data.owner;
        /** 异步加载前保存锚点，避免调用方复用向量造成位置串改 */
        const worldPosition = data.worldPosition.clone();
        /** 当前展示请求序号 */
        const version = ++this._itemDescVersion;
        data.owner.on(Node.EventType.NODE_DESTROYED, this.onItemDescOwnerDestroyed, this);
        for (const canvas of director.getScene().getComponentsInChildren(Canvas)) {
            this._itemDescTouchRoots.push(canvas.node);
            canvas.node.on(Node.EventType.TOUCH_START, this.onItemDescTouchStart, this, true);
        }
        try {
            /** 首次创建或已经缓存的描述组件 */
            const description = await this.loadItemDesc();
            // 资源等待期间可能切换物品、触摸关闭或销毁窗口。
            if (version !== this._itemDescVersion) return false;
            if (!isValid(data.owner, true) || !data.owner.activeInHierarchy) {
                this.hideItemDesc(data.owner);
                return false;
            }
            /** 蒙版外的公共顶层 UI 容器 */
            const parent = this.topWindowNode;
            description.node.setParent(parent);
            description.node.setSiblingIndex(parent.children.length - 1);
            description.initUI(data);
            parent.getComponent(UITransform).convertToNodeSpaceAR(worldPosition, this._itemDescPosition);
            description.node.setPosition(this._itemDescPosition);
            description.show();
            return true;
        } catch (error) {
            if (version === this._itemDescVersion) this.hideItemDesc(data.owner);
            throw error;
        }
    }

    /** 共用实例仅首次加载创建，场景销毁后的无效缓存在这里重建 */
    private loadItemDesc() {
        if (this._itemDesc !== null && isValid(this._itemDesc.node, true)) return Promise.resolve(this._itemDesc);
        if (this._itemDescLoading === null) {
            this._itemDescLoading = app.loadResMgr.loadAsset<Prefab>('prefab/itemDesc', Prefab, 'common').then(prefab => {
                /** 已在预制体上绑定描述脚本的共用节点 */
                const node = instantiate(prefab);
                node.active = false;
                this._itemDesc = node.getComponent(ItemDesc);
                return this._itemDesc;
            }).finally(() => {
                this._itemDescLoading = null;
            });
        }
        return this._itemDescLoading;
    }

    /** 关闭全部或指定节点所属的描述，同时取消尚未完成的展示请求 */
    public hideItemDesc(owner?: Node) {
        if (this._itemDescOwner !== null && (owner === undefined || this._itemDescOwner === owner || this._itemDescOwner.isChildOf(owner))) {
            ++this._itemDescVersion;
            this._itemDescOwner.off(Node.EventType.NODE_DESTROYED, this.onItemDescOwnerDestroyed, this);
            this._itemDescOwner = null;
            if (this._itemDesc !== null && isValid(this._itemDesc.node, true)) this._itemDesc.hide();
            for (const root of this._itemDescTouchRoots) {
                root.off(Node.EventType.TOUCH_START, this.onItemDescTouchStart, this, true);
            }
            this._itemDescTouchRoots.length = 0;
        }
    }

    /** 捕获下一次按下并关闭描述，后续按下和抬起仍交给原目标 */
    private onItemDescTouchStart(event: EventTouch) {
        if (this._itemDescOwner !== null) {
            this._itemDescDismissTouches.set(this._itemDescOwner, event.touch);
            this.hideItemDesc();
        }
    }

    /** 来源随窗口或虚拟列表销毁时清理描述，不依赖 onDisable */
    private onItemDescOwnerDestroyed() {
        this.hideItemDesc();
    }

    /** 窗口配置表类 */
    private windowConfig: WindowConfig;
    /** 窗口打开请求版本表 */
    private _windowRequestVersionMap: { [eventName: string]: number } = Object.create(null);
    /** 单例窗口实例表 */
    private _uniqueWindowMap: Map<AppEventType, BaseWindow> = new Map();
    /** 单例窗口加载任务表 */
    private _uniqueWindowOpeningPromiseMap: Map<AppEventType, Promise<BaseWindow | null>> = new Map();
    /** loading 引用计数 */
    private _loadingRefCount: number = 0;
    /** loading 显示起始时间（毫秒） */
    private _loadingShowStartMs: number = 0;
    /** loading 延迟显示阈值（毫秒）：超过该时长才显示 */
    private _loadingShowDelayMs: number = 2000;
    /** loading 最短显示时间（毫秒） */
    private _loadingMinShowMs: number = 300;
    /** 延迟显示定时器 */
    private _loadingShowTimer: any = null;
    /** 延迟隐藏定时器 */
    private _loadingHideTimer: any = null;
    /** 启动页角色大立绘节点 */
    private _startMainNode: Node = null;
    /** 当前覆盖启动页角色大立绘的窗口集合 */
    private _startMainCoverWindowSet: Set<BaseWindow> = new Set();

    constructor() {
        super();
        this.initMgr();
        this.windowConfig = new WindowConfig();
    }

    /**
     * 初始化脚本、还原脚本初始数据
     */
    private initMgr() {
    }

    /** 上报成功打开的 UI 界面 */
    private reportPageShow(eventName: AppEventType) {
        app.iaaMgr.reportPageShowLog(eventName).catch((error) => {
            console.warn(`[UIMgr] UI 打开日志上报失败: pageId=${eventName}`, error);
        });
    }

    /** 按窗口配置加载预制体（自动判断 resources / bundle） */
    private async loadWindowPrefab(eventName: AppEventType): Promise<{ config: any; prefab: Prefab }> {
        const config = this.windowConfig.getWindowConfig(eventName);
        const prefab = await app.loadResMgr.loadAsset<Prefab>(config.prefabPath, Prefab, config.bundleName);
        return { config, prefab };
    }

    /**
     * 预热窗口预制体资源
     *
     * 只加载分包和 Prefab，不创建节点、不执行窗口脚本，
     * 供主页后台预热缩短首次打开窗口的等待时间。
     */
    public async preloadWindowPrefab(eventName: AppEventType) {
        await this.loadWindowPrefab(eventName);
    }

    /**
     * 统一窗口加载入口：自动判断 resources / bundle，并完成实例化与脚本初始化。
     * @param eventName 窗口事件名
     * @param parent 父节点
     * @param data 初始化数据
     */
    public async loadWindow(eventName: AppEventType, parent: Node, data?: any): Promise<BaseWindow> {
        const { config, prefab } = await this.loadWindowPrefab(eventName);
        const node = instantiate(prefab);
        node.parent = parent;
        node.setPosition(new Vec3(0, 0, 0));
        const script = node.addComponent(config.script) as BaseWindow;
        script.initUI(data);
        this.reportPageShow(eventName);
        return script;
    }

    /** 显示窗口 */
    public async showWindow(eventName: AppEventType, data?: any, playShowAnimation = true) {
        /** 本次打开请求对应的版本 */
        const requestVersion = this.getWindowRequestVersion(eventName);
        /** 当前窗口配置 */
        const windowConfig = this.windowConfig.getWindowConfig(eventName);
        /** 仅等待未就绪的远程分包，超过三秒才显示全局转圈 */
        await this.preloadMissingBundlesIfNeed([windowConfig.bundleName]);
        const { config, prefab } = await this.loadWindowPrefab(eventName);
        if (requestVersion !== this.getWindowRequestVersion(eventName)) {
            return null;
        }

        const node = instantiate(prefab);
        const windowbg = instantiate(this.windowNode.getChildByName('windowClickMask'));
        windowbg.active = playShowAnimation;
        this.windowNode.addChild(windowbg);
        windowbg.addChild(node);
        node.setPosition(new Vec3(0, 0, 0));
        const script = node.addComponent(config.script) as BaseWindow;
        this.bindStartMainCoverWindow(script, config);
        script.initUI(data);
        this.reportPageShow(eventName);
        script.isPopUpWindow = config.isPopUpAnim === true;
        script.isBottomAnimation = config.isBottomAnimation === true;
        script.isTipsAnimation = config.isTipsAnimation === true;
        if (script.isBottomAnimation) {
            node.addComponent(UIOpacity);
        }
        if (!playShowAnimation) {
            return script;
        }
        if (config.isPopUpAnim) {
            script.showPopUpAnimation();
        }
        if (config.isBottomAnimation) {
            script.showBottomAnimation();
        }
        if (config.isTipsAnimation) {
            script.showBTipsAnimation();
        }
        if (!config.isPopUpAnim && !config.isBottomAnimation && !config.isTipsAnimation) {
            script.notifyWindowShowFinished();
        }
        return script;
    }

    /** 角色与装备同步横向切页，正方向向右，负方向向左 */
    public async slideWindow(source: BaseWindow, eventName: AppEventType, direction: 1 | -1, data?: unknown) {
        /** 在隐藏状态下创建的目标界面 */
        const target = await this.showWindow(eventName, data, false);
        if (target === null) return null;
        try {
            /** 目标首屏内容是否加载成功 */
            const ready = await target.uiReady;
            // 等待资源期间可能切换场景或销毁界面，只清理仍存活的目标页。
            if (!ready || !isValid(source.node, true) || !isValid(target.node, true)) {
                if (isValid(target.node, true)) target.closeImmediately();
                return null;
            }
            source.slideToWindow(target, direction);
            return target;
        } catch (error) {
            if (isValid(target.node, true)) target.closeImmediately();
            throw error;
        }
    }

    /** 注册启动页角色大立绘节点 */
    public registerStartMainNode(startMainNode: Node) {
        this._startMainNode = startMainNode;
        this._startMainCoverWindowSet.clear();
        this.refreshStartMainVisible();
    }

    /** 注销启动页角色大立绘节点 */
    public unregisterStartMainNode(startMainNode: Node) {
        if (this._startMainNode !== startMainNode) {
            return;
        }
        this._startMainNode = null;
        this._startMainCoverWindowSet.clear();
    }

    /** 绑定启动页角色大立绘遮挡窗口生命周期 */
    private bindStartMainCoverWindow(window: BaseWindow, config: any) {
        if (config.hideStartMain !== true || this._startMainNode === null) {
            return;
        }
        window.setWindowLifecycleCallbacks(
            () => this.addStartMainCoverWindow(window),
            () => this.removeStartMainCoverWindow(window),
        );
    }

    /** 添加启动页角色大立绘遮挡窗口 */
    private addStartMainCoverWindow(window: BaseWindow) {
        if (this._startMainNode === null) {
            return;
        }
        this._startMainCoverWindowSet.add(window);
        this.refreshStartMainVisible();
    }

    /** 移除启动页角色大立绘遮挡窗口 */
    private removeStartMainCoverWindow(window: BaseWindow) {
        this._startMainCoverWindowSet.delete(window);
        if (this._startMainNode === null) {
            return;
        }
        this.refreshStartMainVisible();
    }

    /** 刷新启动页角色大立绘显示状态 */
    private refreshStartMainVisible() {
        this._startMainNode.active = this._startMainCoverWindowSet.size === 0;
    }

    /**
     * 显示同类唯一窗口
     *
     * 同一窗口的资源加载尚未完成时复用同一个 Promise，
     * 已创建且有效时直接返回现有实例，避免卡顿时重复事件创建多层结算界面。
     */
    public showUniqueWindow(eventName: AppEventType, data?: any) {
        const openingPromise = this._uniqueWindowOpeningPromiseMap.get(eventName);
        if (openingPromise !== undefined) {
            return openingPromise;
        }

        const existingWindow = this._uniqueWindowMap.get(eventName);
        if (existingWindow !== undefined) {
            /** 已缓存窗口的节点，窗口销毁后 Cocos 会将其置空 */
            const existingWindowNode = existingWindow.node;
            if (existingWindowNode !== null && existingWindowNode.isValid) {
                return Promise.resolve(existingWindow);
            }
            this._uniqueWindowMap.delete(eventName);
        }

        const currentOpeningPromise = this.showWindow(eventName, data).then((window) => {
            if (window !== null) {
                this._uniqueWindowMap.set(eventName, window);
            }
            return window;
        }).finally(() => {
            this._uniqueWindowOpeningPromiseMap.delete(eventName);
        });
        this._uniqueWindowOpeningPromiseMap.set(eventName, currentOpeningPromise);
        return currentOpeningPromise;
    }

    /** 使指定窗口的未完成打开请求失效 */
    public invalidateWindowRequests(eventName: AppEventType) {
        this._windowRequestVersionMap[eventName] = this.getWindowRequestVersion(eventName) + 1;
    }

    /** 获取指定窗口当前打开请求版本 */
    private getWindowRequestVersion(eventName: AppEventType) {
        const requestVersion = this._windowRequestVersionMap[eventName];
        if (requestVersion === undefined) {
            return 0;
        }
        return requestVersion;
    }

    /** 判断 bundle 是否已加载到内存。 */
    private isBundleLoaded(bundleName: string): boolean {
        const safeBundleName = (bundleName || '').trim();
        if (!safeBundleName) {
            return true;
        }
        return !!assetManager.getBundle(safeBundleName);
    }

    /** 规范化 bundle 列表：去重 + 过滤空值。 */
    private normalizeBundleNameList(bundleNameList: string[]): string[] {
        const result: string[] = [];
        const seenMap: { [key: string]: boolean } = Object.create(null);
        const length = Array.isArray(bundleNameList) ? bundleNameList.length : 0;
        for (let i = 0; i < length; i++) {
            const safeName = (bundleNameList[i] || '').trim();
            if (!safeName || seenMap[safeName]) {
                continue;
            }
            seenMap[safeName] = true;
            result.push(safeName);
        }
        return result;
    }

    /** 预加载缺失分包：仅在存在缺失分包时显示 loading。 */
    private async preloadMissingBundlesIfNeed(bundleNameList: string[], loadingText: string = '加载中...'): Promise<void> {
        const normalizedBundleNameList = this.normalizeBundleNameList(bundleNameList);
        if (normalizedBundleNameList.length <= 0) {
            return;
        }

        const missingBundleNameList: string[] = [];
        for (let i = 0; i < normalizedBundleNameList.length; i++) {
            const bundleName = normalizedBundleNameList[i];
            if (!this.isBundleLoaded(bundleName)) {
                missingBundleNameList.push(bundleName);
            }
        }

        if (missingBundleNameList.length <= 0) {
            return;
        }

        this.showLoading(loadingText);
        try {
            for (let i = 0; i < missingBundleNameList.length; i++) {
                await app.loadResMgr.loadBundle(missingBundleNameList[i]);
            }
        }
        finally {
            this.hideLoading();
        }
    }

    /**
     * 统一等待分包并显示窗口：
     * - 仅当目标分包尚未加载时显示 loading
     * - 分包就绪后立刻关闭 loading，再执行弹窗创建
     */
    public async showWindowAfterBundlesReady(
        eventName: AppEventType,
        data?: any,
        extraBundleNameList: string[] = [],
        loadingText: string = '加载中...'
    ): Promise<BaseWindow | null> {
        const config = this.windowConfig.getWindowConfig(eventName);
        const requiredBundleNameList: string[] = [];
        let configBundleName = '';
        if (config) {
            configBundleName = String(config.bundleName || '').trim();
        }
        if (configBundleName) {
            requiredBundleNameList.push(configBundleName);
        }
        for (let i = 0; i < extraBundleNameList.length; i++) {
            requiredBundleNameList.push(extraBundleNameList[i]);
        }

        await this.preloadMissingBundlesIfNeed(requiredBundleNameList, loadingText);
        return this.showWindow(eventName, data);
    }

    /** 显示视图 */
    public async showView(eventName: AppEventType, parent: Node, data?: any) {
        return new Promise(async (resolve, reject) => {
            const config = this.windowConfig.getWindowConfig(eventName);
            await this.loadWindow(eventName, parent, data).then((script) => {
                if (config.isPopUpAnim) {
                    script.isPopUpWindow = config.isPopUpAnim;
                    script.showPopUpAnimation();
                }
                resolve(script);
            });
        });
    }

    /** 显示常规窗口 */
    public async showResidenWindow(eventName: AppEventType, data?: any) {
        return new Promise(async (resolve, reject) => {
            const { config, prefab } = await this.loadWindowPrefab(eventName);
            const node = instantiate(prefab);
            const windowNode = instantiate(this.residentWindowNode);
            this.residentWindowNode.addChild(windowNode);
            windowNode.addChild(node);
            node.setPosition(new Vec3(0, 0, 0));
            const script = node.addComponent(config.script) as BaseWindow;
            script.initUI(data);
            this.reportPageShow(eventName);
            if (config.isPopUpAnim) {
                script.isPopUpWindow = config.isPopUpAnim;
                script.showPopUpAnimation();
            }
            resolve(script);
        });
    }

    /**
     * 显示顶层节点窗口
     * @param eventName 事件名称
     * @param data 对应数据，如提示则传入字符串
     */
    public async showTopWindow(eventName: AppEventType, data?: any) {
        return new Promise(async (resolve, reject) => {
            const { config, prefab } = await this.loadWindowPrefab(eventName);
            const node = instantiate(prefab);
            node.parent = this.topWindowNode;
            node.setPosition(new Vec3(0, 0, 0));
            const script = node.addComponent(config.script) as BaseWindow;
            script.initUI(data);
            this.reportPageShow(eventName);
            if (config.isTipsAnimation) {
                script.isTipsAnimation = config.isTipsAnimation;
                script.showBTipsAnimation(data.time);
            }
            resolve(script);
        });
    }

    /** 显示全局 loading（支持引用计数） */
    public showLoading(text?: string, delayMs?: number) {
        const loadingNode = this.getLoadingNode();
        if (!loadingNode) {
            return;
        }

        if (this._loadingHideTimer) {
            clearTimeout(this._loadingHideTimer);
            this._loadingHideTimer = null;
        }

        this._loadingRefCount += 1;
        if (this._loadingRefCount <= 1) {
            this._loadingShowStartMs = 0;
            loadingNode.active = false;

            if (this._loadingShowTimer) {
                clearTimeout(this._loadingShowTimer);
                this._loadingShowTimer = null;
            }

            // 仅当请求持续超过阈值时才显示 loading，避免短请求闪烁。
            const safeDelayMs = Math.max(0, delayMs ?? this._loadingShowDelayMs);
            this._loadingShowTimer = setTimeout(() => {
                this._loadingShowTimer = null;
                if (this._loadingRefCount > 0) {
                    if (loadingNode) {
                        loadingNode.active = true;
                        this._loadingShowStartMs = Date.now();
                    }
                }
            }, safeDelayMs);
        }

        this.updateLoadingText(text);
    }

    /** 隐藏全局 loading（支持引用计数） */
    public hideLoading(force: boolean = false) {
        const loadingNode = this.getLoadingNode();
        if (!loadingNode) {
            this._loadingRefCount = 0;
            return;
        }

        if (force) {
            this._loadingRefCount = 0;
        }
        else {
            this._loadingRefCount = Math.max(0, this._loadingRefCount - 1);
        }

        if (this._loadingRefCount > 0) {
            return;
        }

        if (this._loadingShowTimer) {
            clearTimeout(this._loadingShowTimer);
            this._loadingShowTimer = null;
        }

        if (this._loadingHideTimer) {
            clearTimeout(this._loadingHideTimer);
            this._loadingHideTimer = null;
        }

        if (!loadingNode.active) {
            return;
        }

        const elapsedMs = Date.now() - this._loadingShowStartMs;
        const delayMs = Math.max(0, this._loadingMinShowMs - elapsedMs);
        if (delayMs <= 0) {
            loadingNode.active = false;
            return;
        }

        this._loadingHideTimer = setTimeout(() => {
            this._loadingHideTimer = null;
            if (this._loadingRefCount <= 0) {
                if (loadingNode) {
                    loadingNode.active = false;
                }
            }
        }, delayMs);
    }

    /** 更新 loading 文案 */
    private updateLoadingText(text?: string) {
        if (!text) {
            return;
        }
        const loadingNode = this.getLoadingNode();
        if (!loadingNode) {
            return;
        }

        const txtNode = loadingNode.getChildByName('txt') || loadingNode.getChildByName('label');
        if (!txtNode) {
            return;
        }

        const label = txtNode.getComponent(Label);
        if (label) {
            label.string = text;
        }
    }

    /**显示游戏初始载入进度条界面*/
    public showLoadingGameWindow() {
        const window = this.topWindowNode.getChildByName('loadingGameWindow');
        if (window) {
            window.active = true;
            const loadingGameWindow = window.getComponent(LoadingGameWindow);
            if (loadingGameWindow === null) {
                throw new Error('[UIMgr] loadingGameWindow 节点缺少 LoadingGameWindow 组件');
            }
            loadingGameWindow.initUI();
        }
    }

    /** 等待游戏启动 Loading 界面完成初始化。 */
    public async waitLoadingGameWindowReady(): Promise<void> {
        const window = this.topWindowNode.getChildByName('loadingGameWindow');
        const loadingGameWindow = window.getComponent(LoadingGameWindow);
        if (loadingGameWindow === null) {
            throw new Error('[UIMgr] loadingGameWindow 节点缺少 LoadingGameWindow 组件');
        }
        await loadingGameWindow.waitUntilReady();
    }

    /** 更新游戏启动载入阶段说明。 */
    public setLoadingGameWindowDescription(description: string) {
        const window = this.topWindowNode.getChildByName('loadingGameWindow');
        const loadingGameWindow = window.getComponent(LoadingGameWindow);
        if (loadingGameWindow === null) {
            throw new Error('[UIMgr] loadingGameWindow 节点缺少 LoadingGameWindow 组件');
        }
        loadingGameWindow.setDescription(description);
    }

    /** 补满并隐藏游戏初始载入进度条界面 */
    public completeLoadingGameWindow() {
        const window = this.topWindowNode.getChildByName('loadingGameWindow');
        if (window) {
            const loadingGameWindow = window.getComponent(LoadingGameWindow);
            if (loadingGameWindow === null) {
                throw new Error('[UIMgr] loadingGameWindow 节点缺少 LoadingGameWindow 组件');
            }
            loadingGameWindow.completeAndHide();
        }
    }

    /** 隐藏游戏初始载入进度条界面 */
    public hideLoadingGameWindow() {
        const window = this.topWindowNode.getChildByName('loadingGameWindow');
        if (window) {
            window.active = false;
        }
    }

    /** 获取 topWindowNode 下的 loading 节点 */
    private getLoadingNode() {
        const topWindowNode = this.topWindowNode;
        if (topWindowNode === null) {
            return null;
        }
        const loadingNode = topWindowNode.getChildByName('loading');
        if (loadingNode === null) {
            return null;
        }
        return loadingNode;
    }

    /** 当前场景的 windowNode 节点 */
    public get windowNode() {
        const canvasNode = this.canvasNode;
        if (canvasNode === null) {
            return null;
        }
        return canvasNode.getChildByName('windowNode');
    }
    /** 当前场景的 topWindowNode 节点 */
    public get topWindowNode() {
        const canvasNode = this.canvasNode;
        if (canvasNode === null) {
            return null;
        }
        return canvasNode.getChildByName('topWindowNode');
    }

    /** 显示常驻视图 */
    public get residentWindowNode() {
        const windowNode = this.windowNode;
        if (windowNode === null) {
            return null;
        }
        return windowNode.getChildByName('residentWindowNode');
    }
    /** 当前场景的 canvas 节点 */
    private get canvasNode() { return director.getScene()!.getChildByName('Canvas'); }
    /** persistRoot 节点下的 Canvas 节点，常驻节点 */
    private get persistCanvasNode() {
        const persistRootNode = director.getScene()!.getChildByName('persistRootNode');
        if (persistRootNode === null) {
            return null;
        }
        return persistRootNode.getChildByName('Canvas');
    }
}


