import { _decorator, Label, Sprite, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass } = _decorator;

interface LoadingProgressPayload {
    /** 已完成数量 */
    finished?: number;
    /** 总数量 */
    total?: number;
}

@ccclass('loadingGameWindow')
export class LoadingGameWindow extends BaseWindow {
    /** 是否已绑定进度监听，避免重复监听 */
    private _hasBindProgressListener = false;

    constructor() {
        super();
        this.views['progress'] = null;
    }

    public initUI(data?: any): void {
        super.initUI(data);
        this.addListener();
        this.updateProgressByValue(0, 1);
    }

    public addListener() {
        if (this._hasBindProgressListener) {
            return;
        }
        this._hasBindProgressListener = true;
        app.notification.on(AppEventType.MSG_UPDATE_LOADING_PROGRESS, this.onLoadingProgress, this);
    }

    /** 处理外部进度事件 */
    private onLoadingProgress(arg1?: LoadingProgressPayload | number, arg2?: number): void {
        // 优先处理对象参数，兼容事件负载结构。
        if (typeof arg1 === 'object' && arg1) {
            const finished = Number(arg1.finished ?? 0);
            const total = Number(arg1.total ?? 1);
            this.updateProgressByValue(finished, total);
            return;
        }

        // 兼容历史参数顺序差异：可能是 (finished, total) 或 (total, finished)。
        const n1 = Number(arg1 ?? 0);
        const n2 = Number(arg2 ?? 1);
        const isTotalFirst = n1 >= n2;
        const finished = isTotalFirst ? n2 : n1;
        const total = isTotalFirst ? n1 : n2;
        this.updateProgressByValue(finished, total);
    }

    /** 更新进度条、进度图标和百分比文本 */
    private updateProgressByValue(finished: number, total: number): void {
        const progressNode = this.views['progress'];
        if (!progressNode) {
            return;
        }

        const progressBar = progressNode.getChildByName('bar')?.getComponent(Sprite);
        const progressBg = progressNode.getChildByName('barBg') || progressNode.getChildByName('bg');
        const progressIcon = progressNode.getChildByName('icon');
        if (!progressBar || !progressBg || !progressIcon) {
            return;
        }

        const safeFinished = Number.isFinite(finished) ? Math.max(0, finished) : 0;
        const safeTotal = Number.isFinite(total) ? Math.max(1, total) : 1;
        const ratio = Math.max(0, Math.min(1, safeFinished / safeTotal));
        progressBar.fillRange = ratio;

        const bgTransform = progressBg.getComponent(UITransform);
        const bgAnchorX = bgTransform?.anchorX ?? 0.5;
        const width = bgTransform?.width || 0;
        const iconPos = progressIcon.getPosition();
        const leftX = progressBg.position.x - width * bgAnchorX;
        progressIcon.setPosition(leftX + width * ratio, iconPos.y, iconPos.z);

        // 更新百分比文本。
        const label = progressNode.getChildByName('txt')?.getComponent(Label);
        if (label) {
            label.string = `${Math.round(ratio * 100)}%`;
        }
    }
}
