import { Button, EventTouch, instantiate, Label, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../../../app';
import { readSkillCastMode, readSkillIconBundle, readSkillIconPath } from '../../../../cfg/prefabSkillRuntimeData';
import { BattleSkillCastMode, BattleSkillPrefabConfigPreview } from '../../systems/battleSkillSystem/skill/baseSkillConfig';
import { BattleSkillAimController } from './battleSkillAimController';

/** 技能槽运行时数据 */
interface SkillSlotRuntime {
    /** 技能槽节点 */
    slotNode: Node;
    /** 技能按钮组件 */
    button: Button;
    /** 冷却遮罩组件 */
    cooldownSprite: Sprite;
    /** 冷却时间文本 */
    timeText: Label;
    /** 技能编号 */
    skillId: number;
}

/** 自动施法按钮运行时数据 */
interface AutoAttackButtonRuntime {
    /** 按钮节点 */
    buttonNode: Node;
    /** 按钮组件 */
    button: Button;
    /** 状态文本 */
    stateText: Label;
    /** 对应主动技能槽位下标 */
    skillSlotIndex: number;
}

/** 战斗技能面板 */
export class SkillPanel {
    /** 技能根节点 */
    private _skillRoot: Node;

    /** 技能瞄准触摸节点 */
    private _aimTouchNode: Node;

    /** 技能槽运行时列表 */
    private _skillSlotRuntimeList: SkillSlotRuntime[] = [];

    /** 技能槽是否已经完成初始化 */
    private _isSkillSlotInitialized: boolean = false;

    /** 技能图标刷新批次号 */
    private _skillSlotIconLoadVersion: number = 0;

    /** 技能瞄准控制器 */
    private _skillAimController: BattleSkillAimController = null;

    /** 自动施法按钮列表 */
    private _autoAttackButtonRuntimeList: AutoAttackButtonRuntime[] = [];

    constructor(skillRoot: Node, aimTouchNode: Node, autoAttackNode: Node) {
        this._skillRoot = skillRoot;
        this._aimTouchNode = aimTouchNode;
        this._skillAimController = new BattleSkillAimController(
            this.refreshSkillCooldown.bind(this),
            this._aimTouchNode,
        );
        this.initAutoAttackButton(autoAttackNode);
    }

    /** 初始化技能面板 */
    public init() {
        if (!app.combatData.heroData.stats) {
            return;
        }
        this.initSkillSlot();
    }

    /** 逐帧刷新技能面板 */
    public tick(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (!this._isSkillSlotInitialized) {
            if (app.combatData.heroData.stats) {
                this.initSkillSlot();
            }
        }
        this.refreshSkillCooldown();
        this._skillAimController.update(dt);
    }

    /** 刷新英雄技能栏 */
    public refreshHeroSkillDisplay() {
        if (!app.combatData.heroData.stats) {
            return;
        }
        this._skillAimController.destroy();
        this._skillAimController = new BattleSkillAimController(
            this.refreshSkillCooldown.bind(this),
            this._aimTouchNode,
        );
        this.initSkillSlot();
    }

    /** 销毁技能面板 */
    public destroy() {
        if (this._skillAimController === null) {
            return;
        }
        this._skillAimController.destroy();
        this._skillAimController = null;
        this.unbindAutoAttackButtonEvent();
    }

    /** 被外部高优先级界面打断当前技能瞄准 */
    public cancelAimSessionByExternalPause() {
        this._skillAimController.cancelAimSessionByExternalPause();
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
            const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(skillId);
            slotNode.active = true;
            time.node.active = false;
            time.string = '';
            this.loadSkillSlotIcon(icon, skillPreview, currentIconLoadVersion);
            this._skillSlotRuntimeList.push({
                slotNode: slotNode,
                button: button,
                cooldownSprite: cooldownSprite,
                timeText: time,
                skillId: skillId,
            });
            this._skillAimController.bindSkillSlot(slotNode, skillId);
        }
        this.refreshSkillCooldown();
        this.refreshAutoAttackButtonState();
    }

    /** 加载技能槽图标 */
    private async loadSkillSlotIcon(iconSprite: Sprite, skillPreview: BattleSkillPrefabConfigPreview, loadVersion: number) {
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

        /** 当前技能槽节点列表 */
        const slotNodeList = this.getSkillSlotNodeList();
        if (slotNodeList.length >= needCount) {
            return;
        }

        /** 技能槽模板节点 */
        const templateNode = this._skillRoot.getChildByName('skill_1');

        for (let i = slotNodeList.length; i < needCount; i++) {
            /** 新克隆的技能槽节点 */
            const cloneNode = instantiate(templateNode);
            cloneNode.name = `skill_${i + 1}`;
            cloneNode.parent = this._skillRoot;
        }
    }

    /** 构建手动技能编号列表 */
    private buildManualSkillIdList(useSkillList: number[]) {
        const manualSkillIdList: number[] = [];
        for (let i = 0; i < useSkillList.length; i++) {
            const skillId = useSkillList[i];
            const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(skillId);
            if (readSkillCastMode(skillPreview) !== BattleSkillCastMode.MANUAL) {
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
        const skillIdList: number[] = [];
        for (let i = 0; i < heroStats.heroData.useSkillList.length; i++) {
            const skillId = heroStats.heroData.useSkillList[i];
            const weaponEntryRuntime = app.weaponEntryRuntimeData.findWeaponEntryRuntimeBySkillId(skillId);
            if (weaponEntryRuntime !== null) {
                continue;
            }
            skillIdList.push(skillId);
        }
        const heroWeapon = app.combatData.heroData.weapon;
        if (heroWeapon !== null) {
            const weaponSkillIdList = heroWeapon.getOwnedWeaponSkillIdList();
            for (let i = 0; i < weaponSkillIdList.length; i++) {
                skillIdList.push(weaponSkillIdList[i]);
            }
        }
        app.combatData.heroData.currentSkillList = skillIdList;
        return app.combatData.heroData.currentSkillList;
    }

    /** 获取技能槽节点列表 */
    private getSkillSlotNodeList() {
        const slotNodeList: Node[] = [];
        for (let i = 0; i < this._skillRoot.children.length; i++) {
            const child = this._skillRoot.children[i];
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
    private refreshSkillCooldown() {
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
        this.refreshAutoAttackButtonState();
    }

    /** 初始化自动施法按钮与技能槽的固定映射 */
    private initAutoAttackButton(autoAttackNode: Node) {
        for (let i = 0; i < 2; i++) {
            /** 当前自动施法按钮节点 */
            const buttonNode = autoAttackNode.getChildByName(`btn_${i + 1}`);
            /** 当前自动施法按钮组件 */
            const button = buttonNode.getComponent(Button);
            /** 当前自动施法状态文本 */
            const stateText = buttonNode.getChildByName('img').getChildByName('Label').getComponent(Label);
            const buttonRuntime: AutoAttackButtonRuntime = {
                buttonNode: buttonNode,
                button: button,
                stateText: stateText,
                skillSlotIndex: i,
            };
            this._autoAttackButtonRuntimeList.push(buttonRuntime);
            buttonNode.on(Node.EventType.TOUCH_END, this.onAutoAttackButtonTouchEnd, this);
            buttonNode.active = false;
        }
    }

    /** 解绑自动施法按钮事件 */
    private unbindAutoAttackButtonEvent() {
        for (let i = 0; i < this._autoAttackButtonRuntimeList.length; i++) {
            const buttonRuntime = this._autoAttackButtonRuntimeList[i];
            buttonRuntime.buttonNode.off(Node.EventType.TOUCH_END, this.onAutoAttackButtonTouchEnd, this);
        }
        this._autoAttackButtonRuntimeList.length = 0;
    }

    /** 点击自动施法按钮，切换对应主动技能的托管状态 */
    private onAutoAttackButtonTouchEnd(event: EventTouch) {
        const buttonNode = event.currentTarget as Node;
        const buttonRuntime = this.findAutoAttackButtonRuntime(buttonNode);
        const skillSlotRuntime = this._skillSlotRuntimeList[buttonRuntime.skillSlotIndex];
        if (skillSlotRuntime === undefined) {
            throw new Error(`[SkillPanel] 自动施法按钮未绑定主动技能槽位: index=${buttonRuntime.skillSlotIndex}`);
        }

        const heroNode = app.combatData.heroData.node;
        const isEnabled = app.combatData.battleSkillSystem.isManualSkillAutoCastEnabled(
            heroNode,
            skillSlotRuntime.skillId,
        );
        if (!isEnabled) {
            this._skillAimController.cancelAimSessionByExternalPause();
        }
        app.combatData.battleSkillSystem.setManualSkillAutoCastEnabled(
            heroNode,
            skillSlotRuntime.skillId,
            !isEnabled,
        );
        this.refreshSkillCooldown();
    }

    /** 查找自动施法按钮运行时数据 */
    private findAutoAttackButtonRuntime(buttonNode: Node) {
        for (let i = 0; i < this._autoAttackButtonRuntimeList.length; i++) {
            const buttonRuntime = this._autoAttackButtonRuntimeList[i];
            if (buttonRuntime.buttonNode === buttonNode) {
                return buttonRuntime;
            }
        }
        throw new Error(`[SkillPanel] 未找到自动施法按钮运行时数据: node=${buttonNode.name}`);
    }

    /** 刷新自动施法按钮显示状态 */
    private refreshAutoAttackButtonState() {
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < this._autoAttackButtonRuntimeList.length; i++) {
            const buttonRuntime = this._autoAttackButtonRuntimeList[i];
            const skillSlotRuntime = this._skillSlotRuntimeList[buttonRuntime.skillSlotIndex];
            if (skillSlotRuntime === undefined) {
                buttonRuntime.buttonNode.active = false;
                continue;
            }

            const isEnabled = app.combatData.battleSkillSystem.isManualSkillAutoCastEnabled(
                heroNode,
                skillSlotRuntime.skillId,
            );
            buttonRuntime.buttonNode.active = true;
            buttonRuntime.button.interactable = !this._skillAimController.isAimSessionActive;
            buttonRuntime.stateText.string = isEnabled ? '托管中' : '自动施法';
        }
    }

    /** 更新可视化技能冷却 */
    private updateSkillCoolDown(skillSlotRuntime: SkillSlotRuntime, coolDown: number, cooldownRemaining: number) {
        skillSlotRuntime.cooldownSprite.fillRange = coolDown;
        if (coolDown > 0) {
            skillSlotRuntime.timeText.node.active = true;
            skillSlotRuntime.timeText.string = this.formatSkillCooldownText(cooldownRemaining);
            skillSlotRuntime.button.interactable = false;
            return;
        }
        skillSlotRuntime.timeText.node.active = false;
        skillSlotRuntime.timeText.string = '';
        const heroNode = app.combatData.heroData.node;
        if (app.combatData.battleSkillSystem.isManualSkillAutoCastEnabled(heroNode, skillSlotRuntime.skillId)) {
            skillSlotRuntime.button.interactable = false;
            return;
        }
        if (this._skillAimController.isAimSessionActive) {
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
}
