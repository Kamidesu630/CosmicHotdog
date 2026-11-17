import { _decorator, Animation, instantiate, isValid, Label, Layout, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../app';
import { ItemIcon } from '../common/itemIcon';
import { CommonPopupWindow } from './commonPopupWindow';

/** 弹窗组件注册器 */
const { ccclass } = _decorator;

/** 本次成功强化的等级快照，不持有可变装备实例 */
export interface EquipEnhancePopWindowData {
    /** 装备配置编号 */
    itemId: number;
    /** 强化前等级 */
    beforeLevel: number;
    /** 强化后等级 */
    afterLevel: number;
    /** 本次装备已锁定的初始属性，旧实例缺失时沿用基准 */
    baseValues?: readonly number[];
}

/** 属性名称、图标文件名和显示单位 */
const ATTRIBUTE_VIEWS = {
    attack: { name: '攻击力', icon: 'attack', percent: false },
    armor: { name: '防御力', icon: 'defense', percent: false },
    maxHp: { name: '生命', icon: 'hp', percent: false },
    moveSpeed: { name: '移动速度', icon: 'move_speed', percent: false },
    critRate: { name: '暴击率', icon: 'crit_rate', percent: true },
    critDamage: { name: '暴击伤害', icon: 'crit_damage', percent: true },
};
/** 装备品质名称 */
const GRADE_NAMES = ['普通', '优秀', '稀有', '史诗', '传说'];

/** 展示装备服务计算的整数属性，百分比使用百分点 */
function formatValue(value: number, percent: boolean) {
    return `${Number(value.toFixed(1))}${percent ? '%' : ''}`;
}

/** 装备强化成功对比弹窗，无逐帧更新 */
@ccclass('equipEnhancePopWindow')
export class EquipEnhancePopWindow extends CommonPopupWindow {
    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['goldLight'] = null;
        this.views['item'] = null;
        this.views['name'] = null;
        this.views['main_1'] = null;
        this.views['combat'] = null;
        this.views['config'] = null;
    }

    public initUI(data: EquipEnhancePopWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 按成功快照填充界面，属性与战力共用装备服务的计算规则 */
    private addListener(data: EquipEnhancePopWindowData) {
        // 强化标题由弹窗自带图片展示，装备背景没有通用标题节点。
        this.spawnWindowBg(null, 'prefab/windowEquipBg').catch(error => console.error('[EquipEnhancePopWindow] 背景加载失败', error));
        this.views['goldLight'].getComponent(Animation).play();
        app.audioMgr.playGetItemClip();
        this.bindClickEvent(this.views['config'].getChildByName('btn'), this.closeWindow, true, 'close');
        /** 当前装备静态配置 */
        const row = app.userModel.equipment.getRow(data.itemId);
        this.views['item'].getChildByName('item').getComponent(ItemIcon).initUI({ itemId: data.itemId, enhanceLevel: data.afterLevel });
        /** 装备名称文本节点 */
        const name = this.views['name'].getChildByName('txt');
        /** 品质小框节点 */
        const grade = name.getChildByName('grade');
        name.getComponent(Label).string = row.name;
        grade.getChildByName('txt').getComponent(Label).string = GRADE_NAMES[row.grade - 1];
        this.loadSprite(grade.getComponent(Sprite), `icon/img_item_grade_mini_${row.grade}/spriteFrame`)
            .catch(error => console.error('[EquipEnhancePopWindow] 品质框加载失败', error));
        /** 从主区域同级取得等级栏，避免与物品图标内部的同名等级节点混淆 */
        const level = this.views['main_1'].parent.getChildByName('level');
        level.getChildByName('txt_1').getComponent(Label).string = `+${data.beforeLevel}`;
        level.getChildByName('txt_2').getComponent(Label).string = `+${data.afterLevel}`;
        level.getComponent(Animation).play();
        /** 强化前后独立等级数据，避免后续操作改变本次对比 */
        const before = { itemId: data.itemId, enhanceLevel: data.beforeLevel, baseValues: data.baseValues };
        /** 强化后的等级数据 */
        const after = { itemId: data.itemId, enhanceLevel: data.afterLevel, baseValues: data.baseValues };
        /** 强化前属性，配置顺序与强化后保持一致 */
        const beforeAttributes = app.userModel.equipment.getItemAttributes(before);
        /** 强化后属性 */
        const afterAttributes = app.userModel.equipment.getItemAttributes(after);
        /** 属性布局节点 */
        const layout = this.views['main_1'].getChildByName('layout');
        /** 基础属性容器 */
        const attributes = layout.getChildByName('baseAttr');
        /** 隐藏的属性行克隆模板 */
        const template = attributes.getChildByName('content_1');
        template.active = false;
        for (let index = 0; index < afterAttributes.length; index++) {
            /** 当前强化后属性 */
            const attribute = afterAttributes[index];
            /** 本次需要展示的属性行 */
            const attributeRow = instantiate(template);
            attributes.addChild(attributeRow);
            attributeRow.active = true;
            /** 当前属性的显示信息 */
            const display = ATTRIBUTE_VIEWS[attribute.key];
            /** 强化前属性值 */
            const beforeValue = beforeAttributes[index].value;
            /** 属性内容位于动画控制的遮罩节点内 */
            const mask = attributeRow.getChildByName('mask');
            mask.getChildByName('txt').getComponent(Label).string = display.name;
            mask.getChildByName('num_1').getComponent(Label).string = formatValue(beforeValue, display.percent);
            mask.getChildByName('num_2').getComponent(Label).string = `${formatValue(attribute.value, display.percent)}（+${formatValue(attribute.value - beforeValue, display.percent)}）`;
            this.loadSprite(mask.getChildByName('icon').getComponent(Sprite), `icon/icon_attr_${display.icon}/spriteFrame`)
                .catch(error => console.error('[EquipEnhancePopWindow] 属性图标加载失败', error));
            attributeRow.getComponent(Animation).play();
        }
        attributes.getComponent(Layout).updateLayout();
        layout.getComponent(Layout).updateLayout();
        // 属性布局完成后同步背景高度，并额外延长20。
        this.views['main_1'].getChildByName('bg').getComponent(UITransform).height = layout.getComponent(UITransform).height + 20;
        /** 单件装备强化前战力 */
        const beforePower = app.userModel.equipment.getItemPower(before).totalPower;
        /** 单件装备强化后战力 */
        const afterPower = app.userModel.equipment.getItemPower(after).totalPower;
        this.views['combat'].getChildByName('icon').getChildByName('title').getChildByName('num_1').getComponent(Label).string = `${beforePower}`;
        this.views['combat'].getChildByName('num_2').getComponent(Label).string = `${afterPower}（+${afterPower - beforePower}）`;
        this.views['combat'].getComponent(Animation).play();
    }

    /** 加载通用分包图片，异步加载期间关闭弹窗后不再访问销毁节点 */
    private async loadSprite(sprite: Sprite, path: string) {
        /** 当前展示图片 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(path, SpriteFrame, 'common');
        if (isValid(this.node, true)) sprite.spriteFrame = frame;
    }
}
