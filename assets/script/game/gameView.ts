import { _decorator, instantiate, Prefab, Widget } from 'cc';
import app from '../app';
import { AppEventType } from '../appEventType';
import { BaseView } from '../framework/base/baseView';
import { MapInitSystems } from './battle/systems/mapInitSystems';
import { BattlePauseReason } from './battle/systems/battlePauseSystem';
import { HomeWindowWarmupSystem } from './globalSystem/homeWindowWarmupSystem';
const { ccclass } = _decorator;

interface MapDataRow {
    /** 地图稳定键 */
    mapKey: string;
}

@ccclass('GameView')
export class GameView extends BaseView {
    /** 战斗切换流程锁 */
    private _isBattleTransitionRunning: boolean = false;
    /** 每帧最多销毁的战斗根节点数量 */
    private readonly _destroyRootNodeCountPerFrame: number = 1;
    /** 主页窗口后台预热系统 */
    private _homeWindowWarmupSystem: HomeWindowWarmupSystem = null;

    public async initUI(data?: any): Promise<void> {
        /** 启动流程已显示加载界面，首次进入主页不重复重置进度 */
        await this.initHome(true);
        this.addListener();
    }

    /**添加监听事件 */
    private addListener() {
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW, this.startNormalGame, this);
        app.notification.on(AppEventType.GAME_INIT_GAME, this.initHome, this);
        app.notification.on(AppEventType.GAME_RESTART_EVENT, this.restartGame, this);
        app.notification.on(AppEventType.GAME_OPEN_SETTING_EVENT, this.openSettingWindow, this);
        app.notification.on(AppEventType.GAME_OVER_EVENT, this.onGameOver, this);
        app.notification.on(AppEventType.GAME_VICTORY_EVENT, this.onGameVictory, this);
    }

    /**初始化游戏*/
    private async initHome(isStartupFlow: boolean = false) {
        if (!isStartupFlow) {
            app.uiMgr.showLoadingGameWindow();
        }
        await this.exitCurrentBattleAndClearObjectPools();
        if (!isStartupFlow) {
            app.uiMgr.completeLoadingGameWindow();
        }
        await app.uiMgr.showResidenWindow(AppEventType.GAME_STARTGAME_WINDOW);
        this.startHomeWindowWarmup();
    }

    /** 启动主页窗口后台预热 */
    private startHomeWindowWarmup() {
        if (this._homeWindowWarmupSystem === null) {
            this._homeWindowWarmupSystem = this.node.addComponent(HomeWindowWarmupSystem);
            this._homeWindowWarmupSystem.initUI();
        }
        this._homeWindowWarmupSystem.startWarmup();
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
    private async enterCurrentBattle() {
        /** 战斗加载阶段初始化技能预制体索引并加载技能资源 */
        app.uiMgr.setLoadingGameWindowDescription('正在加载技能资源...');
        await app.prefabSkillRuntimeData.ensureInitialized();

        app.uiMgr.setLoadingGameWindowDescription('正在初始化战斗场景...');
        const worldNode = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/battle/world/world',
            Prefab
        );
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
        mapInitScript.initUI();

        app.uiMgr.setLoadingGameWindowDescription('正在加载地图与战斗资源...');
        await app.uiMgr.showView(AppEventType.GAME_TOUCH_WINDOW, this.node);
        await app.uiMgr.showView(AppEventType.GAME_BATTLE_COMMON_UI_WINDOW, this.node);
        await mapInitScript.waitUntilReady();
    }

    /** 启动正常游戏模式 */
    public async startNormalGame() {
        app.uiMgr.invalidateWindowRequests(AppEventType.GAME_BATTLE_PREP_WINDOW);
        if (this._isBattleTransitionRunning) {
            return;
        }

        this._isBattleTransitionRunning = true;
        app.audioMgr.stopBgAudio();
        app.combatData.isBattleFlowActive = true;
        app.uiMgr.showLoadingGameWindow();
        app.uiMgr.setLoadingGameWindowDescription('正在准备战斗资源...');
        try {
            await this.enterCurrentBattle();
            app.audioMgr.playBattleAudio();
            app.uiMgr.completeLoadingGameWindow();
        }
        catch (error) {
            app.combatData.isBattleFlowActive = false;
            app.uiMgr.hideLoadingGameWindow();
            throw error;
        }
        finally {
            this._isBattleTransitionRunning = false;
        }
    }

    /** 重开当前战斗 */
    private async restartGame() {
        if (this._isBattleTransitionRunning) {
            return;
        }

        this._isBattleTransitionRunning = true;
        app.combatData.isBattleFlowActive = true;
        app.uiMgr.showLoadingGameWindow();
        app.uiMgr.setLoadingGameWindowDescription('正在准备战斗资源...');
        try {
            await this.exitCurrentBattleAndClearObjectPools();
            app.combatData.isBattleFlowActive = true;
            await this.enterCurrentBattle();
            app.audioMgr.playBattleAudio();
            app.uiMgr.completeLoadingGameWindow();
        } catch (error) {
            app.combatData.isBattleFlowActive = false;
            app.uiMgr.hideLoadingGameWindow();
            this._isBattleTransitionRunning = false;
            throw error;
        }
        this._isBattleTransitionRunning = false;
    }

    /** 打开全局共享设置界面 */
    private openSettingWindow(data?: any) {
        const initData = data || Object.create(null);
        if (initData.pauseGame === true) {
            app.combatData.battlePauseSystem.pause(BattlePauseReason.SETTING);
            if (app.combatData.commonBattleHUD !== null) {
                app.combatData.commonBattleHUD.cancelSkillAimSessionByExternalPause();
            }
        }
        app.uiMgr.showWindow(AppEventType.GAME_SETTING_WINDOW, initData);
    }

    /** 统一处理失败结算界面 */
    private onGameOver() {
        app.audioMgr.pauseBgAudio();
        app.audioMgr.stopLowHealthClip();
        app.audioMgr.playDefeatClip();
        app.battleSaveSystem.clearSave();
        app.combatData.battlePauseSystem.pause(BattlePauseReason.GAME_OVER);
        app.uiMgr.showUniqueWindow(AppEventType.GAME_OVER_WINDOW);
    }

    /** 统一处理胜利结算界面 */
    private onGameVictory() {
        if (!app.commonModel.gameStatus) {
            return;
        }
        app.audioMgr.pauseBgAudio();
        app.audioMgr.stopLowHealthClip();
        app.audioMgr.playVictoryClip();
        app.combatData.battlePauseSystem.pause(BattlePauseReason.VICTORY);
        app.battleSaveSystem.clearSave();
        /** 本局胜利后才将暂存金币正式写入局外存档 */
        const settledBattleGold = app.combatData.settleBattleGoldGain();
        if (settledBattleGold > 0) {
            app.userModel.gold = app.userModel.gold + settledBattleGold;
        }
        this.unlockNextMapLevel();
        app.taskSystem.recordClearStageByCurrentMap();
        app.uiMgr.showUniqueWindow(AppEventType.GAME_VICTORY_TRANSITION_WINDOW);
    }

    /** 解锁当前地图的下一难度 */
    private unlockNextMapLevel() {
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 当前地图编号 */
        const mapId = app.combatData.mapId;
        /** 当前地图配置 */
        const mapData = mapDataTable[String(mapId)];
        /** 地图编号列表 */
        const mapIdList = Object.keys(mapDataTable)
            .map((mapIdKey) => Number(mapIdKey))
            .sort((leftMapId, rightMapId) => leftMapId - rightMapId);
        /** 将要解锁的难度编号 */
        let unlockedMapId = mapId;

        for (let i = 0; i < mapIdList.length; i++) {
            /** 当前候选地图编号 */
            const candidateMapId = mapIdList[i];
            /** 当前候选地图配置 */
            const candidateMapData = mapDataTable[String(candidateMapId)];
            if (candidateMapId > mapId && candidateMapData.mapKey === mapData.mapKey) {
                unlockedMapId = candidateMapId;
                break;
            }
        }

        app.userModel.unlockMapLevel(mapData.mapKey, unlockedMapId);
    }

    /** 退出当前战斗并清空对象池，保证下一局从全新运行时开始 */
    private async exitCurrentBattleAndClearObjectPools() {
        app.audioMgr.stopLowHealthClip();
        const battlePauseSystem = app.combatData.battlePauseSystem;
        if (battlePauseSystem !== null) {
            battlePauseSystem.pause(BattlePauseReason.FLOW);
        }
        await this.clearChild();
        await this.waitForNodeDestroyFlush();
        app.objectPoolManager.clearAllPools(true);
        app.combatData.resetBattleRuntimeState();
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
