import { _decorator, Animation, Button, EventTouch, instantiate, Label, Node, ParticleSystem2D, RichText, Sprite, SpriteFrame, UITransform } from 'cc';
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
    /** 根节点按钮组件 */
    private _button: Button = null;
    /** 是否已经触发选择 */
    private _hasSelectTriggered: boolean = false;
    /** 当前是否允许选择 */
    private _isSelectable: boolean = false;
    /** 固定的六个星位，武器卡牌只显示前五个 */
    private _starSlots: Node[] = [];
    private _starLayout: Node = null;

    constructor() {
        super();
        this.views['level'] = null;
        this.views['icon'] = null;
        this.views['txt'] = null;
        this.views['txt_1'] = null;
        this.views['txt_2'] = null;
        this.views['star'] = null;
        this.views['entry'] = null;
        this.views['light'] = null;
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
        this.node.on(Node.EventType.TOUCH_CANCEL, this.onTouchCancel, this);
        // 只在选牌成功后播放强化确认音，避免触摸结束时重复播放。
        this.bindClickEvent(this.node, this.trySelect, false);

        this._animation = this.node.getComponent(Animation);
        this._button = this.node.getComponent(Button);
        this.initializeStarSlots();
        this.setRecommended(false);
    }

    /** 显示推荐标签并播放动画，隐藏时停止动画 */
    public setRecommended(isRecommended: boolean) {
        /** 推荐标签根节点 */
        const tag = this.views['entry'].getChildByName('tag');
        /** 推荐标签动画组件 */
        const animation = tag.getComponent(Animation);
        tag.active = isRecommended;
        if (isRecommended) {
            animation.play();
        }
        else {
            animation.stop();
        }
    }

    /** 触摸取消时仍命中卡牌，则确认选择 */
    private onTouchCancel(event: EventTouch) {
        if (this.node.getComponent(UITransform).hitTest(event.getLocation(), event.windowId)) {
            this.trySelect();
        }
    }

    /** 显示并播放入场动画 */
    public playEnterAnimation() {
        this.node.active = true;
        this._hasSelectTriggered = false;
        this._isSelectable = false;
        this._button.interactable = false;
        this._animation.play('entrySelectStatsIn');
        this._animation.getState('entrySelectStatsIn').sample();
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
        this.updateStarSlots(6, statsEntryCandidate.nextLevel);
        /** 词条运行时数据 */
        const entryRuntime = statsEntryCandidate.entryRuntime;
        this._starLayout.active = !entryRuntime.isInstant && !app.combatData.isEndlessMode;
        if (entryRuntime.isInstant) this.views['entry'].getChildByName('levelTxt').active = false;
        /** 词条等级运行时数据 */
        const entryLevelRuntime = statsEntryCandidate.entryLevelRuntime;
        /** 效果名称文本 */
        const effectNameText = EntrySelectDescBuilder.buildEffectNameText(entryLevelRuntime.effectList);
        /** 当前等级描述文本 */
        const descriptionText = EntrySelectDescBuilder.buildStatsDescription(entryLevelRuntime);
        /** 词条图标与光效资源 */
        const [iconSpriteFrame, lightSpriteFrame] = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(
                entryLevelRuntime.icon + '/spriteFrame',
                SpriteFrame,
                entryLevelRuntime.bundle,
            ),
            this.loadEntryLight(),
        ]);
        if (displayVersion !== this._displayVersion) {
            return;
        }

        /** 新词条标识 */
        const level = this.views['level'].getComponent(Label);
        level.node.active = !entryRuntime.isInstant && statsEntryCandidate.currentLevel <= 0;
        if (level.node.active) {
            level.string = 'New';
        }

        /** 词条图标 */
        const icon = this.views['icon'].getChildByName('mask').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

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
        stats.string = EntrySelectDescBuilder.wrapWeaponDescRichText(descriptionText);
    }

    /** 初始化武器词条卡牌 */
    public async initializeWeaponEntry(weaponEntryCandidate: WeaponEntryCandidate, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        this.updateStarSlots(5, weaponEntryCandidate.nextLevel);
        /** 武器词条运行时数据 */
        const weaponEntryRuntime = weaponEntryCandidate.weaponEntryRuntime;
        /** 武器词条等级运行时数据 */
        const weaponEntryLevelRuntime = weaponEntryCandidate.weaponEntryLevelRuntime;
        /** 词条图标与光效资源 */
        const [iconSpriteFrame, lightSpriteFrame] = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(
                weaponEntryLevelRuntime.icon + '/spriteFrame',
                SpriteFrame,
                weaponEntryLevelRuntime.bundle,
            ),
            weaponEntryRuntime.isAdvance
                ? Promise.resolve(null)
                : this.loadEntryLight(),
        ]);
        if (displayVersion !== this._displayVersion) {
            return;
        }

        /** 新词条或进化标识 */
        const level = this.views['level'].getComponent(Label);
        level.node.active = weaponEntryCandidate.currentLevel <= 0;
        if (level.node.active) {
            level.string = weaponEntryRuntime.isAdvance ? '进化' : 'New';
        }

        /** 词条图标 */
        const icon = this.views['icon'].getChildByName('mask').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        if (!weaponEntryRuntime.isAdvance) {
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
            EntrySelectDescBuilder.buildWeaponDescription(weaponEntryCandidate)
        );
    }

    /** 初始化彩词条卡牌 */
    public async initializeColorAffix(colorAffixRuntime: ColorAffixRuntime, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        this._starLayout.active = false;
        this.views['entry'].getChildByName('levelTxt').active = false;
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            colorAffixRuntime.icon + '/spriteFrame',
            SpriteFrame,
            colorAffixRuntime.bundle,
        );
        if (displayVersion !== this._displayVersion) {
            return;
        }

        /** 彩词条标识 */
        const level = this.views['level'].getComponent(Label);
        level.node.active = true;
        level.string = '彩';
        this.views['icon'].getChildByName('mask').getChildByName('img').getComponent(Sprite).spriteFrame = iconSpriteFrame;
        this.views['txt'].getComponent(Label).string = colorAffixRuntime.name;
        this.views['txt_2'].getComponent(RichText).string = EntrySelectDescBuilder.wrapWeaponDescRichText(
            resolveColorAffixDescription(colorAffixRuntime)
        );
    }

    /** 回收前清理本次展示数据 */
    public resetForRecycle() {
        this._displayVersion += 1;
        this._clickHandler = null;
        this.setRecommended(false);
    }

    /** 准备本次卡牌展示 */
    private prepareDisplay(clickHandler: EntrySelectCardClickHandler) {
        this._displayVersion += 1;
        this._clickHandler = clickHandler;
        this.setRecommended(false);
        return this._displayVersion;
    }

    /** 只在首次初始化时按模板创建六个星位 */
    private initializeStarSlots() {
        if (this._starSlots.length > 0) {
            return;
        }
        const entry = this.views['entry'];
        const layout = entry.getChildByName('layout');
        const template = layout.getChildByName('levelStart');
        this._starLayout = layout;
        this._starSlots.push(template);
        for (let i = 1; i < 6; i++) {
            const slot = instantiate(template);
            layout.addChild(slot);
            this._starSlots.push(slot);
        }
    }

    /** 复用时只更新星位与空星、亮星的显隐 */
    private updateStarSlots(slotCount: number, litCount: number) {
        this.initializeStarSlots();
        /** 无尽以实际等级替代星星，普通模式隐藏等级文本。 */
        const levelText = this.views['entry'].getChildByName('levelTxt');
        levelText.active = app.combatData.isEndlessMode;
        if (app.combatData.isEndlessMode) {
            this._starLayout.active = false;
            levelText.getComponent(Label).string = `Lv.${litCount}`;
            return;
        }
        this._starLayout.active = true;
        for (let i = 0; i < this._starSlots.length; i++) {
            const slot = this._starSlots[i];
            slot.active = i < slotCount;
            slot.getChildByName('empty').active = i >= litCount;
            slot.getChildByName('startLighten').active = i < litCount;
        }
    }

    /** 各等级词条统一使用现有光效 */
    private loadEntryLight() {
        return app.loadResMgr.loadAsset<SpriteFrame>(
            'img/img_battleCommon_stats_light/spriteFrame',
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
        app.audioMgr.playUpgradeEffectClip();
    }

    /** 播放卡牌选中时的粒子特效 */
    private fireStat() {
        const effect = this.views['star'].getComponent(ParticleSystem2D);
        this.views['star'].active = true;
        effect.resetSystem();
    }

}
