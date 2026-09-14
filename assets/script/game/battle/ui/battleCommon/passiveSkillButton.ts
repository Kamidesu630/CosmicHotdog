import { _decorator, Animation, Color, Label, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { readSkillIconBundle, readSkillIconPath } from '../../../../cfg/skillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleSkillRuntimeConfig } from '../../systems/battleSkillSystem/skill/baseSkillConfig';

const { ccclass } = _decorator;

/** 被动技能充能期间的进度条颜色 */
const PASSIVE_SKILL_PROGRESS_CHARGING_COLOR = new Color(170, 170, 170, 255);

/** 被动技能充能满盈后的进度条颜色 */
const PASSIVE_SKILL_PROGRESS_FULL_COLOR = new Color(255, 255, 255, 255);

/** 被动技能触发光效显示时长 */
const PASSIVE_SKILL_TRIGGER_EFFECT_DURATION = 0.5;

/** 被动技能按钮初始化数据 */
interface PassiveSkillButtonInitData {
    /** 技能编号 */
    skillId: number;
    /** 技能运行时配置 */
    skillRuntimeConfig: BattleSkillRuntimeConfig;
    /** 是否启用进度条 */
    isProgressEnabled: boolean;
    /** 是否启用进度数值文本 */
    isProgressTextEnabled: boolean;
    /** 异步资源写入有效性判断 */
    isLoadValid: () => boolean;
}

/** 被动技能按钮，负责图标与自定义进度条 */
@ccclass('PassiveSkillButton')
export class PassiveSkillButton extends BaseWindow {
    /** 技能图标组件 */
    private _iconSprite: Sprite = null;

    /** 进度条图片组件 */
    private _progressSprite: Sprite = null;

    /** 进度数值文本组件 */
    private _progressLabel: Label = null;

    /** 满盈光效节点 */
    private _lightNode: Node = null;

    /** 满盈光效动画组件 */
    private _lightAnimation: Animation = null;

    /** 当前技能编号 */
    private _skillId: number = 0;

    /** 是否启用进度条 */
    private _isProgressEnabled: boolean = false;

    /** 是否启用进度数值文本 */
    private _isProgressTextEnabled: boolean = false;

    /** 上一次刷新时是否处于满盈状态 */
    private _isProgressFull: boolean = false;

    /** 当前是否正在播放触发光效 */
    private _isTriggerEffectActive: boolean = false;

    constructor() {
        super();
        this.views['icon'] = null;
        this.views['bar'] = null;
        this.views['num'] = null;
        this.views['light'] = null;
    }

    /** 初始化被动技能按钮 */
    public initUI(data: PassiveSkillButtonInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 读取被动技能初始化数据 */
    private addListener(data: PassiveSkillButtonInitData) {
        this._skillId = data.skillId;
        this._isProgressEnabled = data.isProgressEnabled;
        this._isProgressTextEnabled = data.isProgressTextEnabled;
        this._iconSprite = this.views['icon'].getComponent(Sprite);
        this._progressSprite = this.views['bar'].getComponent(Sprite);
        this._progressLabel = this.views['num'].getComponent(Label);
        this._lightNode = this.views['light'];
        this._lightAnimation = this._lightNode.getComponent(Animation);
        this.views['bar'].active = this._isProgressEnabled;
        this.views['num'].active = this._isProgressEnabled && this._isProgressTextEnabled;
        this._lightNode.active = false;
        this.loadIcon(data.skillRuntimeConfig, data.isLoadValid);
        app.notification.on(AppEventType.PLAY_HERO_PASSIVE_SKILL_TRIGGER_EFFECT_EVENT, this.onPassiveSkillTriggered, this);
        if (!this._isProgressEnabled) {
            return;
        }
        this._progressSprite.fillRange = 0;
        this._progressSprite.color = PASSIVE_SKILL_PROGRESS_CHARGING_COLOR;
        this.loadProgressSprite(data.skillRuntimeConfig, data.isLoadValid);
        app.notification.on(AppEventType.UPDATE_HERO_PASSIVE_SKILL_PROGRESS_EVENT, this.onPassiveSkillProgressChanged, this);
        this.refreshProgress();
    }

    /** 接收指定被动技能的触发反馈 */
    private onPassiveSkillTriggered(skillId: number) {
        if (skillId !== this._skillId) {
            return;
        }
        this._isTriggerEffectActive = true;
        this._lightNode.active = true;
        this._lightAnimation.play();
        this.unschedule(this.hideTriggerEffectLight);
        this.scheduleOnce(this.hideTriggerEffectLight, PASSIVE_SKILL_TRIGGER_EFFECT_DURATION);
    }

    /** 接收指定被动技能的进度变更 */
    private onPassiveSkillProgressChanged(skillId: number) {
        if (skillId !== this._skillId) {
            return;
        }
        this.refreshProgress();
    }

    /** 刷新当前被动技能进度 */
    private refreshProgress() {
        const heroNode = app.combatData.heroData.node;
        const progress = app.combatData.battleSkillSystem.getHeroPassiveSkillHudProgress(heroNode, this._skillId);
        this._progressSprite.fillRange = progress;
        if (this._isProgressTextEnabled) {
            this._progressLabel.string = app.combatData.battleSkillSystem.getHeroPassiveSkillHudProgressText(heroNode, this._skillId);
        }
        this.refreshProgressVisual(progress);
    }

    /** 加载被动技能图标 */
    private async loadIcon(skillRuntimeConfig: BattleSkillRuntimeConfig, isLoadValid: () => boolean) {
        /** 技能图标资源包名 */
        const bundleName = readSkillIconBundle(skillRuntimeConfig);

        /** 技能图标资源路径 */
        const iconPath = readSkillIconPath(skillRuntimeConfig);

        /** 开启进度条时使用进度条专用图标，避免与填充层纹理重复 */
        const displayIconPath = this._isProgressEnabled ? iconPath + '_bar' : iconPath;

        /** 技能图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            displayIconPath + '/spriteFrame',
            SpriteFrame,
            bundleName,
        );
        if (!isLoadValid()) {
            return;
        }
        this._iconSprite.spriteFrame = iconSpriteFrame;
    }

    /** 加载被动技能进度条图片 */
    private async loadProgressSprite(skillRuntimeConfig: BattleSkillRuntimeConfig, isLoadValid: () => boolean) {
        /** 技能图标资源包名 */
        const bundleName = readSkillIconBundle(skillRuntimeConfig);

        /** 技能图标资源路径 */
        const iconPath = readSkillIconPath(skillRuntimeConfig);

        /** 被动技能进度条图片资源 */
        const progressSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundleName,
        );
        if (!isLoadValid()) {
            return;
        }
        this._progressSprite.spriteFrame = progressSpriteFrame;
    }
    /** 刷新被动技能充能视觉状态 */
    private refreshProgressVisual(progress: number) {
        const isProgressFull = progress >= 1;
        if (isProgressFull) {
            this._progressSprite.color = PASSIVE_SKILL_PROGRESS_FULL_COLOR;
            this._lightNode.active = true;
            if (!this._isProgressFull) {
                this._lightAnimation.play();
            }
        }
        else {
            this._progressSprite.color = PASSIVE_SKILL_PROGRESS_CHARGING_COLOR;
            if (!this._isTriggerEffectActive) {
                this._lightNode.active = false;
            }
        }
        this._isProgressFull = isProgressFull;
    }

    /** 隐藏被动技能触发光效 */
    private hideTriggerEffectLight() {
        this._isTriggerEffectActive = false;
        if (this._isProgressFull) {
            return;
        }
        this._lightNode.active = false;
    }
}
