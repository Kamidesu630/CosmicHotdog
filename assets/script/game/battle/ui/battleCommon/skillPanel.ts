import { Button, EventTouch, instantiate, Label, Node, Prefab } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { readSkillCastMode } from '../../../../cfg/prefabSkillRuntimeData';
import { BattleSkillCastMode } from '../../systems/battleSkillSystem/skill/baseSkillConfig';
import { ActiveSkillButton } from './activeSkillButton';
import { BattleSkillAimController } from './battleSkillAimController';
import { PassiveSkillButton } from './passiveSkillButton';

/** 技能槽运行时数据 */
interface SkillSlotRuntime {
    /** 技能槽节点 */
    slotNode: Node;
    /** 主动技能按钮脚本 */
    skillButton: ActiveSkillButton;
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

    /** 技能栏刷新批次号 */
    private _skillSlotIconLoadVersion: number = 0;

    /** 技能瞄准控制器 */
    private _skillAimController: BattleSkillAimController = null;

    /** 自动瞄准按钮列表 */
    private _autoAttackButtonRuntimeList: AutoAttackButtonRuntime[] = [];

    constructor(skillRoot: Node, aimTouchNode: Node, autoAttackNode: Node = null) {
        this._skillRoot = skillRoot;
        this._aimTouchNode = aimTouchNode;
        this._skillAimController = new BattleSkillAimController(
            this.refreshSkillCooldown.bind(this),
            this._aimTouchNode,
        );
        app.notification.on(AppEventType.MSG_UPDATE_CAST_MODE, this.onCastModeChanged, this);
        // 自动瞄准按钮方案暂不生效；恢复旧方案时由 battleCommon 传入 autoAttackNode。
        if (autoAttackNode !== null) {
            this.initAutoAttackButton(autoAttackNode);
        }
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
        this._skillSlotIconLoadVersion += 1;
        if (this._skillAimController === null) {
            return;
        }
        this._skillAimController.destroy();
        this._skillAimController = null;
        app.notification.off(AppEventType.MSG_UPDATE_CAST_MODE, this.onCastModeChanged, this);
        this.unbindAutoAttackButtonEvent();
    }

    /** 被外部高优先级界面打断当前技能瞄准 */
    public cancelAimSessionByExternalPause() {
        this._skillAimController.cancelAimSessionByExternalPause();
    }

    /** 初始化技能槽绑定 */
    private async initSkillSlot() {
        this._isSkillSlotInitialized = true;
        this._skillSlotIconLoadVersion += 1;
        const currentIconLoadVersion = this._skillSlotIconLoadVersion;
        const currentHeroSkillIdList = this.readHeroConfigSkillIdList();
        const manualSkillIdList = this.buildManualSkillIdList(currentHeroSkillIdList);
        const passiveSkillIdList = this.buildPassiveSkillIdList(currentHeroSkillIdList);

        /** 主动技能按钮预制体 */
        const activeSkillPrefabTask = app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/btnActiveSkill',
            Prefab,
            'battleCommon',
        );

        /** 被动技能按钮预制体 */
        const passiveSkillPrefabTask = app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/btnPassiveSkill',
            Prefab,
            'battleCommon',
        );

        const [activeSkillPrefab, passiveSkillPrefab] = await Promise.all([
            activeSkillPrefabTask,
            passiveSkillPrefabTask,
        ]);
        if (currentIconLoadVersion !== this._skillSlotIconLoadVersion) {
            return;
        }

        this._skillRoot.destroyAllChildren();
        this._skillSlotRuntimeList.length = 0;
        this._skillAimController.clearSlotBinding();
        for (let i = 0; i < manualSkillIdList.length; i++) {
            const skillId = manualSkillIdList[i];
            /** 主动技能按钮节点 */
            const slotNode = instantiate(activeSkillPrefab);
            this._skillRoot.addChild(slotNode);
            const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(skillId);
            /** 主动技能按钮脚本 */
            const skillButton = slotNode.addComponent(ActiveSkillButton);
            skillButton.initUI({
                skillId: skillId,
                skillPreview: skillPreview,
                isLoadValid: this.isSkillSlotLoadValid.bind(this, currentIconLoadVersion),
            });
            this._skillSlotRuntimeList.push({
                slotNode: slotNode,
                skillButton: skillButton,
            });
            this._skillAimController.bindSkillSlot(slotNode, skillId);
        }
        for (let i = 0; i < passiveSkillIdList.length; i++) {
            const skillId = passiveSkillIdList[i];
            /** 被动技能图标节点 */
            const passiveSkillNode = instantiate(passiveSkillPrefab);
            this._skillRoot.addChild(passiveSkillNode);
            const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(skillId);
            /** 被动技能按钮脚本 */
            const skillButton = passiveSkillNode.addComponent(PassiveSkillButton);
            const isProgressEnabled = app.combatData.battleSkillSystem.isHeroPassiveSkillProgressEnabled(
                app.combatData.heroData.node,
                skillId,
            );
            const isProgressTextEnabled = app.combatData.battleSkillSystem.isHeroPassiveSkillProgressTextEnabled(
                app.combatData.heroData.node,
                skillId,
            );
            skillButton.initUI({
                skillId: skillId,
                skillPreview: skillPreview,
                isProgressEnabled: isProgressEnabled,
                isProgressTextEnabled: isProgressTextEnabled,
                isLoadValid: this.isSkillSlotLoadValid.bind(this, currentIconLoadVersion),
            });
        }
        this.refreshSkillCooldown();
        this.syncManualSkillCastMode();
        this.refreshAutoAttackButtonState();
    }

    /** 判断当前技能栏异步资源是否仍可写入 */
    private isSkillSlotLoadValid(loadVersion: number) {
        return loadVersion === this._skillSlotIconLoadVersion;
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

    /** 构建自动与被动技能编号列表 */
    private buildPassiveSkillIdList(useSkillList: number[]) {
        const passiveSkillIdList: number[] = [];
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < useSkillList.length; i++) {
            const skillId = useSkillList[i];
            const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(skillId);
            const castMode = readSkillCastMode(skillPreview);
            if (castMode === BattleSkillCastMode.AUTO || castMode === BattleSkillCastMode.PASSIVE) {
                if (app.combatData.battleSkillSystem.isHeroPassiveSkill(heroNode, skillId)) {
                    passiveSkillIdList.push(skillId);
                }
            }
        }
        return passiveSkillIdList;
    }

    /** 读取英雄配置的初始技能列表 */
    private readHeroConfigSkillIdList() {
        const heroStats = app.combatData.heroData.stats;
        if (!heroStats) {
            throw new Error('[SkillPanel] 英雄属性未初始化，无法读取英雄配置技能列表');
        }
        return heroStats.heroData.useSkillList;
    }

    /** 实时刷新技能冷却 */
    private refreshSkillCooldown() {
        const heroNode = app.combatData.heroData.node;
        if (heroNode === null) {
            return;
        }
        for (let i = 0; i < this._skillSlotRuntimeList.length; i++) {
            const skillSlotRuntime = this._skillSlotRuntimeList[i];
            const coolDown = app.combatData.battleSkillSystem.getManualSkillCooldownProgress(heroNode, skillSlotRuntime.skillButton.skillId);
            const cooldownRemaining = app.combatData.battleSkillSystem.getManualSkillCooldownRemaining(heroNode, skillSlotRuntime.skillButton.skillId);
            this.updateSkillCoolDown(skillSlotRuntime, coolDown, cooldownRemaining);
        }
        this.refreshAutoAttackButtonState();
    }

    /** 设置窗口切换施法模式 */
    private onCastModeChanged() {
        this.syncManualSkillCastMode();
    }

    /** 将设置的施法模式同步到全部主动技能 */
    private syncManualSkillCastMode() {
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < this._skillSlotRuntimeList.length; i++) {
            const skillSlotRuntime = this._skillSlotRuntimeList[i];
            app.combatData.battleSkillSystem.setManualSkillAutoAimEnabled(
                heroNode,
                skillSlotRuntime.skillButton.skillId,
                app.userModel.isCastModeAuto,
            );
        }
    }

    /** 初始化自动瞄准按钮与技能槽的固定映射 */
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

    /** 解绑自动瞄准按钮事件 */
    private unbindAutoAttackButtonEvent() {
        for (let i = 0; i < this._autoAttackButtonRuntimeList.length; i++) {
            const buttonRuntime = this._autoAttackButtonRuntimeList[i];
            buttonRuntime.buttonNode.off(Node.EventType.TOUCH_END, this.onAutoAttackButtonTouchEnd, this);
        }
        this._autoAttackButtonRuntimeList.length = 0;
    }

    /** 点击自动瞄准按钮，切换对应主动技能的施法模式 */
    private onAutoAttackButtonTouchEnd(event: EventTouch) {
        const buttonNode = event.currentTarget as Node;
        const buttonRuntime = this.findAutoAttackButtonRuntime(buttonNode);
        const skillSlotRuntime = this._skillSlotRuntimeList[buttonRuntime.skillSlotIndex];
        if (skillSlotRuntime === undefined) {
            throw new Error(`[SkillPanel] 自动施法按钮未绑定主动技能槽位: index=${buttonRuntime.skillSlotIndex}`);
        }

        const heroNode = app.combatData.heroData.node;
        const isEnabled = app.combatData.battleSkillSystem.isManualSkillAutoAimEnabled(
            heroNode,
            skillSlotRuntime.skillButton.skillId,
        );
        app.combatData.battleSkillSystem.setManualSkillAutoAimEnabled(
            heroNode,
            skillSlotRuntime.skillButton.skillId,
            !isEnabled,
        );
        this.refreshSkillCooldown();
    }

    /** 查找自动瞄准按钮运行时数据 */
    private findAutoAttackButtonRuntime(buttonNode: Node) {
        for (let i = 0; i < this._autoAttackButtonRuntimeList.length; i++) {
            const buttonRuntime = this._autoAttackButtonRuntimeList[i];
            if (buttonRuntime.buttonNode === buttonNode) {
                return buttonRuntime;
            }
        }
        throw new Error(`[SkillPanel] 未找到自动施法按钮运行时数据: node=${buttonNode.name}`);
    }

    /** 刷新自动瞄准按钮显示状态 */
    private refreshAutoAttackButtonState() {
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < this._autoAttackButtonRuntimeList.length; i++) {
            const buttonRuntime = this._autoAttackButtonRuntimeList[i];
            const skillSlotRuntime = this._skillSlotRuntimeList[buttonRuntime.skillSlotIndex];
            if (skillSlotRuntime === undefined) {
                buttonRuntime.buttonNode.active = false;
                continue;
            }

            const isEnabled = app.combatData.battleSkillSystem.isManualSkillAutoAimEnabled(
                heroNode,
                skillSlotRuntime.skillButton.skillId,
            );
            buttonRuntime.buttonNode.active = true;
            buttonRuntime.button.interactable = !this._skillAimController.isAimSessionActive;
            buttonRuntime.stateText.string = isEnabled ? '自动瞄准中' : '自动瞄准';
        }
    }

    /** 更新可视化技能冷却 */
    private updateSkillCoolDown(skillSlotRuntime: SkillSlotRuntime, coolDown: number, cooldownRemaining: number) {
        const heroNode = app.combatData.heroData.node;
        const isAutoCastEnabled = app.combatData.battleSkillSystem.isManualSkillAutoCastEnabled(heroNode, skillSlotRuntime.skillButton.skillId);
        skillSlotRuntime.skillButton.refreshCooldown(
            coolDown,
            cooldownRemaining,
            isAutoCastEnabled,
            this._skillAimController.isAimSessionActive,
            this._skillAimController.isCurrentAimSlot(skillSlotRuntime.slotNode),
        );
    }

}
