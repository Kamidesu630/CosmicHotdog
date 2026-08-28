import { _decorator, Component, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

/** 局内窗口预加载顺序，优先覆盖升级与结算流程 */
const BATTLE_WINDOW_PRELOAD_EVENT_LIST: AppEventType[] = [
    AppEventType.GAME_REWARD_THREE_WINDOW,
    AppEventType.GAME_VICTORY_TRANSITION_WINDOW,
    AppEventType.GAME_VICTORY_WINDOW,
    AppEventType.GAME_OVER_WINDOW,
    AppEventType.GAME_SETTING_WINDOW,
    AppEventType.GAME_OPERATION_MODE_TIP_WINDOW,
    AppEventType.GAME_HELP_WINDOW,
];

/** 局内资源预加载进度回调 */
type BattleResourcePreloadProgressHandler = (completedCount: number, totalCount: number) => void;

/**
 * 局内窗口预加载系统
 *
 * 在进入战斗前的加载界面内完成高频局内窗口和词条图标预加载，
 * 避免战斗开始后继续占用主线程与帧预算。
 */
@ccclass('BattleWindowWarmupSystem')
export class BattleWindowWarmupSystem extends Component {
    /** 在战斗加载阶段预加载局内窗口与词条选择图标 */
    public async preloadBeforeBattle(onProgress: BattleResourcePreloadProgressHandler) {
        /** 词条选择图标预加载列表 */
        const iconPreloadDataList = this.buildEntrySelectIconPreloadDataList();
        /** 总预加载任务数 */
        const totalCount = BATTLE_WINDOW_PRELOAD_EVENT_LIST.length + iconPreloadDataList.length;
        /** 已完成预加载任务数 */
        let completedCount = 0;
        onProgress(completedCount, totalCount);

        for (let i = 0; i < BATTLE_WINDOW_PRELOAD_EVENT_LIST.length; i++) {
            await app.uiMgr.preloadWindowPrefab(BATTLE_WINDOW_PRELOAD_EVENT_LIST[i]);
            completedCount += 1;
            onProgress(completedCount, totalCount);
        }

        for (let i = 0; i < iconPreloadDataList.length; i++) {
            /** 当前待预加载图标 */
            const iconPreloadData = iconPreloadDataList[i];
            await app.loadResMgr.loadAsset<SpriteFrame>(
                iconPreloadData.icon + '/spriteFrame',
                SpriteFrame,
                iconPreloadData.bundle,
            );
            completedCount += 1;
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
