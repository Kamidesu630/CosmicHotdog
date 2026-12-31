import { Color, instantiate, Label, Node, Prefab } from 'cc';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { readSkillCastMode } from '../../../../cfg/skillRuntimeData';
import { BattleSkillCastMode } from '../../systems/battleSkillSystem/skill/baseSkillConfig';
import { ActiveSkillButton } from './activeSkillButton';
import { BattleSkillAimController } from './battleSkillAimController';
import { PassiveSkillButton } from './passiveSkillButton';
import { CityAirstrike, CityStrafe, CityNaval, NAVAL, BARRAGE, citySupportCooldown } from '../../systems/cityAirstrike';
import { CitySupportKey } from '../../../citySupportIcons';
import { CitySupportAim } from './citySupportAim';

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
    /** 技能栏刷新时只重绑按钮，保留在途空袭。 */
    private strike: CityAirstrike = null;
    /** 陆战队支援独立于空降兵。 */
    private naval: CityNaval = null;
    /** 陆战队第二项支援，和舰炮独立施放。 */
    private barrage: CityNaval = null;
    /** 空降兵专属选点与冷却显示。 */
    private supportAim: CitySupportAim = null;
    /** 复用主动技能按钮，不注册到旧主动技能列表。 */
    private strikeButton: ActiveSkillButton = null;
    /** 扫射与空袭同时存在，分别显示冷却。 */
    private strafe: CityStrafe = null;
    /** 角色第二项支援的独立触点。 */
    private secondaryAim: CitySupportAim = null;
    /** 角色第二项支援按钮。 */
    private secondaryButton: ActiveSkillButton = null;
    /** 无可用目标时每隔少量战斗时间再查询一次。 */
    private nextSupportSearch = 0;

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
            if (this.supportAim) this.cancelSupport();
            return;
        }
        if (!this._isSkillSlotInitialized) {
            if (app.combatData.heroData.stats) {
                this._skillInitTask = this.initSkillSlot();
            }
        }
        this.refreshSkillCooldown();
        this._skillAimController.update(dt);
        if (this.strike) this.tickAirstrike(dt);
        if (this.naval) {
            this.supportAim.tick();
            this.secondaryAim.tick();
            this.naval.tick(this.strikeButton);
            this.barrage.tick(this.secondaryButton);
        }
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
        if (this.supportAim) this.supportAim.destroy();
        if (this.secondaryAim) this.secondaryAim.destroy();
        if (this.strike) this.strike.destroy();
        this.supportAim = null;
        this.strike = null;
        if (this.naval) this.naval.destroy();
        this.naval = null;
        if (this.barrage) this.barrage.destroy();
        this.barrage = null;
        if (this.strafe) this.strafe.destroy();
        this.strafe = null;
        this.secondaryAim = null;
        if (this._skillAimController === null) {
            return;
        }
        this._skillAimController.destroy();
        this._skillAimController = null;
        app.notification.off(AppEventType.MSG_UPDATE_CAST_MODE, this.onCastModeChanged, this);
    }

    /** 被外部高优先级界面打断当前技能瞄准 */
    public cancelAimSessionByExternalPause() {
        if (this.supportAim) this.cancelSupport();
        this._skillAimController.cancelAimSessionByExternalPause();
    }

    /** 初始化技能槽绑定 */
    private async initSkillSlot() {
        this._isSkillSlotInitialized = true;
        this._skillSlotIconLoadVersion += 1;
        const currentIconLoadVersion = this._skillSlotIconLoadVersion;
        const currentHeroSkillIdList = app.combatData.useCityRifle ? [] : this.readHeroConfigSkillIdList();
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

        if (this.supportAim) this.supportAim.destroy();
        if (this.secondaryAim) this.secondaryAim.destroy();
        this._skillRoot.destroyAllChildren();
        this._skillSlotRuntimeList.length = 0;
        this._skillAimController.clearSlotBinding();
        if (app.combatData.hasNavalSupport) {
            if (!this.naval) this.naval = new CityNaval();
            if (!this.barrage) this.barrage = new CityNaval(true);
            this.strikeButton = this.createSupportButton(activeSkillPrefab, currentIconLoadVersion, 'CityNaval', '舰炮', 'naval');
            this.secondaryButton = this.createSupportButton(activeSkillPrefab, currentIconLoadVersion, 'CityBarrage', '轰炸', 'barrage');
            this.supportAim = new CitySupportAim(this.strikeButton.node,
                () => this.naval.ready() && !app.combatData.cityAutoSupport && !this.secondaryAim.aiming,
                () => 'x', (x, y) => this.naval.cast(x, y), NAVAL);
            this.secondaryAim = new CitySupportAim(this.secondaryButton.node,
                () => this.barrage.ready() && !app.combatData.cityAutoSupport && !this.supportAim.aiming,
                () => 'x', (x, y) => this.barrage.cast(x, y), BARRAGE);
        }
        if (app.combatData.hasCityAirstrike) this.bindAirstrike(activeSkillPrefab, currentIconLoadVersion);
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
            this._skillRoot.insertChild(passiveSkillNode, i);
            const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(skillId);
            /** 被动技能按钮脚本 */
            const skillButton = passiveSkillNode.addComponent(PassiveSkillButton);
            const isProgressEnabled = app.combatData.battleSkillSystem.isHeroPassiveSkillProgressEnabled(
                app.combatData.heroData.node,
                skillId,
            );
            skillButton.initUI({
                skillId: skillId,
                skillRuntimeConfig: skillRuntimeConfig,
                isProgressEnabled: isProgressEnabled,
                isLoadValid: this.isSkillSlotLoadValid.bind(this, currentIconLoadVersion),
            });
        }
        this.refreshSkillCooldown();
        this.syncManualSkillCastMode();
    }

    /** 空降兵支援沿用原有倒计时样式。 */
    private bindAirstrike(prefab: Prefab, version: number) {
        if (!this.strike) this.strike = new CityAirstrike();
        if (!this.strafe) this.strafe = new CityStrafe();
        this.strikeButton = this.createSupportButton(prefab, version, 'CityAirstrike', '空袭', 'airstrike');
        this.secondaryButton = this.createSupportButton(prefab, version, 'CityStrafe', '扫射', 'strafe');
        this.supportAim = new CitySupportAim(this.strikeButton.node,
            () => this.strikeReady() && !app.combatData.cityAutoSupport && !this.secondaryAim.aiming,
            (x, y) => this.strike.axis(x, y),
            (x, y, axis) => this.launchAirstrike(x, y, axis));
        this.secondaryAim = new CitySupportAim(this.secondaryButton.node,
            () => this.strikeReady(true) && !app.combatData.cityAutoSupport && !this.supportAim.aiming,
            null, (x, y) => this.launchStrafe(x, y));
    }

    private cancelSupport() {
        this.supportAim.cancel();
        if (this.secondaryAim) this.secondaryAim.cancel();
    }

    private createSupportButton(prefab: Prefab, version: number, name: string, text: string, supportKey: CitySupportKey) {
        /** 支援槽跟随原技能栏的左右布局。 */
        const slot = instantiate(prefab);
        slot.name = name;
        this._skillRoot.addChild(slot);
        /** 共用主动按钮组件。 */
        const button = slot.addComponent(ActiveSkillButton);
        button.initUI({
            skillId: 0,
            supportKey,
            isLoadValid: this.isSkillSlotLoadValid.bind(this, version),
        });
        /** 保留支援简称，图标不烘入文字。 */
        const title = new Node('SupportTitle');
        title.layer = slot.layer;
        slot.addChild(title);
        title.setPosition(0, -36);
        /** 空袭名称及描边。 */
        const label = title.addComponent(Label);
        label.string = text;
        label.fontSize = 22;
        label.lineHeight = 26;
        label.color = new Color(255, 227, 149);
        label.enableOutline = true;
        label.outlineWidth = 3;
        label.outlineColor = Color.BLACK;
        return button;
    }

    /** 过场、停表和快照恢复期间不受理新指令。 */
    private strikeReady(strafe = false) {
        return app.commonModel.gameStatus && app.combatData.isBattleFlowActive
            && !app.combatData.isBattleTransitionPlaying && !app.battleSaveSystem.hasPendingResume
            && app.combatData.hasCityAirstrike
            && (strafe ? app.combatData.strafeRemaining : app.combatData.airstrikeRemaining) === 0;
    }

    /** 自动和手动共用一次冷却提交点。 */
    private launchAirstrike(x: number, y: number, axis: 'x' | 'y') {
        if (!this.strikeReady()) return;
        this.strike.cast(x, y, axis);
        app.combatData.airstrikeCastCooldown = citySupportCooldown(app.combatData.airstrikeCooldown, 'airstrike');
        app.combatData.airstrikeRemaining = app.combatData.airstrikeCastCooldown;
        app.audioMgr.playSupportCast('airstrike');
    }

    /** 无方向的松手不提交冷却。 */
    private launchStrafe(x: number, y: number) {
        if (this.strikeReady(true) && this.strafe.cast(x, y)) {
            app.combatData.strafeCastCooldown = citySupportCooldown(app.combatData.strafeCooldown, 'strafe');
            app.combatData.strafeRemaining = app.combatData.strafeCastCooldown;
            app.audioMgr.playSupportCast('strafe');
        }
    }

    /** 瞄准期间不暂停战斗。无目标时暂定每 0.25 秒复查。 */
    private tickAirstrike(dt: number) {
        /** 局内状态与战斗时刻。 */
        const data = app.combatData;
        if (data.isBattleTransitionPlaying || app.battleSaveSystem.hasPendingResume) {
            this.cancelSupport();
            return;
        }
        this.strike.tick(dt);
        this.strafe.tick(dt);
        this.supportAim.tick();
        this.secondaryAim.tick();
        if (data.cityAutoSupport && (this.strikeReady() || this.strikeReady(true))
            && !this.supportAim.aiming && !this.secondaryAim.aiming
            && data.battleTimeSystem.elapsedSeconds >= this.nextSupportSearch) {
            this.nextSupportSearch = data.battleTimeSystem.elapsedSeconds + 0.25;
            /** 自动支援也从角色当前位置起算。 */
            const hero = data.heroData.node.worldPosition;
            /** 只向有效敌群释放。 */
            const target = this.strikeReady() && this.strike.autoTarget(hero.x, hero.y);
            if (target) this.launchAirstrike(target.x, target.y, this.strike.axis(target.x, target.y));
            /** 另一项仍在冷却时不影响扫射自动选点。 */
            const start = this.strikeReady(true) && this.strafe.autoTarget(hero.x, hero.y);
            if (start) this.launchStrafe(start.x, start.y);
        }
        /** 复用原有扇形冷却与数字。 */
        const remaining = data.airstrikeRemaining;
        this.strikeButton.refreshCooldown(remaining / data.airstrikeCastCooldown, remaining,
            data.cityAutoSupport, this.supportAim.aiming, true);
        this.secondaryButton.refreshCooldown(data.strafeRemaining / data.strafeCastCooldown, data.strafeRemaining,
            data.cityAutoSupport, this.secondaryAim.aiming, true);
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

    /** 自动技能按钮切换后同步主动技能自动施法 */
    private onCastModeChanged() {
        if (this.supportAim) this.cancelSupport();
        this.syncManualSkillCastMode();
    }

    /** 主动技能只读取自动技能开关，与移动托管相互独立 */
    private syncManualSkillCastMode() {
        const heroNode = app.combatData.heroData.node;
        for (let i = 0; i < this._skillSlotRuntimeList.length; i++) {
            const skillSlotRuntime = this._skillSlotRuntimeList[i];
            app.combatData.battleSkillSystem.setManualSkillAutoCastEnabled(
                heroNode,
                skillSlotRuntime.skillButton.skillId,
                app.combatData.mapId !== 0 && (app.combatData.useCityRifle
                    ? app.combatData.cityAutoSupport : app.userModel.isCastModeAuto),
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
