import { _decorator, Sprite, SpriteFrame } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { readSkillIconBundle, readSkillIconPath } from '../../../../cfg/prefabSkillRuntimeData';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleSkillPrefabConfigPreview } from '../../systems/battleSkillSystem/skill/baseSkillConfig';

const { ccclass } = _decorator;

/** 被动技能按钮初始化数据 */
interface PassiveSkillButtonInitData {
    /** 技能编号 */
    skillId: number;
    /** 技能预览配置 */
    skillPreview: BattleSkillPrefabConfigPreview;
    /** 是否启用进度条 */
    isProgressEnabled: boolean;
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

    /** 当前技能编号 */
    private _skillId: number = 0;

    /** 是否启用进度条 */
    private _isProgressEnabled: boolean = false;

    constructor() {
        super();
        this.views['icon'] = null;
        this.views['bar'] = null;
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
        this._iconSprite = this.views['icon'].getComponent(Sprite);
        this._progressSprite = this.views['bar'].getComponent(Sprite);
        this.views['bar'].active = this._isProgressEnabled;
        this.loadIcon(data.skillPreview, data.isLoadValid);
        if (!this._isProgressEnabled) {
            return;
        }
        this._progressSprite.fillRange = 0;
        this.loadProgressSprite(data.skillPreview, data.isLoadValid);
        app.notification.on(AppEventType.UPDATE_HERO_PASSIVE_SKILL_PROGRESS_EVENT, this.onPassiveSkillProgressChanged, this);
        this.refreshProgress();
    }

    /** 销毁时解绑被动进度事件 */
    protected onDestroy() {
        super.onDestroy();
        if (!this._isProgressEnabled) {
            return;
        }
        app.notification.off(AppEventType.UPDATE_HERO_PASSIVE_SKILL_PROGRESS_EVENT, this.onPassiveSkillProgressChanged, this);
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
    }

    /** 加载被动技能图标 */
    private async loadIcon(skillPreview: BattleSkillPrefabConfigPreview, isLoadValid: () => boolean) {
        /** 技能图标资源包名 */
        const bundleName = readSkillIconBundle(skillPreview);

        /** 技能图标资源路径 */
        const iconPath = readSkillIconPath(skillPreview);

        /** 技能图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundleName,
        );
        if (!isLoadValid()) {
            return;
        }
        this._iconSprite.spriteFrame = iconSpriteFrame;
    }

    /** 加载被动技能进度条图片 */
    private async loadProgressSprite(skillPreview: BattleSkillPrefabConfigPreview, isLoadValid: () => boolean) {
        /** 技能图标资源包名 */
        const bundleName = readSkillIconBundle(skillPreview);

        /** 技能图标资源路径 */
        const iconPath = readSkillIconPath(skillPreview);

        /** 被动技能进度条图片资源 */
        const progressSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '_bar/spriteFrame',
            SpriteFrame,
            bundleName,
        );
        if (!isLoadValid()) {
            return;
        }
        this._progressSprite.spriteFrame = progressSpriteFrame;
    }
}
