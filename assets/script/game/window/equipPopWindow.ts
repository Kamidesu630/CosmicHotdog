import { _decorator, Button, Color, instantiate, isValid, Label, Layout, Node, RichText, Sprite, SpriteFrame, Tween, UITransform } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CommonPopupWindow } from './commonPopupWindow';
import { ItemIcon } from '../common/itemIcon';
import type { EquipmentInstance, EquipmentSetRow } from '../../model/equipmentData';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';
import type { EquipEnhancePopWindowData } from './equipEnhancePopWindow';

const { ccclass } = _decorator;

/** 装备详情使用稳定实例编号定位，不依赖仓库排序 */
interface OwnedEquipPopWindowData {
    /** 当前浏览角色 */
    heroId: number;
    /** 目标装备实例编号 */
    uid: number;
    /** 从局外背包进入时隐藏装备与卸下按钮容器 */
    hideEquip?: boolean;
    /** 局内只允许穿脱，使用独立对局实例，不进行强化或分解 */
    battle?: boolean;
}

/** 局内装备只读详情参数，不依赖局外实例编号 */
interface BattleEquipPopWindowData {
    /** 暂存装备的编号和初始强化等级 */
    item: Pick<EquipmentInstance, 'itemId' | 'enhanceLevel' | 'baseValues' | 'weaponFeatures' | 'weaponDamageBonusPercent' | 'temporary'>;
}

/** 商店装备详情，武器展示已锁定的陈列快照，确认前不创建库存实例 */
export interface ShopEquipPopWindowData extends BattleEquipPopWindowData {
    /** 仅来自补给商店的陈列快照 */
    shop?: ShopPresentation;
    /** 确认后沿用商店购买流程 */
    onConfirm: () => void;
}

/** 局外操作详情、局内只读详情或商店购买详情 */
export type EquipPopWindowData = OwnedEquipPopWindowData | BattleEquipPopWindowData | ShopEquipPopWindowData;

/** 普通属性展示映射，图标编号对应通用图标加载顺序 */
const ATTRIBUTE_VIEWS = {
    attack: { name: '攻击力', icon: 1, percent: false },
    armor: { name: '防御力', icon: 2, percent: false },
    maxHp: { name: '生命', icon: 3, percent: false },
    moveSpeed: { name: '移动速度', icon: 4, percent: false },
    critRate: { name: '暴击率', icon: 5, percent: true },
    critDamage: { name: '暴击伤害', icon: 6, percent: true },
};
/** 按属性展示顺序加载的通用图标名称 */
const ATTRIBUTE_ICON_NAMES = ['attack', 'defense', 'hp', 'move_speed', 'crit_rate', 'crit_damage'];
/** 品质名称 */
const GRADE_NAMES = ['普通', '优秀', '稀有', '史诗', '传说'];
/** 装备部位中文名称 */
const SLOT_NAMES = { head: '头部', clothing: '身体', legs: '腿部', weapon: '武器', necklace: '项链', amulet: '护符' };

/** 套装效果激活颜色 */
const SET_ACTIVE_COLOR = new Color(0, 224, 255, 255);
/** 套装效果未激活颜色 */
const SET_INACTIVE_COLOR = new Color(168, 168, 168, 255);

/** 装备详情弹窗 */
@ccclass('equipPopWindow')
export class EquipPopWindow extends CommonPopupWindow {
    /** 详情与操作统一选择对应库存，避免临时编号查询账号装备 */
    private get equipment() {
        return 'uid' in this._data && this._data.battle === true ? app.combatData.battleEquipment : app.userModel.equipment;
    }
    /** 当前浏览角色和装备 */
    private _data: EquipPopWindowData;
    /** 是否完成资源加载 */
    private _ready = false;
    /** 关闭动画期间阻止重复购买或取消后购买 */
    private _closing = false;
    /** 避免连续点击重复打开分解确认弹窗 */
    private _openingDecompose = false;
    /** 成功弹窗加载期间阻止重复强化 */
    private _openingEnhance = false;
    /** 可复用普通属性行 */
    private _attributeRows: Node[] = [];
    /** 属性容器及模板 */
    private _attributeContainer: Node;
    /** 固定属性行模板 */
    private _attributeTemplate: Node;
    /** 当前装备所属套装配置 */
    private _setRow: EquipmentSetRow;
    /** 套装效果容器 */
    private _setContainer: Node;
    /** 特性区单行背景的原始高度 */
    private _featureBaseHeight: number;
    /** 特性说明每增加一行时扩展的高度 */
    private _featureLineHeight = 29;
    /** 属性区域底框在布局高度之外额外延长的高度 */
    private _backgroundExtraHeight = 20;
    /** 按配置生成并复用的效果文本 */
    private _setLabels: Label[] = [];
    /** 每条武器说明独立占用一行，刷新时复用 */
    private _weaponFeatureRows: Node[] = [];
    /** 品质名称背景框 */
    private _nameFrame: SpriteFrame;
    /** 只展示品质和图片的通用物品组件 */
    private _itemIcon: ItemIcon;
    /** 六种属性图标 */
    private _attributeFrames: SpriteFrame[] = [];
    /** 强化费用容器，沿用预制体原节点名称 */
    private _consumeContainer: Node;
    /** 克隆费用项时使用的隐藏模板 */
    private _consumeTemplate: Node;
    /** 按需扩容并复用的费用文本 */
    private _consumeLabels: Label[] = [];
    /** 本窗口使用的金币及材料图标，只加载一次 */
    private _consumeFrames = new Map<number, SpriteFrame>();
    /** 当前详情实例的展示资源，商店沿用调用页的资源。 */
    private _skin: LobbyEquipmentSkin;

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['main_1'] = null;
        this.views['main_2'] = null;
        this.views['main_3'] = null;
        this.views['main_4'] = null;
        this.views['titleTxt'] = null;
        this.views['equip'] = null;
        this.views['item'] = null;
        this.views['decomposeButton'] = null;
    }

    public initUI(data: EquipPopWindowData) {
        super.initUI(data);
        // 补齐背包、战斗和只读快照的展示来源，不改动原始参数与权限。
        if ('uid' in data ? data.battle !== false : !('onConfirm' in data)) this._skin = new LobbyEquipmentSkin();
        this.addListener(data);
    }

    /** 记录完整初始化任务，供商店入场动画等待详情准备完成 */
    private addListener(data: EquipPopWindowData) {
        if ('uid' in data && data.battle === true) {
            app.notification.on(AppEventType.HERO_DEAD_EVENT, this.onHeroDead, this);
        }
        this.uiReady = this.initializeDetails(data).then(() => true).catch(error => {
            console.error('[EquipPopWindow] 详情初始化失败', error);
            return false;
        });
    }

    /** 缓存结构、绑定交互并并行加载一次所需资源 */
    private async initializeDetails(data: EquipPopWindowData) {
        // 无尽装备详情只展示属性，不允许穿戴或卸下。
        if ('uid' in data && data.battle === true && app.combatData.isEndlessMode) data.hideEquip = true;
        /** 与详情资源并行准备的窗口背景，展示前必须完成 */
        const backgroundTask = this.spawnWindowBg(null, 'onConfirm' in data ? 'prefab/windowEquipBg_2' : 'prefab/windowEquipBg');
        this._data = data;
        if ('uid' in data && data.battle === false) this._skin = new LobbyEquipmentSkin();
        if ('onConfirm' in data && data.shop) this._skin = data.shop.skin;
        /** 当前装备实例 */
        const item = 'item' in data ? data.item : this.equipment.getInstance(data.uid);
        /** 当前实例及静态配置 */
        const row = this.equipment.getRow(item.itemId);
        /** 武器与防具共用特性区，分别展示武器词条和套装效果 */
        const isWeapon = row.itemType === 'weapon';
        this._itemIcon = this.views['item'].getComponent(ItemIcon);
        this._itemIcon.initUI({ itemId: item.itemId, descriptionEnabled: false, tagText: item.temporary === true ? '临时' : undefined });
        this._attributeContainer = this.views['main_2'].getChildByName('layout').getChildByName('stats_1');
        this._attributeTemplate = this._attributeContainer.getChildByName('stats_1');
        this._attributeTemplate.active = false;
        this._setContainer = this.views['main_2'].getChildByName('layout').getChildByName('stats_2');
        this._setContainer.active = true;
        /** 沿用预制体原名称的特性展示行 */
        const featureRow = this._setContainer.getChildByName('stats_1');
        this._featureBaseHeight = featureRow.getChildByName('bg').getComponent(UITransform).height;
        /** 武器特性富文本节点 */
        const weaponDescription = featureRow.getChildByName('txt_1');
        /** 武器特性星标节点 */
        const weaponIcon = featureRow.getChildByName('icon');
        featureRow.active = isWeapon;
        featureRow.getChildByName('txt').active = !isWeapon;
        weaponDescription.active = isWeapon;
        weaponIcon.active = isWeapon;
        if (isWeapon) {
            this._setContainer.getChildByName('title').getChildByName('txt').getComponent(RichText).string = '<b><outline color=#000000 width=2><color=#FFFFFF>武器特性</color></outline></b>';
            /** 配置数组每项对应一条独立说明，强化说明单独展示 */
            const descriptions = this.equipment.getWeaponFeatureDescriptions(item);
            this._weaponFeatureRows.push(featureRow);
            for (let index = 1; index < descriptions.length; index++) {
                /** 保留原节点名称和子结构的额外说明行 */
                const extraRow = instantiate(featureRow);
                this._setContainer.addChild(extraRow);
                this._weaponFeatureRows.push(extraRow);
            }
            for (let index = 0; index < descriptions.length; index++) {
                /** 当前说明的独立富文本节点 */
                const descriptionNode = this._weaponFeatureRows[index].getChildByName('txt_1');
                /** 当前武器说明，赋值后富文本同步完成换行测量 */
                const description = descriptionNode.getComponent(RichText);
                description.string = `<b><outline color=#000000 width=2><color=#FFFFFF>${descriptions[index].trim()}</color></outline></b>`;
                this.updateFeatureRowHeight(this._weaponFeatureRows[index], description);
                this._weaponFeatureRows[index].getChildByName('icon').getComponent(Sprite).spriteFrame = null;
            }
        } else {
            /** 当前装备对应的套装，按完整关联键区分品质 */
            const setTable = app.dataConfig.getTable<Record<string, EquipmentSetRow>>('equipmentSetData');
            this._setRow = Object.values(setTable).find(set => set.setKey === row.setKey);
            if (this._setRow === undefined) {
                throw new Error(`[EquipPopWindow] 装备套装配置缺失: itemId=${item.itemId}, setKey=${row.setKey}`);
            }
            /** 固定套装效果行模板，克隆后保留原节点名称 */
            const setTemplate = featureRow;
            setTemplate.active = false;
            for (const description of this._setRow.effectDesc) {
                /** 当前效果展示行 */
                const effectNode = instantiate(setTemplate);
                this._setContainer.addChild(effectNode);
                effectNode.active = true;
                /** 沿用预制体的自动换行配置 */
                const label = effectNode.getChildByName('txt').getComponent(Label);
                label.string = description;
                label.updateRenderData(true);
                this.updateFeatureRowHeight(effectNode, label);
                this._setLabels.push(label);
            }
        }
        this.views['main_3'].active = 'uid' in data && data.battle !== true;
        this.views['decomposeButton'].active = 'uid' in data && data.battle !== true;
        this.views['main_4'].active = 'onConfirm' in data;
        if ('onConfirm' in data) {
            this.views['titleTxt'].getComponent(Label).string = '确认购买';
            /** 商店购买与放弃按钮容器 */
            const buttons = this.views['main_4'].getChildByName('btnRoot');
            this.bindClickEvent(buttons.getChildByName('waive').getChildByName('btn_1'), this.closeWindow, true, 'close');
            this.bindClickEvent(buttons.getChildByName('buy').getChildByName('btn_1'), this.onBuy);
        }
        this._consumeContainer = this.views['main_3'].getChildByName('layout');
        this._consumeTemplate = this._consumeContainer.getChildByName('consume_1');
        this._consumeTemplate.active = false;
        this.views['equip'].active = 'uid' in data && data.hideEquip !== true;
        if ('uid' in data) this.bindEquipmentActions(data);
        /** 提前加载本品质强化过程中可能出现的费用图标，升级跨过门槛时无需再次加载 */
        const consumeItemIds = 'uid' in data && data.battle !== true ? [501, ...app.equipmentGrowthData
            .getEnhanceMaterialCosts(app.equipmentGrowthData.getGrowth(row.grade).maxLevel).map(cost => cost.itemId)] : [];
        /** 详情名称背景与属性图标，物品图片由通用组件加载 */
        const [frames, background] = await Promise.all([Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(`icon/img_item_grade_mini_${row.grade}/spriteFrame`, SpriteFrame, 'common'),
            ...(this._skin ? [] : ATTRIBUTE_ICON_NAMES.map(name => app.loadResMgr.loadAsset<SpriteFrame>(`icon/icon_attr_${name}/spriteFrame`, SpriteFrame, 'common'))),
            ...consumeItemIds.map(itemId => {
                /** 金币和强化材料各自所属的配置表 */
                if (itemId === 501) return app.loadResMgr.loadAsset<SpriteFrame>('coin/spriteFrame', SpriteFrame, 'lobbyArt');
                const tableName = 'consumableData';
                /** 费用物品图标配置，固定从common分包加载 */
                const itemRow = app.dataConfig.getTable<Record<string, { itemPath: string }>>(tableName)[itemId];
                return app.loadResMgr.loadAsset<SpriteFrame>(`${itemRow.itemPath}/spriteFrame`, SpriteFrame, 'common');
            }),
            ...(isWeapon ? [app.loadResMgr.loadAsset<SpriteFrame>('img/img_equipEnhance_star/spriteFrame', SpriteFrame, 'equipWindow')] : []),
        ]), backgroundTask, !('onConfirm' in data) && this._skin && this._skin.load()]);
        if (!isValid(this.node, true)) return;
        if (this._skin) frames.splice(1, 0, ...Object.keys(ATTRIBUTE_VIEWS).map(key => this._skin.frame(this._skin.attributes[key])));
        this._nameFrame = frames[0];
        this._attributeFrames = frames.slice(1, 7);
        for (let index = 0; index < consumeItemIds.length; index++) {
            this._consumeFrames.set(consumeItemIds[index], frames[7 + index]);
        }
        if (isWeapon) {
            for (const feature of this._weaponFeatureRows) {
                feature.getChildByName('icon').getComponent(Sprite).spriteFrame = frames[7 + consumeItemIds.length];
            }
            this._setContainer.getComponent(Layout).updateLayout();
        }
        this._ready = true;
        if ('uid' in data) {
            app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
            if (data.battle !== true) app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.refreshEnhanceCosts, this);
        }
        this.refresh();
        if (this._skin) this.decorateLobby(background, isWeapon);
    }

    /** 商店装备先完成套装、属性和背景准备，再播放入场动画 */
    public async showPopUpAnimation() {
        if ('onConfirm' in this._data || this._skin) {
            this.node.setScale(0, 0, 0);
            /** 本次装备详情的完整初始化结果 */
            const ready = await this.uiReady;
            // 资源加载期间可能已关闭窗口或切换场景。
            if (!isValid(this.node, true) || this._closing) return;
            if (!ready) {
                this.closeImmediately();
                return;
            }
        }
        super.showPopUpAnimation();
    }

    /** 局内死亡时同步隐藏装备详情与遮罩，避免覆盖死亡背景。 */
    private onHeroDead() {
        this._closing = true;
        this.node.parent.active = false;
        this.closeImmediately();
    }

    /** 关闭时立即锁定交互，防止关闭动画期间再次确认购买 */
    public closeWindow() {
        if (!this._closing) {
            this._closing = true;
            super.closeWindow();
        }
    }

    /** 确认一次后关闭详情，扣费与发奖由商店统一处理 */
    private onBuy() {
        if (!this._closing && 'onConfirm' in this._data) {
            this.closeWindow();
            this._data.onConfirm();
        }
    }

    /** 沿用属性与特性行的实际高度，面板上方展示装备身份，下方分开说明首关规则和费用。 */
    private decorateLobby(background: Node, weapon: boolean) {
        /** 详情及结果共用的局部资源 */
        const skin = this._skin;
        /** 实际属性区域高度 */
        const stats = this.views['main_2'];
        /** 已排版的内容高度 */
        const height = stats.getChildByName('bigBg').getComponent(UITransform).height;
        /** 只读快照和战斗中都没有强化费用区。 */
        const battle = 'uid' in this._data ? this._data.battle === true : !('onConfirm' in this._data);
        /** 面板上缘与页面中心的距离 */
        const top = (height + (battle ? 436 : 574)) / 2;
        skin.background(background, top * 2);
        /** 标题牌 */
        const title = this.views['titleTxt'].parent;
        title.setPosition(0, top - 18);
        skin.image(title, 'title', 420, 100);
        /** 独立标题文字 */
        const caption = this.views['titleTxt'].getComponent(Label);
        caption.fontSize = 34;
        caption.color = new Color(255, 219, 101);
        /** 深底采用浅蓝灰部位文字，物品描述保留原文。 */
        const summary = this.views['main_1'];
        summary.setPosition(0, top - 162);
        summary.getChildByPath('name/txt_1').getComponent(Label).color = new Color(205, 224, 246);
        /** 两行可容纳当前最长的装备描述。 */
        const desc = summary.getChildByPath('stats/desc').getComponent(Label);
        desc.node.getComponent(UITransform).width = 398;
        desc.fontSize = 21;
        desc.color = new Color(229, 237, 251);
        stats.setPosition(0, top - 264);
        skin.image(stats.getChildByName('bigBg'), 'tag_bg', 550, height);
        for (const group of [this._attributeContainer, this._setContainer]) {
            skin.image(group.getChildByName('title').getChildByName('icon'), 'star', 25, 25);
            for (const line of group.children) {
                if (line.name === 'stats_1' && line.active) {
                    /** 不改变逐行测量出的高度与锚点 */
                    const strip = line.getChildByName('bg');
                    skin.image(strip, 'tag_bg', 504, strip.getComponent(UITransform).height);
                    strip.getComponent(Sprite).color = new Color(162, 186, 213);
                }
            }
        }
        if (battle) {
            /** 本局拾取装备保留临时标记与品质，替换详情实例内的角标底图。 */
            const badge = this.views['item'].getChildByPath('tag/bg');
            skin.image(badge, 'tag_bg', 72, 30);
            badge.getChildByName('txt').getComponent(Label).color = new Color(255, 219, 101);
            /** 穿脱原来挂在局内隐藏的强化区下，仅将允许操作的按钮移出。 */
            const equip = this.views['equip'];
            if (equip.active) {
                equip.parent = this.node;
                equip.setPosition(0, 82 - top);
                for (const button of equip.children) skin.button(button, 'btn_gold');
            } else {
                skin.text(this.node, 'readOnly', '仅查看装备信息', 24).setPosition(0, 82 - top);
            }
            return;
        }
        /** 只给城市战斗明确禁用的四套触发效果加限定。 */
        const disabled = !weapon && ['underworldSet', 'tianshiSet', 'zhongkuiSet', 'demonGuardSet'].includes(this._setRow.effectKey);
        /** 配装与初始词条不是同一套机制。 */
        const scope = weapon ? '首关使用装备属性，初始词条仅限旧模式'
            : disabled ? '首关保留装备属性，本套装效果不触发' : '穿戴后提供装备属性，套装按同套同品质件数激活';
        skin.text(this.node, 'equipmentScope', scope, 22).setPosition(0, 268 - top);
        /** 备战入口提示 */
        const note = skin.text(this.node, 'loadoutScope', '首关新局配装在备战时单独选择', 22);
        note.setPosition(0, 235 - top);
        note.getComponent(Label).color = new Color(193, 224, 255);
        if ('onConfirm' in this._data && this._data.shop) {
            /** 商店仅使用购买确认区，穿脱、强化与分解继续隐藏。 */
            const purchase = this.views['main_4'];
            purchase.setPosition(0, 118 - top);
            skin.purchase(purchase, this._data.shop.price, 42,
                purchase.getChildByPath('btnRoot/waive/btn_1'), purchase.getChildByPath('btnRoot/buy/btn_1'));
            return;
        }
        /** 原费用与按钮区域 */
        const actions = this.views['main_3'];
        actions.setPosition(0, 118 - top);
        /** 战术按钮图层保留原有按钮与事件 */
        const root = actions.getChildByName('btnRoot');
        for (const button of this.views['equip'].children) skin.button(button, 'btn_dark');
        skin.button(root.getChildByName('intensify').getChildByName('btn_1'), 'btn_gold');
        skin.button(this.views['decomposeButton'], 'btn_red');
    }

    /** 根据实际换行数同步特性行与背景高度，保留单行原始留白 */
    private updateFeatureRowHeight(row: Node, text: Label | RichText) {
        /** 文本高度包含字体留白，按行高取整得到实际行数 */
        const lineCount = Math.max(1, Math.round(text.getComponent(UITransform).height / text.lineHeight));
        /** 每增加一行，行容器与背景统一增加指定高度 */
        const height = this._featureBaseHeight + (lineCount - 1) * this._featureLineHeight;
        row.getComponent(UITransform).height = height;
        row.getChildByName('bg').getComponent(UITransform).height = height;
    }

    /** 仅局外装备绑定穿戴、卸下、强化和分解操作 */
    private bindEquipmentActions(data: OwnedEquipPopWindowData) {
        /** 装备与卸下按钮容器 */
        const equip = this.views['equip'];
        equip.getChildByName('btn_1').getComponent(Button).interactable = false;
        equip.getChildByName('btn_2').getComponent(Button).interactable = false;
        this.views['main_3'].getChildByName('btnRoot').getChildByName('intensify').getChildByName('btn_1').getComponent(Button).interactable = false;
        this.views['decomposeButton'].getComponent(Button).interactable = false;
        this.bindClickEvent(this.views['decomposeButton'], this.onDecompose);
        if (data.hideEquip !== true) {
            this.bindClickEvent(equip.getChildByName('btn_1'), () => {
                if (this._ready) {
                    this.equipment.equip(data.heroId, data.uid);
                    if (data.battle === true) app.combatData.refreshBattleEquipment();
                    this.closeWindow();
                }
            });
            this.bindClickEvent(equip.getChildByName('btn_2'), () => {
                if (this._ready) {
                    this.equipment.unequip(data.heroId, data.uid);
                    if (data.battle === true) app.combatData.refreshBattleEquipment();
                    this.closeWindow();
                }
            });
        }
        this.bindClickEvent(this.views['main_3'].getChildByName('btnRoot').getChildByName('intensify').getChildByName('btn_1'), this.onEnhance);
    }

    /** 事件驱动刷新强化等级、费用和属性，属性行只扩容复用 */
    private refresh() {
        /** 当前详情入口参数 */
        const data = this._data;
        /** 当前装备实例 */
        const item = 'item' in data ? data.item : this.equipment.getInstance(data.uid);
        /** 当前装备静态配置 */
        const row = this.equipment.getRow(item.itemId);
        /** 当前品质成长配置 */
        const growth = app.equipmentGrowthData.getGrowth(row.grade);
        /** 基础展示区 */
        const main = this.views['main_1'];
        this._itemIcon.setData({ itemId: item.itemId, descriptionEnabled: false, tagText: item.temporary === true ? '临时' : undefined });
        main.getChildByName('stats').getChildByName('desc').getComponent(Label).string = row.desc;
        main.getChildByName('level').getChildByName('txt').getComponent(Label).string = `等级：${item.enhanceLevel}/${growth.maxLevel}`;
        /** 名称与品质显示节点 */
        const name = main.getChildByName('name');
        name.getChildByName('txt').getComponent(Label).string = row.name;
        name.getChildByName('txt').getChildByName('bg').getComponent(Sprite).spriteFrame = this._nameFrame;
        name.getChildByName('txt').getChildByName('bg').getChildByName('type').getComponent(Label).string = GRADE_NAMES[row.grade - 1];
        name.getChildByName('txt_1').getChildByName('txt_2').getComponent(Label).string = SLOT_NAMES[row.itemType];
        /** 已计算的最终普通属性 */
        const attributes = this.equipment.getItemAttributes(item);
        for (let i = this._attributeRows.length; i < attributes.length; i++) {
            /** 新增属性展示行 */
            const node = instantiate(this._attributeTemplate);
            this._attributeContainer.addChild(node);
            this._attributeRows.push(node);
        }
        for (let i = 0; i < this._attributeRows.length; i++) {
            /** 可复用属性行 */
            const node = this._attributeRows[i];
            node.active = i < attributes.length;
            if (node.active) {
                /** 当前属性及展示映射 */
                const attribute = attributes[i];
                /** 属性名称、图标与单位 */
                const display = ATTRIBUTE_VIEWS[attribute.key];
                node.getChildByName('txt').getComponent(Label).string = display.name;
                node.getChildByName('icon').getComponent(Sprite).spriteFrame = this._attributeFrames[display.icon - 1];
                node.getChildByName('num').getComponent(Label).string = `${attribute.value >= 0 ? '+' : ''}${Number(attribute.value.toFixed(1))}${display.percent ? '%' : ''}`;
            }
        }
        this._attributeContainer.getComponent(Layout).updateLayout();
        if (row.itemType !== 'weapon') this.refreshSetEffects();
        /** 先完成内部布局，再同步背景高度并额外延长 */
        const layout = this.views['main_2'].getChildByName('layout');
        layout.getComponent(Layout).updateLayout();
        this.views['main_2'].getChildByName('bigBg').getComponent(UITransform).height = layout.getComponent(UITransform).height + this._backgroundExtraHeight;
        if ('uid' in data) this.refreshEquipmentActions(data);
    }

    /** 只统计当前角色已穿戴装备，不将仓库和局内掉落计入组合 */
    private refreshSetEffects() {
        /** 局外使用浏览角色，局内使用当前出战角色 */
        const heroId = 'uid' in this._data ? this._data.heroId : app.userModel.useHeroId;
        /** 当前角色六个穿戴槽 */
        const slots = this.equipment.getSlotInstances(heroId);
        /** 同套装实际穿戴数量，项链与护符分别计件 */
        let count = 0;
        for (const item of slots) {
            if (item !== null) {
                /** 武器独立，仅统计五个套装部位 */
                const row = this.equipment.getRow(item.itemId);
                if (row.itemType !== 'weapon' && row.setKey === this._setRow.setKey) count++;
            }
        }
        /** 套装名称及穿戴进度沿用青色，全部激活所需件数对应最后一档条件 */
        /** 所有套装均由五个防具部位组成。 */
        const finalCount = 5;
        this._setContainer.getChildByName('title').getChildByName('txt').getComponent(RichText).string = `<b><outline color=#000000 width=2><color=#FFFFFF>套装效果 · </color><color=#00E0FF>${this._setRow.setName}（${count}/${finalCount}）</color></outline></b>`;
        for (let i = 0; i < this._setLabels.length; i++) {
            // 配置描述依次对应二、四、五件套条件。
            this._setLabels[i].color = count >= (i === 2 ? finalCount : (i + 1) * 2) ? SET_ACTIVE_COLOR : SET_INACTIVE_COLOR;
        }
        this._setContainer.getComponent(Layout).updateLayout();
    }

    /** 仅刷新局外装备的操作按钮和费用 */
    private refreshEquipmentActions(data: OwnedEquipPopWindowData) {
        this.views['decomposeButton'].getComponent(Button).interactable = data.battle !== true;
        if (data.hideEquip !== true) {
            /** 是否由当前角色穿戴此实例 */
            const equipped = this.equipment.getSlotInstances(data.heroId).some(value => value !== null && value.uid === data.uid);
            /** 装备操作按钮 */
            const equip = this.views['equip'];
            equip.getChildByName('btn_1').active = !equipped;
            equip.getChildByName('btn_2').active = equipped;
            equip.getChildByName('btn_1').getComponent(Button).interactable = true;
            equip.getChildByName('btn_2').getComponent(Button).interactable = true;
        }
        if (data.battle !== true) this.refreshEnhanceCosts();
    }

    /** 金币与材料共用费用行，数量变化只改文本和颜色，不重复创建或加载图标 */
    private refreshEnhanceCosts() {
        /** 当前局外装备详情参数 */
        const data = this._data as OwnedEquipPopWindowData;
        /** 与实际扣除共用的强化费用，满级时隐藏整个费用区 */
        const costs = app.userModel.getEquipmentEnhanceCosts(data.uid);
        /** 本次实际费用项数量 */
        const count = costs === null ? 0 : costs.length;
        this._consumeContainer.active = count > 0;
        if (this._skin) this.views['main_3'].getChildByName('title').getComponent(Label).string = costs === null ? '已达满级' : '强化消耗';
        for (let index = this._consumeLabels.length; index < count; index++) {
            /** 新增费用行，仅在已有行不足时创建 */
            const consume = instantiate(this._consumeTemplate);
            this._consumeContainer.addChild(consume);
            this._consumeLabels.push(consume.getComponent(Label));
        }
        for (let index = 0; index < this._consumeLabels.length; index++) {
            /** 当前复用的费用文本 */
            const label = this._consumeLabels[index];
            label.node.active = index < count;
            if (index < count) {
                /** 当前费用物品及实际拥有数量 */
                const cost = costs[index];
                /** 金币沿用货币余额，材料沿用消耗品库存 */
                const owned = cost.itemId === 501 ? app.userModel.gold : app.userModel.getEnhanceMaterialCount(cost.itemId);
                label.string = `x${cost.count}`;
                label.color = owned >= cost.count ? Color.WHITE : Color.RED;
                label.node.getChildByName('icon').getComponent(Sprite).spriteFrame = this._consumeFrames.get(cost.itemId);
                label.updateRenderData(true);
            }
        }
        this._consumeContainer.getComponent(Layout).updateLayout();
        /** 达到当前品质最高等级后隐藏强化容器，释放按钮布局占位 */
        const intensify = this.views['main_3'].getChildByName('btnRoot').getChildByName('intensify');
        intensify.active = costs !== null;
        intensify.getChildByName('btn_1').getComponent(Button).interactable = costs !== null;
    }

    /** 分解前展示回收金币，确认前保留装备和金币 */
    private async onDecompose() {
        if (this._ready && 'uid' in this._data && this._data.battle !== true && !this._openingDecompose) {
            this._openingDecompose = true;
            try {
                /** 本次确认所对应的独立装备实例 */
                const uid = this._data.uid;
                /** 分解确认弹窗参数 */
                const confirmData: TipsPopUpWindowData = {
                    title: '确认分解',
                    content: '',
                    salvageGold: app.userModel.getEquipmentSalvageGold(uid),
                    ...(this._skin ? { lobbySalvage: this._skin } : {}),
                    confirmType: TipsPopUpConfirmType.NORMAL,
                    onConfirm: () => this.confirmDecompose(uid),
                    onCancel: () => {},
                };
                await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, confirmData);
            } catch (error) {
                console.error('[EquipPopWindow] 分解确认弹窗打开失败', error);
            } finally {
                this._openingDecompose = false;
            }
        }
    }

    /** 确认回调可能晚于场景退出，存活时才执行分解并关闭详情 */
    private confirmDecompose(uid: number) {
        if (isValid(this.node, true)) {
            // 删除装备前解除当前详情的刷新监听，避免删除事件再次读取旧实例。
            app.notification.off(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
            app.notification.off(AppEventType.GAME_UPDATE_GOLD, this.refreshEnhanceCosts, this);
            try {
                app.userModel.decomposeEquipment(uid);
            } catch (error) {
                app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
                app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.refreshEnhanceCosts, this);
                console.error('[EquipPopWindow] 装备分解失败', error);
                return;
            }
            this._ready = false;
            this.closeWindow();
        }
    }

    /** 成功后展示本次等级快照，正常失败沿用原有提示 */
    private async onEnhance() {
        if (this._ready && 'uid' in this._data && this._data.battle !== true && !this._openingEnhance) {
            this._openingEnhance = true;
            try {
                /** 本次强化前的装备实例副本 */
                const item = this.equipment.getInstance(this._data.uid);
                /** 本次同步强化结果 */
                const result = app.userModel.enhanceEquipment(this._data.uid);
                if (result === 'SUCCESS') {
                    /** 仅传递数值快照，不传递可变装备引用 */
                    const data: EquipEnhancePopWindowData = {
                        itemId: item.itemId,
                        beforeLevel: item.enhanceLevel,
                        ...(item.baseValues === undefined ? {} : { baseValues: item.baseValues }),
                        afterLevel: this.equipment.getInstance(this._data.uid).enhanceLevel,
                        ...(this._skin ? { skin: this._skin } : {}),
                    };
                    await app.uiMgr.showUniqueWindow(AppEventType.GAME_EQUIP_ENHANCE_POP_WINDOW, data);
                } else {
                    /** 只移动本次强化的提示实例，原 UIOpacity 补间仍负责淡出和销毁。 */
                    const tip = await app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,
                        result === 'MAX_LEVEL' ? '装备已达到最高等级' : result === 'INSUFFICIENT_MATERIAL' ? '强化材料不足' : '金币不足') as { node: Node };
                    if (this._skin) {
                        Tween.stopAllByTarget(tip.node);
                        /** 置于详情标题上方，避免提示在物品名称处起飘。 */
                        const root = tip.node.getChildByName('root');
                        root.setPosition(0, 573);
                        this._skin.image(root.getChildByName('bg'), 'panel', 420, 96);
                        root.getChildByName('txt').getComponent(Label).fontSize = 34;
                    }
                }
            } catch (error) {
                console.error('[EquipPopWindow] 装备强化或结果弹窗打开失败', error);
            } finally {
                this._openingEnhance = false;
            }
        }
    }
}

/** 确认时展示打开弹窗的商品总价，实际结算仍校验槽位和轮次。 */
export interface ShopPresentation {
    /** 已加载的局外图层 */
    skin: LobbyEquipmentSkin;
    /** 本组总价 */
    price: number;
    /** 商品数量 */
    quantity: number;
}

/** 装备、背包、商店和局中共享窗口的实例皮肤。 */
export class LobbyEquipmentSkin {
    /** 独立 UI 零件 */
    private readonly frames = new Map<string, SpriteFrame>();
    /** 六类属性与详情展示顺序一致 */
    readonly attributes = { attack: 'attack', armor: 'shield', maxHp: 'heart', moveSpeed: 'speed', critRate: 'crit', critDamage: 'damage' };

    /** 读取本弹窗已预载的帧。 */
    frame(key: string) {
        return this.frames.get(key);
    }

    /** 回执只需三个图层，其他窗口沿用完整详情切图。 */
    async load(keys: string[] = ['panel', 'title', 'tag_bg', 'btn_dark', 'btn_gold', 'btn_red', 'star', 'arrow', 'coin', ...Object.values(this.attributes)]) {
        await Promise.all(keys.map(async key => {
            this.frames.set(key, await app.loadResMgr.loadAsset<SpriteFrame>(key + '/spriteFrame', SpriteFrame, 'lobbyArt'));
        }));
    }

    /** 保持预制体锚点和触区，只更新实例显示。 */
    image(node: Node, key: string, width: number, height: number) {
        /** 已有图层 */
        const sprite = node.getComponent(Sprite);
        sprite.sizeMode = Sprite.SizeMode.CUSTOM;
        sprite.spriteFrame = this.frames.get(key);
        sprite.type = sprite.spriteFrame.insetLeft > 0 ? Sprite.Type.SLICED : Sprite.Type.SIMPLE;
        sprite.color = Color.WHITE;
        node.getComponent(UITransform).setContentSize(width, height);
    }

    /** 只替换按钮子图，交互仍在原节点。 */
    button(node: Node, key: string) {
        /** 原文字与底图 */
        const image = node.getChildByName('img');
        this.image(image, key, 168, 70);
        /** 金色主按钮使用深色文字。 */
        const label = image.getChildByName('txt').getComponent(Label);
        label.fontSize = 26;
        if (key === 'btn_gold') {
            label.enableOutline = false;
            label.color = new Color(40, 26, 10);
        }
    }

    /** 商店确认仅改展示，保留原按钮监听与取消路径。 */
    purchase(parent: Node, price: number, y: number, cancel: Node, confirm: Node) {
        this.text(parent, 'shopPrice', '合计 ' + price + ' 金币', 28).setPosition(0, y);
        this.button(cancel, 'btn_dark');
        this.button(confirm, 'btn_gold');
        cancel.getComponentInChildren(Label).string = '取消';
        confirm.getComponentInChildren(Label).string = '确认购买';
    }

    /** 独立标签与动态值分开。 */
    text(parent: Node, name: string, value: string, size: number) {
        /** 文字节点 */
        const node = new Node(name);
        node.layer = parent.layer;
        parent.addChild(node);
        /** 可读性优先的亮色标题 */
        const label = node.addComponent(Label);
        label.fontSize = size;
        label.lineHeight = size + 6;
        label.isBold = true;
        label.color = new Color(255, 219, 101);
        label.string = value;
        return node;
    }

    /** 替换两片旧底图，保留原关闭和外围点击。 */
    background(root: Node, height: number) {
        root.getChildByName('bg_1').active = false;
        /** 居中整块九宫格 */
        const panel = root.getChildByName('bg');
        panel.getComponent(UITransform).setAnchorPoint(0.5, 0.5);
        panel.setPosition(0, 0);
        this.image(panel, 'panel', 650, height);
        /** 关闭键沿用原按钮 */
        const close = root.getChildByName('close');
        close.setPosition(272, height / 2 - 50);
        /** 关闭热区 */
        const button = close.getChildByName('btn');
        button.getComponent(UITransform).setContentSize(84, 84);
        button.getChildByName('img').active = false;
        this.text(button, 'cross', '×', 48).getComponent(Label).color = Color.WHITE;
    }
}



