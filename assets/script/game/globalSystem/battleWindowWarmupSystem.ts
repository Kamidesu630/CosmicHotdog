import { _decorator, Component, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

/** 局内窗口预热顺序，优先覆盖升级与结算流程 */
const BATTLE_WINDOW_WARMUP_EVENT_LIST: AppEventType[] = [
    AppEventType.GAME_REWARD_THREE_WINDOW,
    AppEventType.GAME_VICTORY_TRANSITION_WINDOW,
    AppEventType.GAME_VICTORY_WINDOW,
    AppEventType.GAME_OVER_WINDOW,
    AppEventType.GAME_SETTING_WINDOW,
    AppEventType.GAME_HELP_WINDOW,
];

/**
 * 局内窗口后台预热系统
 *
 * 战斗世界就绪后按帧预热局内高频窗口，不阻塞战斗开始。
 * 离开战斗时停止后续任务，下次进入战斗时从未完成位置继续。
 */
@ccclass('BattleWindowWarmupSystem')
export class BattleWindowWarmupSystem extends Component {
    /** 下一个待预热窗口索引 */
    private _nextWarmupIndex: number = 0;

    /** 当前是否正在执行预热 */
    private _isWarmingUp: boolean = false;

    /** 预热任务版本，用于忽略停止后的异步结果 */
    private _warmupVersion: number = 0;

    /** 词条选择图标预热列表 */
    private _entrySelectIconPreloadDataList: Array<{ bundle: string; icon: string }> = [];

    /** 是否已构建词条选择图标预热列表 */
    private _hasBuiltEntrySelectIconPreloadData: boolean = false;

    /** 下一个待预热词条图标索引 */
    private _nextEntrySelectIconPreloadIndex: number = 0;

    /** 开始或恢复局内窗口预热 */
    public startWarmup() {
        if (this._isWarmingUp || this.hasCompletedAllWarmupTask()) {
            return;
        }
        this._isWarmingUp = true;
        this._warmupVersion++;
        this.scheduleOnce(this.processNextWarmup, 0);
    }

    /** 停止局内窗口预热 */
    public stopWarmup() {
        this._isWarmingUp = false;
        this._warmupVersion++;
        this.unschedule(this.processNextWarmup);
    }

    /** 执行一个局内窗口预热任务 */
    private processNextWarmup = async () => {
        if (!this._isWarmingUp || !app.combatData.isBattleFlowActive) {
            this._isWarmingUp = false;
            return;
        }
        /** 当前预热任务版本 */
        const warmupVersion = this._warmupVersion;
        if (this._nextWarmupIndex < BATTLE_WINDOW_WARMUP_EVENT_LIST.length) {
            /** 当前待预热窗口事件 */
            const eventName = BATTLE_WINDOW_WARMUP_EVENT_LIST[this._nextWarmupIndex];
            this._nextWarmupIndex += 1;
            try {
                await app.uiMgr.preloadWindowPrefab(eventName);
            }
            catch (error) {
                console.error(`[BattleWindowWarmupSystem] 局内窗口预热失败: event=${eventName}`, error);
            }
        }
        else {
            try {
                await this.preloadNextEntrySelectIcon();
            }
            catch (error) {
                this._isWarmingUp = false;
                console.error('[BattleWindowWarmupSystem] 词条选择图标预热失败', error);
                return;
            }
        }

        if (!this._isWarmingUp
            || warmupVersion !== this._warmupVersion
            || !app.combatData.isBattleFlowActive) {
            this._isWarmingUp = false;
            return;
        }
        this.scheduleOnce(this.processNextWarmup, 0);
    }

    /** 判断局内窗口与词条图标预热是否均已完成 */
    private hasCompletedAllWarmupTask() {
        return this._nextWarmupIndex >= BATTLE_WINDOW_WARMUP_EVENT_LIST.length
            && this._hasBuiltEntrySelectIconPreloadData
            && this._nextEntrySelectIconPreloadIndex >= this._entrySelectIconPreloadDataList.length;
    }

    /** 预热一个词条选择图标，单次任务只占用一个调度帧 */
    private async preloadNextEntrySelectIcon() {
        if (!this._hasBuiltEntrySelectIconPreloadData) {
            this.buildEntrySelectIconPreloadDataList();
        }
        if (this._nextEntrySelectIconPreloadIndex >= this._entrySelectIconPreloadDataList.length) {
            return;
        }

        /** 当前待预热图标 */
        const iconPreloadData = this._entrySelectIconPreloadDataList[this._nextEntrySelectIconPreloadIndex];
        this._nextEntrySelectIconPreloadIndex += 1;
        await app.loadResMgr.loadAsset<SpriteFrame>(
            iconPreloadData.icon + '/spriteFrame',
            SpriteFrame,
            iconPreloadData.bundle,
        );
    }

    /** 汇总属性、武器、进化和彩词条的全部去重图标 */
    private buildEntrySelectIconPreloadDataList() {
        /** 已加入预热队列的图标索引 */
        const iconKeySet: Set<string> = new Set<string>();
        const addIconPreloadData = (bundle: string, icon: string) => {
            /** 当前图标唯一索引 */
            const iconKey = `${bundle}:${icon}`;
            if (iconKeySet.has(iconKey)) {
                return;
            }
            iconKeySet.add(iconKey);
            this._entrySelectIconPreloadDataList.push({ bundle: bundle, icon: icon });
        };

        const statsEntryRuntimeList = app.entryRuntimeData.entryRuntimeList;
        for (let i = 0; i < statsEntryRuntimeList.length; i++) {
            const levelList = statsEntryRuntimeList[i].levelList;
            for (let j = 0; j < levelList.length; j++) {
                addIconPreloadData(levelList[j].bundle, levelList[j].icon);
            }
        }

        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            const levelList = weaponEntryRuntimeList[i].levelList;
            for (let j = 0; j < levelList.length; j++) {
                addIconPreloadData(levelList[j].bundle, levelList[j].icon);
            }
        }

        const colorAffixRuntimeList = app.colorAffixRuntimeData.runtimeList;
        for (let i = 0; i < colorAffixRuntimeList.length; i++) {
            addIconPreloadData(colorAffixRuntimeList[i].bundle, colorAffixRuntimeList[i].icon);
        }
        this._hasBuiltEntrySelectIconPreloadData = true;
    }
}
