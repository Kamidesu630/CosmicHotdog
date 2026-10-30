import { instantiate, Node, Prefab } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { readSkillCastMode } from '../../../../cfg/skillRuntimeData';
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
    /** 当前技能按钮生成任务，教程开始前等待固定按钮就绪 */
    private _skillInitTask: Promise<void> = null;

    /** 技能瞄准控制器 */
    private _skillAimController: BattleSkillAimController = null;

    constructor(skillRoot: Node, aimTouchNode: Node) {
        this._skillRoot = skillRoot;
        this._aimTouchNode = aimTouchNode;
        this._skillAimController = new BattleSkillAimController(
            this.refreshSkillCooldown.bind(this),
            this._aimTouchNode,
        );
        app.notification.on(AppEventType.MSG_UPDATE_CAST_MODE, this.onCastModeChanged, this);
    }

    /** 按技能编号读取已完成生成的技能按钮 */
    public getSkillSlot(skillId: number) {
        return this._skillSlotRuntimeList.find(slot => slot.skillButton.skillId === skillId).slotNode;
    }

    public async waitUntilReady() {
        await this._skillInitTask;
    }

    /** 初始化技能面板 */
    public init() {
        if (!app.combatData.heroData.stats) {
            return;
        }
        this._skillInitTask = this.initSkillSlot();
    }

    /** 逐帧刷新技能面板 */
    public tick(dt: number) {
        if (!app.commonModel.gameStatus) {
            return;
        }
        if (!this._isSkillSlotInitialized) {
            if (app.combatData.heroData.stats) {
                this._skillInitTask = this.initSkillSlot();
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
        this._skillInitTask = this.initSkillSlot();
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
            const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(skillId);
            /** 主动技能按钮脚本 */
            const skillButton = slotNode.addComponent(ActiveSkillButton);
            skillButton.initUI({
                skillId: skillId,
                skillRuntimeConfig: skillRuntimeConfig,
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
            const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(skillId);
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
                skillRuntimeConfig: skillRuntimeConfig,
                isProgressEnabled: isProgressEnabled,
                isProgressTextEnabled: isProgressTextEnabled,
                isLoadValid: this.isSkillSlotLoadValid.bind(this, currentIconLoadVersion),
            });
        }
        this.refreshSkillCooldown();
        this.syncManualSkillCastMode();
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
            const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(skillId);
            if (readSkillCastMode(skillRuntimeConfig) !== BattleSkillCastMode.MANUAL) {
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
            const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(skillId);
            const castMode = readSkillCastMode(skillRuntimeConfig);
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
    public refreshSkillCooldown() {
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
    }

    /** 设置窗口切换自动施法模式 */
    private onCastModeChanged() {
        this.syncManualSkillCastMode();
    }

    /** 将自动施法设置同步到全部主动技能 */
    private syncManualSkillCastMode() {
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < this._skillSlotRuntimeList.length; i++) {
            const skillSlotRuntime = this._skillSlotRuntimeList[i];
            app.combatData.battleSkillSystem.setManualSkillAutoCastEnabled(
                heroNode,
                skillSlotRuntime.skillButton.skillId,
                app.combatData.mapId !== 0 && app.userModel.isCastModeAuto,
            );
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
