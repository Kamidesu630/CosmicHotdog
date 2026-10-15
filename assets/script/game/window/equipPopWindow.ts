import { _decorator, Button, instantiate, isValid, Label, Layout, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CommonPopupWindow } from './commonPopupWindow';
import { ItemIcon } from '../common/itemIcon';
import type { EquipmentInstance } from '../../model/equipmentData';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';

const { ccclass } = _decorator;

/** 装备详情使用稳定实例编号定位，不依赖仓库排序 */
interface OwnedEquipPopWindowData {
    /** 当前浏览角色 */
    heroId: number;
    /** 目标装备实例编号 */
    uid: number;
    /** 从局外背包进入时隐藏装备与卸下按钮容器 */
    hideEquip?: boolean;
}

/** 局内装备只读详情参数，不依赖局外实例编号 */
interface BattleEquipPopWindowData {
    /** 暂存装备的编号和初始强化等级 */
    item: Pick<EquipmentInstance, 'itemId' | 'enhanceLevel'>;
}

/** 局外操作详情或局内只读详情 */
export type EquipPopWindowData = OwnedEquipPopWindowData | BattleEquipPopWindowData;

/** 普通属性展示映射，顺序对应图标编号 */
const ATTRIBUTE_VIEWS = {
    attack: { name: '攻击力', icon: 1, percent: false },
    armor: { name: '防御力', icon: 2, percent: false },
    maxHp: { name: '生命', icon: 3, percent: false },
    moveSpeed: { name: '移动速度', icon: 4, percent: false },
    critRate: { name: '暴击率', icon: 5, percent: true },
    critDamage: { name: '暴击伤害', icon: 6, percent: true },
};
/** 品质名称 */
const GRADE_NAMES = ['普通', '优秀', '稀有', '史诗', '传说'];
/** 装备部位中文名称 */
const SLOT_NAMES = { head: '头部', clothing: '身体', legs: '腿部', weapon: '武器', accessory: '饰品' };

/** 装备详情弹窗 */
@ccclass('equipPopWindow')
export class EquipPopWindow extends CommonPopupWindow {
    /** 当前浏览角色和装备 */
    private _data: EquipPopWindowData;
    /** 是否完成资源加载 */
    private _ready = false;
    /** 避免连续点击重复打开分解确认弹窗 */
    private _openingDecompose = false;
    /** 可复用普通属性行 */
    private _attributeRows: Node[] = [];
    /** 属性容器及模板 */
    private _attributeContainer: Node;
    /** 固定属性行模板 */
    private _attributeTemplate: Node;
    /** 品质名称背景框 */
    private _nameFrame: SpriteFrame;
    /** 只展示品质和图片的通用物品组件 */
    private _itemIcon: ItemIcon;
    /** 六种属性图标 */
    private _attributeFrames: SpriteFrame[] = [];

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['main_1'] = null;
        this.views['main_2'] = null;
        this.views['main_3'] = null;
        this.views['equip'] = null;
        this.views['item'] = null;
        this.views['equipmentPowerPanel'] = null;
        this.views['equipmentPowerValue'] = null;
        this.views['equipmentPowerPreview'] = null;
        this.views['decomposeButton'] = null;
    }

    public initUI(data: EquipPopWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 缓存结构、绑定交互并并行加载一次所需资源 */
    private async addListener(data: EquipPopWindowData) {
        this.spawnWindowBg('装备详情', 'prefab/windowBg');
        this._data = data;
        /** 当前装备实例 */
        const item = 'item' in data ? data.item : app.userModel.equipment.getInstance(data.uid);
        /** 当前实例及静态配置 */
        const row = app.userModel.equipment.getRow(item.itemId);
        this._itemIcon = this.views['item'].getComponent(ItemIcon);
        this._itemIcon.initUI({ itemId: item.itemId });
        this._attributeContainer = this.views['main_2'].getChildByName('layout').getChildByName('stats_1');
        this._attributeTemplate = this._attributeContainer.getChildByName('stats_1');
        this._attributeTemplate.active = false;
        this.views['equipmentPowerPanel'].active = true;
        this.views['main_3'].active = 'uid' in data;
        this.views['equipmentPowerPreview'].active = 'uid' in data;
        this.views['equip'].active = 'uid' in data && data.hideEquip !== true;
        if ('uid' in data) this.bindEquipmentActions(data);
        /** 详情名称背景与属性图标，物品图片由通用组件加载 */
        const frames = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(`img/img_equipWindow_grade_${row.grade}/spriteFrame`, SpriteFrame, 'equipWindow'),
            ...Array.from({ length: 6 }, (_, index) => app.loadResMgr.loadAsset<SpriteFrame>(`img/icon_equipWindow_${index + 1}/spriteFrame`, SpriteFrame, 'equipWindow')),
        ]);
        if (!isValid(this.node, true)) return;
        this._nameFrame = frames[0];
        this._attributeFrames = frames.slice(1);
        this._ready = true;
        if ('uid' in data) app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
        this.refresh();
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
                    app.userModel.equipment.equip(data.heroId, data.uid);
                    this.closeWindow();
                }
            });
            this.bindClickEvent(equip.getChildByName('btn_2'), () => {
                if (this._ready) {
                    app.userModel.equipment.unequip(data.heroId, data.uid);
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
        const item = 'item' in data ? data.item : app.userModel.equipment.getInstance(data.uid);
        /** 当前装备静态配置 */
        const row = app.userModel.equipment.getRow(item.itemId);
        /** 当前品质成长配置 */
        const growth = app.equipmentGrowthData.getGrowth(row.grade);
        /** 当前装备和下一等级候选评分，不写入正式实例 */
        const power = app.userModel.equipment.getItemPower(item);
        this.views['equipmentPowerValue'].getComponent(Label).string = `当前战力：${power.totalPower}`;
        if ('uid' in data) {
            /** 满级时不提供强化候选值，局内只读模式不计算预览 */
            const preview = app.userModel.equipment.getEnhancePreview(data.uid);
            this.views['equipmentPowerPreview'].getComponent(Label).string = preview === null
                ? '已满级'
                : `下一级战力：${preview.power.totalPower}（变化 ${preview.power.totalPower - power.totalPower}）`;
        }
        /** 基础展示区 */
        const main = this.views['main_1'];
        this._itemIcon.setData({ itemId: item.itemId });
        main.getChildByName('stats').getChildByName('desc').getComponent(Label).string = row.desc;
        main.getChildByName('level').getChildByName('txt').getComponent(Label).string = `等级：${item.enhanceLevel}/${growth.maxLevel}`;
        /** 名称与品质显示节点 */
        const name = main.getChildByName('name');
        name.getChildByName('txt').getComponent(Label).string = row.name;
        name.getChildByName('txt').getChildByName('bg').getComponent(Sprite).spriteFrame = this._nameFrame;
        name.getChildByName('txt').getChildByName('bg').getChildByName('type').getComponent(Label).string = GRADE_NAMES[row.grade - 1];
        name.getChildByName('txt_1').getComponent(Label).string = `装备类型：${SLOT_NAMES[row.itemType]}`;
        /** 已计算的最终普通属性 */
        const attributes = app.userModel.equipment.getItemAttributes(item);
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
                node.getChildByName('num').getComponent(Label).string = `${attribute.value >= 0 ? '+' : ''}${Number(attribute.value.toFixed(2))}${display.percent ? '%' : ''}`;
            }
        }
        this._attributeContainer.getComponent(Layout).updateLayout();
        this.views['main_2'].getChildByName('layout').getComponent(Layout).updateLayout();
        if ('uid' in data) this.refreshEquipmentActions(data);
    }

    /** 仅刷新局外装备的操作按钮和费用 */
    private refreshEquipmentActions(data: OwnedEquipPopWindowData) {
        this.views['decomposeButton'].getComponent(Button).interactable = true;
        if (data.hideEquip !== true) {
            /** 是否由当前角色穿戴此实例 */
            const equipped = app.userModel.equipment.getSlotInstances(data.heroId).some(value => value !== null && value.uid === data.uid);
            /** 装备操作按钮 */
            const equip = this.views['equip'];
            equip.getChildByName('btn_1').active = !equipped;
            equip.getChildByName('btn_2').active = equipped;
            equip.getChildByName('btn_1').getComponent(Button).interactable = true;
            equip.getChildByName('btn_2').getComponent(Button).interactable = true;
        }
        /** 下一等级费用，满级不展示可支付数值 */
        const cost = app.userModel.equipment.getEnhanceCost(data.uid);
        this.views['main_3'].getChildByName('gold').getComponent(Label).string = cost === null ? '已满级' : `${cost}`;
        /** 强化按钮达到当前品质最高等级后隐藏 */
        const enhanceButton = this.views['main_3'].getChildByName('btnRoot').getChildByName('intensify').getChildByName('btn_1');
        enhanceButton.active = cost !== null;
        enhanceButton.getComponent(Button).interactable = cost !== null;
    }

    /** 分解前展示回收金币，确认前保留装备和金币 */
    private async onDecompose() {
        if (this._ready && 'uid' in this._data && !this._openingDecompose) {
            this._openingDecompose = true;
            try {
                /** 本次确认所对应的独立装备实例 */
                const uid = this._data.uid;
                /** 分解确认弹窗参数 */
                const confirmData: TipsPopUpWindowData = {
                    title: '确认分解',
                    content: '',
                    salvageGold: app.userModel.getEquipmentSalvageGold(uid),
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
            try {
                app.userModel.decomposeEquipment(uid);
            } catch (error) {
                app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.refresh, this);
                console.error('[EquipPopWindow] 装备分解失败', error);
                return;
            }
            this._ready = false;
            this.closeWindow();
        }
    }

    /** 强化成功由统一事件刷新，正常失败只提示 */
    private onEnhance() {
        if (this._ready && 'uid' in this._data) {
            /** 本次同步强化结果 */
            const result = app.userModel.enhanceEquipment(this._data.uid);
            if (result !== 'SUCCESS') {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, result === 'MAX_LEVEL' ? '装备已达到最高等级' : '金币不足')
                    .catch(error => console.error('[EquipPopWindow] 强化提示打开失败', error));
            }
        }
    }
}
