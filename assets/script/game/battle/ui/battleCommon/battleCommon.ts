import { _decorator, Animation, instantiate, Label, Node, Prefab, Sprite, SpriteFrame, Tween, Vec3, Widget, tween } from 'cc';
import { NoviceTutorial } from './noviceTutorial';
import { TreasureLocationIndicator, TreasureLocationPlayData } from './treasureLocationIndicator';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { BattleIconList } from './battleIconList';
import { HeroStats } from '../../../entity/hero/heroStats';
import { UnitStats } from '../../../entity/unit/unitStats';
import { GoldPanel } from './goldPanel';
import { ExpPanel } from './expPanel';
import { SkillPanel } from './skillPanel';
import { TimerPanel } from './timerPanel';
import { BattleQuestPanel } from './battleQuestPanel';
import type { SideQuestSaveData } from '../../systems/battleSideQuestSystem';
import { EntrySelectWindow } from '../EntrySelect/entrySelectWindow';
import { EntrySelectWindowInitData, entryWindowModel } from '../EntrySelect/entrySelectTypes';
import { HudProgressBar } from './hudProgressBar';
import { BossHpBar } from './bossHpBar';
import { BossBattleTransition } from './bossBattleTransition';
import { BattleDpsPanel } from './battleDpsPanel';
import { BattlePauseReason } from '../../systems/battlePauseSystem';
import { EquipmentPickupNotice } from './equipmentPickupNotice';
import type { EquipmentInstance } from '../../../../model/equipmentData';
import {
    BOSS_INDICATOR_ICON_PATH,
    ENEMY_WAVE_INDICATOR_BUNDLE_NAME,
    ENEMY_WAVE_INDICATOR_POOL_KEY,
    EnemyWaveIndicator,
} from './enemyWaveIndicator';

/** 持续目标方向指示的创建参数 */
interface TargetIndicatorData {
    /** 本次跟踪的目标节点 */
    targetNode: Node;
    /** 视野内悬浮位置，骷髅兵传入固定的 hpPos 节点 */
    inScreenTargetNode?: Node;
    /** 对应目标类型的图标路径 */
    iconPath: string;
    /** 资源加载后确认目标仍属于本次生命周期 */
    isCurrent: () => boolean;
}

/** 顶部互斥提示的排队内容 */
type BattleNoticeData = {
    /** 敌群或首领警告 */
    type: 'warning';
    /** 该次警告显示的文本 */
    text: string;
} | {
    /** 新支线任务提示 */
    type: 'event';
    /** 该次支线任务显示的文本 */
    text: string;
};

const { ccclass } = _decorator;

/** 属性栏展开纵坐标 */
const STATUS_ICON_EXPANDED_POSITION_Y = 197;

/** 属性栏收起纵坐标 */
const STATUS_ICON_COLLAPSED_POSITION_Y = 38.5;

/** 自动施法开启图标路径 */
const AUTO_CAST_ENABLED_ICON_PATH = 'img/icon_battleCommon_autoSkill/spriteFrame';

/** 自动施法关闭图标路径 */
const AUTO_CAST_DISABLED_ICON_PATH = 'img/icon_battleCommon_autoSkill2/spriteFrame';

/** 移动托管开启图标路径 */
const AUTO_MOVE_ENABLED_ICON_PATH = 'img/icon_battleCommon_autoMove/spriteFrame';

/** 移动托管关闭图标路径 */
const AUTO_MOVE_DISABLED_ICON_PATH = 'img/icon_battleCommon_autoMove2/spriteFrame';

/** 战斗通用资源包名 */
const BATTLE_COMMON_BUNDLE_NAME = 'battleCommon';

/** 局内教程弹窗打开参数 */
interface BattleHelpOpenData {
    /** 首局教程关闭回调 */
    onTutorialClosed: () => void;
}

@ccclass('BattleCommon')
export class BattleCommon extends BaseWindow {
    /** 仅开局、续局和波次变化时更新文本。 */
    public refreshEndlessWave() {
        /** 无尽波次固定容器。 */
        const wave = this.views['topCommonBar'].getChildByName('wave');
        wave.active = app.combatData.isEndlessMode;
        if (app.combatData.isEndlessMode) {
            wave.getChildByName('txt').getComponent(Label).string = `第${Math.max(1, app.combatData.currentBattleWave)}波`;
        }
    }
    /** 按本批目标数量按需创建并复用的寻宝提示实例 */
    private readonly _treasureLocations: TreasureLocationIndicator[] = [];
    /** 首次动态加载任务，多个来源共享同一请求 */
    private _treasureLocationTask: Promise<TreasureLocationIndicator> = null;
    /** 本界面持有的定位预制体资源引用 */
    private _treasureLocationPrefab: Prefab = null;

    /** 首次触发才加载，之后直接复用已有实例 */
    public async showTreasureLocation(data: TreasureLocationPlayData) {
        if (this._treasureLocationTask === null) this._treasureLocationTask = this.createTreasureLocation();
        /** 加载期间界面可能已经退出 */
        const indicator = await this._treasureLocationTask;
        if (indicator === null || !this.node.isValid || !data.isCurrent() || !app.commonModel.gameStatus) return false;
        this.stopTreasureLocation();
        /** 本批是否有提示实际开始播放 */
        let shown = false;
        for (let index = 0; index < data.targets.length; index++) {
            if (index === this._treasureLocations.length) this.addTreasureLocation();
            /** 当前目标独占的提示实例 */
            const current = this._treasureLocations[index];
            current.play(data, data.targets[index]);
            shown = current.node.active || shown;
        }
        return shown;
    }

    /** 动态挂载现有美术预制体，不改动预制体文件 */
    private async createTreasureLocation() {
        /** 资源管理器缓存的定位资源 */
        const prefab = await app.loadResMgr.loadAsset<Prefab>('prefab/common/location', Prefab, 'battleCommon');
        if (!this.node.isValid) return null;
        prefab.addRef();
        this._treasureLocationPrefab = prefab;
        return this.addTreasureLocation();
    }

    /** 同批目标独立播放，创建后的节点留在本界面复用 */
    private addTreasureLocation() {
        /** 当前界面的定位节点 */
        const node = instantiate(this._treasureLocationPrefab);
        this.views['waringIndicator'].addChild(node);
        /** 当前节点的寻宝提示组件 */
        const indicator = node.addComponent(TreasureLocationIndicator);
        indicator.initUI();
        this._treasureLocations.push(indicator);
        return indicator;
    }

    /** 来源被移除时停止当前提示，保留实例供下次复用 */
    public stopTreasureLocation() {
        for (const indicator of this._treasureLocations) indicator.stop();
    }
    /** 局内装备获取提示队列组件 */
    private _equipmentPickupNotice: EquipmentPickupNotice;
    /** 玩家范围内各方尖碑的独立修复进度 */
    private _captureProgressTargets = new Map<Node, number>();
    /** 属性状态栏脚本 */
    private _statusIconList: BattleIconList = null;

    /** 武器状态栏脚本 */
    private _weaponIconList: BattleIconList = null;

    /** 金币面板 */
    private _goldPanel: GoldPanel = null;

    /** 经验面板 */
    private _expPanel: ExpPanel = null;

    /** 技能面板 */
    private _skillPanel: SkillPanel = null;

    /** 局内计时面板 */
    private _timerPanel: TimerPanel = null;

    /** 局内主线任务面板 */
    private _questPanel: BattleQuestPanel;

    /** 奖励窗口队列 */
    private _rewardWindowQueue: EntrySelectWindowInitData[] = [];

    /** 当前是否正在显示奖励窗口 */
    private _isRewardWindowShowing: boolean = false;

    /** 闪红动画组件 */
    private _hitRedAnim: Animation = null;

    /** 占领进度条脚本 */
    private _captureProgressBar: HudProgressBar = null;

    /** 属性栏是否处于展开状态 */
    private _isStatusIconExpanded: boolean = false;

    /** 属性栏位移动画是否正在播放 */
    private _isStatusIconMovePlaying: boolean = false;

    /** 词条选择期间是否正在管理属性栏状态 */
    private _isRewardStatusIconSessionActive: boolean = false;

    /** 词条选择开始时属性栏是否展开 */
    private _rewardStatusIconInitialExpanded: boolean = false;

    /** 词条选择期间玩家是否手动切换过属性栏 */
    private _hasRewardStatusIconManualChanged: boolean = false;

    /** 顶部固定的 Boss 血条组件 */
    private _bossHpBar: BossHpBar;

    /** 当前血条对应的 Boss，空值表示未展示 */
    private _bossHpTarget: Node = null;

    /** Boss 战黑幕转场脚本 */
    private _bossBattleTransition: BossBattleTransition = null;

    /** 靶场 DPS 面板脚本 */
    private _battleDpsPanel: BattleDpsPanel = null;

    /** 场上怪物数量文本 */
    private _fieldEnemyNumLabel: Label = null;

    /** 移动托管按钮图标 */
    private _autoAttackIcon: Sprite = null;
    /** 自动技能按钮图标 */
    private _autoSkillIcon: Sprite = null;

    /** 自动施法开启图标资源 */
    private _autoCastEnabledSpriteFrame: SpriteFrame = null;

    /** 自动施法关闭图标资源 */
    private _autoCastDisabledSpriteFrame: SpriteFrame = null;

    /** 移动托管开启图标资源 */
    private _autoMoveEnabledSpriteFrame: SpriteFrame = null;

    /** 移动托管关闭图标资源 */
    private _autoMoveDisabledSpriteFrame: SpriteFrame = null;

    /** 自动施法图标加载批次号 */
    private _autoAttackIconLoadVersion: number = 0;

    /** 敌群警告横幅节点 */
    private _enemyWaveWarningNode: Node = null;

    /** 敌群警告横幅动画 */
    private _enemyWaveWarningAnimation: Animation = null;

    /** 敌群警告横幅文本 */
    private _enemyWaveWarningLabel: Label = null;

    /** 新支线任务提示节点 */
    private _eventNoticeNode: Node = null;

    /** 新支线任务提示动画 */
    private _eventNoticeAnimation: Animation = null;

    /** 新支线任务提示文本 */
    private _eventNoticeLabel: Label = null;
    /** Boss击杀后拾取结算倒计时文本 */
    private _settlementCountdownLabel: Label;
    /** 已显示的结算整秒值，负一表示隐藏 */
    private _displaySettlementSecond = -1;

    /** 按触发顺序等待播放的顶部提示 */
    private _battleNoticeQueue: BattleNoticeData[] = [];

    /** 目标节点与持续方向指示器映射 */
    private _targetIndicatorMap: Map<Node, EnemyWaveIndicator> = new Map();

    /** 正在加载的目标请求，用请求身份隔离回收后复用的节点 */
    private _targetIndicatorLoadingMap = new Map<Node, TargetIndicatorData>();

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
        this.views['waringTimeRoot'] = null;
        this.views['waringTime'] = null;
        this.views['stopBtn'] = null;
        this.views['hitRed'] = null;
        this.views['captureBar'] = null;
        this.views['touch'] = null;
        this.views['topCommonBar'] = null;
        this.views['effectParent'] = null;
        this.views['black'] = null;
        this.views['dps'] = null;
        this.views['gmTest'] = null;
        this.views['unitNum'] = null;
        this.views['rvoNum'] = null;
        this.views['helpBtn'] = null;
        this.views['listArrow'] = null;
        this.views['autoAttack'] = null;
        this.views['autoSkill'] = null;
        this.views['waringIndicator'] = null;
        this.views['task'] = null;
        this.views['getItem'] = null;
        this.views['backpack'] = null;
        this.views['novice'] = null;
        this.views['settlementDate'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 离场时释放技能面板监听，并使未完成的图标加载失效 */
    protected onDestroy() {
        this._autoAttackIconLoadVersion += 1;
        // 初始化中途失败时，技能面板可能尚未创建。
        if (this._skillPanel !== null) {
            this._skillPanel.destroy();
        }
        super.onDestroy();
    }

    /** 装备拾取暂存后按顺序显示获取提示 */
    public showEquipmentPickupNotice(items: Pick<EquipmentInstance, 'itemId' | 'enhanceLevel' | 'baseValues' | 'weaponFeatures' | 'weaponDamageBonusPercent'>[]) {
        this._equipmentPickupNotice.enqueue(items);
    }

    /** 初始化靶场 DPS 面板 */
    private initBattleDpsPanel() {
        const dpsNode = this.views['dps'];
        let battleDpsPanel = dpsNode.getComponent(BattleDpsPanel);
        if (battleDpsPanel === null) {
            battleDpsPanel = dpsNode.addComponent(BattleDpsPanel);
        }
        battleDpsPanel.initUI();
        this._battleDpsPanel = battleDpsPanel;
    }

    /** 初始化 Boss 战黑幕转场脚本 */
    private initBossBattleTransition() {
        const blackNode = this.views['black'];
        let bossBattleTransition = blackNode.getComponent(BossBattleTransition);
        if (bossBattleTransition === null) {
            bossBattleTransition = blackNode.addComponent(BossBattleTransition);
        }
        bossBattleTransition.initUI();
        this._bossBattleTransition = bossBattleTransition;
    }

    private addListener() {
        this.refreshEndlessWave();
        this._bossHpBar = this.views['topCommonBar'].getChildByName('bossHp').addComponent(BossHpBar);
        this._bossHpBar.initUI();
        this._settlementCountdownLabel = this.views['settlementDate'].getChildByName('txt').getComponent(Label);
        this._displaySettlementSecond = -1;
        this.views['settlementDate'].active = false;
        this._equipmentPickupNotice = this.views['getItem'].addComponent(EquipmentPickupNotice);
        this._equipmentPickupNotice.initUI();
        this._goldPanel = new GoldPanel(this.views['gold']);
        this._expPanel = new ExpPanel(this.views['exp']);
        // 每次进入战斗默认开启自动技能，移动托管保持独立。
        if (!app.userModel.isCastModeAuto) app.userModel.isCastModeAuto = true;
        // 普通对局开局默认开启移动托管，教程保留摇杆操作教学。
        app.combatData.autoPlay.setEnabled(app.combatData.mapId !== 0);
        this._skillPanel = new SkillPanel(this.views['skill'], this.views['touch']);
        this._timerPanel = new TimerPanel(
            this.views['battleTime'],
            this.views['waringTimeRoot'],
            this.views['waringTime'],
        );
        this._autoAttackIcon = this.views['autoAttack'].getChildByName('img').getChildByName('icon').getComponent(Sprite);
        this._autoSkillIcon = this.views['autoSkill'].getChildByName('img').getChildByName('icon').getComponent(Sprite);
        this.loadAutoAttackIcon();
        this._fieldEnemyNumLabel = this.views['unitNum'].getComponent(Label);
        this.views['rvoNum'].active = false;
        this.views['gmTest'].active = false;
        this.initBattleDpsPanel();
        this.initBossBattleTransition();
        app.combatData.commonBattleHUD = this;
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_EXP_EVENT, this.updateExp, this);
        app.notification.on(AppEventType.TRIGGER_ATTRIBUTE_THREE_EVENT, this.openAttributeThreeWindow, this);
        app.notification.on(AppEventType.TRIGGER_WEAPON_THREE_EVENT, this.openWeaponThreeWindow, this);
        app.notification.on(AppEventType.TRIGGER_ADVANCE_WEAPON_THREE_EVENT, this.openAdvanceWeaponThreeWindow, this);
        app.notification.on(AppEventType.TRIGGER_REWARD_THREE_EVENT, this.openMixedThreeWindow, this);
        app.notification.on(AppEventType.HERO_DEAD_EVENT, this.onHeroDead, this);
        app.notification.on(AppEventType.HERO_REVIVE_WINDOW_CLOSED_EVENT, this.onHeroReviveWindowClosed, this);
        app.notification.on(AppEventType.HERO_BATTLE_UI_READY_EVENT, this.refreshHeroBattleUI, this);
        app.notification.on(AppEventType.UPDATE_ENTRY_STATUS_EVENT, this.refreshEntryStatusIconList, this);
        app.notification.on(AppEventType.UPDATE_HERO_SKILL_EVENT, this.refreshHeroSkillDisplay, this);
        app.notification.on(AppEventType.HERO_HIT_FLASH_RED_EVENT, this.playHitFlashRed, this);
        app.notification.on(AppEventType.SHOW_CAPTURE_PROGRESS_EVENT, this.showCaptureProgressBar, this);
        app.notification.on(AppEventType.UPDATE_CAPTURE_PROGRESS_EVENT, this.updateCaptureProgressBar, this);
        app.notification.on(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT, this.hideCaptureProgressBar, this);
        app.notification.on(AppEventType.MSG_UPDATE_CAST_MODE, this.refreshAutoAttackIcon, this);
        app.notification.on(AppEventType.MSG_UPDATE_SKILL_LAYOUT, this.refreshSkillLayout, this);
        this.bindClickEvent(this.views['listBtn'], this.showExtendAttribute,true);
        this.views['stopBtn'].active = !app.directPlayMgr.isActive;
        this.bindClickEvent(this.views['stopBtn'], this.pauseGameSetting,true);
        this.bindClickEvent(this.views['helpBtn'], this.openBattleHelp, true);
        this.views['backpack'].active = !app.combatData.isEndlessMode;
        this.bindClickEvent(this.views['backpack'], this.openBackpack, true);
        this.bindClickEvent(this.views['autoAttack'], this.toggleAutoAttack, true);
        this.bindClickEvent(this.views['autoSkill'], this.toggleAutoSkill, true);
        this.refreshSkillLayout();
        this.initStatusIcon();
        if (app.combatData.heroData.stats) {
            this.refreshHeroBattleUI();
        }
        this._goldPanel.init();
        this.updateGold();
        let experience = 0;
        let nextLevelExp = 1;
        let level = 1;
        if (app.combatData.heroData.stats) {
            experience = app.combatData.heroData.stats.currentExperience;
            nextLevelExp = app.combatData.heroData.stats.currentNextLevelExp;
            level = app.combatData.heroData.stats.currentLevel;
        }
        this._expPanel.init(experience, nextLevelExp, level);
        this._questPanel = this.views['task'].addComponent(BattleQuestPanel);
        this._questPanel.initUI();
        this._timerPanel.init();
        this._hitRedAnim = this.views['hitRed'].getComponent(Animation);
        this.views['hitRed'].active = false;
        this._enemyWaveWarningNode = this.views['topCommonBar'].getChildByName('waring');
        this._enemyWaveWarningAnimation = this._enemyWaveWarningNode.getComponent(Animation);
        this._enemyWaveWarningLabel = this._enemyWaveWarningNode.getChildByName('img').getChildByName('txt').getComponent(Label);
        this._enemyWaveWarningAnimation.off(Animation.EventType.FINISHED, this.onEnemyWaveWarningFinished, this);
        this._enemyWaveWarningAnimation.on(Animation.EventType.FINISHED, this.onEnemyWaveWarningFinished, this);
        this._enemyWaveWarningNode.active = false;
        this._eventNoticeNode = this.views['topCommonBar'].getChildByName('eventNotice');
        this._eventNoticeAnimation = this._eventNoticeNode.getComponent(Animation);
        this._eventNoticeLabel = this._eventNoticeNode.getChildByName('img').getChildByName('txt').getComponent(Label);
        this._eventNoticeAnimation.off(Animation.EventType.FINISHED, this.onEventNoticeFinished, this);
        this._eventNoticeAnimation.on(Animation.EventType.FINISHED, this.onEventNoticeFinished, this);
        this._eventNoticeNode.active = false;
        this.initStatusIconExpandState();
        this.initCaptureProgressBar();
        this.hideCaptureProgressBar();
    }

    /** 按Boss拾取流程剩余时间更新显示，负数结束并隐藏 */
    public refreshBossSettlementCountdown(remainingSeconds: number) {
        /** 向上取整，避免刚击杀就从9秒开始显示 */
        const second = remainingSeconds < 0 ? -1 : Math.ceil(remainingSeconds);
        if (second === this._displaySettlementSecond) return;
        this._displaySettlementSecond = second;
        this.views['settlementDate'].active = second >= 0;
        if (second >= 0) this._settlementCountdownLabel.string = String(second);
    }

    /** GM立即触发一条局内奖励支线 */
    public async triggerSideQuestByGm() {
        return await this._questPanel.triggerSideQuestByGm();
    }

    /** 第一关指定波次的固定傀儡任务入口 */
    public async triggerFirstStageSkeletonQuest() {
        await this._questPanel.triggerFirstStageSkeletonQuest();
    }

    /** 获取局内奖励任务存档 */
    public getSideQuestSaveData() {
        return this._questPanel.getSideQuestSaveData();
    }

    /** 恢复局内奖励任务 */
    public async restoreSideQuests(data: SideQuestSaveData | undefined, elapsedSeconds: number) {
        await this._questPanel.restoreSideQuests(data, elapsedSeconds);
    }

    /** 托管读取最近的非精英支线目标及占领范围 */
    public getAutoPlaySideQuestTarget(position: Vec3, out: Vec3) {
        return this._questPanel.getAutoPlaySideQuestTarget(position, out);
    }

    /** 当前昼夜主线任务是否完成 */
    public get isMainQuestCompleted() {
        return this._questPanel.isMainQuestCompleted;
    }

    /** 夜晚隐藏任务独立于UI中的存活主线 */
    public get isNightBossQuestCompleted() {
        return this._questPanel.isNightBossQuestCompleted;
    }

    /** 正式Boss出现或恢复其死亡流程时激活1003隐藏任务 */
    public activateNightBossQuest() {
        this._questPanel.activateNightBossQuest();
    }

    /** 记录白天主线或夜晚胜利支线的Boss击杀 */
    public recordMainQuestBossKilled(isFinalElite = false) {
        this._questPanel.recordBossKilled(isFinalElite);
    }

    /** 完成黑夜存活主线，返回是否应判定胜利 */
    public completeMainSurvivalQuest() {
        return this._questPanel.completeSurvivalQuest();
    }

    /** 首次释放教程技能后，将主线目标切换为消灭狼群 */
    public startNoviceWolfQuest() {
        this._questPanel.startNoviceWolfQuest();
    }

    /** 正常完成教程或触发超时胜利时完成教程主线 */
    public completeNoviceMainQuest() {
        this._questPanel.completeMainQuest();
    }

    /** 敌群或首领来袭警告按触发顺序等待播放 */
    public showEnemyWaveWarning(isBossWave: boolean, warningText: string = isBossWave ? '首 领 来 袭！' : '敌 群 来 袭！') {
        this._battleNoticeQueue.push({ type: 'warning', text: warningText });
        this.playNextBattleNotice();
    }

    /** 新支线任务出现时排队显示提示，无音效 */
    public showEventNotice(text: string) {
        this._battleNoticeQueue.push({ type: 'event', text });
        this.playNextBattleNotice();
    }

    /** 动画结束驱动队列，保证两类提示不会同时显示 */
    private playNextBattleNotice() {
        if (this._enemyWaveWarningNode.active || this._eventNoticeNode.active || this._battleNoticeQueue.length === 0) {
            return;
        }
        /** 本次轮到播放的提示 */
        const notice = this._battleNoticeQueue.shift();
        if (notice.type === 'warning') {
            this._enemyWaveWarningLabel.string = notice.text;
            this._enemyWaveWarningNode.active = true;
            this._enemyWaveWarningAnimation.stop();
            this._enemyWaveWarningAnimation.play();
            app.audioMgr.playWaringClip();
        } else {
            this._eventNoticeLabel.string = notice.text;
            this._eventNoticeNode.active = true;
            this._eventNoticeAnimation.stop();
            this._eventNoticeAnimation.play();
        }
    }

    /** 敌群警告横幅动画播放完成 */
    private onEnemyWaveWarningFinished() {
        this._enemyWaveWarningNode.active = false;
        this.playNextBattleNotice();
    }

    /** 支线提示动画结束后隐藏，再播放下一条提示 */
    private onEventNoticeFinished() {
        this._eventNoticeNode.active = false;
        this.playNextBattleNotice();
    }

    /** 显示 Boss 屏幕边缘持续方向指示 */
    public async showBossWaveIndicator(bossNode: Node) {
        /** 本次出生对应的单位注册系统 */
        const registry = app.combatData.unitRegistrySystem;
        await this.showTargetIndicator({
            targetNode: bossNode,
            iconPath: BOSS_INDICATOR_ICON_PATH,
            isCurrent: () => {
                /** 异步加载返回后目标对应的运行时 */
                const runtime = registry.getUnitByNode(bossNode);
                return registry === app.combatData.unitRegistrySystem && runtime !== null && !(runtime.stats as UnitStats).isDead;
            },
        });
    }

    /** 每个目标独立创建指示器，按目标类型决定入镜后是否悬浮头顶 */
    public async showTargetIndicator(data: TargetIndicatorData) {
        /** 本次指示目标 */
        const targetNode = data.targetNode;
        if (this._targetIndicatorMap.has(targetNode) || this._targetIndicatorLoadingMap.has(targetNode)) {
            return;
        }
        this._targetIndicatorLoadingMap.set(targetNode, data);
        try {
            /** 当前类型的方向图标资源 */
            const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
                data.iconPath,
                SpriteFrame,
                ENEMY_WAVE_INDICATOR_BUNDLE_NAME,
            );
            // 加载跨帧时可能退出战斗、完成任务或回收目标，只处理仍有效的原请求。
            if (!this.node.isValid || this._targetIndicatorLoadingMap.get(targetNode) !== data
                || !targetNode.isValid || !targetNode.activeInHierarchy || !data.isCurrent()) {
                return;
            }
            /** 校验后同步取池，避免排队期间目标再次失效 */
            const indicatorNode = app.objectPoolManager.spawnImmediately(
                ENEMY_WAVE_INDICATOR_POOL_KEY,
                this.views['waringIndicator'],
                {
                    targetNode: targetNode,
                    inScreenTargetNode: data.inScreenTargetNode,
                    iconSpriteFrame: iconSpriteFrame,
                    onRecycled: () => this._targetIndicatorMap.delete(targetNode),
                },
            );
            /** 当前目标的方向指示器脚本 */
            const indicator = app.objectPoolManager.getCachedScript<EnemyWaveIndicator>(indicatorNode);
            this._targetIndicatorMap.set(targetNode, indicator);
        } finally {
            if (this._targetIndicatorLoadingMap.get(targetNode) === data) {
                this._targetIndicatorLoadingMap.delete(targetNode);
            }
        }
    }

    /** 目标死亡、完成或回收时移除指示，并取消尚未完成的加载 */
    public removeTargetIndicator(targetNode: Node) {
        this._targetIndicatorLoadingMap.delete(targetNode);
        /** 目标可能在图标加载完成前结束 */
        const indicator = this._targetIndicatorMap.get(targetNode);
        if (indicator === undefined) {
            return;
        }
        indicator.recycleSelf();
    }

    /** 退出界面时清理全部持续目标指示器 */
    private clearAllTargetIndicator() {
        this._targetIndicatorLoadingMap.clear();
        for (const indicator of this._targetIndicatorMap.values()) {
            indicator.recycleSelf();
        }
    }

    /** 初始化属性栏为收起状态 */
    private initStatusIconExpandState() {
        /** 属性栏按钮节点 */
        const listBtn = this.views['listBtn'];
        listBtn.setPosition(listBtn.position.x, STATUS_ICON_COLLAPSED_POSITION_Y, listBtn.position.z);
        this.views['expand'].active = false;
        this.views['listArrow'].setRotationFromEuler(0, 0, 180);
        this._isStatusIconExpanded = false;
        this._isStatusIconMovePlaying = false;
    }

    /** 只切换移动托管并刷新按钮状态 */
    private toggleAutoAttack() {
        app.combatData.autoPlay.setEnabled(!app.combatData.autoPlay.enabled);
        this.refreshAutoAttackIcon();
    }

    /** 独立切换主动技能自动施法，由模式通知同步技能栏与图标 */
    private toggleAutoSkill() {
        app.userModel.isCastModeAuto = !app.userModel.isCastModeAuto;
    }

    /** 并行加载移动托管与自动技能各自的开关图标 */
    private async loadAutoAttackIcon() {
        const loadVersion = ++this._autoAttackIconLoadVersion;
        const [enabledSpriteFrame, disabledSpriteFrame, moveEnabledSpriteFrame, moveDisabledSpriteFrame] = await Promise.all([
            app.loadResMgr.loadAsset<SpriteFrame>(
                AUTO_CAST_ENABLED_ICON_PATH,
                SpriteFrame,
                BATTLE_COMMON_BUNDLE_NAME,
            ),
            app.loadResMgr.loadAsset<SpriteFrame>(
                AUTO_CAST_DISABLED_ICON_PATH,
                SpriteFrame,
                BATTLE_COMMON_BUNDLE_NAME,
            ),
            app.loadResMgr.loadAsset<SpriteFrame>(
                AUTO_MOVE_ENABLED_ICON_PATH,
                SpriteFrame,
                BATTLE_COMMON_BUNDLE_NAME,
            ),
            app.loadResMgr.loadAsset<SpriteFrame>(
                AUTO_MOVE_DISABLED_ICON_PATH,
                SpriteFrame,
                BATTLE_COMMON_BUNDLE_NAME,
            ),
        ]);
        if (loadVersion !== this._autoAttackIconLoadVersion) {
            return;
        }
        this._autoCastEnabledSpriteFrame = enabledSpriteFrame;
        this._autoCastDisabledSpriteFrame = disabledSpriteFrame;
        this._autoMoveEnabledSpriteFrame = moveEnabledSpriteFrame;
        this._autoMoveDisabledSpriteFrame = moveDisabledSpriteFrame;
        this.refreshAutoAttackIcon();
    }

    /** 分别按移动托管与自动技能开关刷新各自图标 */
    private refreshAutoAttackIcon() {
        if (this._autoCastEnabledSpriteFrame === null || this._autoCastDisabledSpriteFrame === null) {
            return;
        }
        this._autoAttackIcon.spriteFrame = app.combatData.autoPlay.enabled
            ? this._autoMoveEnabledSpriteFrame
            : this._autoMoveDisabledSpriteFrame;
        this._autoSkillIcon.spriteFrame = app.userModel.isCastModeAuto
            ? this._autoCastEnabledSpriteFrame
            : this._autoCastDisabledSpriteFrame;
    }

    /** 刷新技能栏左右布局 */
    private refreshSkillLayout() {
        /** 技能栏节点 */
        const skillNode = this.views['skill'];
        /** 技能栏对齐组件 */
        const skillWidget = skillNode.getComponent(Widget);
        /** 是否显示在右侧 */
        const isSkillLayoutOpen = app.userModel.isSkillLayoutOpen;
        skillWidget.isAlignLeft = !isSkillLayoutOpen;
        skillWidget.isAlignRight = isSkillLayoutOpen;
        if (isSkillLayoutOpen) {
            skillWidget.right = 20;
        } else {
            skillWidget.left = 20;
        }
        skillWidget.updateAlignment();
    }

    /** 初始化占领进度条脚本 */
    private initCaptureProgressBar() {
        const captureBarNode = this.views['captureBar'];
        let captureProgressBar = captureBarNode.getComponent(HudProgressBar);
        if (captureProgressBar === null) {
            captureProgressBar = captureBarNode.addComponent(HudProgressBar);
        }
        captureProgressBar.initUI();
        this._captureProgressBar = captureProgressBar;
    }

    /**初始化状态栏图标*/
    private initStatusIcon() {
        this._statusIconList = this.views['statsList'].addComponent(BattleIconList);
        this._statusIconList.initUI('stats');
        this._weaponIconList = this.views['weaponList'].addComponent(BattleIconList);
        this._weaponIconList.initUI('weapon');
    }

    /** 刷新属性状态栏 */
    private refreshEntryStatusIconList() {
        const heroStats = app.combatData.heroData.stats;
        this._statusIconList.refreshStatusIconList(heroStats);
    }

    /** 英雄战斗 UI 数据就绪后统一刷新 HUD */
    private refreshHeroBattleUI() {
        this._skillPanel.init();
        this.refreshEntryStatusIconList();
        this.refreshWeaponIconList();
        this.refreshTargetRangeDpsSkillList();
    }

    /** 更新金币 */
    public updateGold() {
        this._goldPanel.updateGold();
    }

    /** 更新经验 */
    public updateExp(experience: number, nextLevelExp: number, level: number) {
        this._expPanel.updateExp(experience, nextLevelExp, level);
    }

    protected update(dt: number) {
        for (const indicator of this._treasureLocations) indicator.checkTarget();
        this._timerPanel.tick();
        this._questPanel.tick();
        this._goldPanel.tick(dt);
        this._expPanel.tick(dt);
        this._skillPanel.tick(dt);
        this._weaponIconList.refreshWeaponCooldown();
    }

    /** 刷新英雄技能栏 */
    private refreshHeroSkillDisplay() {
        if (!app.combatData.heroData.stats) {
            return;
        }
        this._skillPanel.refreshHeroSkillDisplay();
        this.refreshWeaponIconList();
        this.refreshTargetRangeDpsSkillList();
    }

    /** 刷新武器图标栏 */
    private async refreshWeaponIconList() {
        const heroStats = app.combatData.heroData.stats as HeroStats;
        await this._weaponIconList.refreshWeaponIconList(heroStats);
    }

    /** 开启属性三选一窗口 */
    public openAttributeThreeWindow() {
        /** 奖励窗口初始化参数 */
        const initData: EntrySelectWindowInitData = {
            mode: entryWindowModel.stats,
            titleText: '等级升级奖励',
        };
        this.enqueueRewardWindow(initData);
    }

    /** 开启武器三选一窗口 */
    public openWeaponThreeWindow(grantAllOnCardSelect: boolean = false) {
        /** 奖励窗口初始化参数 */
        const initData: EntrySelectWindowInitData = {
            mode: entryWindowModel.weapon,
            titleText: '等级升级奖励',
            grantAllOnCardSelect: grantAllOnCardSelect,
        };
        this.enqueueRewardWindow(initData);
    }

    /** 开启无条件进化武器三选一窗口 */
    public openAdvanceWeaponThreeWindow(titleText: string = '进化武器奖励', grantAllOnCardSelect: boolean = false) {
        /** 奖励窗口初始化参数 */
        const initData: EntrySelectWindowInitData = {
            mode: entryWindowModel.advanceWeapon,
            titleText: titleText,
            grantAllOnCardSelect: grantAllOnCardSelect,
        };
        this.enqueueRewardWindow(initData);
    }

    /** 开启混合三选一窗口 */
    public openMixedThreeWindow(titleText: string) {
        /** 奖励窗口初始化参数 */
        const initData: EntrySelectWindowInitData = {
            mode: entryWindowModel.mixing,
            titleText: titleText,
        };
        this.enqueueRewardWindow(initData);
    }

    /** 玩家死亡时中断瞄准并隐藏词条选择层，保留奖励流程等待复活 */
    private onHeroDead() {
        // 死亡后取消尚未完成的背包与装备详情加载，避免晚到的窗口遮住死亡界面。
        app.uiMgr.invalidateWindowRequests(AppEventType.GAME_EQUIP_WINDOW);
        app.uiMgr.invalidateWindowRequests(AppEventType.GAME_EQUIP_POP_WINDOW);
        this._skillPanel.cancelAimSessionByExternalPause();
        this.setEntrySelectVisible(false);
    }

    /** 复活弹窗关闭完成后恢复词条选择流程 */
    private onHeroReviveWindowClosed() {
        this.setEntrySelectVisible(true);
    }

    /** 设置词条选择层显示状态 */
    public setEntrySelectVisible(visible: boolean) {
        this.views['entrySelect'].active = visible;
        if (visible) {
            this.tryShowNextRewardWindow();
        }
    }

    /** 切换属性栏展开状态 */
    public showExtendAttribute() {
        if (this._isStatusIconMovePlaying) {
            return;
        }

        if (this._isRewardStatusIconSessionActive) {
            this._hasRewardStatusIconManualChanged = true;
        }
        this.setStatusIconExpanded(!this._isStatusIconExpanded);
    }

    /** 设置属性栏展开状态 */
    private setStatusIconExpanded(isExpanding: boolean) {
        /** 属性栏按钮节点 */
        const listBtn = this.views['listBtn'];
        this.views['listArrow'].setRotationFromEuler(0, 0, isExpanding ? 0 : 180);
        if (isExpanding) {
            this.views['expand'].active = true;
        }
        /** 属性栏目标坐标 */
        const targetPosition = new Vec3(
            listBtn.position.x,
            isExpanding ? STATUS_ICON_EXPANDED_POSITION_Y : STATUS_ICON_COLLAPSED_POSITION_Y,
            listBtn.position.z,
        );
        this._isStatusIconExpanded = isExpanding;
        this._isStatusIconMovePlaying = true;
        Tween.stopAllByTarget(listBtn);
        tween(listBtn)
            .to(0.5, { position: targetPosition }, { easing: 'quartOut' })
            .call(() => {
                if (!isExpanding) {
                    this.views['expand'].active = false;
                }
                this._isStatusIconMovePlaying = false;
            })
            .start();
    }

    /** 奖励窗口入队 */
    private enqueueRewardWindow(initData: EntrySelectWindowInitData) {
        this._rewardWindowQueue.push(initData);
        this.tryShowNextRewardWindow();
    }

    /** 尝试显示下一个奖励窗口 */
    private tryShowNextRewardWindow() {
        if (this._isRewardWindowShowing) {
            return;
        }
        if (app.combatData.battlePauseSystem.hasReason(BattlePauseReason.GAME_OVER)) {
            return;
        }
        if (this._rewardWindowQueue.length <= 0) {
            this.finishRewardStatusIconSession();
            app.combatData.battlePauseSystem.resume(BattlePauseReason.REWARD);
            return;
        }

        /** 当前待展示窗口模式 */
        const windowInitData = this._rewardWindowQueue.shift() as EntrySelectWindowInitData;
        /** 当前待展示窗口模式 */
        const windowMode = windowInitData.mode;
        if (!EntrySelectWindow.hasAnySelectableCandidate(windowMode)) {
            this.tryShowNextRewardWindow();
            return;
        }

        this.beginRewardStatusIconSession();
        this._isRewardWindowShowing = true;
        app.combatData.battlePauseSystem.pause(BattlePauseReason.REWARD);
        this._skillPanel.cancelAimSessionByExternalPause();

        /** 奖励窗口初始化参数 */
        windowInitData.onClosed = this.onRewardWindowClosed.bind(this);
        app.uiMgr.showView(AppEventType.GAME_REWARD_THREE_WINDOW, this.views['entrySelect'], windowInitData);
    }

    /** 当前奖励窗口关闭完成 */
    private onRewardWindowClosed() {
        this._isRewardWindowShowing = false;
        this.tryShowNextRewardWindow();
    }

    /** 开始词条选择期间的属性栏状态管理 */
    private beginRewardStatusIconSession() {
        if (this._isRewardStatusIconSessionActive) {
            return;
        }

        this._isRewardStatusIconSessionActive = true;
        this._rewardStatusIconInitialExpanded = this._isStatusIconExpanded;
        this._hasRewardStatusIconManualChanged = false;
        if (!this._rewardStatusIconInitialExpanded) {
            this.setStatusIconExpanded(true);
        }
    }

    /** 结束词条选择期间的属性栏状态管理 */
    private finishRewardStatusIconSession() {
        if (!this._isRewardStatusIconSessionActive) {
            return;
        }

        if (!this._hasRewardStatusIconManualChanged && !this._rewardStatusIconInitialExpanded) {
            this.setStatusIconExpanded(false);
        }
        this._isRewardStatusIconSessionActive = false;
        this._hasRewardStatusIconManualChanged = false;
    }

    /** 被高优先级界面要求中断当前技能瞄准 */
    public cancelSkillAimSessionByExternalPause() {
        this._skillPanel.cancelAimSessionByExternalPause();
    }

    /** 游戏暂停设置界面 */
    public pauseGameSetting() {
        app.notification.emit(AppEventType.GAME_OPEN_SETTING_EVENT, {
            source: 'battle',
            pauseGame: true,
            resumeGameOnClose: true,
        });
    }

    /** 地图与技能按钮就绪后挂载新手引导 */
    public async startNoviceTutorial() {
        await this._skillPanel.waitUntilReady();
        /** 当前教程预制体 */
        const prefab = await app.loadResMgr.loadAsset<Prefab>('prefab/noviceTipsWindow', Prefab, 'commonWindow');
        if (!this.isValid) return;
        /** 本局独立教程节点 */
        const node = instantiate(prefab);
        this.views['novice'].addChild(node);
        app.combatData.noviceTutorial = node.addComponent(NoviceTutorial);
        app.combatData.noviceTutorial.initUI();
        this.views['autoAttack'].active = false;
        this.views['autoSkill'].active = false;
        this.views['stopBtn'].active = false;
    }

    /** 背包销毁前衔接教程技能提示 */
    public onNoviceBackpackClosed() {
        app.combatData.noviceTutorial.onBackpackClosed(this._skillPanel.getSkillSlot(102)).catch(error => {
            console.error('[BattleCommon] 教程背包关闭衔接失败', error);
        });
    }

    /** 教程暂停期间也立即同步技能按钮的就绪状态 */
    public refreshNoviceSkillCooldown() {
        this._skillPanel.refreshSkillCooldown();
    }

    /** 打开背包前暂停，加载失败或请求失效时释放暂停来源 */
    private async openBackpack() {
        // 无尽模式使用入场装备，不开放局内背包。
        if (app.combatData.isEndlessMode) return;
        /** 当前战斗暂停管理器，避免异步加载结束后误操作下一局 */
        const pauseSystem = app.combatData.battlePauseSystem;
        pauseSystem.pause(BattlePauseReason.BACKPACK);
        try {
            /** 唯一背包窗口实例 */
            const window = await app.uiMgr.showUniqueWindow(AppEventType.GAME_EQUIP_WINDOW, { battle: true, pauseSystem });
            if (window === null) pauseSystem.resume(BattlePauseReason.BACKPACK);
            else if (app.combatData.mapId === 0) app.combatData.noviceTutorial.onBackpackOpened();
        } catch (error) {
            pauseSystem.resume(BattlePauseReason.BACKPACK);
            console.error('[BattleCommon] 局内装备界面打开失败', error);
        }
    }

    /** 打开局内帮助界面 */
    public async openBattleHelp(data?: BattleHelpOpenData) {
        app.combatData.battlePauseSystem.pause(BattlePauseReason.HELP);
        const battleHelpWindow = await app.uiMgr.showUniqueWindow(AppEventType.GAME_HELP_WINDOW, data);
        if (battleHelpWindow === null) {
            app.combatData.battlePauseSystem.resume(BattlePauseReason.HELP);
            return false;
        }
        return true;
    }

    /** 玩家受到实际伤害时播放一次闪红动画 */
    private playHitFlashRed() {
        this.views['hitRed'].active = true;
        this._hitRedAnim.play();
        // 残血循环音效暂时停用。
        // app.audioMgr.playLowHealthClip();
    }

    /** 显示占领进度条 */
    private showCaptureProgressBar() {
        this._captureProgressBar.show();
    }

    /** 更新占领进度条 */
    private updateCaptureProgressBar(progress: number, target: Node) {
        this._captureProgressTargets.set(target, progress);
        this.refreshCaptureProgressTarget();
    }

    /** 隐藏占领进度条 */
    private hideCaptureProgressBar(target?: Node) {
        if (target === undefined) {
            this._captureProgressTargets.clear();
        } else {
            this._captureProgressTargets.delete(target);
        }
        this.refreshCaptureProgressTarget();
    }

    /** 重叠范围显示最近方尖碑，一座完成或离开不会隐藏其他目标进度 */
    private refreshCaptureProgressTarget() {
        /** 最近方尖碑距离平方 */
        let nearestDistance = Number.POSITIVE_INFINITY;
        /** 最近方尖碑进度，负一表示当前没有修复目标 */
        let nearestProgress = -1;
        /** 逐座比较当前占点目标与其独立进度 */
        for (const [target, progress] of this._captureProgressTargets) {
            // 同帧建筑可能销毁，清理已经无效的目标。
            if (!target.isValid) {
                this._captureProgressTargets.delete(target);
                continue;
            }
            /** 目标到玩家的距离平方 */
            const distance = Vec3.squaredDistance(target.worldPosition, app.combatData.heroData.node.worldPosition);
            if (distance < nearestDistance) {
                nearestDistance = distance;
                nearestProgress = progress;
            }
        }
        if (nearestProgress < 0) {
            this._captureProgressBar.hide();
        } else {
            this._captureProgressBar.show();
            this._captureProgressBar.showProgress(nearestProgress);
        }
    }

    /** 直接显示固定血条，同一目标重复调用时保留延迟扣血效果 */
    public showBossHp(unitStats: UnitStats) {
        if (!unitStats.isDead) {
            if (this._bossHpTarget === unitStats.node) {
                this._bossHpBar.refreshHp(unitStats.currentHp, unitStats.maxHealth);
            } else {
                this._bossHpTarget = unitStats.node;
                this._bossHpBar.show(unitStats.currentHp, unitStats.maxHealth);
            }
        }
    }

    /** 刷新 Boss 血条 */
    public refreshBossHp(unitStats: UnitStats) {
        if (this._bossHpTarget === unitStats.node) {
            this._bossHpBar.refreshHp(unitStats.currentHp, unitStats.maxHealth);
        }
    }

    /** 移除 Boss 血条 */
    public removeBossHp(unitStats: UnitStats) {
        this.removeTargetIndicator(unitStats.node);
        if (this._bossHpTarget === unitStats.node) {
            this._bossHpTarget = null;
            this._bossHpBar.hide();
        }
    }

    /** 获取通用顶部进度条父节点 */
    public get getTopProgressParent(): Node {
        return this.views['topCommonBar'];
    }

    /** 获取通用HUD特效父节点 */
    public get getHudEffectParent(): Node {
        return this.views['effectParent'];
    }

    /** 获取经验飞入目标节点 */
    public get getExpFlyTarget(): Node {
        return this.views['exp'].getChildByName('effect');
    }

    /** 开启彩词条专用三选一窗口 */
    public openColorAffixThreeWindow() {
        this.enqueueRewardWindow({
            mode: entryWindowModel.colorAffix,
            titleText: '彩词条测试',
        });
    }

    /** 播放经验火焰抵达动画 */
    public playExpArriveEffect() {
        /** 经验火焰特效节点 */
        const effectNode = this.views['exp'].getChildByName('effect');
        /** 经验火焰抵达动画组件 */
        const effectAnimation = effectNode.getComponent(Animation);
        effectAnimation.play();
    }

    /** 开始 Boss 战表现 */
    public startBossBattle(bossNode: Node) {
        const bossRuntime = app.combatData.unitRegistrySystem.getUnitByNode(bossNode);
        if (bossRuntime === null) {
            throw new Error('[BattleCommon] Boss 生成后未找到运行时，无法显示血条');
        }
        this.showBossHp(bossRuntime.stats as UnitStats);
        app.audioMgr.playBossBattleAudio();
    }

    /** 被动 Boss 首次激活仇恨时显示警告和血条 */
    public startBossBattleByHatred(unitStats: UnitStats) {
        this.showEnemyWaveWarning(true, '你惊动了高危目标');
        this.showBossHp(unitStats);
        // 首次攻击直接击杀 Boss 时，不启动战斗音乐。
        if (!unitStats.isDead) {
            app.audioMgr.playBossBattleAudio();
        }
    }

    /** 播放普通怪靶场转场，并在黑幕内准备靶场内容 */
    public async playEnemyTargetRangeTransition(prepareTargetRange: () => Promise<void>) {
        await this._bossBattleTransition.playTargetRangeTransition(
            Vec3.ZERO,
            prepareTargetRange,
        );
    }

    /** 显示靶场 DPS 节点 */
    public showTargetRangeDpsPanel() {
        this._battleDpsPanel.showForTargetRange();
    }

    /** 显示场上怪物数量 */
    public showFieldEnemyNum(unitCount: number) {
        this.views['gmTest'].active = true;
        this.refreshFieldEnemyNum(unitCount);
    }

    /** 刷新场上怪物数量 */
    public refreshFieldEnemyNum(unitCount: number) {
        this._fieldEnemyNumLabel.string = `怪物数量：${unitCount}`;
    }

    /** 场上怪物数量是否正在显示 */
    public get isFieldEnemyNumVisible() {
        return this.views['gmTest'].active;
    }

    /** 开始靶场 DPS 统计 */
    public async startTargetRangeDpsTracking() {
        await this._battleDpsPanel.startTracking();
    }

    /** 刷新靶场技能统计列表 */
    private async refreshTargetRangeDpsSkillList() {
        await this._battleDpsPanel.refreshSkillStatisticsList();
    }

    /** 上报单个技能伤害统计 */
    public reportTargetRangeSkillDamage(skillId: number, damage: number) {
        this._battleDpsPanel.recordSkillDamage(skillId, damage);
    }
}
