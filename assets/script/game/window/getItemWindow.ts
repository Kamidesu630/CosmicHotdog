import { _decorator, Color, instantiate, isValid, Label, Layout, Node, Sprite } from 'cc';
import { LobbyEquipmentSkin } from './equipPopWindow';
import app from '../../app';
import { BaseWindow } from '../../framework/base/baseWindow';
import { ItemIcon, ItemIconData } from '../common/itemIcon';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 签到与普通领取仅选取展示字段，保留原表、入账编号及装备身份。 */
export function rewardInfo(id: number) {
    /** 沿用签到原有的配置来源 */
    const table = id === 501 ? 'dropItemData' :
        app.dataConfig.getTable('equipmentData')[String(id)] !== undefined ? 'equipmentData' : 'consumableData';
    /** 真正物品的名称、说明和原始切图 */
    const { name, desc, itemPath } = app.dataConfig.getTable<Record<string, {
        name: string; desc: string; itemPath: string;
    }>>(table)[String(id)];
    if (id === 501) return { name: '金币', desc, itemPath: 'coin', bundle: 'lobbyArt' };
    if (id === 20005) return { name, desc, itemPath: 'citySettlement/reviveCoin', bundle: 'battleCommon' };
    if (id === 20001 || id === 20002) {
        return { name, desc, itemPath: id === 20001 ? 'airborne_face' : 'marine_face', bundle: 'lobbyArt' };
    }
    return { name, desc, itemPath, bundle: 'common' };
}

/** 获得物品弹窗数据，商城可在窗口完全关闭后展示售罄反馈 */
export interface GetItemWindowData {
    /** 仅补给商店回执携带，普通发奖不传。 */
    shopSkin?: LobbyEquipmentSkin;
    /** 下单时的真实商品名 */
    shopName?: string;
    /** 本次实际获得的全部物品及各自数量 */
    items: ItemIconData[];
    /** 窗口实际销毁后执行的可选回调 */
    onClosed?: () => void;
}

/** 获得物品展示弹窗，复用通用物品图标数据 */
@ccclass('getItemWindow')
export class GetItemWindow extends BaseWindow {
    /** 当前弹窗关闭后的业务通知，签到等普通奖励可不传 */
    private _onClosed: (() => void) | undefined;

    constructor() {
        super();
        this.views['layout'] = null;
        this.views['touch'] = null;
        this.views['startParticle'] = null;
    }

    public initUI(data: GetItemWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 显示实际获得物品和数量，点击触摸层关闭弹窗 */
    private addListener(data: GetItemWindowData) {
        this._onClosed = data.onClosed;
        /** 物品展示布局 */
        const layout = this.views['layout'];
        /** 标准物品图标模板 */
        const template = layout.getChildByName('item_1');
        // 先复制未初始化模板，防止后续物品继承首项的状态或事件。
        for (let index = 1; index < data.items.length; index++) layout.addChild(instantiate(template));
        for (let index = 0; index < data.items.length; index++) {
            /** 仅复用 ItemIcon 已有的角色碎片、复活币和金币实例样式 */
            const entry = data.items[index];
            /** 商店外只映射已核对的这三种图标，不使用购买回调或文案 */
            const themed = entry.itemId === 20001 || entry.itemId === 20002 || entry.itemId === 20005;
            layout.children[index].getComponent(ItemIcon).initUI(
                data.shopSkin || themed ? { ...entry, shop: true } : entry, !data.shopSkin && entry.itemId === 501);
        }
        layout.getComponent(Layout).updateLayout();
        this.bindClickEvent(this.views['touch'], this.closeSelf, true, 'close');
        for (const name of ['title', 'lgiht_1', 'lgiht_2', 'particle', 'tips']) this.node.getChildByName(name).active = false;
        this.views.startParticle.active = false;
        if (data.shopSkin) {
            this.uiReady = this.showReceipt(data, data.shopSkin);
        } else {
            /** 普通领取没有商店上下文，直接加载已有大厅面板 */
            const skin = new LobbyEquipmentSkin();
            this.uiReady = this.showReceipt(data, skin).catch(error => {
                console.error('[GetItemWindow] 加载领取面板失败', error);
                return false;
            });
        }
        app.audioMgr.playGetItemClip();
    }

    /** 回执底板插在物品下方，保留原整屏触摸层和关闭通知。 */
    private async showReceipt(data: GetItemWindowData, skin: LobbyEquipmentSkin) {
        /** 原始图标排布 */
        const layout = this.views['layout'];
        /** 大厅金属底板 */
        const panel = new Node('receipt');
        panel.layer = this.node.layer;
        this.node.addChild(panel);
        panel.setSiblingIndex(layout.getSiblingIndex());
        panel.addComponent(Sprite);
        /** 独立文字标题 */
        const title = new Node('receiptTitle');
        title.layer = panel.layer;
        panel.addChild(title);
        title.addComponent(Sprite);
        title.setPosition(0, 202);
        skin.text(title, 'caption', data.shopSkin ? '购买成功' : '获得奖励', 34);
        layout.setPosition(0, 48);
        if (data.shopSkin) {
            skin.text(panel, 'shopName', data.shopName, 30).setPosition(0, -64);
        } else {
            // 任务按实际合并结果逐格显示，最多四种物品，数量仍由 ItemIcon 负责。
            for (let index = 0; index < data.items.length; index++) {
                /** 实际发放的物品节点 */
                const item = layout.children[index];
                /** 奖励名称保留物品身份 */
                const info = rewardInfo(data.items[index].itemId);
                item.getChildByPath('bg/bg').active = false;
                /** 文字跟随各自图标居中 */
                const name = skin.text(item, 'rewardName', info.name, data.items.length === 1 ? 30 : 22);
                name.setPosition(0, -105);
                name.getComponent(Label).color = Color.WHITE;
            }
        }
        skin.text(panel, 'dismiss', '点击空白处关闭', 23).setPosition(0, -148);
        if (!data.shopSkin) {
            // 先同步显示真实奖励与文字。慢加载时不露出旧框，关闭后不再触碰节点。
            await skin.load(['panel', 'title', 'tag_bg']);
            if (!isValid(this.node, true) || this.isClosing) return false;
            for (const item of layout.children) {
                /** 原槽位保持不变 */
                const slot = item.getChildByPath('bg/bg');
                skin.image(slot, 'tag_bg', 100, 100);
                slot.active = true;
            }
        }
        skin.image(panel, 'panel', 586, 438);
        skin.image(title, 'title', 420, 100);
        return true;
    }

    /** 关闭动画结束并销毁后通知调用方，不在点击时提前展示反馈 */
    protected onDestroy() {
        super.onDestroy();
        if (this._onClosed !== undefined) this._onClosed();
    }
}

