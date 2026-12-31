import { _decorator, Button, EventKeyboard, EventTouch, input, Input, instantiate, isValid, KeyCode, Label, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../app';
import { Color, RichText, UITransform } from 'cc';
import { LobbyPage } from './lobbyPage';
import type { LobbyEquipmentSkin } from './equipPopWindow';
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
    /** 仅首关备战确认携带，使用已加载的独立图帧。 */
    cityWarning?: { frames: ReadonlyMap<string, SpriteFrame>; missingWeapon: boolean };
    /** 装备分解回收金币，传入时使用第二内容区 */
    salvageGold?: number;
    /** 仅装备页传入，其他分解来源使用公共确认皮肤。 */
    lobbySalvage?: LobbyEquipmentSkin;
    /** 确认按钮类型 */
    confirmType: TipsPopUpConfirmType;
    /** 确认后的业务回调 */
    onConfirm: () => void | Promise<void>;
    /** 取消后的业务回调 */
    onCancel: () => void | Promise<void>;
    /** 仅续局窗口提供独立的放弃入口与二次确认。 */
    restart?: {
        /** 明示将要丢弃的模式与后果。 */
        warning: string;
        /** 仅二次确认后执行。 */
        onConfirm: () => Promise<void>;
    };
}

@ccclass('TipsPopUpWindow')
export class TipsPopUpWindow extends BaseWindow {
    /** 当前弹窗初始化数据 */
    private _data: TipsPopUpWindowData = null;

    /** 操作按钮是否正在处理 */
    private _isActionProcessing: boolean = false;

    constructor(){
        super();
        this.views['bg'] = null;
        this.views['bg_1'] = null;
        this.views['bg_2'] = null;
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
        if (data.cityWarning) this.showCityWarning(data);
        else if (data.showPowerTips) this.views.tips.getComponent(Label).string = '小提示：强化装备可提升战力';
        if (data.lobbySalvage) this.showLobbySalvage(data.lobbySalvage);
        this.bindClickEvent(this.views['close'].getChildByName('btn'), this.onClickClose, true);
        this.bindClickEvent(this.views['touch'], this.onClickClose, true);
        if (data.restart) {
            this.bindResumeActions(data);
        } else {
            this.bindClickEvent(this.views['btn_1'], this.onClickCancel, true);
            this.bindClickEvent(this.views['btn_2'], this.onClickConfirm, true);
            this.bindClickEvent(this.views['btn_3'], this.onClickConfirm, true);
        }
        if (!data.cityWarning && !data.lobbySalvage) {
            this.uiReady = this.showCommonConfirmation(data).catch(error => {
                console.error('[TipsPopUpWindow] 确认面板加载失败', error);
                return false;
            });
        }
    }

    /** 首关复用已载入的大厅帧，原按钮和遮罩仍处理触控。 */
    private showCityWarning(data: TipsPopUpWindowData) {
        /** 由选中关卡显式提供，续局和胜利窗口不推断当前地图。 */
        const { frames, missingWeapon } = data.cityWarning;
        /** 切换本次实例的独立图帧，保留原面板的事件阻挡。 */
        const paint = (node: Node, key: string, width: number, height: number) => {
            /** 当前切图和设计尺寸。 */
            const sprite = node.getComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            sprite.spriteFrame = frames.get(key);
            sprite.type = sprite.spriteFrame.insetLeft > 0 ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
            node.getComponent(UITransform).setContentSize(width, height);
        };
        /** 每项独立成行，提示不改变局外评价或战斗数据。 */
        const lines: string[] = [];
        if (missingWeapon) lines.push('未装备武器，缺少武器属性加成。', '首关配装仍生效。');
        if (data.showPowerTips) lines.push('<color=#FF9B85>当前战力低于关卡推荐值。</color>');
        /** 战力提示只在评价不足时显示。 */
        const advice: string[] = [];
        if (data.showPowerTips) {
            advice.push('强化装备可提升战力。');
            if (app.userModel.highestClearedMapId < LobbyPage.unlock.stats) advice.push('通关 1-2 解锁训练。');
            advice.push('训练加成仅在首关新局生效。');
        }
        /** 面板高度由可见行数决定，上下各为标题和操作区留白。 */
        const bodyHeight = lines.length * 46;
        const tipHeight = advice.length * 38;
        const half = (264 + bodyHeight + tipHeight) / 2;
        const panel = this.views.bg;
        this.views.bg_1.active = this.views.bg_2.active = false;
        panel.getComponent(UITransform).setAnchorPoint(0.5, 0.5);
        panel.setPosition(0, 0);
        paint(panel, 'panel', 644, half * 2);
        /** 标题和左上返回按钮。 */
        const title = this.views.titleTxt.getComponent(Label);
        title.node.parent.setPosition(0, half - 16);
        paint(title.node.parent, 'title', 420, 100);
        title.string = '出战确认';
        title.color = new Color('#FFDA63');
        title.fontSize = 36;
        this.views.close.setPosition(-261, half - 52);
        paint(this.views.close.getChildByName('btn').getChildByName('img'), 'back', 68, 68);
        /** 与旧关的黑字红字方案分离，避免浅底和旧描边混入。 */
        const content = this.views.content.getComponent(RichText);
        content.fontSize = 32;
        content.lineHeight = 46;
        content.maxWidth = 576;
        content.string = '<b><color=#F5F8FF>' + lines.join('<br/>') + '</color></b>';
        content.node.setPosition(0, half - 94 - bodyHeight / 2);
        const tips = this.views.tips.getComponent(Label);
        tips.fontSize = 27;
        tips.lineHeight = 38;
        tips.color = new Color('#FFDB84');
        tips.outlineColor = new Color('#08131E');
        tips.string = advice.join('\n');
        tips.node.setPosition(0, half - 117 - bodyHeight - tipHeight / 2);
        /** 只有继续出战走确认回调。 */
        for (const confirm of [false, true]) {
            const button = this.views[confirm ? 'btn_2' : 'btn_1'];
            button.setPosition(confirm ? 136 : -136, 81 - half);
            button.getComponent(UITransform).setContentSize(236, 88);
            paint(button.getChildByName('img'), confirm ? 'btn_gold' : 'btn_dark', 236, 88);
            const label = button.getComponentInChildren(Label);
            label.string = confirm ? '继续出战' : '取消';
            label.color = new Color(confirm ? '#152236' : '#FFFFFF');
            label.enableOutline = !confirm;
            label.fontSize = 32;
        }
        input.on(Input.EventType.KEY_DOWN, this.onResumeBack, this);
    }


    /** 续局使用按钮自身的点击判定，移出热区抬手不提交。 */
    private bindResumeActions(data: TipsPopUpWindowData) {
        /** 独立重开按钮与原确认按钮错开，连点不会落在确认热区。 */
        const cancel = this.views['btn_1'], confirm = this.views['btn_2'];
        /** 复制未绑定回调的次按钮，保留原图和热区尺寸。 */
        const restart = instantiate(cancel);
        restart.name = 'restart';
        restart.setPosition(0, -15, 0);
        cancel.parent.addChild(restart);
        cancel.getComponentInChildren(Label).string = '取消';
        confirm.getComponentInChildren(Label).string = '继续';
        /** 长文案留在原有按钮边框内。 */
        const caption = restart.getComponentInChildren(Label);
        caption.fontSize = 29;
        caption.string = '放弃并重开';
        cancel.on(Button.EventType.CLICK, () => {
            app.audioMgr.playClickClip();
            this.onClickCancel();
        }, this);
        /** 确认只接受本阶段内同一触点的一次按下与抬起。 */
        const button = confirm.getComponent(Button);
        let pointer = -1;
        confirm.on(Node.EventType.TOUCH_START, (event: EventTouch) => {
            if (button.interactable && pointer === -1) pointer = event.getID();
        }, this);
        confirm.on(Node.EventType.TOUCH_CANCEL, (event: EventTouch) => {
            if (pointer === event.getID()) pointer = -1;
        }, this);
        confirm.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
            if (!button.interactable || pointer !== event.getID()) return;
            pointer = -1;
            app.audioMgr.playClickClip();
            this.onClickConfirm();
        }, this);
        restart.on(Button.EventType.CLICK, () => {
            if (this._isActionProcessing || this.isClosing || !restart.active) return;
            app.audioMgr.playClickClip();
            restart.active = false;
            this.views['titleTxt'].getComponent(Label).string = '放弃本局？';
            this.views['content'].getComponent(RichText).string = '<b><color=#FFAC98>' + data.restart.warning + '</color></b>';
            this.views.content.setPosition(0, 82);
            this.styleAction(confirm, '确认放弃', 'btn_red').catch(error => {
                console.error('[TipsPopUpWindow] 放弃按钮加载失败', error);
            });
            /** 禁用期间清除另一触点已有的按下状态，必须重新按下才能确认。 */
            pointer = -1;
            button.interactable = false;
            this._data = { ...data, onConfirm: data.restart.onConfirm };
            this.scheduleOnce(() => {
                if (!this.isClosing) button.interactable = true;
            }, 0.4);
        }, this);
        input.on(Input.EventType.KEY_DOWN, this.onResumeBack, this);
    }

    /** 返回与关闭只退出对话框，绝不触发重开。 */
    private onResumeBack(event: EventKeyboard) {
        if (event.keyCode === KeyCode.ESCAPE || event.keyCode === KeyCode.MOBILE_BACK) this.onClickClose();
    }

    protected onDestroy() {
        input.off(Input.EventType.KEY_DOWN, this.onResumeBack, this);
        super.onDestroy();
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

    /** 仅换本次装备页确认窗的图层，金额和回调仍由原确认流程提供。 */
    private showLobbySalvage(skin: LobbyEquipmentSkin) {
        this.views.bg_2.active = false;
        skin.background(this.node, 404);
        /** 独立标题 */
        const title = this.views.titleTxt.getComponent(Label);
        title.node.parent.setPosition(0, 184);
        skin.image(title.node.parent, 'title', 420, 100);
        title.fontSize = 34;
        title.color = new Color(255, 219, 101);
        /** 回收金额使用同一金币图标。 */
        const content = this.views.content_2;
        content.setPosition(0, 72);
        /** 场景原有的金额说明 */
        const caption = content.getChildByName('txt_1').getComponent(Label);
        caption.string = '分解后获得金币';
        caption.color = Color.WHITE;
        caption.fontSize = 30;
        this.views.txt_2.getComponent(Label).color = new Color(255, 219, 101);
        skin.image(this.views.txt_2.getChildByName('icon'), 'coin', 44, 44);
        skin.button(this.views.btn_1, 'btn_dark');
        skin.button(this.views.btn_2, 'btn_red');
        this.views.btn_1.getComponentInChildren(Label).string = '取消';
        this.views.btn_2.getComponentInChildren(Label).string = '确认分解';
    }

    /** 只换图层，不改变按钮、遮罩、阻挡区域及原监听。 */
    private async paintPart(node: Node, key: string, width: number, height: number) {
        /** 本实例的独立图层 */
        const sprite = node.getComponent(Sprite);
        /** 续局切换二次确认后，首屏迟到的金色图不能覆盖放弃按钮。 */
        const initial = this._data;
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = null;
        /** 复用大厅九切或等比图标 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(key + '/spriteFrame', SpriteFrame, 'lobbyArt');
        if (!isValid(node, true) || this.isClosing) return false;
        if (key === 'btn_gold' && initial !== this._data) return false;
        sprite.spriteFrame = frame;
        sprite.type = frame.insetLeft > 0 ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
        sprite.color = Color.WHITE;
        node.getComponent(UITransform).setContentSize(width, height);
        return true;
    }

    /** 原按钮热区固定，危险动作使用红底白字。 */
    private async styleAction(button: Node, text: string, key: string) {
        /** 保留广告按钮内原视频图标和文字偏移 */
        const label = button.getComponentInChildren(Label);
        label.string = text;
        label.fontSize = 29;
        label.enableOutline = true;
        label.outlineColor = new Color('#08131E');
        label.color = Color.WHITE;
        /** 金底实际到位才换深色字，资源迟到或加载失败时仍能读清按钮。 */
        const painted = await this.paintPart(button.getChildByName('img'), key, 200, 67);
        if (painted && key === 'btn_gold') {
            label.enableOutline = false;
            label.color = new Color('#152236');
        }
    }

    /** 普通确认窗共享同一套大厅零件，实际文案和金额由调用方传入。 */
    private async showCommonConfirmation(data: TipsPopUpWindowData) {
        /** 原两半面板继续拦截触摸，整张九切底板放在原装饰节点。 */
        const panel = this.views.bg_2;
        this.views.bg_1.getComponent(Sprite).enabled = false;
        this.views.bg.getComponent(Sprite).enabled = false;
        panel.getComponent(UITransform).setAnchorPoint(0.5, 0.5);
        panel.setPosition(0, 36);
        /** 标题与关闭控件 */
        const title = this.views.titleTxt.getComponent(Label);
        title.node.parent.setPosition(0, 288);
        title.fontSize = 34;
        title.color = new Color('#FFDB65');
        title.outlineColor = new Color('#08131E');
        /** 仅替换关闭键的子图，原可点区不缩小 */
        const close = this.views.close.getChildByName('btn').getChildByName('img');
        /** 动态叉号 */
        const cross = new Node('cross');
        cross.layer = close.layer;
        close.addChild(cross);
        /** 关闭符号 */
        const glyph = cross.addComponent(Label);
        glyph.fontSize = 48;
        glyph.lineHeight = 54;
        glyph.isBold = true;
        glyph.string = '×';
        /** 续局第三按钮上方留出一行间隔 */
        const body = this.views.content.getComponent(RichText);
        body.fontSize = 32;
        body.lineHeight = 46;
        body.maxWidth = 580;
        body.node.setPosition(0, data.restart ? 124 : 82);
        /** 问句与后果分行，缺武器和战力不足分开读，保留调用方原文。 */
        const message = data.content.replace(/#FF0000/g, '#FF9B85')
            .replace(/？(?=.)/g, '？<br/>').replace('武器。当前', '武器。<br/>当前')
            .replace(' 是否确定进入？', '<br/>是否确定进入？');
        body.string = '<b><color=#F5F8FF>' + message + '</color></b>';
        /** 战力不足时保留原有装备强化提示 */
        const advice = this.views.tips.getComponent(Label);
        advice.color = new Color('#FFDB84');
        advice.outlineColor = new Color('#08131E');
        advice.fontSize = 26;
        /** 只绘制当前可见的分支 */
        const parts = [
            this.paintPart(panel, 'panel', 680, 536),
            this.paintPart(title.node.parent, 'title', 420, 100),
            this.paintPart(close, 'btn_dark', 76, 76),
            this.styleAction(this.views.btn_1, '取消', 'btn_dark'),
        ];
        if (data.salvageGold !== undefined) {
            /** 背包分解原始金额与金币图标 */
            const caption = this.views.content_2.getChildByName('txt_1').getComponent(Label);
            caption.string = '分解后获得金币';
            caption.color = Color.WHITE;
            caption.fontSize = 30;
            this.views.txt_2.getComponent(Label).color = new Color('#FFDB65');
            parts.push(this.paintPart(this.views.txt_2.getChildByName('icon'), 'coin', 44, 44));
        }
        if (data.restart) {
            parts.push(this.styleAction(this.node.getChildByName('restart'), '放弃并重开', 'btn_red'));
        }
        if (data.confirmType === TipsPopUpConfirmType.REWARDED_AD) {
            parts.push(this.styleAction(this.views.btn_3, '确认', 'btn_gold'));
        } else {
            /** 左侧始终只取消，此处只为有明确后果的操作细化右侧动作。 */
            const danger = data.title === '放弃战斗' || data.salvageGold !== undefined;
            /** 沿用续局和常规确认的业务区分 */
            const action = data.restart ? '继续' : data.salvageGold !== undefined ? '确认分解'
                : danger ? '确认放弃' : data.title === '保存并退出' ? '保存退出' : '确认';
            parts.push(this.styleAction(this.views.btn_2, action, danger ? 'btn_red' : 'btn_gold'));
        }
        await Promise.all(parts);
        return true;
    }

    /** 点击确认 */
    private async onClickConfirm() {
        if (this._isActionProcessing || this.isClosing) {
            return;
        }
        this._isActionProcessing = true;
        this.closeSelf();
        await this._data.onConfirm();
    }

    /** 点击取消 */
    private async onClickCancel() {
        if (this._isActionProcessing || this.isClosing) {
            return;
        }
        this._isActionProcessing = true;
        this.closeSelf();
        await this._data.onCancel();
    }

    /** 点击关闭窗口，仅关闭提示并保留原业务状态 */
    private onClickClose() {
        if (this._isActionProcessing || this.isClosing) {
            return;
        }
        this._isActionProcessing = true;
        this.closeSelf();
    }
}
