import { _decorator, Component, Prefab } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

/** 构建主页窗口预热顺序，高优先级窗口排在前面 */
function buildHomeWindowWarmupEventList(): AppEventType[] {
    /** 主页常用窗口预热列表 */
    const eventList: AppEventType[] = [
        AppEventType.GAME_TASK_WINDOW,
        AppEventType.GAME_RANK_WINDOW,
        AppEventType.GAME_HEAD_SELECT_WINDOW,
        AppEventType.GAME_BATTLE_PREP_WINDOW,
        AppEventType.GAME_HERO_WINDOW,
        AppEventType.GAME_EQUIP_WINDOW,
        AppEventType.GAME_SHOP_WINDOW,
        AppEventType.GAME_TEMP_BACKPACK_POP_WINDOW,
        AppEventType.GAME_SETTING_WINDOW,
        AppEventType.GAME_TALENT_WINDOW,
        AppEventType.GAME_GET_GOLD_WINDOW,
        AppEventType.GAME_GET_PHYSICAL_WINDOW,
        AppEventType.GAME_VICTORY_TRANSITION_WINDOW,
        AppEventType.GAME_VICTORY_WINDOW,
        AppEventType.GAME_OVER_WINDOW,
    ];
    if (typeof tt !== 'undefined') {
        eventList.push(AppEventType.GAME_ENTRY_REWARD_WINDOW);
    }
    return eventList;
}

/** 主页窗口预热顺序 */
const HOME_WINDOW_WARMUP_EVENT_LIST = buildHomeWindowWarmupEventList();

/** 通用弹窗背景预热路径列表 */
const COMMON_WINDOW_PREFAB_PATH_LIST: string[] = [
    'prefab/windowBg',
    'prefab/windowMinBg',
    'prefab/windowMinBg_1'
];

/**
 * 主页窗口后台预热系统
 *
 * 启动页显示后按帧预热常用窗口的分包和 Prefab，
 * 不创建窗口节点，不阻塞主页显示；进入战斗时暂停，回到主页后继续。
 */
@ccclass('HomeWindowWarmupSystem')
export class HomeWindowWarmupSystem extends Component {
    /** 通用弹窗背景是否已预热 */
    private _hasWarmedCommonWindow: boolean = false;

    /** 下一个待预热窗口的索引 */
    private _nextWarmupIndex: number = 0;

    /** 当前是否正在执行预热队列 */
    private _isWarmingUp: boolean = false;

    /** 局内技能资源是否已完成后台预热 */
    private _hasWarmedBattleSkillResources: boolean = false;

    /** 首关通关后是否已补齐全部关卡波次表 */
    private _hasWarmedSpawnWaveTables = false;

    /** 启动或恢复主页窗口预热 */
    public startWarmup() {
        if (this._isWarmingUp) {
            return;
        }
        if (this._hasWarmedCommonWindow
            && this._nextWarmupIndex >= HOME_WINDOW_WARMUP_EVENT_LIST.length
            && this._hasWarmedBattleSkillResources
            && (!app.userModel.hasClearedMap(1) || this._hasWarmedSpawnWaveTables)) {
            return;
        }
        this._isWarmingUp = true;
        this.scheduleOnce(this.processNextWarmup, 0);
    }

    /** 执行一个窗口预热任务 */
    private processNextWarmup = async () => {
        if (app.combatData.isBattleFlowActive) {
            this._isWarmingUp = false;
            return;
        }
        if (!this._hasWarmedCommonWindow) {
            try {
                await this.preloadCommonWindow();
                this._hasWarmedCommonWindow = true;
            }
            catch (error) {
                this._isWarmingUp = false;
                console.error('[HomeWindowWarmupSystem] 通用弹窗背景预热失败', error);
                return;
            }
            this.scheduleOnce(this.processNextWarmup, 0);
            return;
        }
        if (this._nextWarmupIndex >= HOME_WINDOW_WARMUP_EVENT_LIST.length) {
            if (!this._hasWarmedBattleSkillResources) {
                try {
                    await app.skillRuntimeData.ensureInitialized();
                    this._hasWarmedBattleSkillResources = true;
                }
                catch (error) {
                    this._isWarmingUp = false;
                    console.error('[HomeWindowWarmupSystem] 局内技能资源预热失败', error);
                    return;
                }
            }
            if (app.userModel.hasClearedMap(1) && !this._hasWarmedSpawnWaveTables) {
                try {
                    this._hasWarmedSpawnWaveTables = await app.dataConfig.preloadSpawnWaveTables(
                        () => !app.combatData.isBattleFlowActive,
                    );
                } catch (error) {
                    console.error('[HomeWindowWarmupSystem] 后台关卡波次预下载失败', error);
                }
            }
            this._isWarmingUp = false;
            return;
        }

        /** 当前待预热窗口事件 */
        const eventName = HOME_WINDOW_WARMUP_EVENT_LIST[this._nextWarmupIndex];
        this._nextWarmupIndex += 1;
        try {
            await app.uiMgr.preloadWindowPrefab(eventName);
        }
        catch (error) {
            console.error(`[HomeWindowWarmupSystem] 窗口预热失败: event=${eventName}`, error);
        }

        if (app.combatData.isBattleFlowActive) {
            this._isWarmingUp = false;
            return;
        }
        this.scheduleOnce(this.processNextWarmup, 0);
    }

    /** 预热全部通用弹窗背景及其依赖贴图。 */
    private async preloadCommonWindow() {
        for (let i = 0; i < COMMON_WINDOW_PREFAB_PATH_LIST.length; i++) {
            await app.loadResMgr.loadAsset<Prefab>(
                COMMON_WINDOW_PREFAB_PATH_LIST[i],
                Prefab,
                'commonWindow',
            );
        }
    }

}
