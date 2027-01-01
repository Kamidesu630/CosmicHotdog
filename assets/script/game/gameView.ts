import { LobbyPage } from './window/lobbyPage';
﻿import { _decorator, instantiate, Node, ParticleSystem2D, Prefab, Widget } from 'cc';
import app from '../app';
import { AppEventType } from '../appEventType';
import { BaseView } from '../framework/base/baseView';
import { MapInitSystems } from './battle/systems/mapInitSystems';
import { BattlePauseReason } from './battle/systems/battlePauseSystem';
import { CityEntryWindow } from './battle/ui/EntrySelect/cityEntryWindow';
import { HomeWindowWarmupSystem } from './globalSystem/homeWindowWarmupSystem';
import { BattleWindowWarmupSystem } from './globalSystem/battleWindowWarmupSystem';
import { BattleMode, GameOverReason } from '../model/combatData';
import { SettingWindow } from './window/settingWindow';
import { EffectPlayAnim } from './common/effectPlayAnim';
import { HeroEffect } from './entity/hero/heroEffect';
const { ccclass } = _decorator;

interface MapDataRow {
    /** 当前关卡波次配置表名 */
    spawnWave: string;
    /** 进入关卡消耗的体力 */
    physical: number;
    /** 通关额外奖励物品编号列表 */
    reward?: number[];
    /** 通关额外奖励物品数量列表 */
    rewardNum?: number[];
}

@ccclass('GameView')
export class GameView extends BaseView {
    /** 蓄力期间复用组件定时器，不新增逐帧组件。 */
    private _evacuationCheck: (() => void) | null = null;
    /** 传送符箓蓄力秒数 */
    private readonly _evacuationChargeSeconds = 3;
    /** 本次传送流程编号，阻止取消后的旧动画回调打开结算 */
    private _evacuationVersion = 0;
    /** 跟随玩家脚底的蓄力粒子节点 */
    private _evacuationEffect: Node = null;
    /** 独立于英雄显示的传送离场动画节点 */
    private _evacuationFinishEffect: Node = null;

    /** 结算与重开只允许当前正在运行的城市对局。 */
    private isCityBattleActive() {
        return !this._isBattleTransitionRunning && app.combatData.isBattleFlowActive && !app.combatData.isSweep && app.combatData.useCityRifle
            && app.combatData.mapId === 1 && app.combatData.battleMode === BattleMode.NORMAL;
    }

    /** 传送按战斗时钟计时，暂停不推进，死亡取消。 */
    private startEvacuation() {
        if (this._evacuationCheck !== null || !this.isCityBattleActive() || this.isBattleSettlementStarting()) return;
        if (!app.combatData.consumeBattleTeleport()) return;
        /** 本次对局与结束时刻，跨局后不能继续结算。 */
        const clock = app.combatData.battleTimeSystem;
        /** 暂停不推进的传送完成时刻。 */
        const readyAt = clock.elapsedSeconds + this._evacuationChargeSeconds;
        this._evacuationEffect = app.objectPoolManager.spawnImmediately('transmitting', app.combatData.heroData.bodyBack);
        this._evacuationEffect.setPosition(0, 0, 0);
        this._evacuationEffect.active = true;
        this._evacuationEffect.getChildByName('particle').getComponent(ParticleSystem2D).resetSystem();
        app.combatData.isEvacuationCharging = true;
        app.combatData.heroWorldVelocity.set(0, 0, 0);
        app.audioMgr.playTransferClip();
        this._evacuationCheck = async () => {
            if (!this.isCityBattleActive() || clock !== app.combatData.battleTimeSystem || this.isBattleSettlementStarting()) {
                this.cancelEvacuation();
                return;
            }
            if (!app.commonModel.gameStatus || clock.elapsedSeconds < readyAt) return;
            this.cancelEvacuation();
            /** 撤离只带已记账战利品，不调用通关奖励和关卡解锁。 */
            if (!app.directPlayMgr.isActive) {
                /** 仅结算本局已经取得的收益。 */
                const gold = app.combatData.settleBattleGoldGain(1);
                if (gold > 0) app.userModel.addGold(gold, '撤离战利品');
                app.combatData.settleBattleBackpack();
            }
            app.combatData.isEvacuated = true;
            app.combatData.battlePauseSystem.pause(BattlePauseReason.VICTORY);
            this.invalidateBattleSettingRequest();
            this.closeBattleSettingWindow();
            app.audioMgr.stopBgAudio();
            app.audioMgr.stopLowHealthClip();
            app.audioMgr.playVictoryClip();
            app.battleSaveSystem.clearSave();
            app.sdkMgr.trackLevelExit(app.combatData.mapId, clock.elapsedSeconds);
            this.trackFirstLevelTutorialFinish();
            if (!app.directPlayMgr.isActive) this.reportCloudSaveAfterSettlement('撤离');
            await this.playEvacuationFinishEffect();
        };
        this.schedule(this._evacuationCheck, .1);
    }

    /** 已完成、死亡或切换对局时取消蓄力回调。 */
    private cancelEvacuation() {
        this._evacuationVersion++;
        app.combatData.isEvacuationCharging = false;
        if (this._evacuationCheck !== null) {
            this.unschedule(this._evacuationCheck);
            this._evacuationCheck = null;
        }
        if (this._evacuationEffect !== null) {
            this._evacuationEffect.getChildByName('particle').getComponent(ParticleSystem2D).stopSystem();
            app.objectPoolManager.recycle('transmitting', this._evacuationEffect);
            this._evacuationEffect = null;
        }
        if (this._evacuationFinishEffect !== null) {
            app.objectPoolManager.getCachedScript<EffectPlayAnim>(this._evacuationFinishEffect).recycleSelf();
            this._evacuationFinishEffect = null;
        }
    }

    /** 蓄力完成后播放英雄节点动画与离场特效，特效结束后进入正常胜利结算过场 */
    private async playEvacuationFinishEffect() {
        /** 本次离场动画所属流程 */
        const version = this._evacuationVersion;
        /** 在播放英雄动画前记录脚底世界坐标 */
        const position = app.combatData.heroData.bodyBack.worldPosition.clone();
        await app.combatData.heroData.node.getComponent(HeroEffect).playHeroBlinkAnimation();
        // 动画资源加载期间可能已切换对局，旧流程不能继续创建离场特效。
        if (version !== this._evacuationVersion) return;
        /** 离场动画独立挂在战斗实体层，结算暂停期间继续播放 */
        const effect = app.objectPoolManager.spawnImmediately('levelUpgrade', app.combatData.worldRoot.entityRoot, {
            poolKey: 'levelUpgrade',
            autoRecycleOnFinished: true,
            ignoreGamePause: true,
            onFinishedCallback: () => {
                if (version !== this._evacuationVersion) return;
                this._evacuationFinishEffect = null;
                app.uiMgr.showUniqueWindow(AppEventType.GAME_VICTORY_TRANSITION_WINDOW);
            },
        });
        this._evacuationFinishEffect = effect;
        effect.setWorldPosition(position);
        effect.active = true;
        app.objectPoolManager.getCachedScript<EffectPlayAnim>(effect).playAnimation();
    }
    /** 战斗切换流程锁 */
    private _isBattleTransitionRunning: boolean = false;
    /** 每帧最多销毁的战斗根节点数量 */
    private readonly _destroyRootNodeCountPerFrame: number = 1;
    /** 当前战斗初始化与生命周期管理器 */
    private _currentMapInitSystems: MapInitSystems = null;
    /** 主页窗口后台预热系统 */
    private _homeWindowWarmupSystem: HomeWindowWarmupSystem = null;
    /** 局内窗口与词条图标预加载系统 */
    private _battleWindowWarmupSystem: BattleWindowWarmupSystem = null;
    /** 当前局内设置窗口 */
    private _battleSettingWindow: SettingWindow = null;
    /** 局内设置异步创建请求版本 */
    private _battleSettingRequestVersion: number = 0;
    /** 正在创建的局内设置请求版本 */
    private _battleSettingOpeningRequestVersion: number = -1;
    /** 首启失败后从大厅重试，仍须在真正成功时写入首启标记。 */
    private _firstEntryPending = false;
    /** 首局启动页资源后台预加载是否已启动 */
    private _hasStartedFirstGameHomeResourceWarmup: boolean = false;
    /** 每次启动只在首次进入主页时检查签到自动弹出 */
    private _hasCheckedDailySign: boolean = false;
    /** 最近已提交日志队列的持有角色最高战力，避免资料刷新重复上报 */
    private _lastReportedPower: number | null = null;

    public async initUI(data?: any) {
        this.addListener();
        if (app.directPlayMgr.isActive) {
            await this.startDirectPlayBattle();
            return;
        }
        this.reportHeroPowerChange();
        this.reportSavedRankData();
        // 开发试玩先选角色和训练，不写首次入场或教程完成标记，续局仍由大厅选择。
        if (app.developmentAccess !== true && !app.userModel.hasCompletedTutorial) {
            await this.startFirstGameBattle();
            return;
        }
        /** 启动流程已显示加载界面，首次进入主页不重复重置进度 */
        await this.initHome(true);
    }

    /**添加监听事件 */
    private addListener() {
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW, this.startNormalGame, this);
        app.notification.on(AppEventType.GAME_INIT_GAME, () => {
            if (!this._isBattleTransitionRunning) return this.initHome();
        }, this);
        app.notification.on(AppEventType.GAME_OPEN_BATTLE_PREP_EVENT, this.openBattlePrep, this);
        app.notification.on(AppEventType.GAME_RESTART_EVENT, (clock: unknown) => {
            if (clock && clock === app.combatData.battleTimeSystem) return this.restartGame();
        }, this);
        app.notification.on(AppEventType.GAME_OPEN_SETTING_EVENT, this.openSettingWindow, this);
        app.notification.on(AppEventType.GAME_OVER_EVENT, this.onGameOver, this);
        app.notification.on(AppEventType.GAME_CONFIRM_FAILURE_EVENT, this.onGameFailureConfirmed, this);
        app.notification.on(AppEventType.GAME_VICTORY_EVENT, this.onGameVictory, this);
        app.notification.on(AppEventType.BATTLE_EVACUATE_REQUEST, this.startEvacuation, this);
        app.notification.on(AppEventType.GAME_DOUBLE_MAP_REWARD_EVENT, this.doubleMapReward, this);
        app.notification.on(AppEventType.DIRECT_PLAY_FIRST_JOYSTICK_TOUCH_EVENT, this.startDirectPlayRuntime, this);
        app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, this.reportHeroPowerChange, this);
        app.globalObjectPoolManager.registerConfigByPath('tipsConst','prefab/tipsConst',10,100,'common','TipsConst')
    }

    /** 仅在已持有角色的最高局外战力变化时上报，不统计局内临时属性 */
    private reportHeroPowerChange() {
        if (app.directPlayMgr.isActive) return;
        // 临时试用身份不参与账号战力上报。
        if (app.developmentAccess && !app.heroDataSystem.isHeroUnlocked(app.userModel.useHeroId)) return;
        /** 最高战力角色编号，以当前出战角色作为比较起点 */
        let heroId = app.userModel.useHeroId;
        /** 与装备界面一致的持有角色最高整数战力 */
        let power = app.heroDataSystem.getHeroPower(heroId).totalPower;
        for (const hero of app.heroRuntimeData.heroRuntimeMap.values()) {
            if (hero.heroId !== app.userModel.useHeroId && app.heroDataSystem.isHeroUnlocked(hero.heroId)) {
                /** 当前已持有角色的最终整数战力 */
                const heroPower = app.heroDataSystem.getHeroPower(hero.heroId).totalPower;
                if (heroPower > power) {
                    heroId = hero.heroId;
                    power = heroPower;
                }
            }
        }
        if (power === this._lastReportedPower) return;
        this._lastReportedPower = power;
        if (typeof tt !== 'undefined') {
            app.douyinRankMgr.reportPowerRank(power).catch((error) => {
                if (this._lastReportedPower === power) this._lastReportedPower = null;
                console.warn('[GameView] 抖音战力排行榜上报失败', error);
            });
        }
        app.iaaMgr.reportPowerLog(app.heroRuntimeData.getHeroRuntime(heroId).name, power).catch((error) => {
            if (this._lastReportedPower === power) this._lastReportedPower = null;
            console.warn('[GameView] 战力变化日志上报失败', error);
        });
    }

    /** 跳过局外界面并直接进入城市第一关，直玩不触碰正式对局记录 */
    private async startDirectPlayBattle() {
        app.combatData.battleMode = BattleMode.NORMAL;
        app.combatData.mapId = 1;
        await this.launchCityBattle(false);
    }

    /** 玩家首次触摸战斗画面后正式启动直玩战斗 */
    private startDirectPlayRuntime() {
        app.directPlayMgr.markPlayerEntered();
        /** 当前战斗暂停系统 */
        const battlePauseSystem = app.combatData.battlePauseSystem;
        battlePauseSystem.resume(BattlePauseReason.DIRECT_AD);
        app.audioMgr.playBattleAudio();
    }

    /** 为已通关第一关的历史存档补报一次排行榜数据 */
    private reportSavedRankData() {
        if (!app.userModel.hasCompletedTutorial) {
            return;
        }
        app.iaaMgr.reportSavedRankData(
            app.userModel.displayHeroId,
            app.userModel.level,
        ).catch((error) => {
            console.warn('[GameView] 历史存档排行榜数据补报失败', error);
        });
        if (typeof tt !== 'undefined') {
            /** 兼容旧存档关卡记录后的历史最高成绩 */
            const highestClearedLevel = Math.max(app.userModel.level, app.userModel.highestClearedMapId);
            app.douyinRankMgr.reportTotalRank(highestClearedLevel).catch((error) => {
                console.warn('[GameView] 抖音历史排行榜数据补报失败', error);
            });
        }
    }

    /**初始化游戏*/
    private async initHome(isStartupFlow: boolean = false) {
        this.reportHeroPowerChange();
        if (!isStartupFlow) {
            app.uiMgr.showLoadingGameWindow();
        }
        this.closeBattleSettingWindow();
        this.invalidateBattleSettingRequest();
        await this.exitCurrentBattleAndClearObjectPools();
        app.combatData.battleMode = BattleMode.NORMAL;
        app.combatData.mapId = 1;
        app.battleSaveSystem.cancelResume();
        await this.preloadStartWindowHeroResources();
        if (!isStartupFlow) {
            app.uiMgr.completeLoadingGameWindow();
        }
        await app.uiMgr.showResidenWindow(AppEventType.GAME_STARTGAME_WINDOW);
        this.startHomeWindowWarmup();
        if (!this._hasCheckedDailySign) {
            this._hasCheckedDailySign = true;
            if (app.userModel.dailySign.rewards.some(reward => app.userModel.dailySign.getStatus(reward.day) === 'claimable')) {
                await app.uiMgr.showUniqueWindow(AppEventType.GAME_DAILY_CHECK_IN_WINDOW);
            }
        }
    }

    /** 暂停第0关教程，新用户首次直接进入正式第一关，已有续局优先恢复 */
    private async startFirstGameBattle() {
        this._firstEntryPending = true;
        app.combatData.battleMode = BattleMode.NORMAL;
        /** 首次进入标记尚未写入时，也不能覆盖已经保存的正式对局 */
        let hasUsableSave: boolean;
        try {
            hasUsableSave = await app.battleSaveSystem.hasUsableSave(BattleMode.NORMAL);
            if (hasUsableSave) {
                if (!await app.battleSaveSystem.prepareResume(BattleMode.NORMAL)) throw new Error('续局记录已变化');
            } else {
                app.combatData.mapId = 1;
            }
            if (!app.battleSaveSystem.canStartCityBattle()) throw new Error('对局记录已变化');
        } catch (error) {
            console.warn('[首关] 记录无法核对', error);
            await this.initHome(true);
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '记录无法核对，已保留存档');
            return;
        }
        if (!hasUsableSave) app.userModel.useHeroId = 1;
        await this.launchCityBattle(false, true);
    }

    /** 残留的备战事件不能丢弃战斗，也不能跳过大厅的续局确认。 */
    private async openBattlePrep() {
        if (app.combatData.isBattleFlowActive || this._isBattleTransitionRunning || app.combatData.isSweep
            || app.combatData.mapId !== 1 || app.combatData.battleMode !== BattleMode.NORMAL
            || app.battleSaveSystem.hasPendingResume || !app.battleSaveSystem.canStartCityBattle()) return;
        await this.initHome();
        await app.uiMgr.showUniqueWindow(AppEventType.GAME_BATTLE_PREP_WINDOW);
    }

    /** 启动主页窗口后台预热 */
    private startHomeWindowWarmup() {
        if (this._homeWindowWarmupSystem === null) {
            this._homeWindowWarmupSystem = this.node.addComponent(HomeWindowWarmupSystem);
        }
        this._homeWindowWarmupSystem.startWarmup();
    }

    /** 预加载启动页当前展示英雄的头像与大立绘资源 */
    private async preloadStartWindowHeroResources() {
        app.uiMgr.setLoadingGameWindowDescription('正在预加载启动页角色资源...');
        await app.heroRuntimeData.ensureInitialized();
        await LobbyPage.load('01_Home');
    }

    /** 战斗画面显示后静默预加载常用窗口与词条图标 */
    private startBattleWindowResourceWarmupInBackground() {
        if (this._battleWindowWarmupSystem === null) {
            this._battleWindowWarmupSystem = this.node.addComponent(BattleWindowWarmupSystem);
        }
        this._battleWindowWarmupSystem.preloadBeforeBattle().catch((error) => {
            console.error('[GameView] 局内窗口与词条图标后台预热失败', error);
        });
    }

    /** 分帧清理战斗根节点，保留各组件自身的节点销毁生命周期 */
    public async clearChild() {
        /** 当前战斗根节点列表快照 */
        const battleRootNodeList = this.node.children.slice();
        for (let i = 0; i < battleRootNodeList.length; i++) {
            battleRootNodeList[i].active = false;
        }

        for (let i = 0; i < battleRootNodeList.length; i++) {
            battleRootNodeList[i].destroy();
            if ((i + 1) % this._destroyRootNodeCountPerFrame === 0) {
                await this.waitForNodeDestroyFlush();
            }
        }
    }

    /** 创建并进入当前战斗 */
    private async enterCurrentBattle(training?: import('../model/trainingModel').CityTraining, restart = false) {
        if (app.combatData.isSweep || !app.battleSaveSystem.useCityRifle || !app.battleSaveSystem.canStartCityBattle(restart)) {
            throw new Error('[GameView] 城市对局无法启动');
        }
        /** 本次是否恢复已有局内存档 */
        const isResumingBattle = app.battleSaveSystem.hasPendingResume;
        app.combatData.useCityRifle = app.battleSaveSystem.useCityRifle;
        app.combatData.cityTraining = app.combatData.useCityRifle
            ? (isResumingBattle || !training ? app.battleSaveSystem.cityTraining : training) : null;
        if (app.combatData.useCityRifle) {
            /** 在消费续局快照前恢复控制，不改局外设置。 */
            const controls = app.battleSaveSystem.cityControls;
            app.combatData.autoPlay.setEnabled(controls.move);
            app.combatData.cityAutoSupport = controls.support;
        }
        app.userModel.cityResumeHeroId = app.combatData.useCityRifle && isResumingBattle
            ? app.battleSaveSystem.pendingHeroId : 0;
        app.combatData.cityHeroId = app.battleSaveSystem.cityHeroId;
        app.combatData.cityWeapon = app.battleSaveSystem.cityWeapon;
        app.combatData.cityEntries = app.combatData.useCityRifle ? app.battleSaveSystem.createCityEntries() : null;
        app.combatData.beginBattleEquipment(isResumingBattle ? app.battleSaveSystem.pendingEquipment : undefined);
        app.combatData.battleBuffs = isResumingBattle ? app.battleSaveSystem.pendingBattleBuffs : app.userModel.pendingBattleBuffs;
        app.combatData.initializeAffixRerollRemainCount(app.gameRulesConfig.defaultAffixRerollCount);
        app.combatData.initializeEntrySelectAdRemainCount(
            app.gameRulesConfig.refreshCount,
            app.gameRulesConfig.rerollCount,
        );
        /** 战斗加载阶段确保技能预制体资源已加载 */
        app.uiMgr.setLoadingGameWindowDescription('正在加载技能资源...');
        await app.skillRuntimeData.ensureInitialized((completedCount, totalCount) => {
            app.uiMgr.setLoadingGameWindowDescription(`正在加载技能资源 (${completedCount}/${totalCount})...`);
        });
        app.uiMgr.setLoadingGameWindowDescription('正在初始化战斗场景...');
        /** 当前关卡配置，波次须在地图系统与计时界面初始化前就绪 */
        const mapData = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')[String(app.combatData.mapId)];
        /** 世界预制体与当前关卡波次互不依赖，并行加载 */
        const [worldNode] = await Promise.all([
            app.loadResMgr.loadAsset<Prefab>('prefab/battle/world/world', Prefab),
            app.dataConfig.ensureSpawnWaveLoaded(mapData.spawnWave),
        ]);
        const world = instantiate(worldNode);
        this.node.addChild(world);
        world.setPosition(0, 0, 0);

        /** 战斗根节点适配组件 */
        const worldWidget = world.getComponent(Widget);
        worldWidget.updateAlignment();
        /** 战斗世界坐标根节点 */
        const worldRoot = world.getChildByName('worldRoot');
        worldRoot.setWorldPosition(0, 0, 0);

        const mapInitScript = world.addComponent(MapInitSystems);
        this._currentMapInitSystems = mapInitScript;
        mapInitScript.initUI();

        app.uiMgr.setLoadingGameWindowDescription('正在加载地图与战斗资源...');
        // 同时接住地图与界面异常，等另一条加载链停止后再清场，避免迟到任务碰到下一局。
        /** 两个界面需要顺序挂载。 */
        const hudReady = async () => {
            await app.uiMgr.showView(AppEventType.GAME_TOUCH_WINDOW, this.node);
            await app.uiMgr.showView(AppEventType.GAME_BATTLE_COMMON_UI_WINDOW, this.node);
        };
        /** 记录首个失败，避免先失败的任务形成未处理拒绝。 */
        const errors: unknown[] = [];
        await Promise.all([mapInitScript.waitUntilReady(), hudReady()].map(task => task.catch(error => errors.push(error))));
        if (errors.length) throw errors[0];
        // 加载期间可能切换存档；不能在新档上启动已过期的战斗。
        if (this._currentMapInitSystems !== mapInitScript || !app.battleSaveSystem.canStartCityBattle(restart)
            || app.battleSaveSystem.hasPendingResume !== isResumingBattle || !app.battleSaveSystem.useCityRifle) {
            throw new Error('[入场] 对局记录已变化');
        }
        if (isResumingBattle) await app.battleSaveSystem.restorePendingBattle();
        if (app.combatData.cityEntries) {
            /** HUD 随本局销毁，设置窗口仍由上层窗口管理器控制。 */
            const hud = app.combatData.commonBattleHUD.node;
            /** 在英雄、存档和 HUD 全部就绪后绑定当前手牌。 */
            const layer = new Node('CityEntryLayer');
            layer.layer = hud.layer;
            hud.addChild(layer);
            layer.addComponent(CityEntryWindow).initUI({
                settingBusy: () => this._battleSettingOpeningRequestVersion === this._battleSettingRequestVersion
                    || this._battleSettingWindow !== null,
            });
        }
        // 地图和HUD同时就绪才启动分帧任务，避免重开时地图先完成并访问未创建的界面。
        if (app.directPlayMgr.isActive && !app.directPlayMgr.hasPlayerEntered) {
            app.combatData.battlePauseSystem.resetToPaused(BattlePauseReason.DIRECT_AD);
        } else {
            app.combatData.battlePauseSystem.resetToRunning();
        }
        if (!isResumingBattle) app.userModel.consumePendingBattleBuffs(app.combatData.battleBuffs);
        /** 本次恢复战斗需要继承的完整观看广告次数 */
        const resumedRewardedAdCount = app.battleSaveSystem.consumeResumedRewardedAdCount();
        if (isResumingBattle) {
            app.sdkMgr.restoreCurrentLevelRewardedAdCount(resumedRewardedAdCount);
        } else if (app.combatData.mapId > 0) {
            app.sdkMgr.trackLevelEnter(app.combatData.mapId);
        }
        this.trackFirstLevelTutorialStart();
    }

    /** 第一关战斗就绪时上报一次引导开始，续局可补报但不重复计数 */
    private trackFirstLevelTutorialStart() {
        if (app.combatData.mapId !== 1 || app.combatData.battleMode !== BattleMode.NORMAL
            || app.directPlayMgr.isActive || app.userModel.hasReportedTutorialStart) return;
        app.sdkMgr.trackTutorialStart();
    }

    /** 第一关正式结算时上报一次引导结束，与教程跳过状态分开保存 */
    private trackFirstLevelTutorialFinish() {
        if (app.combatData.mapId !== 1 || app.combatData.battleMode !== BattleMode.NORMAL
            || app.directPlayMgr.isActive
            || app.userModel.hasReportedTutorialFinish) return;
        app.sdkMgr.trackTutorialFinish();
    }

    /** 通知只传本次请求的身份，窗口不负责扣费与退款。 */
    public async startNormalGame(request?: unknown) {
        if (this._isBattleTransitionRunning || app.combatData.isBattleFlowActive
            || !app.battleSaveSystem.claimCityEntry(request)) return false;
        return this.launchCityBattle(false);
    }

    /** 备战、首次入场、续局、直玩和重玩共用一次加载事务。 */
    private async launchCityBattle(restart: boolean, first = false) {
        if (this._isBattleTransitionRunning || app.combatData.isSweep || !!app.combatData.isBattleFlowActive !== restart
            || app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.mapId !== 1) return false;
        /** 在扣费通知前上锁，避免同步重入。 */
        const save = app.battleSaveSystem;
        /** 退款只能给本次扣费的用户。 */
        const user = app.userModel;
        /** 直玩不读写正式账号体力。 */
        const direct = app.directPlayMgr.isActive;
        this._isBattleTransitionRunning = true;
        try {
            /** 只有本次确认扣除的配置金额才允许退回。 */
            let paid = 0;
            /** 续局读取已有快照，不重新获取当前账号训练。 */
            let training: import('../model/trainingModel').CityTraining | null = null;
            try {
                if (!save.canStartCityBattle(restart)) throw new Error('存档已变更');
                if (!direct && !save.hasPendingResume) {
                    training = save.newCityTraining;
                    /** 扣费与退款使用同一次读取的关卡配置。 */
                    const cost = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData')['1'].physical;
                    if (!Number.isSafeInteger(cost) || cost <= 0) throw new Error('首关体力配置异常');
                    if (!user.tryConsumePhysical(cost)) {
                        app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '体力不足');
                        if (first) await this.initHome(true);
                        return false;
                    }
                    paid = cost;
                }
            } catch (error) {
                console.warn('[入场] 记录无法核对', error);
                if (first) await this.initHome(true);
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '账号或存档待核对，请重试');
                return false;
            }

            save.loadingCityBattle = true;
            app.combatData.isBattleFlowActive = true;
            try {
                app.uiMgr.invalidateWindowRequests(AppEventType.GAME_BATTLE_PREP_WINDOW);
                app.audioMgr.stopBgAudio();
                app.uiMgr.showLoadingGameWindow();
                app.uiMgr.setLoadingGameWindowDescription('正在准备战斗资源...');
                if (restart) {
                    await this.exitCurrentBattleAndClearObjectPools();
                    app.combatData.isBattleFlowActive = true;
                }
                await this.enterCurrentBattle(training, restart);
                if (direct) app.directPlayMgr.markBattleReady();
            } catch (error) {
                // 先让同步通知完成旧窗口关闭，再重建大厅。
                await Promise.resolve();
                console.error('[入场] 加载失败', error);
                app.combatData.isBattleFlowActive = false;
                save.cancelResume();
                /** 写保护优先，退款异常时不重放可能已经完成的写入。 */
                let message = '战斗加载失败，请重试';
                if (paid > 0) {
                    try {
                        if (user !== app.userModel || user.trainingWriteBlocked) throw new Error('账号变化或写入冻结');
                        user.addPhysical(paid, '战斗加载失败退回');
                        message = '战斗加载失败，体力已退回，请重试';
                    } catch (refundError) {
                        console.error('[入场] 退款需核对', refundError);
                        message = '体力退回待核对，请重启';
                    }
                }
                try {
                    if (direct) await app.exitDirectPlayMode();
                    await this.initHome(true);
                } catch (homeError) {
                    // 账号不能安全恢复时，不允许用直玩临时数据继续进入普通战斗。
                    console.error('[入场] 返回大厅失败', homeError);
                    message = '大厅加载失败，请重启重试';
                } finally {
                    app.uiMgr.hideLoadingGameWindow();
                }
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, message);
                return false;
            }
            // 成功后的交接、演出和预热异常不能触发退款。
            save.loadingCityBattle = false;
            try {
                if (restart) save.clearSave();
                if (this._currentMapInitSystems) this._currentMapInitSystems.finishCityEntry();
                if (this._firstEntryPending && !direct) {
                    user.completeTutorial();
                    user.completeFirstGameEntry();
                    this._firstEntryPending = false;
                }
            } catch (error) {
                console.error('[入场] 战斗已启动，存档待核对', error);
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '战斗已启动，存档待核对');
            }
            app.uiMgr.completeLoadingGameWindow();
            /** 非关键任务不持有入场锁，分别报告同步异常或异步拒绝。 */
            const startEffect = (name: string, run: () => void) => {
                try {
                    Promise.resolve(run()).catch(error => console.warn(name, error));
                } catch (error) {
                    console.warn(name, error);
                }
            };
            if (!direct || app.directPlayMgr.hasPlayerEntered) {
                startEffect('[入场] 战斗音效启动失败', () => app.audioMgr.playBattleAudio());
            }
            startEffect('[入场] 后台预热启动失败', () => this.startBattleWindowResourceWarmupInBackground());
            if (first) startEffect('[入场] 大厅预热启动失败', () => this.startFirstGameHomeResourceWarmup());
            return true;
        } finally {
            save.loadingCityBattle = false;
            this._isBattleTransitionRunning = false;
        }
    }

    /** 首局进入战斗后静默预加载启动页及当前英雄展示资源 */
    private startFirstGameHomeResourceWarmup() {
        if (this._hasStartedFirstGameHomeResourceWarmup) {
            return;
        }
        this._hasStartedFirstGameHomeResourceWarmup = true;
        this.scheduleOnce(() => {
            this.preloadFirstGameHomeResources();
        }, 0);
    }

    /** 执行首局启动页资源预加载，不阻塞当前战斗 */
    private async preloadFirstGameHomeResources() {
        try {
            await app.uiMgr.preloadWindowPrefab(AppEventType.GAME_STARTGAME_WINDOW);
            await app.heroRuntimeData.ensureInitialized();
            await LobbyPage.load('01_Home');
        }
        catch (error) {
            console.error('[GameView] 首局启动页资源预加载失败', error);
        }
    }

    /** 重开保留本局原档，直到新战斗成功接管。 */
    private async restartGame() {
        if (!this.isCityBattleActive() || app.directPlayMgr.isActive) return false;
        return this.launchCityBattle(true);
    }

    /** 打开全局共享设置界面 */
    private async openSettingWindow(data?: any) {
        const initData = data || Object.create(null);
        if (initData.pauseGame !== true) {
            app.uiMgr.showWindow(AppEventType.GAME_SETTING_WINDOW, initData);
            return;
        }

        if (this.isBattleSettlementStarting()) {
            return;
        }
        if (this._battleSettingWindow !== null) {
            if (this._battleSettingWindow.node.isValid) {
                return;
            }
            this._battleSettingWindow = null;
        }

        /** 当前局内设置异步创建请求版本 */
        const requestVersion = this._battleSettingRequestVersion;
        if (this._battleSettingOpeningRequestVersion === requestVersion) {
            return;
        }
        this._battleSettingOpeningRequestVersion = requestVersion;
        initData.onClosed = this.onBattleSettingWindowClosed.bind(this);
        /** 加载异常时也要释放本次请求，避免选牌遮罩一直等待设置。 */
        let settingWindow: SettingWindow;
        try {
            settingWindow = await app.uiMgr.showWindow(AppEventType.GAME_SETTING_WINDOW, initData) as SettingWindow;
        } finally {
            if (this._battleSettingOpeningRequestVersion === requestVersion) {
                this._battleSettingOpeningRequestVersion = -1;
            }
        }
        if (settingWindow === null) {
            return;
        }

        /** 本次创建完成时可能已进入死亡或失败结算流程 */
        if (requestVersion !== this._battleSettingRequestVersion) {
            settingWindow.closeSelf();
            return;
        }
        if (this.isBattleSettlementStarting()) {
            settingWindow.closeSelf();
            return;
        }

        this._battleSettingWindow = settingWindow;
        app.combatData.battlePauseSystem.pause(BattlePauseReason.SETTING);
        app.audioMgr.pauseBgAudio();
        if (app.combatData.commonBattleHUD !== null) {
            app.combatData.commonBattleHUD.cancelSkillAimSessionByExternalPause();
        }
    }

    /** 统一处理失败结算界面 */
    private onGameOver() {
        if (!this.isCityBattleActive() || app.combatData.isEvacuated
            || app.combatData.gameOverReason === GameOverReason.NONE) return;
        this.cancelEvacuation();
        app.audioMgr.stopBgAudio();
        app.audioMgr.stopLowHealthClip();
        app.audioMgr.playDefeatClip();
        app.battleSaveSystem.clearSave();
        app.combatData.battlePauseSystem.pause(BattlePauseReason.GAME_OVER);
        this.invalidateBattleSettingRequest();
        this.closeBattleSettingWindow();
        app.uiMgr.showUniqueWindow(AppEventType.GAME_OVER_WINDOW);
    }

    /** 玩家放弃复活并返回主页时确认本次挑战失败 */
    private onGameFailureConfirmed() {
        if (!this.isCityBattleActive() || app.combatData.isEvacuated
            || app.combatData.gameOverReason === GameOverReason.NONE) return;
        app.sdkMgr.trackLevelLose(app.combatData.mapId, app.commonModel.battleElapsedSecond);
        this.reportLevelLog(false);
        this.reportLevelFinishLog(false);
        this.trackFirstLevelTutorialFinish();
        this.reportCloudSaveAfterSettlement('失败');
    }

    /** 使未完成的局内设置创建请求失效 */
    private invalidateBattleSettingRequest() {
        this._battleSettingRequestVersion = this._battleSettingRequestVersion + 1;
        app.uiMgr.invalidateWindowRequests(AppEventType.GAME_SETTING_WINDOW);
    }

    /** 当前是否已经进入不可打开局内设置的结算流程 */
    private isBattleSettlementStarting() {
        return app.combatData.gameOverReason !== GameOverReason.NONE
            || app.combatData.battlePauseSystem.hasReason(BattlePauseReason.GAME_OVER)
            || app.combatData.battlePauseSystem.hasReason(BattlePauseReason.VICTORY);
    }

    /** 关闭当前局内设置窗口并释放其暂停来源 */
    private closeBattleSettingWindow() {
        if (this._battleSettingWindow === null) {
            return;
        }
        if (!this._battleSettingWindow.node.isValid) {
            this._battleSettingWindow = null;
            return;
        }
        this._battleSettingWindow.closeWindow();
    }

    /** 局内设置窗口完成关闭后的引用清理 */
    private onBattleSettingWindowClosed() {
        this._battleSettingWindow = null;
        // 保存退出或放弃时已交给切场流程，不能在大厅加载期间恢复战斗音乐。
        if (app.combatData.battlePauseSystem.hasReason(BattlePauseReason.FLOW)) {
            app.audioMgr.stopBgAudio();
            return;
        }
        if (!this.isBattleSettlementStarting()) {
            app.audioMgr.resumeBgAudio();
        }
    }

    /** 统一处理胜利结算界面 */
    private onGameVictory() {
        if (!this.isCityBattleActive() || !app.commonModel.gameStatus || app.combatData.isEvacuated
            || this.isBattleSettlementStarting()) return;
        this.cancelEvacuation();
        app.sdkMgr.trackLevelPass(app.combatData.mapId, app.commonModel.battleElapsedSecond);
        this.reportLevelLog(true);
        this.reportLevelFinishLog(true);
        app.audioMgr.stopBgAudio();
        app.audioMgr.stopLowHealthClip();
        app.audioMgr.playVictoryClip();
        app.combatData.battlePauseSystem.pause(BattlePauseReason.VICTORY);
        app.battleSaveSystem.clearSave();
        // 直玩只展示结果，不能在退出时推进账号或领取奖励。
        if (app.directPlayMgr.isActive) {
            app.uiMgr.showUniqueWindow(AppEventType.GAME_VICTORY_TRANSITION_WINDOW);
            return;
        }
        app.userModel.recordMapClear(1);
        if (typeof tt !== 'undefined') {
            /** 当前存档历史最高通关关卡 */
            const highestClearedLevel = Math.max(app.userModel.level, app.userModel.highestClearedMapId);
            app.douyinRankMgr.reportTotalRank(highestClearedLevel).catch((error) => {
                console.warn('[GameView] 抖音排行榜数据上报失败', error);
            });
        }
        /** 本局胜利后才将暂存金币正式写入局外存档 */
        const settledBattleGold = app.combatData.settleBattleGoldGain(1);
        if (settledBattleGold > 0) {
            app.userModel.addGold(settledBattleGold, '关卡获得');
        }
        if (app.combatData.trySettleMapReward()) {
            this.grantMapReward();
        }
        app.combatData.settleBattleBackpack();
        app.taskSystem.recordClearStageByCurrentMap();
        this.trackFirstLevelTutorialFinish();
        this.reportCloudSaveAfterSettlement('胜利');
        app.uiMgr.showUniqueWindow(AppEventType.GAME_VICTORY_TRANSITION_WINDOW);
    }

    /** 结算完成后上报完整云存档，不阻塞结算界面 */
    private reportCloudSaveAfterSettlement(resultName: string) {
        app.iaaMgr.reportCloudSave().catch((error) => {
            console.warn(`[GameView] ${resultName}结算云存档上报失败`, error);
        });
    }

    /** 上报当前关卡结算日志，不阻塞本地结算流程 */
    private reportLevelLog(isPass: boolean) {
        /** 当前关卡编号 */
        const level = app.sdkMgr.getReportLevelId(app.combatData.mapId);
        app.iaaMgr.reportLevelLog({
            levelId: String(level),
            level: level,
            levelProgress: app.combatData.isEndlessMode ? app.sdkMgr.getCurrentLevelProgressPercent(app.combatData.mapId) : isPass ? 100 : 0,
            levelRank: level,
            isPass: isPass,
            timeUsed: Math.floor(app.commonModel.battleElapsedSecond),
        }).catch((error) => {
            console.warn(`[GameView] 关卡日志上报失败: level=${level}, isPass=${isPass}`, error);
        });
    }

    /** 上报当前挑战完成日志，不阻塞本地结算流程 */
    private reportLevelFinishLog(isPass: boolean) {
        /** 当前关卡编号 */
        const levelId = app.sdkMgr.getReportLevelId(app.combatData.mapId);
        /** 当前出战角色名称 */
        const heroName = app.heroRuntimeData.getHeroRuntime(app.userModel.useHeroId).name;
        app.iaaMgr.reportLevelFinishLog(
            levelId,
            app.sdkMgr.getCurrentLevelProgressPercent(levelId),
            isPass,
            app.sdkMgr.currentLevelRewardedAdCount,
            heroName,
        ).catch((error) => {
            console.warn(`[GameView] 挑战完成日志上报失败: level=${levelId}, isPass=${isPass}`, error);
        });
    }

    /** 发放通关奖励；基础结算计入招财猫，广告补发只计基础金币。 */
    private grantMapReward(includeLuckyCat: boolean = true) {
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 当前地图配置 */
        const mapData = mapDataTable[String(app.combatData.mapId)];
        /** 当前关卡额外奖励物品编号列表 */
        const rewardItemIdList = mapData.reward;
        /** 当前关卡额外奖励物品数量列表 */
        const rewardCountList = mapData.rewardNum;
        if (rewardItemIdList.length !== rewardCountList.length) {
            throw new Error(`[GameView] 关卡奖励配置长度不一致: mapId=${app.combatData.mapId}, reward=${rewardItemIdList.length}, rewardNum=${rewardCountList.length}`);
        }
        for (let i = 0; i < rewardItemIdList.length; i++) {
            /** 当前奖励物品编号 */
            const itemId = rewardItemIdList[i];
            if (itemId !== 501) throw new Error(`[GameView] 通关基础奖励只允许金币: mapId=${app.combatData.mapId}, itemId=${itemId}`);
            /** 当前奖励物品数量 */
            const rewardCount = rewardCountList[i];
            if (!Number.isInteger(rewardCount) || rewardCount <= 0) {
                throw new Error(`[GameView] 关卡奖励数量非法: mapId=${app.combatData.mapId}, itemId=${itemId}, rewardNum=${rewardCount}`);
            }
            /** 当前奖励物品运行时数据 */
            const itemRuntime = app.itemRuntimeData.getItemRuntime(itemId);
            /** 当前奖励物品效果 */
            const rewardEffect = itemRuntime.effectList[0];
            if (itemRuntime.itemType === 'currency') {
                if (rewardEffect.effectKey !== 'addGold') {
                    throw new Error(`[GameView] 金币奖励效果配置错误: itemId=${itemId}, effectKey=${rewardEffect.effectKey}`);
                }
                /** 本次实际入账金币，展示与发放使用相同数量 */
                const gold = rewardEffect.value * rewardCount * (includeLuckyCat && app.combatData.battleBuffs.includes(20008) ? 2 : 1);
                app.userModel.addGold(gold, '基础通关奖励');
                app.combatData.settledMapGoldReward += gold;
                continue;
            }
            throw new Error(`[GameView] 当前关卡额外奖励类型未支持: itemId=${itemId}, itemType=${itemRuntime.itemType}`);
        }
    }

    /** 发放当前关卡额外奖励的双倍部分 */
    private doubleMapReward() {
        if (!this.isCityBattleActive() || app.combatData.isEvacuated || app.directPlayMgr.isActive) return;
        if (!app.combatData.tryDoubleMapReward()) {
            return;
        }
        this.grantMapReward(false);
    }

    /** 退出当前战斗并清空对象池，保证下一局从全新运行时开始 */
    private async exitCurrentBattleAndClearObjectPools() {
        this.cancelEvacuation();
        app.audioMgr.stopLowHealthClip();
        const battlePauseSystem = app.combatData.battlePauseSystem;
        if (battlePauseSystem !== null) {
            battlePauseSystem.pause(BattlePauseReason.FLOW);
        }
        if (this._currentMapInitSystems !== null) {
            this._currentMapInitSystems.shutdownBattleSystems();
            this._currentMapInitSystems = null;
        }
        await this.clearChild();
        await this.waitForNodeDestroyFlush();
        app.objectPoolManager.clearAllPools(true);
        app.combatData.resetBattleRuntimeState();
        app.userModel.cityResumeHeroId = 0;
    }

    /** 等待节点销毁在当前帧内完成 */
    private waitForNodeDestroyFlush() {
        return new Promise<void>((resolve) => {
            this.scheduleOnce(() => {
                resolve();
            }, 0);
        });
    }
}
