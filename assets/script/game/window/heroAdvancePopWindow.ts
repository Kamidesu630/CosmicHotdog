import { _decorator, Animation, instantiate, isValid, Label, Layout, Sprite, SpriteFrame } from 'cc';
import { Color, Node, UITransform } from 'cc';
import { LobbyEquipmentSkin } from './equipPopWindow';
import app from '../../app';
import { HERO_MAX_STAR, HERO_STAR_ATTRIBUTES } from '../../cfg/heroStarGrowthData';
import type { HeroDataSystem } from '../entity/hero/heroDataSystem';
import { CommonPopupWindow } from './commonPopupWindow';

/** 弹窗组件注册器 */
const { ccclass } = _decorator;

/** 已成功进阶的数据快照，避免后续进阶覆盖本次对比 */
export type HeroAdvancePopWindowData = NonNullable<ReturnType<HeroDataSystem['advanceHero']>>;

/** 角色进阶成功弹窗 */
@ccclass('heroAdvancePopWindow')
export class HeroAdvancePopWindow extends CommonPopupWindow {
    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['goldLight'] = null;
        this.views['main_1'] = null;
        this.views['main_2'] = null;
        this.views['main_3'] = null;
        this.views['starLayout'] = null;
    }

    public initUI(data: HeroAdvancePopWindowData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 绑定关闭操作并按本次快照创建展示节点 */
    private addListener(data: HeroAdvancePopWindowData) {
        this.spawnWindowBg('进阶成功', 'prefab/windowBg').then(bg => {
            // 等待背景期间窗口可能已关闭。
            if (bg) return this.styleAdvance(bg);
        }).catch(error => console.error('[HeroAdvancePopWindow] 背景加载失败', error));
        this.views['goldLight'].getComponent(Animation).play();
        app.audioMgr.playGetItemClip();
        this.bindClickEvent(this.views['main_3'].getChildByName('confirm').getChildByName('btn_1'), this.closeWindow, true, 'close');
        /** 星星布局 */
        const starLayout = this.views['starLayout'];
        for (let index = 0; index < HERO_MAX_STAR; index++) {
            /** 当前星星 */
            const star = starLayout.getChildByName(`star_${index + 1}`);
            star.getChildByName('img_2').active = index < data.star;
        }
        this.views['main_1'].getChildByName('start').getChildByName('txt').getComponent(Label).string = `角色已进阶至${data.star}星`;
        /** 属性及技能布局 */
        const layout = this.views['main_2'].getChildByName('list').getChildByName('view').getChildByName('layout');
        /** 技能强化展示模板 */
        const skillTemplate = layout.getChildByName('stats_2');
        skillTemplate.active = false;
        /** 属性行容器 */
        const attributes = layout.getChildByName('stats_1');
        /** 属性行模板 */
        const template = attributes.getChildByName('content_1');
        template.active = false;
        /** 图标加载任务 */
        const tasks: Promise<unknown>[] = [];
        /** 属性图标名称映射，生命恢复沿用生命图标 */
        const attributeIcons = {
            attack: 'attack', maxHp: 'hp', armor: 'defense', moveSpeed: 'move_speed',
            critRate: 'crit_rate', critDamage: 'crit_damage', hpRegen: 'hp',
        };
        /** 与大厅对应的属性图标 */
        const attributeFrames = {
            attack: 'attack', maxHp: 'heart', armor: 'shield', moveSpeed: 'speed',
            critRate: 'crit', critDamage: 'damage', hpRegen: 'heart',
        };
        /** 对应英雄资源配置 */
        const hero = app.heroRuntimeData.getHeroRuntime(data.heroId);
        tasks.push(this.loadSprite(this.views['main_1'].getChildByName('head').getChildByName('icon').getComponent(Sprite),
            `${hero.headPath}/spriteFrame`, hero.bundle, data.heroId === 1 ? 'airborne_face' : data.heroId === 2 ? 'marine_face' : undefined));
        for (const attribute of HERO_STAR_ATTRIBUTES) {
            if (data.growth[attribute.field] === 0) continue;
            /** 进阶前显示值 */
            const oldValue = this.formatValue(data.before.displayAttributes[attribute.key], attribute.percent);
            /** 进阶后显示值 */
            const newValue = this.formatValue(data.after.displayAttributes[attribute.key], attribute.percent);
            // 仅展示取整后发生变化的属性，小数成长仍由角色数据正常累计。
            if (oldValue === newValue) continue;
            /** 本次变化属性行 */
            const row = instantiate(template);
            row.active = true;
            attributes.addChild(row);
            row.getChildByName('txt').getComponent(Label).string = attribute.name;
            row.getChildByName('txt_1').getComponent(Label).string = oldValue;
            row.getChildByName('txt_2').getComponent(Label).string = newValue;
            tasks.push(this.loadSprite(row.getChildByName('icon').getComponent(Sprite),
                `icon/icon_attr_${attributeIcons[attribute.key]}/spriteFrame`, 'common', attributeFrames[attribute.key]));
        }
        for (const upgrade of data.skillUpgrades) {
            /** 本次变化的技能配置 */
            const skill = app.skillRuntimeData.getSkillRuntimeConfig(upgrade.skillId, upgrade.skillLevel);
            /** 当前技能强化展示区 */
            const row = instantiate(skillTemplate);
            row.active = true;
            layout.addChild(row);
            /** 技能标题节点 */
            const title = row.getChildByName('title');
            title.getChildByName('txt').getComponent(Label).string = skill.skillName;
            row.getChildByName('content_1').getChildByName('txt').getComponent(Label).string = upgrade.name;
            row.getChildByName('content_2').getChildByName('txt').getComponent(Label).string = upgrade.desc;
            tasks.push(this.loadSprite(title.getChildByName('icon').getComponent(Sprite), `${skill.iconPath}/spriteFrame`, 'common'));
            row.getComponent(Layout).updateLayout();
        }
        attributes.getComponent(Layout).updateLayout();
        layout.getComponent(Layout).updateLayout();
        Promise.all(tasks).catch(error => console.error('[HeroAdvancePopWindow] 进阶展示资源加载失败', error));
    }

    /** 在原有弹窗实例上装饰星级、属性、真实技能及关闭操作。 */
    private async styleAdvance(bg: Node) {
        /** 当前窗口复用装备页的九切和属性图素 */
        const skin = new LobbyEquipmentSkin();
        for (const sprite of bg.getComponentsInChildren(Sprite)) sprite.spriteFrame = null;
        /** 关闭键保留原始按钮和触摸范围 */
        const close = bg.getChildByPath('close/btn');
        skin.text(close, 'cross', '×', 52).getComponent(Label).color = Color.WHITE;
        await skin.load(['panel', 'title', 'bar', 'avatar', 'star', 'star_off', 'btn_gold', 'btn_dark', 'arrow']);
        if (!isValid(this.node, true) || this.isClosing) return;
        skin.image(bg.getChildByName('bg_2'), 'panel', 680, 924);
        skin.image(bg.getChildByName('title'), 'title', 420, 100);
        bg.getChildByPath('title/titleTxt').getComponent(Label).color = new Color(255, 219, 101);
        skin.image(close.getChildByName('img'), 'btn_dark', 82, 82);
        /** 去除原 70 像素小图在预制体上的额外放大。 */
        const ring = this.views.main_1.getChildByPath('head/bg');
        ring.setScale(1, 1, 1);
        skin.image(ring, 'avatar', 150, 150);
        /** 新头像原始尺寸比旧图大，固定显示直径，避免换帧时遮星。 */
        const portrait = this.views.main_1.getChildByPath('head/icon');
        portrait.getComponent(Sprite).sizeMode = Sprite.SizeMode.CUSTOM;
        portrait.setScale(1, 1, 1);
        portrait.getComponent(UITransform).setContentSize(126, 126);
        for (const star of this.views.starLayout.children) {
            skin.image(star.getChildByName('img_1'), 'star_off', 50, 50);
            skin.image(star.getChildByName('img_2'), 'star', 50, 50);
        }
        this.views.main_1.getChildByPath('start/txt').getComponent(Label).color = Color.WHITE;
        skin.image(this.views.main_2.getChildByName('bigBg'), 'bar', 556, 492);
        /** 比较区域保留预制体滚动与技能模板 */
        const layout = this.views.main_2.getChildByPath('list/view/layout');
        /** 滚动首尾为边框留出空隙 */
        const rows = layout.getComponent(Layout);
        rows.paddingTop = 14;
        rows.paddingBottom = 14;
        rows.updateLayout();
        for (const block of layout.children) {
            /** 区分基础属性与技能标题 */
            const title = block.getChildByName('title');
            skin.image(title.getChildByName('bg'), 'bar', 516, 42);
            /** 标题避开边框与技能图标 */
            const heading = title.getChildByName('txt');
            heading.setPosition(block.name === 'stats_1' ? -229 : -188, 0);
            heading.getComponent(Label).color = new Color(255, 219, 101);
            if (block.name === 'stats_1') {
                for (const row of block.children) {
                    if (row === title) continue;
                    row.getChildByName('txt').getComponent(Label).color = Color.WHITE;
                    row.getChildByName('txt_1').getComponent(Label).color = new Color(205, 223, 241);
                    row.getChildByName('txt_1').setPosition(61, 0);
                    skin.image(row.getChildByName('arrow'), 'arrow', 27, 27);
                    row.getChildByName('arrow').setPosition(98, 0);
                    row.getChildByName('txt_2').setPosition(134, 0);
                    row.getChildByName('txt_2').getComponent(Label).color = new Color(108, 245, 165);
                }
            } else {
                title.getChildByName('icon').setPosition(-229, 0);
                block.getChildByPath('content_1/txt').getComponent(Label).color = Color.WHITE;
                block.getChildByPath('content_2/txt').getComponent(Label).color = new Color(108, 245, 165);
            }
        }
        /** 保留原按钮热区 */
        const confirm = this.views.main_3.getChildByPath('confirm/btn_1/img');
        skin.image(confirm, 'btn_gold', 200, 70);
        confirm.getChildByName('txt').getComponent(Label).enableOutline = false;
        confirm.getChildByName('txt').getComponent(Label).color = new Color(40, 26, 10);
        // 与角色页的技能范围说明一致，不把旧技能升级当作首关支援。
        skin.text(this.views.main_3, 'skillScope', '旧模式专用技能 · 首关不生效', 22).setPosition(0, -64);
    }

    /** 属性统一向下取整，百分比保留单位 */
    private formatValue(value: number, percent: boolean) {
        return `${Math.floor(value)}${percent ? '%' : ''}`;
    }

    /** 异步加载图片，关闭弹窗后不再操作销毁节点 */
    private async loadSprite(sprite: Sprite, path: string, bundle: string, lobbyKey?: string) {
        /** 图片资源 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(lobbyKey ? lobbyKey + '/spriteFrame' : path, SpriteFrame, lobbyKey ? 'lobbyArt' : bundle);
        if (!isValid(this.node, true)) return;
        sprite.spriteFrame = frame;
    }
}

