import { _decorator, instantiate, Label, Node, RichText, Sprite, SpriteFrame, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

/**商店升级单条配置*/
interface ShopUpgradeConfig {
    /**属性名称*/
    name: string;
    /**属性键*/
    entryKey: string;
    /**图标所在bundle*/
    bundle: string;
    /**图标资源路径*/
    icon: string;
    /**等级列表*/
    level: number[];
    /**描述模板*/
    desc: string;
    /**金币消耗列表*/
    cost: number[];
    /**属性数值列表*/
    value: number[];
}

@ccclass('shopUpgradeWindow')
export class ShopUpgradeWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;

    /**属性商店配置列表*/
    private _shopUpgradeConfigList: ShopUpgradeConfig[] = [];

    constructor() {
        super();
        this.views['home'] = null;
        this.views['gold'] = null;
        this.views['content'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
        void this.initializePurchaseList();
    }

    public addListener() {
        this.bindClickEvent(this.views["home"].getChildByName('btn'),this.onClickHome);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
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
        this._shopUpgradeConfigList = this.buildShopUpgradeConfigList();
        const templateNode = this.views['content'].getChildByName('stats');
        await this.initAttributeBar(templateNode, this._shopUpgradeConfigList[0]);
        for (let i = 1; i < this._shopUpgradeConfigList.length; i++) {
            const newNode = this.clonePurchaseListNode();
            await this.initAttributeBar(newNode, this._shopUpgradeConfigList[i]);
        }
        this.updateContentHeight(templateNode);
    }

    /**克隆购买列表节点*/
    public clonePurchaseListNode() {
        const node = this.views['content'].getChildByName('stats');
        const newNode = instantiate(node);
        this.views['content'].addChild(newNode);
        return newNode;
    }

    /**初始化属性栏*/
    public async initAttributeBar(node:Node, config: ShopUpgradeConfig) {
        /**当前英雄该商品已购买等级*/
        const currentLevel = app.userModel.getCurrentHeroAttributeUpgradeLevel(config.entryKey);
        /**当前展示配置下标*/
        const displayLevelIndex = this.buildDisplayLevelIndex(config, currentLevel);
        const icon = node.getChildByName('icon').getComponent(Sprite);
        const txt = node.getChildByName('txt_1').getComponent(RichText);
        const gold = node.getChildByName('btn').getChildByName('txt_1').getComponent(Label);
        const levelList = node.getChildByName('levelList');
        const levelTemplate = levelList.getChildByName('level');
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            `${config.icon}/spriteFrame`,
            SpriteFrame,
            config.bundle,
        );
        icon.spriteFrame = iconSpriteFrame;
        gold.string = `${config.cost[displayLevelIndex]}`;
        txt.string = this.buildAttributeDescText(config.desc, config.value[displayLevelIndex]);
        this.initializeLevelList(levelList, levelTemplate, config.level.length, currentLevel);
    }

    /**构建属性商店配置列表*/
    private buildShopUpgradeConfigList() {
        /**属性商店原始配置表*/
        const shopUpgradeTable = app.dataConfig.getTable<{ [key: string]: ShopUpgradeConfig }>('shopUpgradeData');
        /**属性商店配置键列表*/
        const configKeyList = Object.keys(shopUpgradeTable);
        configKeyList.sort((leftKey, rightKey) => Number(leftKey) - Number(rightKey));

        /**排序后的属性商店配置列表*/
        const configList: ShopUpgradeConfig[] = [];
        for (let i = 0; i < configKeyList.length; i++) {
            /**当前配置键*/
            const configKey = configKeyList[i];
            /**当前属性商店配置*/
            const config = shopUpgradeTable[configKey];
            configList.push(config);
        }
        return configList;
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

    /**初始化等级点列表*/
    private initializeLevelList(levelList: Node, levelTemplate: Node, maxLevel: number, currentLevel: number) {
        this.syncLevelNodeCount(levelList, levelTemplate, maxLevel);
        for (let i = 0; i < levelList.children.length; i++) {
            /**当前等级点节点*/
            const levelNode = levelList.children[i];
            /**点亮覆盖节点*/
            const activeNode = levelNode.getChildByName('img_2');
            activeNode.active = i < currentLevel;
        }
    }

    /**同步等级点数量*/
    private syncLevelNodeCount(levelList: Node, levelTemplate: Node, maxLevel: number) {
        while (levelList.children.length < maxLevel) {
            const newLevelNode = instantiate(levelTemplate);
            levelList.addChild(newLevelNode);
        }
        while (levelList.children.length > maxLevel) {
            levelList.children[levelList.children.length - 1].destroy();
        }
    }

    /**构建属性说明富文本*/
    private buildAttributeDescText(descTemplate: string, value: number) {
        /**高亮后的数值文本*/
        const valueText = `<color=#F35E18>${value}</color>`;
        /**替换后的描述文本*/
        const descText = descTemplate.replace('{value}', valueText);
        return `<b>${descText}</b>`;
    }

    /**构建当前展示配置下标*/
    private buildDisplayLevelIndex(config: ShopUpgradeConfig, currentLevel: number) {
        if (currentLevel <= 0) {
            return 0;
        }
        if (currentLevel >= config.value.length) {
            return config.value.length - 1;
        }
        return currentLevel;
    }
}
