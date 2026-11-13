import { _decorator, Label, Node, Sprite } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
const { ccclass } = _decorator;

@ccclass('loadingGameWindow')
export class LoadingGameWindow extends BaseWindow {
    /** 当前进度值 */
    private _progressValue = 0;
    /** 假进度上限 */
    private _fakeProgressMax = 0.75;
    /** 假进度推进速度 */
    private _fakeProgressSpeed = 0.15;
    /** 当前加载页是否持有全局转圈的显示请求 */
    private _hasLoadingRequest = false;
    /** 加载持续超过三秒后显示全局转圈，单位秒 */
    private readonly _loadingDelaySeconds = 3;
    /** 进度根节点 */
    private _progressNode: Node = null;
    /** 进度条组件 */
    private _progressBar: Sprite = null;
    /** 百分比文本组件 */
    private _progressLabel: Label = null;
    /** Loading 界面就绪状态 */
    private _isReady = false;
    /** Loading 界面就绪通知 */
    private _resolveReady: () => void = null;
    /** Loading 界面就绪任务 */
    private _readyTask = new Promise<void>((resolve) => {
        this._resolveReady = resolve;
    });

    constructor() {
        super();
        this.views['progress'] = null;
        this.views['desc'] = null;
    }

    protected onLoad() {
        if (this.node.active) {
            this.initUI();
        }
    }

    protected onDisable() {
        this.unschedule(this.updateFakeProgress);
        this.releaseLoadingRequest();
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    /** 初始化加载展示并启动延迟转圈 */
    private addListener() {
        this.initProgressView();
        this.startFakeProgress();
        this.notifyReady();
    }

    /** 等待 Loading 界面完成节点绑定。 */
    public waitUntilReady(): Promise<void> {
        return this._readyTask;
    }

    /** 开始假进度 */
    public startFakeProgress() {
        this.unschedule(this.updateFakeProgress);
        this.unschedule(this.hideSelf);
        this.releaseLoadingRequest();
        this.scheduleOnce(this.showDelayedLoading, this._loadingDelaySeconds);
        this._progressValue = 0;
        this.updateProgressByRatio(0);
        this.setDescription('正在启动游戏...');
        this.schedule(this.updateFakeProgress, 0);
    }

    /** 更新当前加载阶段说明。 */
    public setDescription(description: string) {
        this.views['desc'].getComponent(Label).string = description;
    }

    /** 直接补满并隐藏 */
    public completeAndHide() {
        this.unschedule(this.updateFakeProgress);
        this.releaseLoadingRequest();
        this._progressValue = 1;
        this.updateProgressByRatio(1);
        this.scheduleOnce(this.hideSelf, 0.12);
    }

    /** 初始化进度条节点引用 */
    private initProgressView() {
        this._progressNode = this.views['progress'];
        if (this._progressNode === null) {
            throw new Error('[LoadingGameWindow] 缺少 progress 节点');
        }

        const progressBarNode = this._progressNode.getChildByName('bar');
        if (progressBarNode === null) {
            throw new Error('[LoadingGameWindow] progress 缺少 bar 节点');
        }
        this._progressBar = progressBarNode.getComponent(Sprite);
        if (this._progressBar === null) {
            throw new Error('[LoadingGameWindow] progress/bar 缺少 Sprite 组件');
        }

        const progressTxtNode = this._progressNode.getChildByName('txt');
        if (progressTxtNode === null) {
            throw new Error('[LoadingGameWindow] progress 缺少 txt 节点');
        }
        this._progressLabel = progressTxtNode.getComponent(Label);
        if (this._progressLabel === null) {
            throw new Error('[LoadingGameWindow] progress/txt 缺少 Label 组件');
        }

    }

    /** 通知外部 Loading 界面已可接收进度更新。 */
    private notifyReady() {
        if (this._isReady) {
            return;
        }
        this._isReady = true;
        this._resolveReady();
    }

    /** 匀速推进假进度 */
    private updateFakeProgress(dt: number) {
        const nextProgress = this._progressValue + dt * this._fakeProgressSpeed;
        if (nextProgress >= this._fakeProgressMax) {
            this._progressValue = this._fakeProgressMax;
            this.updateProgressByRatio(this._progressValue);
            this.unschedule(this.updateFakeProgress);
            return;
        }
        this._progressValue = nextProgress;
        this.updateProgressByRatio(this._progressValue);
    }

    /** 更新进度显示 */
    private updateProgressByRatio(ratio: number) {
        const safeRatio = Math.max(0, Math.min(1, ratio));
        this._progressBar.fillRange = safeRatio;
        this._progressLabel.string = `${Math.round(safeRatio * 100)}%`;
    }

    /** 隐藏自身 */
    private hideSelf() {
        this.node.active = false;
    }

    /** 只释放本加载页的请求，保留其他任务持有的转圈 */
    private releaseLoadingRequest() {
        this.unschedule(this.showDelayedLoading);
        if (this._hasLoadingRequest) {
            this._hasLoadingRequest = false;
            app.uiMgr.hideLoading();
        }
    }

    /** 等待超过阈值后复用已有全局转圈，不再叠加默认显示延迟 */
    private showDelayedLoading() {
        app.uiMgr.showLoading('加载中，请稍候...', 0);
        this._hasLoadingRequest = true;
    }
}
