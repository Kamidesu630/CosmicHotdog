import { _decorator, Animation, Color, instantiate, isValid, Label, Layout, Sprite, SpriteFrame, UITransform } from 'cc';
import app from '../../app';
import { ItemIcon } from '../common/itemIcon';
import { CommonPopupWindow } from './commonPopupWindow';
import type { LobbyEquipmentSkin } from './equipPopWindow';

/** 弹窗组件注册器 */
const { ccclass } = _decorator;

/** 本次成功强化的等级快照，不持有可变装备实例 */
export interface EquipEnhancePopWindowData {
    /** 仅由局外装备页传入已加载的皮肤。 */
    skin?: LobbyEquipmentSkin;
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
        this.spawnWindowBg(null, 'prefab/windowEquipBg').then(background => {
            if (data.skin && background && isValid(this.node, true)) data.skin.background(background, 790);
        }).catch(error => console.error('[EquipEnhancePopWindow] 背景加载失败', error));
        if (data.skin) this.decorateResult(data.skin);
        else this.views['goldLight'].getComponent(Animation).play();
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
            if (data.skin) {
                /** 同一属性与装备详情使用同一图标，数值按左右两列避让箭头。 */
                const key = data.skin.attributes[attribute.key];
                data.skin.image(mask.getChildByName('icon'), key, 48, 48);
                data.skin.image(mask.getChildByName('bg'), 'tag_bg', 504, 41);
                // 原动画将前值位置写回 x=0，使用右锚点固定数字右缘。
                const previous = mask.getChildByName('num_1');
                previous.getComponent(UITransform).setAnchorPoint(1, 0.5);
                previous.getComponent(Label).fontSize = 23;
                mask.getChildByName('arrow').setPosition(30, -23);
                data.skin.image(mask.getChildByName('arrow'), 'arrow', 26, 26);
                /** 限制极长的小数和百分号组合，避开动画箭头。 */
                const next = mask.getChildByName('num_2').getComponent(Label);
                next.fontSize = 23;
                next.overflow = Label.Overflow.SHRINK;
                next.enableWrapText = false;
                next.node.getComponent(UITransform).setContentSize(181, 48);
            } else this.loadSprite(mask.getChildByName('icon').getComponent(Sprite), `icon/icon_attr_${display.icon}/spriteFrame`)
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

    /** 原属性动画仍控制遮罩，沿用等级、战力和确认回调。 */
    private decorateResult(skin: LobbyEquipmentSkin) {
        this.views['goldLight'].active = false;
        this.node.getChildByName('bg_2').active = false;
        this.node.getChildByName('particle').active = false;
        /** 强化标题用动态文字替代烘字。 */
        const title = this.node.getChildByName('title');
        title.setPosition(0, 377);
        title.getChildByName('txt').active = false;
        skin.image(title.getChildByName('img'), 'title', 420, 100);
        skin.text(title, 'resultTitle', '强化成功', 34);
        this.views['item'].getChildByName('bg').active = false;
        /** 强化前后等级 */
        const level = this.node.getChildByName('level');
        skin.image(level.getChildByName('level'), 'tag_bg', 335, 58);
        skin.image(level.getChildByName('arrow'), 'arrow', 32, 32);
        /** 保留原布局和逐行增长的高度。 */
        const main = this.views['main_1'];
        skin.image(main.getChildByName('bg'), 'tag_bg', 532, 107);
        skin.image(main.getChildByPath('layout/baseAttr/title/img'), 'star', 24, 24);
        /** 单件战力区与原确定热区分离。 */
        const combat = this.views['combat'];
        combat.setPosition(0, -187);
        skin.image(combat.getChildByName('bg'), 'tag_bg', 536, 65);
        skin.image(combat.getChildByName('arrow'), 'arrow', 32, 32);
        this.views['config'].setPosition(0, -302);
        /** 结果确认按钮 */
        const button = this.views['config'].getChildByName('btn');
        skin.image(button.getChildByName('img'), 'btn_gold', 281, 82);
        /** 深色确认文字 */
        const label = button.getComponentInChildren(Label);
        label.enableOutline = false;
        label.color = new Color(40, 26, 10);
    }

    /** 加载通用分包图片，异步加载期间关闭弹窗后不再访问销毁节点 */
    private async loadSprite(sprite: Sprite, path: string) {
        /** 当前展示图片 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(path, SpriteFrame, 'common');
        if (isValid(this.node, true)) sprite.spriteFrame = frame;
    }
}
