import { _decorator, Component, Node, Sprite } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';

const { ccclass } = _decorator;

/** 通用 HUD 进度条组件 */
@ccclass('HudProgressBar')
export class HudProgressBar extends BaseWindow {
    /** 填充进度条精灵 */
    private _progressSprite: Sprite = null;

    /** 是否已经完成节点绑定 */
    private _isInitialized: boolean = false;

    constructor() {
        super();
        this.views['bar'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    private addListener() {
        if (this._isInitialized) {
            return;
        }
        
        const progressSprite = this.views['bar'].getComponent(Sprite);

        this._progressSprite = progressSprite;
        this._isInitialized = true;
    }

    /** 显示进度条并重置进度 */
    public show() {
        this.ensureInitialized();
        this.node.active = true;
        this._progressSprite.fillRange = 0;
    }

    /** 按进度显示进度条 */
    public showProgress(progress: number) {
        this.ensureInitialized();
        this.node.active = true;
        this._progressSprite.fillRange = this.clampProgress(progress);
    }

    /** 隐藏进度条并清空进度 */
    public hide() {
        this.ensureInitialized();
        this.node.active = false;
        this._progressSprite.fillRange = 0;
    }

    /** 重置进度但不改显示状态 */
    public resetProgress() {
        this.ensureInitialized();
        this._progressSprite.fillRange = 0;
    }

    /** 获取当前进度条精灵 */
    public get progressSprite() {
        this.ensureInitialized();
        return this._progressSprite;
    }

    /** 确保进度条节点已经完成绑定 */
    private ensureInitialized() {
        if (this._isInitialized) {
            return;
        }
        this.initUI();
    }

    /** 限制进度值范围 */
    private clampProgress(progress: number) {
        if (progress < 0) {
            return 0;
        }
        if (progress > 1) {
            return 1;
        }
        return progress;
    }
}
