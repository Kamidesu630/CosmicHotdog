import { _decorator, Animation, Color, instantiate, isValid, Label, Mask, Node, ScrollView, Sprite, Tween, UITransform, Widget } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardedVideoAdPlacement } from '../../framework/manager/sdkMgr';
import { ItemIcon } from '../common/itemIcon';
import { ItemPopWindowData } from './itemPopWindow';
import { LobbyEquipmentSkin, ShopEquipPopWindowData } from './equipPopWindow';
import { LobbyPage } from './lobbyPage';

/** 组件注册装饰器 */
const { ccclass } = _decorator;

/** 每个商品卡对应真实商品槽位 */
interface ProductCard {
    /** 卡片根节点 */
    node: Node;
    /** 配置槽位 */
    slotId: number;
    /** 标准物品图标 */
    item: ItemIcon;
    /** 商品名称和数量 */
    title: Label;
    /** 限购信息 */
    limit: Label;
    /** 价格或售罄状态 */
    price: Label;
    /** 货币图标 */
    goldIcon: Node;
    /** 上次是否展示广告恢复购买 */
    refreshIcon: Node;
    /** 真实售罄动画 */
    soldOut: Node;
}

/** 每日道具商城，复用商品节点并使用公共秒级调度 */
@ccclass('shopWindow')
export class ShopWindow extends BaseWindow {
    /** 美术交付图层 */
    private _page: LobbyPage;
    /** 仅商品确认和购买结果使用本页预载的图层。 */
    private readonly _shopSkin = new LobbyEquipmentSkin();
    /** 可复用商品卡 */
    private _products: ProductCard[] = [];
    /** 商品网格 */
    private _content: Node;
    /** 商品滚动视口 */
    private _scroll: ScrollView;
    /** 当前展示商品轮次 */
    private _revision = '';
    /** 广告正在播放，避免重复刷新与购买 */
    private _refreshing = false;
    /** 奖励弹窗关闭后再显示对应轮次的售罄反馈 */
    private _pendingSoldOut = new Map<number, string>();
    /** 可注册和注销的秒级回调 */
    private readonly _secondTick = () => this.refreshTime();

    constructor() {
        super();
        this.views['item'] = null;
        this.views['soldOut'] = null;
        this.views['shopRefreshIcon'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 首次进入时等待资源，禁止在未就绪时切页 */
    private addListener() {
        this.uiReady = this.setup();
    }

    /** 保留原透明度动画与销毁，在军需员区域提示，避开倒计时和商品。 */
    private async placeNotice(notice: Promise<unknown>) {
        /** 本次创建的独立提示节点 */
        const tip = await notice as { node: Node };
        Tween.stopAllByTarget(tip.node);
        /** 提示内容 */
        const root = tip.node.getChildByName('root');
        root.setPosition(0, 402);
        this._shopSkin.image(root.getChildByName('bg'), 'panel', 504, 96);
        root.getChildByName('txt').getComponent(Label).fontSize = 30;
    }

    private async setup() {
        /** 商店布局 */
        const [page] = await Promise.all([LobbyPage.mount(this, '05_Shop'), this._shopSkin.load()]);
        if (!isValid(this.node, true)) return false;
        this._page = page;
        // 昵称和余额由大厅共用顶栏展示，移除旧侧栏的重复入口。
        for (let i = 6; i <= 9; i++) page.layers[i].active = false;
        // 样例商品、折扣、付费礼包不直接展示，复用第一张商品卡的切图。
        for (let i = 46; i <= 98; i++) page.layers[i].active = false;
        for (const i of [28, 43, 44, 45, 103, 104, 108, 109, 110, 111, 112, 113, 114, 115, 116, 120, 121, 122]) {
            page.layers[i].active = false;
        }
        page.click(16, () => this._scroll.scrollToTop(0.2));
        for (const i of [20, 24, 29, 33]) {
            /** 复用分类原名和空白按钮文字，直接说明未开放状态。 */
            const name = page.layers[i + 3].getComponent(Label);
            const status = page.layers[i + 1].getComponent(Label);
            const center = page.layers[i].position.y;
            page.layers[i + 2].getComponent(Sprite).grayscale = true;
            name.node.setPosition(name.node.position.x, center + 10);
            status.node.setPosition(name.node.position.x, center - 11);
            status.fontSize = 17;
            status.lineHeight = 20;
            status.color = new Color(189, 204, 223);
            status.string = '未开放';
            page.click(i, () => this.placeNotice(app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, name.string + '暂未开放')));
        }
        page.layers[42].getComponent(Label).fontSize = 20;
        page.layers[42].getComponent(UITransform).width = 130;
        page.click(41, () => this.onClickRefresh());
        // 商品价格模板和补给使用同一金币图标，数量紧邻图标显示。
        page.sprite(52, 'coin');
        page.sprite(106, 'coin');
        page.text(102, '每日金币补给');
        /** 广告基础奖励数量沿用实际配置。 */
        const amount = page.layers[107].getComponent(Label);
        amount.node.setPosition(page.layers[106].position.x + 44, page.layers[106].position.y);
        amount.node.getComponent(UITransform).setAnchorPoint(0, 0.5);
        amount.node.getComponent(UITransform).setContentSize(180, 42);
        amount.horizontalAlign = Label.HorizontalAlign.LEFT;
        amount.fontSize = 26;
        amount.lineHeight = 32;
        page.text(107, '×' + app.gameRulesConfig.goldAdReward);
        page.text(118, '获取金币');
        page.text(119, '分享或观看广告');
        page.click(117, () => this.showGoldRewardWindow());
        this.createGrid();
        app.timeMgr.registerSecondTick(this._secondTick);
        app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.RESET);
        return true;
    }

    /** 固定两行视口，商品数量按真实配置扩展 */
    private createGrid() {
        /** 裁剪区 */
        const view = new Node('dailyShopView');
        view.layer = this._page.root.layer;
        view.addComponent(UITransform).setContentSize(496, 436);
        view.setPosition(84, 4);
        view.addComponent(Mask);
        this._content = new Node('dailyShopContent');
        this._content.layer = view.layer;
        /** 滚动内容尺寸 */
        const body = this._content.addComponent(UITransform);
        body.setAnchorPoint(0.5, 1);
        body.setContentSize(496, 436);
        view.addChild(this._content);
        this._content.setPosition(0, 218);
        this._scroll = view.addComponent(ScrollView);
        this._scroll.horizontal = false;
        this._scroll.content = this._content;
        this._page.root.addChild(view);
    }

    /** 未决期间不启动交易、获取奖励或广告。 */
    private showAccountBlocked() {
        /** 仅调整本次商店提示。 */
        const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号待核对，请重启后再试');
        if (this._shopSkin) this.placeNotice(notice);
    }

    private showGoldRewardWindow() {
        if (app.userModel.trainingWriteBlocked) return this.showAccountBlocked();
        this._page.hud.openReward(true);
    }

    /** 以交付卡片为模板，图标复用项目内含品质和真实物品图的组件 */
    private createProduct(index: number) {
        /** 卡片节点 */
        const node = instantiate(this._page.layers[46]);
        node.active = true;
        this._content.addChild(node);
        node.setPosition((index % 3 - 1) * 165, -109 - Math.floor(index / 3) * 218);
        /** 卡片子图层使用卡片局部坐标 */
        const part = (layer: number, x: number, y: number) => {
            /** 当前子图层 */
            const child = instantiate(this._page.layers[layer]);
            child.active = true;
            node.addChild(child);
            child.setPosition(x, y);
            return child;
        };
        /** 物品模板 */
        const icon = instantiate(this.views['item']);
        node.addChild(icon);
        icon.active = true;
        icon.setPosition(0, 15);
        /** 物品缩放比例 */
        const scale = 80 / icon.getComponent(UITransform).width;
        icon.setScale(scale, scale, 1);
        part(50, 0, -70);
        /** 商品卡片引用 */
        const product: ProductCard = {
            node, slotId: 0, item: icon.getComponent(ItemIcon),
            title: part(47, 0, 74).getComponent(Label),
            limit: part(49, 0, -36).getComponent(Label),
            price: part(53, 17, -70).getComponent(Label),
            goldIcon: part(52, -34, -70), refreshIcon: instantiate(this.views['shopRefreshIcon']),
            soldOut: instantiate(this.views['soldOut']),
        };
        node.addChild(product.refreshIcon);
        // 旧按钮的左对齐偏移会把视频标记拉到上一格，只解绑此副本的定位。
        product.refreshIcon.getComponent(Widget).enabled = false;
        product.refreshIcon.setPosition(-40, -70);
        product.refreshIcon.setScale(0.8, 0.8, 1);
        node.addChild(product.soldOut);
        product.soldOut.setScale(0.49, 0.49, 1);
        product.price.node.getComponent(UITransform).width = 91;
        product.item.initUI();
        this.bindClickEvent(node, () => this.onClickProduct(product));
        return product;
    }

    /** 商品变化时更新列表和高度，不在每秒重建列表 */
    private refreshProducts() {
        /** 当前商品槽位 */
        const shop = app.userModel.dailyShop;
        /** 真实商品 */
        const offers = shop.getOffers();
        this._content.getComponent(UITransform).height = Math.max(2, Math.ceil(offers.length / 3)) * 218;
        if (this._revision !== shop.revision) {
            this._scroll.stopAutoScroll();
            this._content.setPosition(0, 218);
        }
        while (this._products.length < offers.length) this._products.push(this.createProduct(this._products.length));
        this._products.forEach((product, index) => {
            product.node.active = index < offers.length;
            if (index >= offers.length) return;
            /** 商品真实限购状态 */
            const offer = offers[index];
            if (offer.canRefreshPurchase && (this._revision !== shop.revision
                || product.slotId !== offer.slotId || !product.refreshIcon.active)) {
                app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.DAILY_LIMIT);
            }
            product.slotId = offer.slotId;
            product.refreshIcon.active = offer.canRefreshPurchase;
            product.soldOut.active = offer.isEquipment && offer.remainingCount === 0
                && this._pendingSoldOut.get(offer.slotId) !== shop.revision;
            product.item.setData({ itemId: offer.itemId, descriptionEnabled: false, shop: true });
            product.title.string = offer.name + ' ×' + offer.quantity;
            product.limit.string = '限购 ' + offer.remainingCount + '/' + offer.buyLimit;
            product.goldIcon.active = offer.remainingCount > 0;
            product.price.node.setPosition(product.goldIcon.active || product.refreshIcon.active ? 17 : 0, -70);
            product.price.fontSize = product.goldIcon.active ? 19 : 16;
            product.price.string = product.goldIcon.active ? String(offer.price)
                : product.refreshIcon.active ? '刷新购买' : '今日已售罄';
        });
        this._revision = shop.revision;
        this._page.text(42, '广告刷新 ' + shop.remainingRefreshCount + '/' + shop.refreshLimit);
    }

    /** 秒级倒计时，跨日自动更新商品和刷新次数 */
    private refreshTime() {
        if (app.userModel.trainingWriteBlocked) return;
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
        this._page.text(40, [hours, minutes, remainder].join(':'));
    }

    /** 未售罄商品先确认购买，非装备商品售罄后可通过广告恢复一次购买 */
    private onClickProduct(product: ProductCard) {
        if (this._refreshing) return;
        if (app.userModel.trainingWriteBlocked) return this.showAccountBlocked();
        app.userModel.dailyShop.ensureToday();
        if (this._revision !== app.userModel.dailyShop.revision) {
            this.refreshProducts();
            /** 仅调整本次商店提示。 */
            const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '商品已刷新，请重新选择');
            if (this._shopSkin) this.placeNotice(notice);
            return;
        }
        /** 当前槽位商品，点击时读取真实限购状态 */
        const offer = app.userModel.dailyShop.getOffers().find(value => value.slotId === product.slotId);
        if (offer.remainingCount === 0) {
            if (offer.canRefreshPurchase) {
                this.onClickRefreshPurchase(offer.slotId, this._revision);
                return;
            }
            /** 仅调整本次商店提示。 */
            const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '今日已售罄');
            if (this._shopSkin) this.placeNotice(notice);
            return;
        }
        /** 弹窗打开时的商品轮次，确认时不得替换为刷新后的轮次 */
        const revision = this._revision;
        /** 锁定本轮展示总价，确认仍由原槽位和轮次进行结算。 */
        const shop = { skin: this._shopSkin, price: offer.price, quantity: offer.quantity };
        /** 购买确认数据，不持有会被刷新复用的商品视图 */
        const data: ItemPopWindowData | ShopEquipPopWindowData = offer.isEquipment ? {
            shop,
            item: offer.weapon === undefined ? {
                itemId: offer.itemId,
                enhanceLevel: app.userModel.equipment.getRow(offer.itemId).initEnhanceLevel,
            } : offer.weapon,
            onConfirm: () => {
                if (isValid(this.node, true)) this.purchaseProduct(offer.slotId, revision);
            },
        } : {
            shop,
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
        if (app.userModel.trainingWriteBlocked) return this.showAccountBlocked();
        /** 本次购买结果 */
        const result = app.userModel.dailyShop.buy(slotId, revision);
        if (result === 'success') {
            /** 奖励遮盖期间暂缓售罄动画 */
            const offer = app.userModel.dailyShop.getOffers().find(value => value.slotId === slotId);
            if (offer.isEquipment && offer.remainingCount === 0) this._pendingSoldOut.set(slotId, revision);
        }
        this.refreshProducts();
        if (result === 'soldOut') {
            /** 仅调整本次商店提示。 */
            const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '今日已售罄');
            if (this._shopSkin) this.placeNotice(notice);
        } else if (result === 'insufficientGold') {
            /** 仅调整本次商店提示。 */
            const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '金币不足');
            if (this._shopSkin) this.placeNotice(notice);
        } else if (result === 'refreshed') {
            /** 仅调整本次商店提示。 */
            const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '商品已刷新，请重新选择');
            if (this._shopSkin) this.placeNotice(notice);
        } else {
            /** 成功购买的槽位物品及数量，沿用本轮商品配置 */
            const offer = app.userModel.dailyShop.getOffers().find(value => value.slotId === slotId);
            app.uiMgr.showWindow(AppEventType.GAME_GET_ITEM_WINDOW, {
                items: [{ itemId: offer.itemId, count: offer.quantity }],
                shopSkin: this._shopSkin,
                shopName: offer.name,
                onClosed: () => this.revealSoldOut(slotId, revision),
            }).catch(error => {
                this.revealSoldOut(slotId, revision);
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
                    /** 仅调整本次商店提示。 */
                    const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '商品已刷新，请重新选择');
                    if (this._shopSkin) this.placeNotice(notice);
                }
            }
        } catch (error) {
            console.error('[ShopWindow] 广告恢复商品购买次数失败', error);
        } finally {
            this._refreshing = false;
        }
    }

    /** 关闭奖励后只对原槽位播放一次，旧轮次反馈直接丢弃 */
    private revealSoldOut(slotId: number, revision: string) {
        if (!isValid(this.node, true) || this._pendingSoldOut.get(slotId) !== revision) return;
        this._pendingSoldOut.delete(slotId);
        this.refreshTime();
        if (app.userModel.dailyShop.revision !== revision) return;
        this.refreshProducts();
        this._products.find(product => product.slotId === slotId).soldOut.getComponent(Animation).play();
        app.audioMgr.playSoldOutClip();
    }

    /** 完整观看广告才刷新，关闭窗口后仍兑现已获得的刷新 */
    private async onClickRefresh() {
        if (this._refreshing) return;
        if (app.userModel.trainingWriteBlocked) return this.showAccountBlocked();
        this.refreshTime();
        if (app.userModel.dailyShop.remainingRefreshCount === 0) {
            /** 仅调整本次商店提示。 */
            const notice = app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '今日刷新次数已用完');
            if (this._shopSkin) this.placeNotice(notice);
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



