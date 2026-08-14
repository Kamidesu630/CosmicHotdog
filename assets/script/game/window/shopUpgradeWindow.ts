import { _decorator, Button, isValid, Label, Layout, Node, RichText, ScrollView, Sprite, SpriteFrame, UITransform } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { buildShopUpgradeConfigList, getShopUpgradeDisplayLevelConfig, getShopUpgradeLevelConfigByLevel, ShopUpgradeConfig } from '../../cfg/shopUpgradeConfig';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';

const { ccclass } = _decorator;

/** 属性商店项复用节点运行时数据 */
interface ShopUpgradeItemRuntime {
    /** 图标精灵 */
    iconSprite: Sprite;
    /** 属性说明文本 */
    descText: RichText;
    /** 等级文本 */
    levelText: Label;
    /** 购买按钮节点 */
    purchaseButtonNode: Node;
    /** 购买按钮组件 */
    purchaseButton: Button;
    /** 金币文本 */
    goldText: Label;
    /** 广告升级节点 */
    playAdNode: Node;
    /** 当前绑定的商品配置 */
    config: ShopUpgradeConfig;
    /** 图标资源唯一键 */
    iconKey: string;
    /** 图标异步加载序号 */
    iconLoadVersion: number;
}

@ccclass('shopUpgradeWindow')
export class ShopUpgradeWindow extends CommonPopupWindow {
    /** 缓存金币文本组件 */
    private _goldText: Label = null;

    /** 属性商店配置列表 */
    private _shopUpgradeConfigList: ShopUpgradeConfig[] = [];

    /** 属性商店项节点运行时数据映射 */
    private _shopUpgradeItemRuntimeMap: Map<Node, ShopUpgradeItemRuntime> = new Map();

    /** 属性商店虚拟列表控制器 */
    private _shopUpgradeVirtualList: VerticalVirtualList<ShopUpgradeConfig> = null;

    /** 可视区域外预加载商品数量 */
    private _shopUpgradeItemBufferCount: number = 2;

    public constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['gold'] = null;
        this.views['content'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.initializeShopUpgradeVirtualList();
        this.addListener();
        this.refreshPurchaseList();
    }

    public addListener() {
        this.addSpawnWindowBg('属性');
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshPurchaseList, this);
        this.updateGold();
    }

    /** 并行加载属性商店弹窗背景 */
    private async addSpawnWindowBg(title: string) {
        await this.spawnWindowBg(title, 'prefab/windowBg');
    }

    /** 初始化属性商店虚拟列表 */
    private initializeShopUpgradeVirtualList() {
        const contentNode = this.views['content'];
        const templateNode = contentNode.getChildByName('stats');
        const scrollView = contentNode.parent.parent.getComponent(ScrollView);
        const shopLayout = contentNode.getComponent(Layout);
        const templateTransform = templateNode.getComponent(UITransform);
        const itemStepHeight = templateTransform.height + shopLayout.spacingY;
        shopLayout.enabled = false;
        this._shopUpgradeVirtualList = this.createVerticalVirtualList<ShopUpgradeConfig>({
            scrollView: scrollView,
            contentNode: contentNode,
            templateNode: templateNode,
            itemStepHeight: itemStepHeight,
            paddingTop: shopLayout.paddingTop,
            itemLocalX: templateNode.position.x,
            bufferCount: this._shopUpgradeItemBufferCount,
            initItemNode: this.initializeShopUpgradeItemNode.bind(this),
            renderItem: this.renderShopUpgradeItem.bind(this),
        });
    }

    /** 更新持有金币 */
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /** 刷新属性商店数据 */
    private refreshPurchaseList() {
        this._shopUpgradeConfigList = this.buildShopUpgradeConfigList();
        if (this._shopUpgradeConfigList.length <= 0) {
            throw new Error('[ShopUpgradeWindow] 当前没有可用的局外属性商店配置');
        }
        this._shopUpgradeVirtualList.setDataList(this._shopUpgradeConfigList);
    }

    /** 缓存商品项节点与组件，并绑定一次购买事件 */
    private initializeShopUpgradeItemNode(itemNode: Node) {
        const purchaseButtonNode = itemNode.getChildByName('btn');
        const shopUpgradeItemRuntime: ShopUpgradeItemRuntime = {
            iconSprite: itemNode.getChildByName('icon').getComponent(Sprite),
            descText: itemNode.getChildByName('txt_1').getComponent(RichText),
            levelText: itemNode.getChildByName('level').getComponent(Label),
            purchaseButtonNode: purchaseButtonNode,
            purchaseButton: purchaseButtonNode.getComponent(Button),
            goldText: purchaseButtonNode.getChildByName('img').getChildByName('txt_1').getComponent(Label),
            playAdNode: itemNode.getChildByName('playAd'),
            config: null,
            iconKey: '',
            iconLoadVersion: 0,
        };
        this._shopUpgradeItemRuntimeMap.set(itemNode, shopUpgradeItemRuntime);
        purchaseButtonNode.on(Node.EventType.TOUCH_END, () => {
            this.onClickPurchase(shopUpgradeItemRuntime.config);
            app.audioMgr.playClickClip();
        }, this);
    }

    /** 将商品配置渲染到复用节点 */
    private renderShopUpgradeItem(itemNode: Node, config: ShopUpgradeConfig, dataIndex: number) {
        const shopUpgradeItemRuntime = this._shopUpgradeItemRuntimeMap.get(itemNode);
        if (shopUpgradeItemRuntime === undefined) {
            throw new Error(`[ShopUpgradeWindow] 未找到属性商店项运行时数据: index=${dataIndex}`);
        }
        shopUpgradeItemRuntime.config = config;
        const currentLevel = app.heroDataSystem.getCurrentHeroAttributeUpgradeLevel(config.entryKey);
        const isMaxLevel = currentLevel >= config.levelConfigList.length;
        const displayLevelConfig = getShopUpgradeDisplayLevelConfig(config, currentLevel);

        shopUpgradeItemRuntime.descText.string = this.buildAttributeDescText(
            config,
            currentLevel,
            isMaxLevel,
            displayLevelConfig.value,
        );
        shopUpgradeItemRuntime.levelText.string = this.buildLevelText(currentLevel);
        shopUpgradeItemRuntime.playAdNode.active = false;
        shopUpgradeItemRuntime.purchaseButtonNode.active = !isMaxLevel;
        if (!isMaxLevel) {
            shopUpgradeItemRuntime.goldText.string = `${displayLevelConfig.cost}`;
            shopUpgradeItemRuntime.purchaseButton.interactable = true;
        }
        this.refreshShopUpgradeItemIcon(itemNode, shopUpgradeItemRuntime, config);
    }

    /** 异步刷新商品图标，仅在图标发生变化时加载 */
    private async refreshShopUpgradeItemIcon(
        itemNode: Node,
        shopUpgradeItemRuntime: ShopUpgradeItemRuntime,
        config: ShopUpgradeConfig,
    ) {
        const iconKey = `${config.bundle}:${config.icon}`;
        if (shopUpgradeItemRuntime.iconKey === iconKey) {
            return;
        }
        shopUpgradeItemRuntime.iconKey = iconKey;
        const iconLoadVersion = ++shopUpgradeItemRuntime.iconLoadVersion;
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${config.icon}/spriteFrame`,
            SpriteFrame,
            config.bundle,
        );
        if (!isValid(itemNode, true)) {
            return;
        }
        if (iconLoadVersion !== shopUpgradeItemRuntime.iconLoadVersion) {
            return;
        }
        shopUpgradeItemRuntime.iconSprite.spriteFrame = iconSpriteFrame;
    }

    /** 构建属性商店配置列表 */
    private buildShopUpgradeConfigList() {
        const allShopUpgradeConfigList = buildShopUpgradeConfigList(app.dataConfig);
        const availableShopUpgradeConfigList: ShopUpgradeConfig[] = [];
        for (let i = 0; i < allShopUpgradeConfigList.length; i++) {
            const shopUpgradeConfig = allShopUpgradeConfigList[i];
            if (!app.heroDataSystem.hasAvailableShopUpgradeEntryKey(shopUpgradeConfig.entryKey)) {
                continue;
            }
            availableShopUpgradeConfigList.push(shopUpgradeConfig);
        }
        return availableShopUpgradeConfigList;
    }

    /** 构建属性说明富文本 */
    private buildAttributeDescText(config: ShopUpgradeConfig, currentLevel: number, isMaxLevel: boolean, nextValue: number) {
        const oldValue = this.getCurrentLevelValue(config, currentLevel);
        let valueText = `<color=#F35E18>${oldValue}</color>→<color=#F35E18>${nextValue}</color>`;
        if (isMaxLevel) {
            valueText = `<color=#F35E18>${oldValue}</color>`;
        }
        const descText = config.desc.replace('{value}', valueText);
        return `<b>${descText}</b>`;
    }

    /** 读取当前等级已生效数值 */
    private getCurrentLevelValue(config: ShopUpgradeConfig, currentLevel: number) {
        const safeCurrentLevel = Math.max(0, currentLevel | 0);
        if (safeCurrentLevel <= 0) {
            return 0;
        }
        return getShopUpgradeLevelConfigByLevel(config, safeCurrentLevel).value;
    }

    /** 构建等级文本 */
    private buildLevelText(currentLevel: number) {
        const displayLevel = Math.max(0, currentLevel | 0);
        return `Lv.${displayLevel}`;
    }

    /** 点击购买属性升级 */
    private async onClickPurchase(config: ShopUpgradeConfig) {
        const currentHeroId = app.userModel.useHeroId;
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        if (currentLevel >= config.levelConfigList.length) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '当前商品已满级');
            return;
        }

        const currentCost = getShopUpgradeDisplayLevelConfig(config, currentLevel).cost;
        if (app.userModel.gold < currentCost) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '金币不足');
            return;
        }

        app.userModel.gold = app.userModel.gold - currentCost;
        this.applyAttributeUpgradeLevel(config, 1);
    }

    /** 点击广告按钮直接升级两级 */
    private onClickPlayAdUpgrade(config: ShopUpgradeConfig) {
        const currentHeroId = app.userModel.useHeroId;
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        if (currentLevel >= config.levelConfigList.length) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '当前商品已满级');
            return;
        }

        this.applyAttributeUpgradeLevel(config, 2);
    }

    /** 应用属性升级等级 */
    private applyAttributeUpgradeLevel(config: ShopUpgradeConfig, upgradeLevel: number) {
        const currentHeroId = app.userModel.useHeroId;
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        const targetLevel = Math.min(config.levelConfigList.length, currentLevel + upgradeLevel);
        app.heroDataSystem.setHeroAttributeUpgradeLevel(currentHeroId, config.entryKey, targetLevel);
    }
}
