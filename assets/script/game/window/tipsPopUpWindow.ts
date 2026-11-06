import { _decorator, isValid, Label, Sprite, SpriteFrame } from 'cc';
import app from '../../app';
import { RichText } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass } = _decorator;

/** 通用确认弹窗确认按钮类型 */
export enum TipsPopUpConfirmType {
    /** 常规确认按钮 */
    NORMAL,
    /** 激励广告确认按钮 */
    REWARDED_AD,
}

/** 通用确认弹窗初始化参数 */
export interface TipsPopUpWindowData {
    /** 标题文本 */
    title: string;
    /** 内容文本 */
    content: string;
    /** 战力不足确认时显示提升战力的小提示。 */
    showPowerTips?: boolean;
    /** 装备分解回收金币，传入时使用第二内容区 */
    salvageGold?: number;
    /** 确认按钮类型 */
    confirmType: TipsPopUpConfirmType;
    /** 确认后的业务回调 */
    onConfirm: () => void | Promise<void>;
    /** 取消后的业务回调 */
    onCancel: () => void | Promise<void>;
}

@ccclass('TipsPopUpWindow')
export class TipsPopUpWindow extends BaseWindow {
    /** 当前弹窗初始化数据 */
    private _data: TipsPopUpWindowData = null;

    /** 操作按钮是否正在处理 */
    private _isActionProcessing: boolean = false;

    constructor(){
        super();
        this.views['content'] = null;
        this.views['content_2'] = null;
        this.views['txt_2'] = null;
        this.views['close'] = null;
        this.views['touch'] = null;
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['btn_3'] = null;
        this.views['titleTxt'] = null;
        this.views['tips'] = null;
    }

    public initUI(data: TipsPopUpWindowData) {
        super.initUI(data);
        this.addListener(data);
    }
    
    /** 初始化弹窗展示并绑定交互 */
    private addListener(data: TipsPopUpWindowData) {
        this._data = data;
        this.initWindow(data);
        if (data.salvageGold !== undefined) {
            this.uiReady = this.loadSalvageIcon().catch(error => {
                console.error('[TipsPopUpWindow] 分解奖励货币图标加载失败', error);
                return false;
            });
        }
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickClose, true);
        this.bindClickEvent(this.views['touch'], this.onClickClose, true);
        this.bindClickEvent(this.views['btn_1'], this.onClickCancel, true);
        this.bindClickEvent(this.views['btn_2'], this.onClickConfirm, true);
        this.bindClickEvent(this.views['btn_3'], this.onClickConfirm, true);
    }

    /** 初始化窗口文本 */
    private initWindow(data: TipsPopUpWindowData) {
        this.views['titleTxt'].getComponent(Label).string = data.title;
        this.views['content'].getComponent(RichText).string = `<b><color=#000000>${data.content}</color></b>`;
        this.views['content'].active = data.salvageGold === undefined;
        this.views['content_2'].active = data.salvageGold !== undefined;
        this.views['tips'].active = data.showPowerTips === true;
        if (data.salvageGold !== undefined) {
            this.views['txt_2'].getComponent(Label).string = `x${data.salvageGold}`;
        }
        this.views['btn_2'].active = data.confirmType === TipsPopUpConfirmType.NORMAL;
        this.views['btn_3'].active = data.confirmType === TipsPopUpConfirmType.REWARDED_AD;
    }

    /** 分解实际发放勾玉，图标沿用货币配置及资源管理器缓存 */
    private async loadSalvageIcon() {
        /** 分解回收货币的图片配置 */
        const row = app.dataConfig.getTable<Record<string, { itemPath: string }>>('dropItemData')['501'];
        /** 第二内容区的奖励货币图标组件 */
        const icon = this.views['content_2'].getChildByName('txt_2').getChildByName('icon').getComponent(Sprite);
        icon.spriteFrame = null;
        /** 分解回收货币对应的图片资源 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(`${row.itemPath}/spriteFrame`, SpriteFrame, 'common');
        // 加载期间弹窗可能已关闭，仅在节点仍有效时更新图标。
        if (isValid(this.node, true)) icon.spriteFrame = frame;
        return true;
    }

    /** 点击确认 */
    private async onClickConfirm() {
        if (this._isActionProcessing) {
            return;
        }
        this._isActionProcessing = true;
        this.closeSelf();
        await this._data.onConfirm();
    }

    /** 点击取消 */
    private async onClickCancel() {
        if (this._isActionProcessing) {
            return;
        }
        this._isActionProcessing = true;
        this.closeSelf();
        await this._data.onCancel();
    }

    /** 点击关闭窗口，仅关闭提示并保留原业务状态 */
    private onClickClose() {
        if (this._isActionProcessing) {
            return;
        }
        this._isActionProcessing = true;
        this.closeSelf();
    }
}
