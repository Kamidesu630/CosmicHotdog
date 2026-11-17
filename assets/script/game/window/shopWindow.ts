import { _decorator, Animation, instantiate, isValid, Label, Layout, Node, RichText, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { ShopProductView } from '../common/shopProductView';
import { RewardAdType } from './rewardAdPopUpWindow';
import { ItemPopWindowData } from './itemPopWindow';
import type { ShopEquipPopWindowData } from './equipPopWindow';
/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 每日道具商城，复用商品节点并使用公共秒级调度 */
@ccclass('shopWindow')
export class ShopWindow extends BaseWindow {
    /** 可复用的商品视图 */
    private _products: ShopProductView[] = [];
    /** 预制体商品模板 */
    private _template: Node;
    /** 商品排列组件 */
    private _layout: Layout;
    /** 滚动内容排列组件 */
    private _contentLayout: Layout;
    /** 每日商城容器尺寸 */
    private _dailyTransform: UITransform;
    /** 单行商品时的默认高度 */
    private _baseHeight = 0;
    /** 倒计时富文本 */
    private _timeText: RichText;
    /** 刷新次数富文本 */
    private _refreshTips: RichText;
    /** 玩家持有金币文本 */
    private _goldText: Label;
    /** 当前展示商品轮次 */
    private _revision = '';
    /** 广告正在播放，避免重复刷新与购买 */
    private _refreshing = false;
    /** 等待获得物品弹窗关闭的售罄槽位及对应商品轮次 */
    private _pendingSoldOut = new Map<number, string>();
    /** 可注册和注销的秒级回调 */
    private readonly _secondTick = () => this.refreshTime();

    constructor() {
        super();
        this.views['dailyShop_1'] = null;
        this.views['content'] = null;
        this.views['close'] = null;
        this.views['userGold'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 保留预制体节点名称，缓存固定组件并绑定交互 */
    private addListener() {
        /** 每日商城容器 */
        const dailyShop = this.views['dailyShop_1'];
        this._layout = dailyShop.getChildByName('layout').getComponent(Layout);
        this._contentLayout = this.views['content'].getComponent(Layout);
        this._template = this._layout.node.getChildByName('product_1');
        this._template.active = false;
        this._dailyTransform = dailyShop.getComponent(UITransform);
        this._baseHeight = this._dailyTransform.height;
        this._timeText = dailyShop.getChildByName('time').getChildByName('text').getComponent(RichText);
        this._refreshTips = dailyShop.getChildByName('refresh').getChildByName('tips').getComponent(RichText);
        this._goldText = this.views['userGold'].getChildByName('txt').getComponent(Label);
        this.bindClickEvent(this.views['close'], this.closeSelf, true, 'close');
        this.bindClickEvent(this.views['userGold'].getChildByName('btn'), this.showGoldRewardWindow, true);
        this.bindClickEvent(dailyShop.getChildByName('refresh').getChildByName('btn_1'), this.onClickRefresh, true);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        this.updateGold();
        app.timeMgr.registerSecondTick(this._secondTick);
        app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.RESET);
    }

    /** 金币变化时更新缓存文本，购买与奖励共用现有通知 */
    private updateGold() {
        this._goldText.string = app.userModel.gold.toString();
    }

    /** 与启动页一致，点击金币加号打开金币奖励弹窗 */
    private showGoldRewardWindow() {
        app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_GOLD_WINDOW, {
            rewardType: RewardAdType.GOLD,
        });
    }

    /** 克隆商品模板并缓存组件，后续刷新复用节点 */
    private createProduct() {
        /** 新商品节点 */
        const node = instantiate(this._template);
        this._layout.node.addChild(node);
        /** 新商品视图及固定组件 */
        const product = node.addComponent(ShopProductView);
        product.initUI();
        this.bindClickEvent(node, () => this.onClickProduct(product), true);
        return product;
    }

    /** 商品变化时更新列表和高度，不在每秒重建列表 */
    private refreshProducts() {
        /** 当前商品数据 */
        const offers = app.userModel.dailyShop.getOffers();
        while (this._products.length < offers.length) this._products.push(this.createProduct());
        for (let i = 0; i < this._products.length; i++) {
            /** 当前复用视图 */
            const product = this._products[i];
            product.node.active = i < offers.length;
            if (i >= offers.length) continue;
            /** 对应槽位商品 */
            const offer = offers[i];
            // 商品首次展示或恢复购买入口重新出现时，上报每日限购广告曝光。
            if (offer.canRefreshPurchase && (this._revision !== app.userModel.dailyShop.revision
                || product.slotId !== offer.slotId || !product.refreshIcon.active)) {
                app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.DAILY_LIMIT);
            }
            product.slotId = offer.slotId;
            product.item.setData({ itemId: offer.itemId, descriptionEnabled: false });
            product.nameText.string = offer.name;
            product.quantity.string = `x${offer.quantity}`;
            product.price.string = offer.remainingCount > 0 || offer.isEquipment ? `${offer.price}`
                : offer.canRefreshPurchase ? '刷新购买' : '今日已售罄';
            product.price.fontSize = offer.remainingCount === 0 && !offer.isEquipment ? 18 : 20;
            product.goldIcon.active = offer.remainingCount > 0 || offer.isEquipment;
            product.refreshIcon.active = offer.canRefreshPurchase;
            product.restriction.string = `限购 ${offer.remainingCount}/${offer.buyLimit}`;
            product.soldOut.active = offer.isEquipment && offer.remainingCount === 0 &&
                this._pendingSoldOut.get(offer.slotId) !== app.userModel.dailyShop.revision;
        }
        this._layout.updateLayout();
        /** 两个商品一行，按文档每新增一行扩展一个商品高度 */
        const extraRows = Math.max(0, Math.ceil(offers.length / 2) - 1);
        this._dailyTransform.height = this._baseHeight + extraRows *
            this._template.getComponent(UITransform).height;
        this._contentLayout.updateLayout();
        this._revision = app.userModel.dailyShop.revision;
        this._refreshTips.string = `<b><color=#FFFFFF>今日剩余：</color><color=#FFC200>${app.userModel.dailyShop.remainingRefreshCount}/${app.userModel.dailyShop.refreshLimit}</color></b>`;
    }

    /** 秒级倒计时，跨日自动更新商品和刷新次数 */
    private refreshTime() {
        app.userModel.dailyShop.ensureToday();
        if (this._revision !== app.userModel.dailyShop.revision) this.refreshProducts();
        /** 距离下次零点的剩余秒数 */
        const seconds = Math.max(0, Math.ceil((app.userModel.dailyShop.nextRefreshTime - Date.now()) / 1000));
        /** 倒计时小时部分 */
        const hours = `${Math.floor(seconds / 3600)}`.padStart(2, '0');
        /** 倒计时分钟部分 */
        const minutes = `${Math.floor(seconds / 60) % 60}`.padStart(2, '0');
        /** 倒计时秒数部分 */
        const remainder = `${seconds % 60}`.padStart(2, '0');
        this._timeText.string = `<b><color=#FFFFFF>刷新时间：</color><color=#FFC200>${hours}:${minutes}:${remainder}</color></b>`;
    }

    /** 未售罄商品先确认购买，非装备商品售罄后可通过广告恢复一次购买 */
    private onClickProduct(product: ShopProductView) {
        if (this._refreshing) return;
        app.userModel.dailyShop.ensureToday();
        if (this._revision !== app.userModel.dailyShop.revision) {
            this.refreshProducts();
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '商品已刷新，请重新选择');
            return;
        }
        /** 当前槽位商品，点击时读取真实限购状态 */
        const offer = app.userModel.dailyShop.getOffers().find(value => value.slotId === product.slotId);
        if (offer.remainingCount === 0) {
            if (offer.canRefreshPurchase) {
                this.onClickRefreshPurchase(offer.slotId, this._revision);
                return;
            }
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '今日已售罄');
            return;
        }
        /** 弹窗打开时的商品轮次，确认时不得替换为刷新后的轮次 */
        const revision = this._revision;
        /** 购买确认数据，不持有会被刷新复用的商品视图 */
        const data: ItemPopWindowData | ShopEquipPopWindowData = offer.isEquipment ? {
            item: offer.weapon === undefined ? {
                itemId: offer.itemId,
                enhanceLevel: app.userModel.equipment.getRow(offer.itemId).initEnhanceLevel,
            } : offer.weapon,
            onConfirm: () => {
                if (isValid(this.node, true)) this.purchaseProduct(offer.slotId, revision);
            },
        } : {
            itemId: offer.itemId,
            name: offer.name,
            quantity: offer.quantity,
            onConfirm: () => {
                if (isValid(this.node, true)) this.purchaseProduct(offer.slotId, revision);
            },
        };
        app.uiMgr.showUniqueWindow(offer.isEquipment ? AppEventType.GAME_EQUIP_POP_WINDOW : AppEventType.GAME_ITEM_POP_WINDOW, data).catch(error => {
            console.error('[ShopWindow] 购买确认弹窗打开失败', error);
        });
    }

    /** 确认后同步购买，重新检查金币、限购及商品轮次 */
    private purchaseProduct(slotId: number, revision: string) {
        if (this._refreshing) return;
        /** 本次购买结果 */
        const result = app.userModel.dailyShop.buy(slotId, revision);
        if (result === 'success') {
            /** 达到限购上限的槽位暂缓显示售罄，购买数据仍立即保存 */
            const offer = app.userModel.dailyShop.getOffers().find(value => value.slotId === slotId);
            if (offer.isEquipment && offer.remainingCount === 0) this._pendingSoldOut.set(slotId, revision);
        }
        this.refreshProducts();
        if (result === 'soldOut') {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '今日已售罄');
        } else if (result === 'insufficientGold') {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '勾玉不足');
        } else if (result === 'refreshed') {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '商品已刷新，请重新选择');
        } else {
            /** 成功购买的槽位物品及数量，沿用本轮商品配置 */
            const offer = app.userModel.dailyShop.getOffers().find(value => value.slotId === slotId);
            app.uiMgr.showWindow(AppEventType.GAME_GET_ITEM_WINDOW, {
                items: [{ itemId: offer.itemId, count: offer.quantity }],
                onClosed: () => this.revealSoldOut(slotId, revision),
            }).catch(error => {
                if (isValid(this.node, true) && this._pendingSoldOut.get(slotId) === revision) {
                    this._pendingSoldOut.delete(slotId);
                    this.refreshProducts();
                }
                console.error('[ShopWindow] 获得物品弹窗打开失败', error);
            });
        }
    }

    /** 广告完成只恢复购买资格，金币扣费与发奖仍走原购买流程 */
    private async onClickRefreshPurchase(slotId: number, revision: string) {
        if (this._refreshing) return;
        this._refreshing = true;
        try {
            /** 是否完整观看广告，取消时不消耗今日额度 */
            const rewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.DAILY_LIMIT);
            if (!rewarded) return;
            /** 数据层校验轮次与今日额度，窗口销毁后仍兑现有效奖励 */
            const result = app.userModel.dailyShop.refreshPurchase(slotId, revision);
            if (isValid(this.node, true)) {
                this.refreshTime();
                this.refreshProducts();
                if (result === 'refreshed') {
                    app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '商品已刷新，请重新选择');
                }
            }
        } catch (error) {
            console.error('[ShopWindow] 广告恢复商品购买次数失败', error);
        } finally {
            this._refreshing = false;
        }
    }

    /** 奖励窗口完全关闭后，仅对仍属于原轮次的商品播放售罄反馈 */
    private revealSoldOut(slotId: number, revision: string) {
        if (!isValid(this.node, true) || this._pendingSoldOut.get(slotId) !== revision) return;
        this._pendingSoldOut.delete(slotId);
        app.userModel.dailyShop.ensureToday();
        if (app.userModel.dailyShop.revision !== revision) {
            this.refreshTime();
            return;
        }
        this.refreshProducts();
        /** 原购买槽位对应的复用视图 */
        const product = this._products.find(value => value.slotId === slotId);
        product.soldOut.getComponent(Animation).play();
        // app.audioMgr.playSoldOutClip();
    }

    /** 完整观看广告才刷新，关闭窗口后仍兑现已获得的刷新 */
    private async onClickRefresh() {
        if (this._refreshing) return;
        this.refreshTime();
        if (app.userModel.dailyShop.remainingRefreshCount === 0) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '今日刷新次数已用完');
            return;
        }
        this._refreshing = true;
        try {
            /** 是否完整观看广告 */
            const rewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.RESET);
            if (!rewarded) return;
            app.userModel.dailyShop.refreshGoods();
            if (isValid(this.node, true)) {
                this.refreshTime();
                if (app.userModel.dailyShop.remainingRefreshCount > 0) {
                    app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.RESET);
                }
            }
        } catch (error) {
            console.error('[ShopWindow] 广告刷新商城失败', error);
        } finally {
            this._refreshing = false;
        }
    }

    /** 销毁时注销秒级回调 */
    protected onDestroy() {
        app.timeMgr.unregisterSecondTick(this._secondTick);
        super.onDestroy();
    }
}

