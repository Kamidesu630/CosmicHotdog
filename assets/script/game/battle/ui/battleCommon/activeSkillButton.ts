import { _decorator, Button, Label, Sprite, SpriteFrame } from 'cc';
import { CITY_SUPPORT_ICONS, CitySupportKey } from '../../../citySupportIcons';
import app from '../../../../app';
import { readSkillIconBundle, readSkillIconPath } from '../../../../cfg/skillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleSkillRuntimeConfig } from '../../systems/battleSkillSystem/skill/baseSkillConfig';

const { ccclass } = _decorator;

/** 主动技能按钮初始化数据 */
type ActiveSkillButtonInitData = {
    /** 技能编号 */
    skillId: number;
    /** 异步资源写入有效性判断 */
    isLoadValid: () => boolean;
} & (
    /** 旧技能沿用运行时配置。 */
    { skillRuntimeConfig: BattleSkillRuntimeConfig; supportKey?: never }
    /** 城市支援只传独立显示键。 */
    | { supportKey: CitySupportKey; skillRuntimeConfig?: never }
);

/** 主动技能按钮，负责图标、冷却与可点击状态 */
@ccclass('ActiveSkillButton')
export class ActiveSkillButton extends BaseWindow {
    /** 技能按钮组件 */
    private _button: Button = null;

    /** 技能图标组件 */
    private _iconSprite: Sprite = null;

    /** 冷却遮罩组件 */
    private _cooldownSprite: Sprite = null;

    /** 冷却时间文本 */
    private _timeText: Label = null;

    /** 当前技能编号 */
    private _skillId: number = 0;

    constructor() {
        super();
        this.views['icon'] = null;
        this.views['cooldown'] = null;
        this.views['time'] = null;
        this.views['shade'] = null;
    }

    /** 初始化主动技能按钮 */
    public initUI(data: ActiveSkillButtonInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 读取主动技能初始化数据 */
    private addListener(data: ActiveSkillButtonInitData) {
        this._skillId = data.skillId;
        this._button = this.node.getComponent(Button);
        this._iconSprite = this.views['icon'].getComponent(Sprite);
        this._cooldownSprite = this.views['cooldown'].getComponent(Sprite);
        this._timeText = this.views['time'].getComponent(Label);
        this._timeText.node.active = false;
        this._timeText.string = '';
        this.loadIcon(data);
    }


    /** 获取当前技能编号 */
    public get skillId() {
        return this._skillId;
    }

    /** 刷新主动技能冷却与可点击状态 */
    public refreshCooldown(cooldownProgress: number, cooldownRemaining: number, isAutoCastEnabled: boolean, isAimSessionActive: boolean, isCurrentAimSlot: boolean) {
        this._cooldownSprite.fillRange = -cooldownProgress;
        this._cooldownSprite.node.active = cooldownProgress > 0;
        this.views['shade'].active = cooldownProgress > 0;
        if (cooldownProgress > 0) {
            this._timeText.node.active = true;
            this._timeText.string = this.formatCooldownText(cooldownRemaining);
            this._button.interactable = false;
            return;
        }
        this._timeText.node.active = false;
        this._timeText.string = '';
        if (isAutoCastEnabled) {
            this._button.interactable = false;
            return;
        }
        if (isAimSessionActive) {
            this._button.interactable = isCurrentAimSlot;
            return;
        }
        this._button.interactable = true;
    }

    /** 加载主动技能图标 */
    private async loadIcon(data: ActiveSkillButtonInitData) {
        /** 技能图标资源包名 */
        const bundleName = data.supportKey ? 'lobbyArt' : readSkillIconBundle(data.skillRuntimeConfig);

        /** 技能图标资源路径 */
        const iconPath = data.supportKey ? CITY_SUPPORT_ICONS[data.supportKey] : readSkillIconPath(data.skillRuntimeConfig);

        /** 技能图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundleName,
        );
        if (!data.isLoadValid()) {
            return;
        }
        this._iconSprite.spriteFrame = iconSpriteFrame;
    }

    /** 格式化冷却显示文本 */
    private formatCooldownText(cooldownRemaining: number) {
        if (cooldownRemaining <= 0) {
            return '';
        }
        if (cooldownRemaining >= 10) {
            return `${Math.ceil(cooldownRemaining)}`;
        }
        const displayValue = Math.ceil(cooldownRemaining * 10) / 10;
        return displayValue.toFixed(1);
    }
}
