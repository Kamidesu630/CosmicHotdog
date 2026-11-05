import { _decorator, Component, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

/** 战斗就绪后立即并行预加载背包与三选一窗口，包含新手教程 */
const PRIORITY_BATTLE_WINDOW_EVENT_LIST: AppEventType[] = [
    AppEventType.GAME_EQUIP_WINDOW,
    AppEventType.GAME_EQUIP_POP_WINDOW,
    AppEventType.GAME_REWARD_THREE_WINDOW,
];

/** 词条相关资源完成后继续预加载的局内窗口 */
const DEFERRED_BATTLE_WINDOW_PRELOAD_EVENT_LIST: AppEventType[] = [
    AppEventType.GAME_OVER_WINDOW,
    AppEventType.GAME_VICTORY_WINDOW,
    AppEventType.GAME_VICTORY_TRANSITION_WINDOW,
    AppEventType.GAME_SETTING_WINDOW,
    AppEventType.GAME_HELP_WINDOW,
];

/** 局内资源预加载进度回调 */
type BattleResourcePreloadProgressHandler = (completedCount: number, totalCount: number) => void;

/**
 * 局内窗口预加载系统
 *
 * 战斗画面显示后依次加载常用窗口与词条图标，
 * 避免这些非首屏资源阻塞进入战斗。
 */
@ccclass('BattleWindowWarmupSystem')
export class BattleWindowWarmupSystem extends Component {
    /** 预加载局内窗口与词条选择图标 */
    public async preloadBeforeBattle(onProgress?: BattleResourcePreloadProgressHandler) {
        /** 词条选择图标预加载列表 */
        const iconPreloadDataList = this.buildEntrySelectIconPreloadDataList();
        /** 总预加载任务数 */
        const totalCount = PRIORITY_BATTLE_WINDOW_EVENT_LIST.length + iconPreloadDataList.length + DEFERRED_BATTLE_WINDOW_PRELOAD_EVENT_LIST.length;
        /** 已完成预加载任务数 */
        let completedCount = 0;
        this.notifyProgress(onProgress, completedCount, totalCount);

        await Promise.all(PRIORITY_BATTLE_WINDOW_EVENT_LIST.map(async (eventName) => {
            await app.uiMgr.preloadWindowPrefab(eventName);
            completedCount += 1;
            this.notifyProgress(onProgress, completedCount, totalCount);
        }));

        for (let i = 0; i < iconPreloadDataList.length; i++) {
            /** 当前待预加载图标 */
            const iconPreloadData = iconPreloadDataList[i];
            await app.loadResMgr.loadAsset<SpriteFrame>(
                iconPreloadData.icon + '/spriteFrame',
                SpriteFrame,
                iconPreloadData.bundle,
            );
            completedCount += 1;
            this.notifyProgress(onProgress, completedCount, totalCount);
        }

        for (let i = 0; i < DEFERRED_BATTLE_WINDOW_PRELOAD_EVENT_LIST.length; i++) {
            await app.uiMgr.preloadWindowPrefab(DEFERRED_BATTLE_WINDOW_PRELOAD_EVENT_LIST[i]);
            completedCount += 1;
            this.notifyProgress(onProgress, completedCount, totalCount);
        }
    }

    /** 通知阻塞加载流程更新进度 */
    private notifyProgress(onProgress: BattleResourcePreloadProgressHandler | undefined, completedCount: number, totalCount: number) {
        if (onProgress !== undefined) {
            onProgress(completedCount, totalCount);
        }
    }

    /** 汇总属性、武器、进化和彩词条的全部去重图标 */
    private buildEntrySelectIconPreloadDataList() {
        /** 已加入预加载队列的图标索引 */
        const iconKeySet: Set<string> = new Set<string>();
        /** 词条选择图标预加载列表 */
        const iconPreloadDataList: Array<{ bundle: string; icon: string }> = [];
        const addIconPreloadData = (bundle: string, icon: string) => {
            /** 当前图标唯一索引 */
            const iconKey = `${bundle}:${icon}`;
            if (iconKeySet.has(iconKey)) {
                return;
            }
            iconKeySet.add(iconKey);
            iconPreloadDataList.push({ bundle: bundle, icon: icon });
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
        return iconPreloadDataList;
    }
}
