import { _decorator, Animation, Button, Label, ParticleSystem2D, RichText, Sprite, SpriteFrame } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { ColorAffixRuntime, resolveColorAffixDescription } from '../../../../cfg/colorAffixRuntimeData';
import { EntrySelectDescBuilder } from './entrySelectDescBuilder';
import { StatsEntryCandidate, WeaponEntryCandidate } from './entrySelectTypes';

const { ccclass } = _decorator;

/** 词条卡牌点击回调 */
type EntrySelectCardClickHandler = () => boolean | Promise<boolean>;

/** 词条选择卡牌 */
@ccclass('EntrySelectCard')
export class EntrySelectCard extends BaseWindow {
    /** 当前卡牌点击回调 */
    private _clickHandler: EntrySelectCardClickHandler | null = null;
    /** 是否已初始化基础组件缓存 */
    private _isBaseComponentInitialized: boolean = false;
    /** 当前展示版本，用于忽略过期异步资源加载结果 */
    private _displayVersion: number = 0;

    /** 动画组件 */
    private _animation:Animation = null;
    /** 卡牌扫光动画组件 */
    private _lightAnimation: Animation = null;
    /** 根节点按钮组件 */
    private _button: Button = null;
    /** 是否已经触发选择 */
    private _hasSelectTriggered: boolean = false;
    /** 当前是否允许选择 */
    private _isSelectable: boolean = false;
    /** 当前卡牌是否播放五级背景扫光 */
    private _shouldPlayLightEffect: boolean = false;

    constructor() {
        super();
        this.views['level'] = null;
        this.views['img'] = null;
        this.views['txt'] = null;
        this.views['txt_1'] = null;
        this.views['txt_2'] = null;
        this.views['star'] = null;
        this.views['entry'] = null;
        this.views['light'] = null;
        this.views['maskLight'] = null;
    }

    /** 初始化卡牌基础视图和一次性组件缓存 */
    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }
    private addListener() {
        if (this._isBaseComponentInitialized) {
            return;
        }
        this._isBaseComponentInitialized = true;
        this.bindClickEvent(this.node, this.trySelect, true);

        this._animation = this.node.getComponent(Animation);
        this._button = this.node.getComponent(Button);
    }

    /** 显示并播放入场动画 */
    public playEnterAnimation() {
        this.node.active = true;
        this._hasSelectTriggered = false;
        this._isSelectable = false;
        this._button.interactable = false;
        this._animation.play('entrySelectStatsIn');
        this._animation.getState(this._animation.defaultClip.name).sample();
        if (this._shouldPlayLightEffect) {
            this.views['maskLight'].active = true;
            this._lightAnimation.play('entrySelectLight');
        }
    }

    /** 开放卡牌选择 */
    public enableSelect() {
        this._isSelectable = true;
        this._button.interactable = true;
    }

    /** 播放选择动画 */
    public playSelectAnimation() {
        if (this._hasSelectTriggered) {
            return;
        }
        this._hasSelectTriggered = true;
        this._isSelectable = false;
        this._button.interactable = false;
        this._animation.play('entrySelectStatsClick');
    }

    /** 初始化属性词条卡牌 */
    public async initializeStatsEntry(statsEntryCandidate: StatsEntryCandidate, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        this._shouldPlayLightEffect = statsEntryCandidate.nextLevel === 5;
        if (this._shouldPlayLightEffect) {
            this._lightAnimation = this.views['maskLight'].getComponent(Animation);
        }
        /** 词条运行时数据 */
        const entryRuntime = statsEntryCandidate.entryRuntime;
        /** 词条等级运行时数据 */
        const entryLevelRuntime = statsEntryCandidate.entryLevelRuntime;
        /** 效果名称文本 */
        const effectNameText = EntrySelectDescBuilder.buildEffectNameText(entryLevelRuntime.effectList);
        /** 效果数值文本 */
        const effectValueText = EntrySelectDescBuilder.buildEffectValueText(statsEntryCandidate);
        /** 词条图标、等级背景与光效资源 */
        const [iconSpriteFrame, entryBackgroundSpriteFrame, lightSpriteFrame] = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(
                entryLevelRuntime.icon + '/spriteFrame',
                SpriteFrame,
                entryLevelRuntime.bundle,
            ),
            this.loadEntryBackground(statsEntryCandidate.nextLevel),
            this.loadEntryLight(statsEntryCandidate.nextLevel),
        ]);
        if (displayVersion !== this._displayVersion) {
            return;
        }

        /** 词条等级文本 */
        const level = this.views['level'].getComponent(Label);
        level.string = statsEntryCandidate.currentLevel <= 0
            ? 'New'
            : `Lv.${statsEntryCandidate.nextLevel}`;

        /** 词条图标 */
        const icon = this.views['img'].getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        /** 词条等级背景 */
        const entryBackground = this.views['entry'].getComponent(Sprite);
        entryBackground.spriteFrame = entryBackgroundSpriteFrame;

        /** 词条等级光效 */
        const light = this.views['light'].getComponent(Sprite);
        light.spriteFrame = lightSpriteFrame;

        /** 词条名称 */
        const name = this.views['txt'].getComponent(Label);
        name.string = entryRuntime.name;

        /** 变化属性名 */
        const statsName = this.views['txt_1'].getComponent(Label);
        statsName.string = effectNameText;

        /** 变化属性 */
        const stats = this.views['txt_2'].getComponent(RichText);
        stats.string = effectValueText;
    }

    /** 初始化武器词条卡牌 */
    public async initializeWeaponEntry(weaponEntryCandidate: WeaponEntryCandidate, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        /** 武器词条运行时数据 */
        const weaponEntryRuntime = weaponEntryCandidate.weaponEntryRuntime;
        this._shouldPlayLightEffect = !weaponEntryRuntime.isAdvance && weaponEntryCandidate.nextLevel === 5;
        if (this._shouldPlayLightEffect) {
            this._lightAnimation = this.views['maskLight'].getComponent(Animation);
        }
        /** 武器词条等级运行时数据 */
        const weaponEntryLevelRuntime = weaponEntryCandidate.weaponEntryLevelRuntime;
        /** 词条图标、普通武器等级背景与光效资源 */
        const [iconSpriteFrame, entryBackgroundSpriteFrame, lightSpriteFrame] = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(
                weaponEntryLevelRuntime.icon + '/spriteFrame',
                SpriteFrame,
                weaponEntryLevelRuntime.bundle,
            ),
            weaponEntryRuntime.isAdvance
                ? Promise.resolve(null)
                : this.loadEntryBackground(weaponEntryCandidate.nextLevel),
            weaponEntryRuntime.isAdvance
                ? Promise.resolve(null)
                : this.loadEntryLight(weaponEntryCandidate.nextLevel),
        ]);
        if (displayVersion !== this._displayVersion) {
            return;
        }

        /** 词条等级文本 */
        const level = this.views['level'].getComponent(Label);
        if (weaponEntryCandidate.currentLevel <= 0) {
            level.string = weaponEntryRuntime.isAdvance ? '进化' : 'New';
        }
        else {
            level.string = `Lv.${weaponEntryCandidate.nextLevel}`;
        }

        /** 词条图标 */
        const icon = this.views['img'].getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        if (entryBackgroundSpriteFrame !== null) {
            /** 普通武器等级背景 */
            const entryBackground = this.views['entry'].getComponent(Sprite);
            entryBackground.spriteFrame = entryBackgroundSpriteFrame;
            /** 普通武器等级光效 */
            const light = this.views['light'].getComponent(Sprite);
            light.spriteFrame = lightSpriteFrame;
        }

        /** 词条名称 */
        const name = this.views['txt'].getComponent(Label);
        name.string = weaponEntryRuntime.name;

        /** 武器描述文本 */
        const stats = this.views['txt_2'].getComponent(RichText);
        stats.string = EntrySelectDescBuilder.wrapWeaponDescRichText(
            EntrySelectDescBuilder.buildWeaponLevelText(weaponEntryCandidate)
        );
    }

    /** 初始化彩词条卡牌 */
    public async initializeColorAffix(colorAffixRuntime: ColorAffixRuntime, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        this._shouldPlayLightEffect = false;
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            colorAffixRuntime.icon + '/spriteFrame',
            SpriteFrame,
            colorAffixRuntime.bundle,
        );
        if (displayVersion !== this._displayVersion) {
            return;
        }

        this.views['level'].getComponent(Label).string = '彩';
        this.views['img'].getComponent(Sprite).spriteFrame = iconSpriteFrame;
        this.views['txt'].getComponent(Label).string = colorAffixRuntime.name;
        this.views['txt_2'].getComponent(RichText).string = EntrySelectDescBuilder.wrapWeaponDescRichText(
            resolveColorAffixDescription(colorAffixRuntime)
        );
    }

    /** 回收前清理本次展示数据 */
    public resetForRecycle() {
        this._displayVersion += 1;
        this._clickHandler = null;
        if (this._shouldPlayLightEffect) {
            this.views['maskLight'].active = false;
        }
        this._shouldPlayLightEffect = false;
    }

    /** 准备本次卡牌展示 */
    private prepareDisplay(clickHandler: EntrySelectCardClickHandler) {
        this._displayVersion += 1;
        this._clickHandler = clickHandler;
        return this._displayVersion;
    }

    /** 加载词条等级背景 */
    private loadEntryBackground(level: number) {
        return app.loadResMgr.loadAsset<SpriteFrame>(
            `img/img_battleCommon_stats_${level}/spriteFrame`,
            SpriteFrame,
            'battleCommon',
        );
    }

    /** 加载词条等级光效 */
    private loadEntryLight(level: number) {
        /** 六级属性词条使用彩色背景对应光效 */
        const lightName = level === 6
            ? 'img_battleCommon_weapon_light'
            : 'img_battleCommon_stats_light';
        return app.loadResMgr.loadAsset<SpriteFrame>(
            `img/${lightName}/spriteFrame`,
            SpriteFrame,
            'battleCommon',
        );
    }

    /** 响应卡牌选择 */
    public async trySelect() {
        if (!this._isSelectable || this._hasSelectTriggered) {
            return;
        }
        if (this._clickHandler === null) {
            throw new Error(`[EntrySelectCard] 卡牌点击回调不存在: node=${this.node.name}`);
        }

        this._isSelectable = false;
        this._button.interactable = false;
        /** 本次是否成功选取词条 */
        const hasSelected = await this._clickHandler();
        if (!hasSelected) {
            this.enableSelect();
            return;
        }

        this.playSelectAnimation();
        app.audioMgr.playClickClip();
    }

    /**发射粒子特效*/
    private fireStat() {
        const effect = this.views['star'].getComponent(ParticleSystem2D);
        this.views['star'].active = true;
        effect.resetSystem();
    }
}
