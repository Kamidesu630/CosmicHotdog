import { _decorator, Button, instantiate, Label, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BattleSkillAimController } from './battleSkillAimController';
import { BattleSkillCastMode } from '../systems/battleSkillSystem/battleSkillTypes';
import { StatusIconList } from './statusIconList';
import { HeroStats } from '../../entity/hero/heroStats';

const { ccclass } = _decorator;

interface SkillSlotRuntime {
    /** 技能槽节点 */
    slotNode: Node;
    /** 技能按钮组件 */
    button: Button;
    /** 冷却遮罩组件 */
    cooldownSprite: Sprite;
    /** 冷却时间文本 */
    timeText: Label;
    /** 技能图标组件 */
    iconSprite: Sprite;
    /** 技能编号 */
    skillId: number;
}

@ccclass('BattleCommon')
export class BattleCommon extends BaseWindow {
    /** 金币文本缓存 */
    private _goldText: Label = null;

    /** 经验文本缓存 */
    private _expText: Label = null;

    /** 经验进度条 */
    private _expProgress: Sprite = null;

    /** 等级文本 */
    private _levelText: Label = null;

    /** 金币目标值 */
    private _targetGold: number = 0;

    /** 金币显示值 */
    private _displayGold: number = 0;

    /** 经验目标值 */
    private _targetExp: number = 0;

    /** 经验显示值 */
    private _displayExp: number = 0;

    /** 下一级经验目标值 */
    private _targetNextLevelExp: number = 1;

    /** 下一级经验显示值 */
    private _displayNextLevelExp: number = 1;

    /** 经验条目标进度 */
    private _targetExpProgress: number = 0;

    /** 经验条显示进度 */
    private _displayExpProgress: number = 0;

    /** 当前等级显示值 */
    private _displayLevel: number = 1;

    /** 技能槽运行时列表 */
    private _skillSlotRuntimeList: SkillSlotRuntime[] = [];

    /** 技能槽是否已经完成初始化 */
    private _isSkillSlotInitialized: boolean = false;

    /** 技能图标刷新批次号 */
    private _skillSlotIconLoadVersion: number = 0;

    /** 金币过渡速度 */
    private _goldSmoothSpeed: number = 5;

    /** 经验数字过渡速度 */
    private _expNumberSmoothSpeed: number = 18;

    /** 经验条过渡速度 */
    private _expBarSmoothSpeed: number = 12;

    /** 技能瞄准控制器 */
    private _skillAimController: BattleSkillAimController = null;

    /** 属性状态栏脚本 */
    private _statusIconList: StatusIconList = null;

    /** 武器状态栏脚本 */
    private _weaponIconList: StatusIconList = null;

    /**局内倒计时文本组件*/
    private _timeText: Label = null;

    /** 局内累计时间 */
    private _battleElapsedTime: number = 0;

    /** 当前显示的整秒值 */
    private _displayBattleElapsedSecond: number = -1;

    constructor() {
        super();
        this.views['gold'] = null;
        this.views['exp'] = null;
        this.views['skill'] = null;
        this.views['entrySelect'] = null;
        this.views['statsList'] = null;
        this.views['weaponList'] = null;
        this.views['listBtn'] = null;
        this.views['expand'] = null;
        this.views['battleTime'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI();
        this._skillAimController = new BattleSkillAimController(this.refreshSkillCooldown.bind(this));
        this.addListener();
    }

    public addListener() {
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_EXP_EVENT, this.updateExp, this);
        app.notification.on(AppEventType.TRIGGER_ATTRIBUTE_THREE_EVENT, this.openAttributeThreeWindow, this);
        app.notification.on(AppEventType.TRIGGER_WEAPON_THREE_EVENT, this.openWeaponThreeWindow, this);
        app.notification.on(AppEventType.UPDATE_ENTRY_STATUS_EVENT, this.refreshEntryStatusIconList, this);
        app.notification.on(AppEventType.UPDATE_HERO_SKILL_EVENT, this.refreshHeroSkillDisplay, this);
        this.bindClickEvent(this.views['listBtn'], this.showExtendAttribute);
        this.initStatusIcon();
        if (app.combatData.heroData.stats) {
            this.initSkillSlot();
            void this.refreshWeaponIconList();
        }
        this.updateGold();
        if (app.combatData.heroData.stats) {
            this.updateExp(
                app.combatData.heroData.stats.currentExperience,
                app.combatData.heroData.stats.currentNextLevelExp,
                app.combatData.heroData.stats.currentLevel,
            );
        }
        this.initBattleTime();
    }

    /**初始化状态栏图标*/
    private initStatusIcon() {
        this._statusIconList = this.views['statsList'].addComponent(StatusIconList);
        this._statusIconList.initUI('stats');
        this._weaponIconList = this.views['weaponList'].addComponent(StatusIconList);
        this._weaponIconList.initUI('weapon');
    }

    /** 刷新属性状态栏 */
    private refreshEntryStatusIconList() {
        const heroStats = app.combatData.heroData.stats as HeroStats;
        this._statusIconList.refreshStatusIconList(heroStats);
    }

    /** 更新金币 */
    public updateGold() {
        if (this._goldText == null) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
            this._targetGold = app.userModel.gold;
            this._displayGold = this._targetGold;
            this.refreshGoldText(this._displayGold);
            return;
        }
        this._targetGold = app.userModel.gold;
    }

    /** 更新经验 */
    public updateExp(experience: number, nextLevelExp: number, level: number) {
        if (this._expText == null || this._levelText == null) {
            this._expText = this.views['exp'].getChildByName('txt').getComponent(Label);
            this._levelText = this.views['exp'].getChildByName('level').getComponent(Label);
            this._targetExp = experience;
            this._displayExp = experience;
            this._targetNextLevelExp = nextLevelExp;
            this._displayNextLevelExp = nextLevelExp;
            this._targetExpProgress = this.buildExpProgress(experience, nextLevelExp);
            this._displayExpProgress = this._targetExpProgress;
            this._displayLevel = level;
            this.refreshExpText(this._displayExp, this._displayNextLevelExp);
            this.refreshLevelText(this._displayLevel);
            this.updateExpProgress(this._displayExpProgress);
            return;
        }
        if (level !== this._displayLevel) {
            this._displayLevel = level;
            this.refreshLevelText(level);
            this._displayExp = 0;
            this._displayNextLevelExp = nextLevelExp;
            this._displayExpProgress = 0;
        }
        this._targetExp = experience;
        this._targetNextLevelExp = nextLevelExp;
        this._targetExpProgress = this.buildExpProgress(experience, nextLevelExp);
    }

    /** 更新经验进度条 */
    public updateExpProgress(fillRange: number) {
        if (!this._expProgress) {
            this._expProgress = this.views['exp'].getChildByName('bar').getComponent(Sprite);
            this._expProgress.fillRange = fillRange;
            return;
        }
        this._expProgress.fillRange = fillRange;
    }

    protected update(dt: number): void {
        if (!this._isSkillSlotInitialized && app.combatData.heroData.stats) {
            this.initSkillSlot();
        }
        this.updateBattleTime(dt);
        this.updateGoldTransition(dt);
        this.updateExpTransition(dt);
        this.refreshSkillCooldown();
        this._skillAimController.update(dt);
    }

    /** 初始化局内计时显示 */
    private initBattleTime() {
        this._timeText = this.views['battleTime'].getChildByName('txt').getComponent(Label);
        this._battleElapsedTime = 0;
        this._displayBattleElapsedSecond = -1;
        this.refreshBattleTimeText(0);
    }

    /** 更新局内计时 */
    private updateBattleTime(dt: number) {
        if (this._timeText == null) {
            this.initBattleTime();
        }
        if (!app.commonModel.gameStatus) {
            return;
        }

        this._battleElapsedTime += dt;
        const currentElapsedSecond = Math.floor(this._battleElapsedTime);
        if (currentElapsedSecond === this._displayBattleElapsedSecond) {
            return;
        }

        this.refreshBattleTimeText(currentElapsedSecond);
    }

    /** 刷新局内计时文本 */
    private refreshBattleTimeText(totalSecond: number) {
        const safeTotalSecond = Math.max(0, totalSecond | 0);
        const minute = Math.floor(safeTotalSecond / 60);
        const second = safeTotalSecond % 60;
        this._displayBattleElapsedSecond = safeTotalSecond;
        this._timeText.string = `${this.formatTimeNumber(minute)}:${this.formatTimeNumber(second)}`;
    }

    /** 格式化双位时间数字 */
    private formatTimeNumber(value: number) {
        const safeValue = Math.max(0, value | 0);
        if (safeValue >= 10) {
            return `${safeValue}`;
        }
        return `0${safeValue}`;
    }

    /** 更新金币过渡 */
    private updateGoldTransition(dt: number) {
        if (this._displayGold === this._targetGold) {
            return;
        }

        const nextGold = this.moveDisplayValue(this._displayGold, this._targetGold, dt, this._goldSmoothSpeed);
        if (nextGold === this._displayGold) {
            return;
        }

        this._displayGold = nextGold;
        this.refreshGoldText(this._displayGold);
    }

    /** 更新经验过渡 */
    private updateExpTransition(dt: number) {
        if (this._displayExp !== this._targetExp) {
            this._displayExp = this.moveDisplayValue(this._displayExp, this._targetExp, dt, this._expNumberSmoothSpeed);
        }

        if (this._displayNextLevelExp !== this._targetNextLevelExp) {
            this._displayNextLevelExp = this.moveDisplayValue(this._displayNextLevelExp, this._targetNextLevelExp, dt, this._expNumberSmoothSpeed);
        }

        if (this._displayExpProgress !== this._targetExpProgress) {
            this._displayExpProgress = this.moveDisplayProgress(this._displayExpProgress, this._targetExpProgress, dt, this._expBarSmoothSpeed);
            this.updateExpProgress(this._displayExpProgress);
        }

        if (this._expText) {
            this.refreshExpText(this._displayExp, this._displayNextLevelExp);
        }
    }

    /** 推进整数显示值 */
    private moveDisplayValue(currentValue: number, targetValue: number, dt: number, smoothSpeed: number) {
        if (currentValue === targetValue) {
            return currentValue;
        }

        const distance = targetValue - currentValue;
        let step = Math.ceil(Math.abs(distance) * dt * smoothSpeed);
        if (step < 1) {
            step = 1;
        }
        if (step > Math.abs(distance)) {
            step = Math.abs(distance);
        }

        if (distance > 0) {
            return currentValue + step;
        }
        return currentValue - step;
    }

    /** 推进进度条显示值 */
    private moveDisplayProgress(currentValue: number, targetValue: number, dt: number, smoothSpeed: number) {
        const distance = targetValue - currentValue;
        if (Math.abs(distance) <= 0.001) {
            return targetValue;
        }
        return currentValue + distance * Math.min(1, dt * smoothSpeed);
    }

    /** 刷新金币文本 */
    private refreshGoldText(goldValue: number) {
        this._goldText.string = '' + goldValue;
    }

    /** 刷新经验文本 */
    private refreshExpText(experience: number, nextLevelExp: number) {
        if (nextLevelExp <= 0) {
            this._expText.string = '-/-';
            return;
        }
        this._expText.string = experience + ' / ' + nextLevelExp;
    }

    /** 刷新等级文本 */
    private refreshLevelText(level: number) {
        this._levelText.string = '' + level;
    }

    /** 构建经验进度值 */
    private buildExpProgress(experience: number, nextLevelExp: number) {
        if (nextLevelExp <= 0) {
            return 1;
        }
        const progress = experience / nextLevelExp;
        if (progress < 0) {
            return 0;
        }
        if (progress > 1) {
            return 1;
        }
        return progress;
    }

    /** 初始化技能槽绑定 */
    private initSkillSlot() {
        this._isSkillSlotInitialized = true;
        this._skillSlotIconLoadVersion += 1;
        const currentIconLoadVersion = this._skillSlotIconLoadVersion;
        const manualSkillIdList = this.buildManualSkillIdList(this.readCurrentHeroSkillList());
        this.ensureSkillSlotCount(manualSkillIdList.length);
        const slotNodeList = this.getSkillSlotNodeList();

        this._skillSlotRuntimeList.length = 0;
        this._skillAimController.clearSlotBinding();
        for (let i = 0; i < slotNodeList.length; i++) {
            const slotNode = slotNodeList[i];
            if (i >= manualSkillIdList.length) {
                slotNode.active = false;
                continue;
            }

            const skillId = manualSkillIdList[i];
            const cooldownSprite = slotNode.getChildByName('cooldown').getComponent(Sprite);
            const icon = slotNode.getChildByName('img').getComponent(Sprite);
            const button = slotNode.getComponent(Button);
            const time = slotNode.getChildByName('time').getComponent(Label);
            const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
            slotNode.active = true;
            time.node.active = false;
            time.string = '';
            this.loadSkillSlotIcon(icon, skillRuntime, currentIconLoadVersion);
            this._skillSlotRuntimeList.push({
                slotNode: slotNode,
                button: button,
                cooldownSprite: cooldownSprite,
                timeText: time,
                iconSprite: icon,
                skillId: skillId,
            });
            this._skillAimController.bindSkillSlot(slotNode, skillId);
        }
        this.refreshSkillCooldown();
    }

    /** 刷新英雄技能栏 */
    private refreshHeroSkillDisplay() {
        if (!app.combatData.heroData.stats) {
            return;
        }
        this._skillAimController.destroy();
        this._skillAimController = new BattleSkillAimController(this.refreshSkillCooldown.bind(this));
        this.initSkillSlot();
        void this.refreshWeaponIconList();
    }

    /** 加载技能槽图标 */
    private async loadSkillSlotIcon(iconSprite: Sprite, skillRuntime: { skillId: number, bundle: string, icon: string }, loadVersion: number) {
        /** 技能图标资源包名 */
        const bundleName = skillRuntime.bundle.trim();

        /** 技能图标资源路径 */
        const iconPath = skillRuntime.icon.trim();

        /** 技能图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPath + '/spriteFrame',
            SpriteFrame,
            bundleName,
        );
        if (loadVersion !== this._skillSlotIconLoadVersion) {
            return;
        }
        iconSprite.spriteFrame = iconSpriteFrame;
    }

    /** 按技能数量补齐技能槽节点，模板固定使用 skill_1 */
    private ensureSkillSlotCount(needCount: number) {
        if (needCount <= 0) {
            return;
        }

        /** 技能根节点 */
        const skillRoot = this.views['skill'];
        /** 当前技能槽节点列表 */
        const slotNodeList = this.getSkillSlotNodeList();
        if (slotNodeList.length >= needCount) {
            return;
        }

        /** 技能槽模板节点 */
        const templateNode = skillRoot.getChildByName('skill_1');

        for (let i = slotNodeList.length; i < needCount; i++) {
            /** 新克隆的技能槽节点 */
            const cloneNode = instantiate(templateNode);
            cloneNode.name = `skill_${i + 1}`;
            cloneNode.parent = skillRoot;
        }
    }

    /** 构建手动技能编号列表 */
    private buildManualSkillIdList(useSkillList: number[]) {
        const manualSkillIdList: number[] = [];
        for (let i = 0; i < useSkillList.length; i++) {
            const skillId = useSkillList[i];
            const skillRuntime = app.skillRuntimeData.getSkillRuntime(skillId);
            if (skillRuntime.castMode !== BattleSkillCastMode.MANUAL) {
                continue;
            }
            manualSkillIdList.push(skillId);
        }
        return manualSkillIdList;
    }

    /** 读取当前英雄持有技能列表，为空时回退到英雄模板 */
    private readCurrentHeroSkillList() {
        const currentSkillList = app.combatData.heroData.currentSkillList;
        if (currentSkillList.length > 0) {
            return currentSkillList;
        }
        const heroStats = app.combatData.heroData.stats;
        if (!heroStats) {
            return currentSkillList;
        }
        app.combatData.heroData.currentSkillList = heroStats.heroData.useSkillList.slice();
        return app.combatData.heroData.currentSkillList;
    }

    /** 刷新武器图标栏 */
    private async refreshWeaponIconList() {
        const heroStats = app.combatData.heroData.stats as HeroStats;
        await this._weaponIconList.refreshWeaponIconList(heroStats);
    }

    /** 获取技能槽节点列表 */
    private getSkillSlotNodeList() {
        const skillRoot = this.views['skill'];
        const slotNodeList: Node[] = [];
        for (let i = 0; i < skillRoot.children.length; i++) {
            const child = skillRoot.children[i];
            if (!/^skill_\d+$/.test(child.name)) {
                continue;
            }
            slotNodeList.push(child);
        }
        slotNodeList.sort((left, right) => {
            const leftOrder = Number(left.name.replace('skill_', ''));
            const rightOrder = Number(right.name.replace('skill_', ''));
            return leftOrder - rightOrder;
        });
        return slotNodeList;
    }

    /** 实时刷新技能冷却 */
    public refreshSkillCooldown() {
        const heroNode = app.combatData.heroData.node;
        if (heroNode === null) {
            return;
        }
        for (let i = 0; i < this._skillSlotRuntimeList.length; i++) {
            const skillSlotRuntime = this._skillSlotRuntimeList[i];
            const coolDown = app.combatData.battleSkillSystem.getManualSkillCooldownProgress(heroNode, skillSlotRuntime.skillId);
            const cooldownRemaining = app.combatData.battleSkillSystem.getManualSkillCooldownRemaining(heroNode, skillSlotRuntime.skillId);
            this.updateSkillCoolDown(skillSlotRuntime, coolDown, cooldownRemaining);
        }
    }

    /** 更新可视化技能冷却 */
    public updateSkillCoolDown(skillSlotRuntime: SkillSlotRuntime, coolDown: number, cooldownRemaining: number) {
        skillSlotRuntime.cooldownSprite.fillRange = coolDown;
        if (coolDown > 0) {
            skillSlotRuntime.timeText.node.active = true;
            skillSlotRuntime.timeText.string = this.formatSkillCooldownText(cooldownRemaining);
            skillSlotRuntime.button.interactable = false;
            return;
        }
        skillSlotRuntime.timeText.node.active = false;
        skillSlotRuntime.timeText.string = '';
        if (this._skillAimController.isAiming) {
            skillSlotRuntime.button.interactable = this._skillAimController.isCurrentAimSlot(skillSlotRuntime.slotNode);
            return;
        }
        skillSlotRuntime.button.interactable = true;
    }

    /** 格式化技能冷却显示文本 */
    private formatSkillCooldownText(cooldownRemaining: number) {
        if (cooldownRemaining <= 0) {
            return '';
        }
        if (cooldownRemaining >= 10) {
            return `${Math.ceil(cooldownRemaining)}`;
        }
        const displayValue = Math.ceil(cooldownRemaining * 10) / 10;
        return displayValue.toFixed(1);
    }

    protected onDestroy(): void {
        app.notification.off(AppEventType.UPDATE_ENTRY_STATUS_EVENT, this.refreshEntryStatusIconList, this);
        app.notification.off(AppEventType.TRIGGER_WEAPON_THREE_EVENT, this.openWeaponThreeWindow, this);
        app.notification.off(AppEventType.UPDATE_HERO_SKILL_EVENT, this.refreshHeroSkillDisplay, this);
        if (this._skillAimController !== null) {
            this._skillAimController.destroy();
            this._skillAimController = null;
        }
        super.onDestroy();
    }

    /** 开启属性三选一窗口 */
    public openAttributeThreeWindow() {
        app.uiMgr.showView(AppEventType.GAME_REWARD_THREE_WINDOW,this.views['entrySelect'],2);
    }

    /** 开启武器三选一窗口 */
    public openWeaponThreeWindow() {
        app.uiMgr.showView(AppEventType.GAME_REWARD_THREE_WINDOW, this.views['entrySelect'], 1);
    }

    /**显示扩展属性栏*/
    public showExtendAttribute() {
        const expand = this.views['expand'];
        expand.active = !expand.active;
    }
}
