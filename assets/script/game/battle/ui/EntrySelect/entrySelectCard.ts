import { _decorator, Label, Node, RichText, Sprite, SpriteFrame } from 'cc';
import app from '../../../../app';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { ColorAffixRuntime, resolveColorAffixDescription } from '../../../../cfg/colorAffixRuntimeData';
import { EntrySelectDescBuilder } from './entrySelectDescBuilder';
import { StatsEntryCandidate, WeaponEntryCandidate } from './entrySelectTypes';

const { ccclass } = _decorator;

/** 词条卡牌点击回调 */
type EntrySelectCardClickHandler = () => void;

/** 词条选择卡牌 */
@ccclass('EntrySelectCard')
export class EntrySelectCard extends BaseWindow {
    /** 卡牌内容节点 */
    private _contentNode: Node = null;
    /** 当前卡牌点击回调 */
    private _clickHandler: EntrySelectCardClickHandler | null = null;
    /** 是否已经绑定点击事件 */
    private _isClickEventBound: boolean = false;
    /** 当前展示版本，用于忽略过期异步资源加载结果 */
    private _displayVersion: number = 0;

    /** 初始化卡牌基础视图和一次性点击事件 */
    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }
    private addListener() {
        if (this._contentNode === null) {
            this._contentNode = this.node.getChildByName('content');
        }
        if (this._isClickEventBound) {
            return;
        }
        this.node.on(Node.EventType.TOUCH_END, this.onClickCard, this);
        this._isClickEventBound = true;
    }

    /** 初始化属性词条卡牌 */
    public async initializeStatsEntry(statsEntryCandidate: StatsEntryCandidate, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        /** 词条运行时数据 */
        const entryRuntime = statsEntryCandidate.entryRuntime;
        /** 词条等级运行时数据 */
        const entryLevelRuntime = statsEntryCandidate.entryLevelRuntime;
        /** 效果名称文本 */
        const effectNameText = EntrySelectDescBuilder.buildEffectNameText(entryLevelRuntime.effectList);
        /** 效果数值文本 */
        const effectValueText = EntrySelectDescBuilder.buildEffectValueText(statsEntryCandidate);
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            entryLevelRuntime.icon + '/spriteFrame',
            SpriteFrame,
            entryLevelRuntime.bundle,
        );
        if (displayVersion !== this._displayVersion) {
            return;
        }

        /** 词条等级文本 */
        const level = this._contentNode.getChildByName('level').getComponent(Label);
        level.string = statsEntryCandidate.currentLevel <= 0
            ? 'New'
            : `Lv.${statsEntryCandidate.nextLevel}`;

        /** 词条图标 */
        const icon = this._contentNode.getChildByName('icon').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        /** 词条名称 */
        const name = this._contentNode.getChildByName('txt').getComponent(Label);
        name.string = entryRuntime.name;

        /** 变化属性名 */
        const statsName = this._contentNode.getChildByName('txt_1').getComponent(Label);
        statsName.string = effectNameText;

        /** 变化属性 */
        const stats = this._contentNode.getChildByName('txt_2').getComponent(RichText);
        stats.string = effectValueText;
    }

    /** 初始化武器词条卡牌 */
    public async initializeWeaponEntry(weaponEntryCandidate: WeaponEntryCandidate, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        /** 武器词条运行时数据 */
        const weaponEntryRuntime = weaponEntryCandidate.weaponEntryRuntime;
        /** 武器词条等级运行时数据 */
        const weaponEntryLevelRuntime = weaponEntryCandidate.weaponEntryLevelRuntime;
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            weaponEntryLevelRuntime.icon + '/spriteFrame',
            SpriteFrame,
            weaponEntryLevelRuntime.bundle,
        );
        if (displayVersion !== this._displayVersion) {
            return;
        }

        /** 词条等级文本 */
        const level = this._contentNode.getChildByName('level').getComponent(Label);
        if (weaponEntryCandidate.currentLevel <= 0) {
            level.string = weaponEntryRuntime.isAdvance ? '进化' : 'New';
        }
        else {
            level.string = `Lv.${weaponEntryCandidate.nextLevel}`;
        }

        /** 词条图标 */
        const icon = this._contentNode.getChildByName('icon').getChildByName('mask').getChildByName('img').getComponent(Sprite);
        icon.spriteFrame = iconSpriteFrame;

        /** 词条名称 */
        const name = this._contentNode.getChildByName('txt').getComponent(Label);
        name.string = weaponEntryRuntime.name;

        /** 武器描述文本 */
        const stats = this._contentNode.getChildByName('txt_2').getComponent(RichText);
        stats.string = EntrySelectDescBuilder.wrapWeaponDescRichText(
            EntrySelectDescBuilder.buildWeaponLevelText(weaponEntryCandidate)
        );
    }

    /** 初始化彩词条卡牌 */
    public async initializeColorAffix(colorAffixRuntime: ColorAffixRuntime, clickHandler: EntrySelectCardClickHandler) {
        /** 本次展示版本 */
        const displayVersion = this.prepareDisplay(clickHandler);
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            colorAffixRuntime.icon + '/spriteFrame',
            SpriteFrame,
            colorAffixRuntime.bundle,
        );
        if (displayVersion !== this._displayVersion) {
            return;
        }

        this._contentNode.getChildByName('level').getComponent(Label).string = '彩';
        this._contentNode.getChildByName('icon').getChildByName('mask').getChildByName('img').getComponent(Sprite).spriteFrame = iconSpriteFrame;
        this._contentNode.getChildByName('txt').getComponent(Label).string = colorAffixRuntime.name;
        this._contentNode.getChildByName('txt_2').getComponent(RichText).string = EntrySelectDescBuilder.wrapWeaponDescRichText(
            resolveColorAffixDescription(colorAffixRuntime)
        );
    }

    /** 回收前清理本次展示数据 */
    public resetForRecycle() {
        this._displayVersion += 1;
        this._clickHandler = null;
    }

    /** 准备本次卡牌展示 */
    private prepareDisplay(clickHandler: EntrySelectCardClickHandler) {
        this._displayVersion += 1;
        this._clickHandler = clickHandler;
        return this._displayVersion;
    }

    /** 响应卡牌点击 */
    private onClickCard() {
        if (this._clickHandler === null) {
            throw new Error(`[EntrySelectCard] 卡牌点击回调不存在: node=${this.node.name}`);
        }
        this._clickHandler();
        app.audioMgr.playClickClip();
    }
}
