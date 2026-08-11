import { _decorator, Button, instantiate, isValid, Label, Node, RichText, Sprite, SpriteFrame, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { buildShopUpgradeConfigList, getShopUpgradeDisplayLevelConfig, getShopUpgradeLevelConfigByLevel, ShopUpgradeConfig } from '../../cfg/shopUpgradeConfig';

const { ccclass } = _decorator;

@ccclass('shopUpgradeWindow')
export class ShopUpgradeWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;

    /**属性商店配置列表*/
    private _shopUpgradeConfigList: ShopUpgradeConfig[] = [];

    /**属性商店节点列表*/
    private _attributeBarNodeList: Node[] = [];

    /**属性商店列表刷新序号*/
    private _purchaseListRefreshVersion: number = 0;

    constructor() {
        super();
        this.views['close'] = null;
        this.views['gold'] = null;
        this.views['content'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
        this.initializePurchaseList();
    }

    public addListener() {
        this.bindClickEvent(this.views["close"].getChildByName('btn'),this.onClickHome,true);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshPurchaseList, this);
        this.updateGold();
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /**返回界面*/
    public onClickHome() {
        this.closeSelf();
    }

    /**初始化购买列表*/
    private async initializePurchaseList() {
        /**本次属性商店列表刷新序号*/
        const refreshVersion = ++this._purchaseListRefreshVersion;
        this._shopUpgradeConfigList = this.buildShopUpgradeConfigList();
        if (this._shopUpgradeConfigList.length <= 0) {
            throw new Error('[ShopUpgradeWindow] 当前没有可用的局外属性商店配置');
        }
        this.clearPurchaseListNode();
        const templateNode = this.views['content'].getChildByName('stats');
        this._attributeBarNodeList.push(templateNode);
        await this.initAttributeBar(templateNode, this._shopUpgradeConfigList[0], refreshVersion);
        if (!this.isPurchaseListRefreshValid(refreshVersion)) {
            return;
        }
        for (let i = 1; i < this._shopUpgradeConfigList.length; i++) {
            const newNode = this.clonePurchaseListNode();
            this._attributeBarNodeList.push(newNode);
            await this.initAttributeBar(newNode, this._shopUpgradeConfigList[i], refreshVersion);
            if (!this.isPurchaseListRefreshValid(refreshVersion)) {
                return;
            }
        }
        this.updateContentHeight(templateNode);
    }

    /** 清理旧的属性商店克隆节点 */
    private clearPurchaseListNode() {
        for (let i = 1; i < this._attributeBarNodeList.length; i++) {
            /** 当前属性商店克隆节点 */
            const attributeBarNode = this._attributeBarNodeList[i];
            attributeBarNode.destroy();
        }
        this._attributeBarNodeList.length = 0;
    }

    /**克隆购买列表节点*/
    public clonePurchaseListNode() {
        const node = this.views['content'].getChildByName('stats');
        const newNode = instantiate(node);
        this.views['content'].addChild(newNode);
        return newNode;
    }

    /**初始化属性栏*/
    public async initAttributeBar(node:Node, config: ShopUpgradeConfig, refreshVersion: number) {
        /**当前英雄该商品已购买等级*/
        const currentLevel = app.heroDataSystem.getCurrentHeroAttributeUpgradeLevel(config.entryKey);
        /**是否已经满级*/
        const isMaxLevel = currentLevel >= config.levelConfigList.length;
        /**当前展示升级配置*/
        const displayLevelConfig = getShopUpgradeDisplayLevelConfig(config, currentLevel);
        const icon = node.getChildByName('icon').getComponent(Sprite);
        const txt = node.getChildByName('txt_1').getComponent(RichText);
        const levelText = node.getChildByName('level').getComponent(Label);
        const btnNode = node.getChildByName('btn');
        const gold = btnNode.getChildByName('img').getChildByName('txt_1').getComponent(Label);
        const playAd = node.getChildByName('playAd');
        /**广告升级按钮*/
        // const playAdButton = playAd.getComponent(Button);
        const button = btnNode.getComponent(Button);
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${config.icon}/spriteFrame`,
            SpriteFrame,
            config.bundle,
        );
        if (!this.isPurchaseListRefreshValid(refreshVersion) || !isValid(node, true)) {
            return;
        }
        icon.spriteFrame = iconSpriteFrame;
        txt.string = this.buildAttributeDescText(config, currentLevel, isMaxLevel, displayLevelConfig.value);
        levelText.string = this.buildLevelText(currentLevel);
        btnNode.targetOff(this);
        playAd.targetOff(this);
        /**暂时隐藏广告升级入口，后续启用时删除本行并取消下方广告代码注释*/
        playAd.active = false;
        if (isMaxLevel) {
            btnNode.active = false;
            return;
        }

        btnNode.active = true;
        // playAd.active = true;
        gold.string = `${displayLevelConfig.cost}`;
        button.interactable = true;
        // playAdButton.interactable = true;
        btnNode.on(Node.EventType.TOUCH_END, () => {
            this.onClickPurchase(node, config);
            app.audioMgr.playClickClip();
        }, this);
        // playAd.on(Node.EventType.TOUCH_END, () => {
        //     this.onClickPlayAdUpgrade(config);
        //     app.audioMgr.playClickClip();
        // }, this);
    }

    /**检查异步属性商店刷新是否仍可写入界面*/
    private isPurchaseListRefreshValid(refreshVersion: number) {
        return this._purchaseListRefreshVersion === refreshVersion && isValid(this.node, true);
    }

    /**构建属性商店配置列表*/
    private buildShopUpgradeConfigList() {
        /** 全部属性商店配置列表 */
        const allShopUpgradeConfigList = buildShopUpgradeConfigList(app.dataConfig);
        /** 当前可用属性商店配置列表 */
        const availableShopUpgradeConfigList: ShopUpgradeConfig[] = [];
        for (let i = 0; i < allShopUpgradeConfigList.length; i++) {
            /** 当前属性商店配置 */
            const shopUpgradeConfig = allShopUpgradeConfigList[i];
            if (!app.heroDataSystem.hasAvailableShopUpgradeEntryKey(shopUpgradeConfig.entryKey)) {
                continue;
            }
            availableShopUpgradeConfigList.push(shopUpgradeConfig);
        }
        return availableShopUpgradeConfigList;
    }

    /**按列表数量刷新内容容器高度*/
    private updateContentHeight(templateNode: Node) {
        /**内容容器变换组件*/
        const contentTransform = this.views['content'].getComponent(UITransform);
        /**模板项变换组件*/
        const templateTransform = templateNode.getComponent(UITransform);
        /**单条购买栏高度*/
        const itemHeight = templateTransform.contentSize.height;
        /**购买栏总高度*/
        const totalHeight = itemHeight * this._shopUpgradeConfigList.length;
        contentTransform.setContentSize(contentTransform.contentSize.width, totalHeight);
    }

    /**构建属性说明富文本*/
    private buildAttributeDescText(config: ShopUpgradeConfig, currentLevel: number, isMaxLevel: boolean, nextValue: number) {
        /**旧等级数值*/
        const oldValue = this.getCurrentLevelValue(config, currentLevel);
        /**描述值文本*/
        let valueText = `<color=#F35E18>${oldValue}</color>→<color=#F35E18>${nextValue}</color>`;
        if (isMaxLevel) {
            valueText = `<color=#F35E18>${oldValue}</color>`;
        }
        /**替换后的描述文本*/
        const descText = config.desc.replace('{value}', valueText);
        return `<b>${descText}</b>`;
    }

    /**读取当前等级已生效数值*/
    private getCurrentLevelValue(config: ShopUpgradeConfig, currentLevel: number) {
        /**安全当前等级*/
        const safeCurrentLevel = Math.max(0, currentLevel | 0);
        if (safeCurrentLevel <= 0) {
            return 0;
        }
        return getShopUpgradeLevelConfigByLevel(config, safeCurrentLevel).value;
    }

    /**构建等级文本*/
    private buildLevelText(currentLevel: number) {
        /**当前展示等级*/
        const displayLevel = Math.max(0, currentLevel | 0);
        return `Lv.${displayLevel}`;
    }

    /**刷新购买列表显示*/
    private refreshPurchaseList() {
        this.initializePurchaseList();
    }

    /**点击购买属性升级*/
    private async onClickPurchase(node: Node, config: ShopUpgradeConfig) {
        /**当前英雄编号*/
        const currentHeroId = app.userModel.useHeroId;
        /**当前已购买等级*/
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        if (currentLevel >= config.levelConfigList.length) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '当前商品已满级');
            return;
        }

        /**当前购买价格*/
        const currentCost = getShopUpgradeDisplayLevelConfig(config, currentLevel).cost;
        if (app.userModel.gold < currentCost) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '金币不足');
            return;
        }

        app.userModel.gold = app.userModel.gold - currentCost;
        this.applyAttributeUpgradeLevel(config, 1);
    }

    /**点击广告按钮直接升级两级*/
    private onClickPlayAdUpgrade(config: ShopUpgradeConfig) {
        /**当前英雄编号*/
        const currentHeroId = app.userModel.useHeroId;
        /**当前已购买等级*/
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        if (currentLevel >= config.levelConfigList.length) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '当前商品已满级');
            return;
        }

        this.applyAttributeUpgradeLevel(config, 2);
    }

    /**应用属性升级等级*/
    private applyAttributeUpgradeLevel(config: ShopUpgradeConfig, upgradeLevel: number) {
        /**当前英雄编号*/
        const currentHeroId = app.userModel.useHeroId;
        /**当前已购买等级*/
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        /**目标等级*/
        const targetLevel = Math.min(config.levelConfigList.length, currentLevel + upgradeLevel);
        app.heroDataSystem.setHeroAttributeUpgradeLevel(currentHeroId, config.entryKey, targetLevel);
    }
}
