import { _decorator, Animation, instantiate, Label, Node, Prefab, UITransform, Vec3 } from 'cc';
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
import { EntrySelectWindow } from '../EntrySelect/entrySelectWindow';
import { EntrySelectWindowInitData, entryWindowModel } from '../EntrySelect/entrySelectTypes';
import { GuideArrowRegisterConfig, GuideArrowSystem } from './guideArrowSystem';
import { HudProgressBar } from './hudProgressBar';
import { BossHpBar } from './bossHpBar';
import { BossBattleTransition } from './bossBattleTransition';
import { BattleDpsPanel } from './battleDpsPanel';
import { BattlePauseReason } from '../../systems/battlePauseSystem';

const { ccclass } = _decorator;

@ccclass('BattleCommon')
export class BattleCommon extends BaseWindow {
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

    /** 当前波次文本 */
    private _battleWaveText: Label = null;

    /** 奖励窗口队列 */
    private _rewardWindowQueue: EntrySelectWindowInitData[] = [];

    /** 当前是否正在显示奖励窗口 */
    private _isRewardWindowShowing: boolean = false;

    /** 闪红动画组件 */
    private _hitRedAnim: Animation = null;

    /** 占领进度条脚本 */
    private _captureProgressBar: HudProgressBar = null;

    /** 属性栏动画组件 */
    private _statusIconAnim: Animation = null;

    /** 属性栏动画是否正在播放 */
    private _isStatusIconAnimPlaying: boolean = false;

    /** 属性栏动画结束后是否需要隐藏扩展栏 */
    private _needHideExpandAfterAnim: boolean = false;

    /** Boss 血条脚本映射 */
    private _bossHpBarMap: Map<Node, BossHpBar> = new Map();

    /** Boss 血条加载中的节点集合 */
    private _bossHpLoadingSet: Set<Node> = new Set();

    /** Boss 战黑幕转场脚本 */
    private _bossBattleTransition: BossBattleTransition = null;

    /** Boss 战警戒线节点列表 */
    private _bossArenaWarningNodeList: Node[] = [];

    /** 靶场 DPS 面板脚本 */
    private _battleDpsPanel: BattleDpsPanel = null;

    /** 靶场怪物数量文本 */
    private _targetRangeUnitNumLabel: Label = null;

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
        this.views['waringTime'] = null;
        this.views['stopBtn'] = null;
        this.views['hitRed'] = null;
        this.views['captureBar'] = null;
        this.views['guideArrowRang'] = null;
        this.views['touch'] = null;
        this.views['topCommonBar'] = null;
        this.views['effectParent'] = null;
        this.views['black'] = null;
        this.views['dps'] = null;
        this.views['unitNum'] = null;

        this.views['Button'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI();
        this._goldPanel = new GoldPanel(this.views['gold']);
        this._expPanel = new ExpPanel(this.views['exp']);
        this._skillPanel = new SkillPanel(this.views['skill'], this.views['touch']);
        this._timerPanel = new TimerPanel(this.views['battleTime'], this.views['waringTime']);
        this._battleWaveText = this.views['battleTime'].getChildByName('txt_1').getComponent(Label);
        this._targetRangeUnitNumLabel = this.views['unitNum'].getComponent(Label);
        this.views['unitNum'].active = false;
        this.initBattleDpsPanel();
        this.initGuideArrowSystem();
        this.initBossBattleTransition();
        this.addListener();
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

    /** 初始化引导箭头系统 */
    private initGuideArrowSystem() {
        /** 引导范围节点 */
        const guideArrowRangeNode = this.views['guideArrowRang'];
        /** 引导箭头系统脚本 */
        let guideArrowSystem = guideArrowRangeNode.getComponent(GuideArrowSystem);
        if (guideArrowSystem === null) {
            guideArrowSystem = guideArrowRangeNode.addComponent(GuideArrowSystem);
        }
        /** 引导箭头注册配置列表 */
        const guideConfigList: GuideArrowRegisterConfig[] = [
            {
                guideKey: 'capture_1099',
                targetBuildingId: 1099,
                arrowNodeName: 'guideArrow',
            },
        ];
        guideArrowSystem.initUI(guideConfigList);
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

    public addListener() {
        app.combatData.commonBattleHUD = this;
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_EXP_EVENT, this.updateExp, this);
        app.notification.on(AppEventType.TRIGGER_ATTRIBUTE_THREE_EVENT, this.openAttributeThreeWindow, this);
        app.notification.on(AppEventType.TRIGGER_WEAPON_THREE_EVENT, this.openWeaponThreeWindow, this);
        app.notification.on(AppEventType.TRIGGER_REWARD_THREE_EVENT, this.openMixedThreeWindow, this);
        app.notification.on(AppEventType.HERO_BATTLE_UI_READY_EVENT, this.refreshHeroBattleUI, this);
        app.notification.on(AppEventType.UPDATE_ENTRY_STATUS_EVENT, this.refreshEntryStatusIconList, this);
        app.notification.on(AppEventType.UPDATE_HERO_SKILL_EVENT, this.refreshHeroSkillDisplay, this);
        app.notification.on(AppEventType.UPDATE_HP_LOW_EVENT, this.playOrCloseHitFlashRed, this);
        app.notification.on(AppEventType.SHOW_CAPTURE_PROGRESS_EVENT, this.showCaptureProgressBar, this);
        app.notification.on(AppEventType.UPDATE_CAPTURE_PROGRESS_EVENT, this.updateCaptureProgressBar, this);
        app.notification.on(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT, this.hideCaptureProgressBar, this);
        app.notification.on(AppEventType.UPDATE_BATTLE_WAVE_EVENT, this.refreshBattleWaveText, this);
        this.bindClickEvent(this.views['listBtn'], this.showExtendAttribute,true);
        this.bindClickEvent(this.views['stopBtn'], this.pauseGameSetting,true);
        this.bindClickEvent(this.views['Button'], this.openGmWindow,true);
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
        this._timerPanel.init();
        this.refreshBattleWaveText(1);
        this._hitRedAnim = this.views['hitRed'].getComponent(Animation);
        this.playOrCloseHitFlashRed(false);
        this._statusIconAnim = this.views['expand'].parent.getComponent(Animation);
        this._statusIconAnim.on(Animation.EventType.FINISHED, this.onStatusIconAnimFinished, this);
        this.initCaptureProgressBar();
        this.hideCaptureProgressBar();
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
        void this.refreshWeaponIconList();
        void this.refreshTargetRangeDpsSkillList();
    }

    /** 更新金币 */
    public updateGold() {
        this._goldPanel.updateGold();
    }

    /** 更新经验 */
    public updateExp(experience: number, nextLevelExp: number, level: number) {
        this._expPanel.updateExp(experience, nextLevelExp, level);
    }

    /** 刷新当前波次文本 */
    private refreshBattleWaveText(wave: number) {
        this._battleWaveText.string = `第${wave}波`;
    }

    protected update(dt: number): void {
        this._timerPanel.tick();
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
        void this.refreshWeaponIconList();
        void this.refreshTargetRangeDpsSkillList();
    }

    protected onDestroy(): void {
        app.notification.off(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.off(AppEventType.UPDATE_EXP_EVENT, this.updateExp, this);
        app.notification.off(AppEventType.UPDATE_ENTRY_STATUS_EVENT, this.refreshEntryStatusIconList, this);
        app.notification.off(AppEventType.HERO_BATTLE_UI_READY_EVENT, this.refreshHeroBattleUI, this);
        app.notification.off(AppEventType.TRIGGER_ATTRIBUTE_THREE_EVENT, this.openAttributeThreeWindow, this);
        app.notification.off(AppEventType.TRIGGER_WEAPON_THREE_EVENT, this.openWeaponThreeWindow, this);
        app.notification.off(AppEventType.TRIGGER_REWARD_THREE_EVENT, this.openMixedThreeWindow, this);
        app.notification.off(AppEventType.UPDATE_HERO_SKILL_EVENT, this.refreshHeroSkillDisplay, this);
        app.notification.off(AppEventType.UPDATE_HP_LOW_EVENT, this.playOrCloseHitFlashRed, this);
        app.notification.off(AppEventType.SHOW_CAPTURE_PROGRESS_EVENT, this.showCaptureProgressBar, this);
        app.notification.off(AppEventType.UPDATE_CAPTURE_PROGRESS_EVENT, this.updateCaptureProgressBar, this);
        app.notification.off(AppEventType.HIDE_CAPTURE_PROGRESS_EVENT, this.hideCaptureProgressBar, this);
        app.notification.off(AppEventType.UPDATE_BATTLE_WAVE_EVENT, this.refreshBattleWaveText, this);
        this._statusIconAnim.off(Animation.EventType.FINISHED, this.onStatusIconAnimFinished, this);
        app.combatData.isBossArenaActive = false;
        app.combatData.isTargetRangeActive = false;
        this._bossArenaWarningNodeList.length = 0;
        this.clearAllBossHpBar(true);
        this._skillPanel.destroy();
        super.onDestroy();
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
    public openWeaponThreeWindow() {
        /** 奖励窗口初始化参数 */
        const initData: EntrySelectWindowInitData = {
            mode: entryWindowModel.weapon,
            titleText: '等级升级奖励',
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

    /**显示扩展属性栏*/
    public showExtendAttribute() {
        const expand = this.views['expand'];
        if (this._isStatusIconAnimPlaying) {
            return;
        }

        this._isStatusIconAnimPlaying = true;
        if (!expand.active) {
            this._needHideExpandAfterAnim = false;
            expand.active = true;
            this._statusIconAnim.play('statsOpneListAnim');
            return;
        }

        this._needHideExpandAfterAnim = true;
        this._statusIconAnim.play('statsCloseListAnim');
    }

    /** 属性栏动画播放完成 */
    private onStatusIconAnimFinished() {
        this._isStatusIconAnimPlaying = false;
        if (!this._needHideExpandAfterAnim) {
            return;
        }

        this.views['expand'].active = false;
        this._needHideExpandAfterAnim = false;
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
        if (this._rewardWindowQueue.length <= 0) {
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

        this._isRewardWindowShowing = true;
        app.combatData.battlePauseSystem.pause(BattlePauseReason.REWARD);
        this._skillPanel.cancelAimSessionByExternalPause();

        /** 奖励窗口初始化参数 */
        windowInitData.onClosed = this.onRewardWindowClosed.bind(this);
        void app.uiMgr.showView(AppEventType.GAME_REWARD_THREE_WINDOW, this.views['entrySelect'], windowInitData);
    }

    /** 当前奖励窗口关闭完成 */
    private onRewardWindowClosed() {
        this._isRewardWindowShowing = false;
        this.tryShowNextRewardWindow();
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

    /**打开GM窗口*/
    public openGmWindow() {
        app.combatData.battlePauseSystem.pause(BattlePauseReason.GM);
        app.uiMgr.showWindow(AppEventType.GAME_GM_WINDOW);
    }

    /**播放或关闭闪红动画*/
    public playOrCloseHitFlashRed(boolean: boolean) {
        if(boolean){
            this.views['hitRed'].active = true;
            this._hitRedAnim.play();
        }
        else{
            this.views['hitRed'].active = false;
            this._hitRedAnim.stop();
        }
    }

    /** 显示占领进度条 */
    private showCaptureProgressBar() {
        this._captureProgressBar.show();
    }

    /** 更新占领进度条 */
    private updateCaptureProgressBar(progress: number) {
        this._captureProgressBar.showProgress(progress);
    }

    /** 隐藏占领进度条 */
    private hideCaptureProgressBar() {
        this._captureProgressBar.hide();
    }

    /** 显示 Boss 血条 */
    public async showBossHp(unitStats: UnitStats) {
        const bossNode = unitStats.node;
        if (this._bossHpBarMap.has(bossNode)) {
            this.refreshBossHp(unitStats);
            return;
        }
        if (this._bossHpLoadingSet.has(bossNode)) {
            return;
        }

        this._bossHpLoadingSet.add(bossNode);
        const bossHpNode = await app.objectPoolManager.spawnAndInit(
            'bossHp',
            {
                curHp: unitStats.currentHp,
                maxHp: unitStats.maxHealth,
            },
            this.views['topCommonBar'],
        );
        this._bossHpLoadingSet.delete(bossNode);
        /** 当前 Boss 血条脚本 */
        const bossHpBar = app.objectPoolManager.getCachedScript<BossHpBar>(bossHpNode);

        if (unitStats.isDead) {
            bossHpBar.recycleSelf();
            return;
        }

        this._bossHpBarMap.set(bossNode, bossHpBar);
    }

    /** 刷新 Boss 血条 */
    public refreshBossHp(unitStats: UnitStats) {
        const bossHpBar = this._bossHpBarMap.get(unitStats.node);
        if (bossHpBar === undefined) {
            return;
        }
        bossHpBar.refreshHp(unitStats.currentHp, unitStats.maxHealth);
    }

    /** 移除 Boss 血条 */
    public removeBossHp(unitStats: UnitStats) {
        const bossNode = unitStats.node;
        const bossHpBar = this._bossHpBarMap.get(bossNode);
        if (bossHpBar === undefined) {
            this._bossHpLoadingSet.delete(bossNode);
            return;
        }
        this._bossHpBarMap.delete(bossNode);
        bossHpBar.recycleSelf();
    }

    /** 清理全部 Boss 血条 */
    private clearAllBossHpBar(isDestroyingHud: boolean = false) {
        const bossHpBarList = Array.from(this._bossHpBarMap.values());
        this._bossHpBarMap.clear();
        this._bossHpLoadingSet.clear();
        if (isDestroyingHud) {
            return;
        }
        for (let i = 0; i < bossHpBarList.length; i++) {
            bossHpBarList[i].recycleSelf();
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

    /** 播放 Boss 战转场 */
    public async playBossBattleTransition(bossNode: Node) {
        await this.showBossArenaWarning();
        await this._bossBattleTransition.playTransition(bossNode);
        /** 转场结束后再显示 Boss 顶部血条 */
        const bossRuntime = app.combatData.unitRegistrySystem.getUnitByNode(bossNode);
        if (bossRuntime === null) {
            throw new Error('[BattleCommon] Boss 战转场结束后未找到 Boss 运行时，无法显示血条');
        }
        await this.showBossHp(bossRuntime.stats as UnitStats);
        app.combatData.isBossArenaActive = true;
    }

    /** 播放普通怪靶场转场，并在黑幕内准备靶场内容 */
    public async playEnemyTargetRangeTransition(prepareTargetRange: () => Promise<void>) {
        await this.showBossArenaWarning();
        await this._bossBattleTransition.playTargetRangeTransition(
            app.combatData.bossSpawnWorldPosition,
            prepareTargetRange,
        );
        app.combatData.isBossArenaActive = true;
    }

    /** 显示靶场 DPS 节点 */
    public showTargetRangeDpsPanel() {
        this._battleDpsPanel.showForTargetRange();
    }

    /** 显示靶场怪物数量 */
    public showTargetRangeUnitNum(unitCount: number) {
        this.views['unitNum'].active = true;
        this.refreshTargetRangeUnitNum(unitCount);
    }

    /** 刷新靶场怪物数量 */
    public refreshTargetRangeUnitNum(unitCount: number) {
        this._targetRangeUnitNumLabel.string = `怪物数量：${unitCount}`;
    }

    /** 隐藏靶场怪物数量 */
    public hideTargetRangeUnitNum() {
        this.views['unitNum'].active = false;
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

    /** 显示 Boss 战警戒线 */
    private async showBossArenaWarning() {
        this.clearBossArenaWarning();
        const bossArenaWorldPointList = app.combatData.bossArenaWorldPointList;
        if (bossArenaWorldPointList.length !== 4) {
            throw new Error(`[BattleCommon] Boss 战区域点数量非法，预期 4 个，实际 ${bossArenaWorldPointList.length} 个`);
        }

        await app.loadResMgr.loadBundle('battleCommon');
        const warningPrefab = await app.loadResMgr.loadAsset<Prefab>('prefab/common/waring', Prefab, 'battleCommon');
        for (let i = 0; i < bossArenaWorldPointList.length; i++) {
            const startPoint = bossArenaWorldPointList[i];
            const endPoint = bossArenaWorldPointList[(i + 1) % bossArenaWorldPointList.length];
            const warningNode = instantiate(warningPrefab);
            app.combatData.worldRoot.mapRoot.addChild(warningNode);
            warningNode.setWorldPosition(startPoint);

            const lineNode = warningNode.getChildByName('line');
            if (lineNode === null) {
                throw new Error('[BattleCommon] Boss 战警戒线预制体缺少 line 节点');
            }
            const lineTransform = lineNode.getComponent(UITransform);
            if (lineTransform === null) {
                throw new Error('[BattleCommon] Boss 战警戒线 line 节点缺少 UITransform');
            }

            const deltaX = endPoint.x - startPoint.x;
            const deltaY = endPoint.y - startPoint.y;
            const lineLength = Math.sqrt(deltaX * deltaX + deltaY * deltaY);
            const lineAngle = Math.atan2(deltaY, deltaX) * 180 / Math.PI - 90;
            lineNode.setRotationFromEuler(0, 0, lineAngle);
            lineTransform.height = lineLength;
            this._bossArenaWarningNodeList.push(warningNode);
        }
    }

    /** 清理 Boss 战警戒线 */
    private clearBossArenaWarning() {
        for (let i = 0; i < this._bossArenaWarningNodeList.length; i++) {
            this._bossArenaWarningNodeList[i].destroy();
        }
        this._bossArenaWarningNodeList.length = 0;
    }
}
