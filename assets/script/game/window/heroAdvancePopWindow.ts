import { _decorator, instantiate, isValid, Label, Layout, RichText, Sprite, SpriteFrame } from 'cc';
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
        this.bindClickEvent(this.views['main_3'].getChildByName('confirm').getChildByName('btn_1'), this.closeWindow, true, 'close');
        /** 星星布局 */
        const starLayout = this.views['starLayout'];
        /** 星星模板 */
        const starTemplate = starLayout.getChildByName('star_1');
        for (let index = 0; index < HERO_MAX_STAR; index++) {
            /** 当前星星 */
            const star = index === 0 ? starTemplate : instantiate(starTemplate);
            if (index > 0) starLayout.addChild(star);
            star.getChildByName('img_2').active = index < data.star;
        }
        this.views['main_1'].getChildByName('start').getChildByName('txt').getComponent(Label).string = `角色已进阶至${data.star}星`;
        /** 属性及技能布局 */
        const layout = this.views['main_2'].getChildByName('layout');
        // 当前成长表没有技能变化配置，隐藏技能展示模板。
        layout.getChildByName('stats_2').active = false;
        /** 属性行容器 */
        const attributes = layout.getChildByName('stats_1');
        /** 属性行模板 */
        const template = attributes.getChildByName('content_1');
        template.active = false;
        /** 图标加载任务 */
        const tasks: Promise<unknown>[] = [];
        /** 对应英雄资源配置 */
        const hero = app.heroRuntimeData.getHeroRuntime(data.heroId);
        tasks.push(this.loadSprite(this.views['main_1'].getChildByName('head').getChildByName('icon').getComponent(Sprite), `${hero.headPath}/spriteFrame`, hero.bundle));
        for (const attribute of HERO_STAR_ATTRIBUTES) {
            if (data.growth[attribute.field] === 0) continue;
            /** 本次变化属性行 */
            const row = instantiate(template);
            row.active = true;
            attributes.addChild(row);
            row.getChildByName('txt').getComponent(Label).string = attribute.name;
            /** 进阶前显示值 */
            const oldValue = this.formatValue(data.before.displayAttributes[attribute.key], attribute.percent);
            /** 进阶后显示值 */
            const newValue = this.formatValue(data.after.displayAttributes[attribute.key], attribute.percent);
            row.getChildByName('num').getComponent(RichText).string = `<color=#ffffff>${oldValue}→</color><color=#ff9900>${newValue}</color>`;
            tasks.push(this.loadSprite(row.getChildByName('icon').getComponent(Sprite),
                attribute.key === 'critDamage' ? 'img/icon_equipWindow_6/spriteFrame' : `icon/icon_common_${attribute.icon}_lobby/spriteFrame`,
                attribute.key === 'critDamage' ? 'equipWindow' : 'common'));
        }
        attributes.getComponent(Layout).updateLayout();
        layout.getComponent(Layout).updateLayout();
        Promise.all(tasks).catch(error => console.error('[HeroAdvancePopWindow] 进阶展示资源加载失败', error));
    }

    /** 属性保留两位小数并去掉无意义尾零 */
    private formatValue(value: number, percent: boolean) {
        return `${Number(value.toFixed(2))}${percent ? '%' : ''}`;
    }

    /** 异步加载图片，关闭弹窗后不再操作销毁节点 */
    private async loadSprite(sprite: Sprite, path: string, bundle: string) {
        /** 图片资源 */
        const frame = await app.loadResMgr.loadAsset<SpriteFrame>(path, SpriteFrame, bundle);
        if (!isValid(this.node, true)) return;
        sprite.spriteFrame = frame;
    }
}

