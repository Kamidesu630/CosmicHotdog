import { _decorator, Button, Color, instantiate, isValid, Label, Layout, Node, RichText, ScrollView, Size, Sprite, SpriteFrame, UITransform } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { buildShopUpgradeConfigList, getShopUpgradeDisplayLevelConfig, getShopUpgradeLevelConfigByLevel, ShopUpgradeConfig } from '../../cfg/shopUpgradeConfig';
import { VerticalVirtualList } from '../../framework/base/verticalVirtualList';
import { RewardAdType } from './rewardAdPopUpWindow';
import { TIPS_CONST_POOL_KEY } from '../common/tipsConst';

const { ccclass } = _decorator;

/** 金币物品编号 */
const GOLD_ITEM_ID = 501;

/** 未升级进度格颜色 */
const PROGRESS_CELL_INACTIVE_COLOR = new Color(51, 51, 51, 255);

/** 已升级进度格颜色 */
const PROGRESS_CELL_ACTIVE_COLOR = new Color(247, 169, 3, 255);

/** 体魄强化局外属性键 */
const VITALITY_SHOP_UPGRADE_ENTRY_KEY = 'vitality';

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
    /** 解锁提示按钮节点 */
    unlockButtonNode: Node;
    /** 解锁提示按钮文本 */
    unlockButtonText: Label;
    /** 解锁提示按钮默认文本 */
    unlockButtonDefaultText: string;
    /** 金币文本 */
    goldText: Label;
    /** 广告升级节点 */
    playAdNode: Node;
    /** 升级进度条节点 */
    progressBarNode: Node;
    /** 升级进度条布局组件 */
    progressBarLayout: Layout;
    /** 升级进度格模板节点 */
    progressCellTemplateNode: Node;
    /** 已创建的升级进度格精灵列表 */
    progressCellSpriteList: Sprite[];
    /** 当前进度条格子数量 */
    progressCellCount: number;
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

    // 旧版广告直升功能处理锁，当前需求已暂停该功能。
    // private _isAdUpgradeProcessing: boolean = false;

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
        this.spawnWindowBg('属性', 'prefab/windowBg');
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refreshPurchaseList, this);
        this.updateGold();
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
        const unlockButtonNode = itemNode.getChildByName('btn_1');
        const unlockButtonText = unlockButtonNode.getChildByName('img').getChildByName('txt').getComponent(Label);
        const progressBarNode = itemNode.getChildByName('bar');
        const progressCellTemplateNode = progressBarNode.getChildByName('img');
        progressCellTemplateNode.active = false;
        const shopUpgradeItemRuntime: ShopUpgradeItemRuntime = {
            iconSprite: itemNode.getChildByName('icon').getComponent(Sprite),
            descText: itemNode.getChildByName('txt_1').getComponent(RichText),
            levelText: itemNode.getChildByName('level').getComponent(Label),
            purchaseButtonNode: purchaseButtonNode,
            purchaseButton: purchaseButtonNode.getComponent(Button),
            unlockButtonNode: unlockButtonNode,
            unlockButtonText: unlockButtonText,
            unlockButtonDefaultText: unlockButtonText.string,
            goldText: purchaseButtonNode.getChildByName('img').getChildByName('txt_1').getComponent(Label),
            playAdNode: itemNode.getChildByName('playAd'),
            progressBarNode: progressBarNode,
            progressBarLayout: progressBarNode.getComponent(Layout),
            progressCellTemplateNode: progressCellTemplateNode,
            progressCellSpriteList: [],
            progressCellCount: 0,
            config: null,
            iconKey: '',
            iconLoadVersion: 0,
        };
        this._shopUpgradeItemRuntimeMap.set(itemNode, shopUpgradeItemRuntime);
        this.bindClickEvent(purchaseButtonNode, () => {
            this.onClickPurchase(shopUpgradeItemRuntime.config);
        }, true);
        this.bindClickEvent(unlockButtonNode, () => {
            this.onClickUnlockButton(shopUpgradeItemRuntime.config);
        }, true);
    }

    /** 将商品配置渲染到复用节点 */
    private renderShopUpgradeItem(itemNode: Node, config: ShopUpgradeConfig, dataIndex: number) {
        const shopUpgradeItemRuntime = this._shopUpgradeItemRuntimeMap.get(itemNode);
        if (shopUpgradeItemRuntime === undefined) {
            throw new Error(`[ShopUpgradeWindow] 未找到属性商店项运行时数据: index=${dataIndex}`);
        }
        shopUpgradeItemRuntime.config = config;
        const currentLevel = app.heroDataSystem.getCurrentHeroAttributeUpgradeLevel(config.entryKey);
        const isAvailable = app.heroDataSystem.hasAvailableShopUpgradeEntryKey(config.entryKey);
        const isUnlockRewardClaimable = !isAvailable
            && config.entryKey !== VITALITY_SHOP_UPGRADE_ENTRY_KEY
            && app.taskSystem.hasClaimableShopUpgradeUnlockReward(config.configId);
        const isMaxLevel = currentLevel >= config.levelConfigList.length;
        const displayLevelConfig = getShopUpgradeDisplayLevelConfig(config, currentLevel);

        shopUpgradeItemRuntime.descText.string = this.buildAttributeDescText(
            config,
            currentLevel,
            isMaxLevel,
            displayLevelConfig.value,
        );
        shopUpgradeItemRuntime.levelText.string = this.buildLevelText(currentLevel);
        this.refreshShopUpgradeProgressBar(shopUpgradeItemRuntime, config.levelConfigList.length, currentLevel);
        shopUpgradeItemRuntime.playAdNode.active = false;
        shopUpgradeItemRuntime.purchaseButtonNode.active = isAvailable && !isMaxLevel;
        shopUpgradeItemRuntime.unlockButtonNode.active = !isAvailable;
        shopUpgradeItemRuntime.unlockButtonText.string = isUnlockRewardClaimable
            ? '解锁'
            : shopUpgradeItemRuntime.unlockButtonDefaultText;
        if (isAvailable && !isMaxLevel) {
            shopUpgradeItemRuntime.goldText.string = `${displayLevelConfig.cost}`;
            shopUpgradeItemRuntime.purchaseButton.interactable = true;
        }
        this.refreshShopUpgradeItemIcon(itemNode, shopUpgradeItemRuntime, config);
    }

    /** 刷新属性升级进度条格子 */
    private refreshShopUpgradeProgressBar(shopUpgradeItemRuntime: ShopUpgradeItemRuntime, maxLevel: number, currentLevel: number) {
        if (shopUpgradeItemRuntime.progressCellCount !== maxLevel) {
            this.resizeShopUpgradeProgressCellList(shopUpgradeItemRuntime, maxLevel);
        }
        for (let i = 0; i < maxLevel; i++) {
            const progressCellSprite = shopUpgradeItemRuntime.progressCellSpriteList[i];
            progressCellSprite.color = i < currentLevel
                ? PROGRESS_CELL_ACTIVE_COLOR
                : PROGRESS_CELL_INACTIVE_COLOR;
        }
    }

    /** 按词条最高等级调整进度格数量与宽度 */
    private resizeShopUpgradeProgressCellList(shopUpgradeItemRuntime: ShopUpgradeItemRuntime, maxLevel: number) {
        const progressCellSpriteList = shopUpgradeItemRuntime.progressCellSpriteList;
        for (let i = progressCellSpriteList.length; i < maxLevel; i++) {
            const progressCellNode = instantiate(shopUpgradeItemRuntime.progressCellTemplateNode);
            progressCellNode.parent = shopUpgradeItemRuntime.progressBarNode;
            progressCellNode.active = true;
            progressCellSpriteList.push(progressCellNode.getComponent(Sprite));
        }
        for (let i = 0; i < progressCellSpriteList.length; i++) {
            progressCellSpriteList[i].node.active = i < maxLevel;
        }

        const progressBarTransform = shopUpgradeItemRuntime.progressBarNode.getComponent(UITransform);
        const progressCellTransform = shopUpgradeItemRuntime.progressCellTemplateNode.getComponent(UITransform);
        shopUpgradeItemRuntime.progressBarLayout.cellSize = new Size(
            progressBarTransform.width / maxLevel,
            progressCellTransform.height,
        );
        shopUpgradeItemRuntime.progressBarLayout.updateLayout();
        shopUpgradeItemRuntime.progressCellCount = maxLevel;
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
        const lockedShopUpgradeConfigList: ShopUpgradeConfig[] = [];
        for (let i = 0; i < allShopUpgradeConfigList.length; i++) {
            const shopUpgradeConfig = allShopUpgradeConfigList[i];
            if (app.heroDataSystem.hasAvailableShopUpgradeEntryKey(shopUpgradeConfig.entryKey)) {
                availableShopUpgradeConfigList.push(shopUpgradeConfig);
                continue;
            }
            lockedShopUpgradeConfigList.push(shopUpgradeConfig);
        }
        return availableShopUpgradeConfigList.concat(lockedShopUpgradeConfigList);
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
        // 旧版广告直升功能处理中拦截，当前需求已暂停该功能。
        // if (this._isAdUpgradeProcessing) {
        //     return;
        // }
        if (!app.heroDataSystem.hasAvailableShopUpgradeEntryKey(config.entryKey)) {
            this.onClickUnlockButton(config);
            return;
        }
        const currentHeroId = app.userModel.useHeroId;
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        if (currentLevel >= config.levelConfigList.length) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '当前商品已满级');
            return;
        }

        const currentCost = getShopUpgradeDisplayLevelConfig(config, currentLevel).cost;
        if (app.userModel.gold < currentCost) {
            app.uiMgr.showUniqueWindow(AppEventType.GAME_GET_GOLD_WINDOW, {
                rewardType: RewardAdType.GOLD,
            });
            /*
             * 旧版逻辑：金币不足时弹出确认窗，完整观看广告后直接升级一级。
             * 当前改为统一进入金币奖励窗，玩家领取金币后自行再次点击升级。
             * const confirmData = {
             *     title: '提示',
             *     content: '金币不足，是否观看广告升级？',
             *     confirmType: TipsPopUpConfirmType.REWARDED_AD,
             *     onConfirm: this.playAdUpgrade.bind(this, config),
             *     onCancel: () => {},
             * };
             * app.sdkMgr.trackRewardedVideoAdPlacementShow(RewardedVideoAdPlacement.LEVEL);
             * await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
             */
            return;
        }

        app.userModel.consumeGold(currentCost, '升阶');
        await app.globalObjectPoolManager.spawnAndInit(TIPS_CONST_POOL_KEY, {
            itemId: GOLD_ITEM_ID,
            count: currentCost,
        }, app.uiMgr.topWindowNode);
        this.applyAttributeUpgradeLevel(config, 1);
        app.iaaMgr.reportSkillUpLog(config.name, currentLevel + 1).catch((error) => {
            console.warn(`[ShopUpgradeWindow] 技能升阶日志上报失败: skill=${config.name}`, error);
        });
    }

    /** 点击未解锁属性的提示按钮 */
    private onClickUnlockButton(config: ShopUpgradeConfig) {
        if (config.entryKey === VITALITY_SHOP_UPGRADE_ENTRY_KEY) {
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '解锁条件：其余所有属性均升至满级');
            return;
        }
        if (app.taskSystem.claimShopUpgradeUnlockReward(config.configId)) {
            return;
        }
        app.uiMgr.showTopWindow(
            AppEventType.GAME_TIPS_WINDOW,
            app.taskSystem.getShopUpgradeUnlockRequirement(config.configId),
        );
    }

    /*
     * 旧版逻辑：完整观看激励广告后免费升级一级。
     * 当前需求已暂停广告直升，保留注释便于后续恢复或删除。
     * private async playAdUpgrade(config: ShopUpgradeConfig) {
     *     if (this._isAdUpgradeProcessing) {
     *         return;
     *     }
     *     this._isAdUpgradeProcessing = true;
     *     try {
     *         const isRewarded = await app.sdkMgr.playRewardedVideo(RewardedVideoAdPlacement.LEVEL);
     *         if (isRewarded) {
     *             this.applyAttributeUpgradeLevel(config, 1);
     *         }
     *     }
     *     finally {
     *         this._isAdUpgradeProcessing = false;
     *     }
     * }
     */

    /** 应用属性升级等级 */
    private applyAttributeUpgradeLevel(config: ShopUpgradeConfig, upgradeLevel: number) {
        const currentHeroId = app.userModel.useHeroId;
        const currentLevel = app.heroDataSystem.getHeroAttributeUpgradeLevel(currentHeroId, config.entryKey);
        const targetLevel = Math.min(config.levelConfigList.length, currentLevel + upgradeLevel);
        app.heroDataSystem.setHeroAttributeUpgradeLevel(currentHeroId, config.entryKey, targetLevel);
    }
}
