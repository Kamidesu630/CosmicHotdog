import { _decorator, Animation, instantiate, isValid, Label, Layout, Sprite, SpriteFrame } from 'cc';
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
        this.spawnWindowBg('进阶成功', 'prefab/windowBg').catch(error => console.error('[HeroAdvancePopWindow] 背景加载失败', error));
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
        /** 对应英雄资源配置 */
        const hero = app.heroRuntimeData.getHeroRuntime(data.heroId);
        tasks.push(this.loadSprite(this.views['main_1'].getChildByName('head').getChildByName('icon').getComponent(Sprite), `${hero.headPath}/spriteFrame`, hero.bundle));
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
                `icon/icon_attr_${attributeIcons[attribute.key]}/spriteFrame`, 'common'));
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

    /** 属性统一向下取整，百分比保留单位 */
    private formatValue(value: number, percent: boolean) {
        return `${Math.floor(value)}${percent ? '%' : ''}`;
    }

    /** 异步加载图片，关闭弹窗后不再操作销毁节点 */
    private async loadSprite(sprite: Sprite, path: string, bundle: string) {
        /** 图片资源 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(path, SpriteFrame, bundle);
        if (!isValid(this.node, true)) return;
        sprite.spriteFrame = frame;
    }
}

