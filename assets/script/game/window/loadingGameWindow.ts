import { _decorator, Label, Node, Sprite } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;

@ccclass('loadingGameWindow')
export class LoadingGameWindow extends BaseWindow {
    /** 是否已完成界面初始化 */
    private _hasInitUi = false;
    /** 当前进度值 */
    private _progressValue = 0;
    /** 假进度上限 */
    private _fakeProgressMax = 0.9;
    /** 假进度推进速度 */
    private _fakeProgressSpeed = 0.35;
    /** 进度根节点 */
    private _progressNode: Node = null;
    /** 进度条组件 */
    private _progressBar: Sprite = null;
    /** 百分比文本组件 */
    private _progressLabel: Label = null;

    constructor() {
        super();
        this.views['progress'] = null;
    }

    protected onLoad(): void {
        if (this.node.active) {
            this.initUI();
        }
    }

    protected onDisable(): void {
        this.unschedule(this.updateFakeProgress);
    }

    public initUI(data?: any): void {
        super.initUI(data);
        if (!this._hasInitUi) {
            this.initProgressView();
            this._hasInitUi = true;
        }
        this.startFakeProgress();
    }

    /** 开始假进度 */
    public startFakeProgress(): void {
        this.unschedule(this.updateFakeProgress);
        this._progressValue = 0;
        this.updateProgressByRatio(0);
        this.schedule(this.updateFakeProgress, 0);
    }

    /** 直接补满并隐藏 */
    public completeAndHide(): void {
        this.unschedule(this.updateFakeProgress);
        this._progressValue = 1;
        this.updateProgressByRatio(1);
        this.scheduleOnce(this.hideSelf, 0.12);
    }

    /** 初始化进度条节点引用 */
    private initProgressView(): void {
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

    /** 匀速推进假进度 */
    private updateFakeProgress(dt: number): void {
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
    private updateProgressByRatio(ratio: number): void {
        const safeRatio = Math.max(0, Math.min(1, ratio));
        this._progressBar.fillRange = safeRatio;
        this._progressLabel.string = `${Math.round(safeRatio * 100)}%`;
    }

    /** 隐藏自身 */
    private hideSelf(): void {
        this.node.active = false;
    }
}
