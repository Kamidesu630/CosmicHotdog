import { _decorator, EditBox, instantiate, Label, Node, Sprite, SpriteFrame, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { EntryRuntime } from '../../cfg/entryRuntimeData';
import { ItemRuntime } from '../../cfg/itemRuntimeData';
import { WeaponEntryRuntime } from '../../cfg/weaponEntryRuntimeData';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { DropItemInitData, getDropItemPoolKey } from '../battle/common/dropItem';
import { HeroStats } from '../entity/hero/heroStats';
import { BattleUnitType } from '../battle/systems/unitRegistrySystem';
import { UnitController } from '../entity/unit/unitController';
import { LocalCacheModule } from '../../framework/manager/localCacheMgr';

const { ccclass } = _decorator;

/** GM 单次增加金币数量 */
const GM_ADD_GOLD_AMOUNT = 5000;

/** GM 单次增加体力数量 */
const GM_ADD_PHYSICAL_AMOUNT = 9999;

/** GM 单次增加技能伤害百分比 */
const GM_ADD_SKILL_DAMAGE_PERCENT = 10000;

interface MapDataRow {
    /** 地图稳定键 */
    mapKey: string;
}

/** GM 窗口初始化参数 */
interface GmWindowInitData {
    /** 关闭 GM 时同步关闭的来源设置窗口 */
    closeSourceSettingWindow?: () => void;
}

@ccclass('GmWindow')
export class GmWindow extends BaseWindow {
    /** GM 单次给予每种角色碎片和消耗品的数量 */
    private readonly _consumableAmount = 999;

    /** 属性词条编号最小值 */
    private static readonly STATS_ENTRY_MIN_ID: number = 101;

    /** 属性词条编号最大值 */
    private static readonly STATS_ENTRY_MAX_ID: number = 120;

    /** 武器词条列表是否已初始化 */
    private _isWeaponEntryListInitialized: boolean = false;

    /** 武器词条列表初始化任务 */
    private _initWeaponEntryListTask: Promise<void> = null;

    /** 属性词条列表是否已初始化 */
    private _isStatsEntryListInitialized: boolean = false;

    /** 属性词条列表初始化任务 */
    private _initStatsEntryListTask: Promise<void> = null;

    /** 物品列表是否已初始化 */
    private _isItemListInitialized: boolean = false;

    /** 物品列表初始化任务 */
    private _initItemListTask: Promise<void> = null;

    /** 本次 GM 窗口是否暂停了局内战斗 */
    private _isBattlePausedByGm: boolean = false;
    /** 是否正在生成GM支线任务，防止异步点击重复触发 */
    private _isSideQuestTriggering = false;

    /** 来源设置窗口关闭回调 */
    private _closeSourceSettingWindow: () => void = null;

    constructor(){
        super();
        this.views['node_1'] = null;
        this.views['editBox'] = null;
        this.views['btn'] = null;

        this.views['layout_1'] = null;
        this.views['layout_2'] = null;
        this.views['layout_3'] = null;
        this.views['layout_4'] = null;
        this.views['layout_5'] = null;
        this.views['layout_6'] = null;
        this.views['btn_triggerSideQuest'] = null;
        this.views['btn_spawnTreasureBoxes'] = null;
        this.views['btn_3'] = null;
        this.views['btn_gameOver'] = null;
        this.views['btn_itemConsole'] = null;
        this.views['btn_bossTargetRange'] = null;
        this.views['btn_pauseEnemyAi'] = null;
        this.views['btn_clearUserCache'] = null;

        this.views['consoleData_1'] = null;
        this.views['consoleData_2'] = null;
        this.views['consoleData_3'] = null;

        this.views['close'] = null;
    }

    public initUI(data?: GmWindowInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data?: GmWindowInitData){
        if (data !== undefined && data.closeSourceSettingWindow !== undefined) {
            this._closeSourceSettingWindow = data.closeSourceSettingWindow;
        }
        this._isBattlePausedByGm = app.combatData.isBattleFlowActive;
        if (this._isBattlePausedByGm) {
            app.combatData.battlePauseSystem.pause(BattlePauseReason.GM);
        }
        this.initConsoleState();
        this.refreshBattleOnlyLayoutVisible();
        this.bindClickEvent(this.views['close'], this.closeWindow);
        this.bindClickEvent(this.views['btn'], this.onClickConfirm);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_1'), this.onClickEnterBossBattle);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_2'), this.onClickEnterVictory);
        this.bindClickEvent(this.views['btn_gameOver'], this.onClickEnterGameOver);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_4'), this.onClickReturnHome);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_5'), this.onClickAddSkillDamage);
        this.bindClickEvent(this.views['layout_6'].getChildByName('btn_6'), this.onClickAddAllConsumables);
        this.bindClickEvent(this.views['layout_2'].getChildByName('btn_1'), this.onClickShowWeaponEntryConsole);
        this.bindClickEvent(this.views['layout_2'].getChildByName('btn_2'), this.onClickShowStatsEntryConsole);
        this.bindClickEvent(this.views['btn_itemConsole'], this.onClickShowItemConsole);
        this.bindClickEvent(this.views['layout_3'].getChildByName('btn_1'), this.onClickLevelUpOnce);
        this.bindClickEvent(this.views['layout_3'].getChildByName('btn_2'), this.onClickRestoreFullHp);
        this.bindClickEvent(this.views['btn_bossTargetRange'], this.onClickEnterBossTargetRange);
        this.bindClickEvent(this.views['layout_3'].getChildByName('btn_4'), this.onClickSelectColorAffix);
        this.bindClickEvent(this.views['layout_3'].getChildByName('btn_5'), this.onClickToggleDebugGrid);
        this.bindClickEvent(this.views['layout_3'].getChildByName('btn_6'), this.onClickClearNormalEnemies);
        this.bindClickEvent(this.views['layout_4'].getChildByName('btn_1'), this.onClickSpawnTargetRangeEnemy);
        this.bindClickEvent(this.views['layout_4'].getChildByName('btn_2'), this.onClickResumeEnemyAi);
        this.bindClickEvent(this.views['btn_pauseEnemyAi'], this.onClickPauseEnemyAi);
        this.bindClickEvent(this.views['layout_4'].getChildByName('btn_4'), this.onClickPlayAllEnemyMoveAnimation);
        this.bindClickEvent(this.views['layout_4'].getChildByName('btn_5'), this.onClickShowFieldEnemyNum);
        this.bindClickEvent(this.views['layout_5'].getChildByName('btn_1'), this.onClickAddGold);
        this.bindClickEvent(this.views['layout_5'].getChildByName('btn_2'), this.onClickUnlockAllMapLevels);
        this.bindClickEvent(this.views['btn_clearUserCache'], this.onClickClearUserCache);
        this.bindClickEvent(this.views['layout_5'].getChildByName('btn_4'), this.onClickCompleteAllTasks);
        this.bindClickEvent(this.views['layout_5'].getChildByName('btn_5'), this.onClickUnlockAllHeroes);
        this.bindClickEvent(this.views['layout_6'].getChildByName('btn_1'), this.onClickAddPhysical);
        this.bindClickEvent(this.views['layout_6'].getChildByName('btn_2'), this.onClickEnableNoAdMode);
        this.bindClickEvent(this.views['btn_3'], this.onClickAddAllEquipment);
        this.bindClickEvent(this.views['btn_triggerSideQuest'], this.onClickTriggerSideQuest);
        this.bindClickEvent(this.views['btn_spawnTreasureBoxes'], this.onClickSpawnTreasureBoxes);
        this.bindClickEvent(this.views['consoleData_1'].getChildByName('touch'), this.hideWeaponEntryConsole, false);
        this.bindClickEvent(this.views['consoleData_2'].getChildByName('touch'), this.hideStatsEntryConsole, false);
        this.bindClickEvent(this.views['consoleData_3'].getChildByName('touch'), this.hideItemConsole, false);
    }

    /** 初始化控制台列表显隐状态 */
    private initConsoleState() {
        this.views['consoleData_1'].active = false;
        this.views['consoleData_2'].active = false;
        this.views['consoleData_3'].active = false;
    }

    /** 刷新功能分组父节点显隐状态 */
    private refreshBattleOnlyLayoutVisible() {
        /** 当前是否处于局内战斗流程 */
        const isBattleFlowActive = app.combatData.isBattleFlowActive;
        this.views['layout_1'].parent.active = isBattleFlowActive;
        this.views['layout_2'].parent.active = isBattleFlowActive;
        this.views['layout_3'].parent.active = isBattleFlowActive;
        this.views['layout_4'].parent.active = isBattleFlowActive;
        this.views['layout_5'].parent.active = true;
        this.views['layout_6'].parent.active = true;
        this.views['btn_triggerSideQuest'].active = isBattleFlowActive;
        this.views['btn_spawnTreasureBoxes'].active = isBattleFlowActive;
    }

    /** 点击刷新当前地块宝箱，并让本局后续新地块必定生成 */
    private onClickSpawnTreasureBoxes() {
        app.combatData.dropRegistrySystem.spawnTreasureBoxesByGm();
        this.closeGmWindow();
    }

    /** 关闭 GM 窗口 */
    private closeWindow() {
        this.closeGmWindow();
    }

    /** 点击确认执行 GM 指令 */
    private async onClickConfirm() {
        /** 输入框组件 */
        const editBox = this.views['editBox'].getComponent(EditBox);
        /** 输入命令文本 */
        const commandText = editBox.string.trim();
        if (commandText.length <= 0) {
            return;
        }

        /** 指令解析结果 */
        const commandData = this.parseCommand(commandText);
        if (commandData === null) {
            return;
        }

        /** 当前英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[GmWindow] 当前英雄属性脚本不存在');
        }

        if (this.isStatsEntryId(commandData.entryId)) {
            this.applyStatsCommand(heroStats, commandData.entryId, commandData.level, commandData.slotIndex);
            return;
        }
        if (this.isWeaponEntryId(commandData.entryId)) {
            this.applyWeaponCommand(heroStats, commandData.entryId, commandData.level, commandData.slotIndex);
            return;
        }
        if (this.isItemId(commandData.entryId)) {
            await this.applyItemCommand(commandData.entryId, commandData.level);
        }
    }

    /** 应用属性词条命令 */
    private applyStatsCommand(heroStats: HeroStats, entryId: number, level: number, slotIndex?: number) {
        /** 词条运行时数据 */
        const entryRuntime = app.entryRuntimeData.getEntryRuntime(entryId);
        if (slotIndex !== undefined && slotIndex > heroStats.entryTypeLimit) {
            return;
        }

        /** 目标等级，超过上限时自动取最高等级 */
        const targetLevel = level > entryRuntime.maxLevel ? entryRuntime.maxLevel : level;

        /** 目标等级配置 */
        const entryLevelRuntime = entryRuntime.levelMap.get(targetLevel);
        if (entryLevelRuntime === undefined) {
            return;
        }
        heroStats.applyEntryLevelByGm(entryLevelRuntime, slotIndex);
    }

    /** 应用武器词条命令 */
    private applyWeaponCommand(heroStats: HeroStats, entryId: number, level: number, slotIndex?: number) {
        /** 武器词条运行时数据 */
        const weaponEntryRuntime = this.getWeaponEntryRuntimeOrNull(entryId);
        if (weaponEntryRuntime === null) {
            return;
        }
        if (slotIndex !== undefined && slotIndex > heroStats.weaponEntryTypeLimit) {
            return;
        }

        /** 目标等级，超过上限时自动取最高等级 */
        const targetLevel = level > weaponEntryRuntime.maxLevel ? weaponEntryRuntime.maxLevel : level;

        /** 目标武器等级配置 */
        const weaponEntryLevelRuntime = weaponEntryRuntime.levelMap.get(targetLevel);
        if (weaponEntryLevelRuntime === undefined) {
            return;
        }

        const changed = app.combatData.heroData.weapon.applyWeaponEntryLevelByGm(
            weaponEntryLevelRuntime,
            heroStats.weaponEntryTypeLimit,
            slotIndex,
        );
        if (!changed) {
            return;
        }
        app.combatData.heroData.skillController.refreshHeroSkillBySources();
    }

    /** 解析命令文本 */
    private parseCommand(commandText: string) {
        /** 命令片段列表 */
        const commandPartList = commandText.split(/\s+/);
        if (commandPartList.length !== 2 && commandPartList.length !== 3) {
            return null;
        }

        /** 目标词条编号 */
        const entryId = Number(commandPartList[0]);
        /** 目标等级 */
        const level = Number(commandPartList[1]);
        if (!Number.isInteger(entryId) || !Number.isInteger(level)) {
            return null;
        }
        if (entryId <= 0 || level <= 0) {
            return null;
        }

        let slotIndex: number | undefined = undefined;
        if (commandPartList.length === 3) {
            slotIndex = Number(commandPartList[2]);
            if (!Number.isInteger(slotIndex) || slotIndex <= 0) {
                return null;
            }
        }

        return {
            entryId: entryId,
            level: level,
            slotIndex: slotIndex,
        };
    }

    /** 判断是否为属性词条编号 */
    private isStatsEntryId(entryId: number) {
        return entryId >= GmWindow.STATS_ENTRY_MIN_ID && entryId <= GmWindow.STATS_ENTRY_MAX_ID;
    }

    /** 判断是否为武器词条编号 */
    private isWeaponEntryId(entryId: number) {
        return this.getWeaponEntryRuntimeOrNull(entryId) !== null;
    }

    /** 判断是否为物品编号 */
    private isItemId(entryId: number) {
        return app.itemRuntimeData.itemRuntimeMap.has(entryId);
    }

    /** 安全读取武器词条运行时数据 */
    private getWeaponEntryRuntimeOrNull(entryId: number) {
        const safeEntryId = entryId | 0;
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            if (weaponEntryRuntime.entryId !== safeEntryId) {
                continue;
            }
            return weaponEntryRuntime;
        }
        return null;
    }

    /** 应用物品命令 */
    private async applyItemCommand(itemId: number, itemCount: number) {
        /** 当前英雄节点 */
        const heroNode = app.combatData.heroData.node;
        /** 当前英雄世界坐标 */
        const heroWorldPosition = heroNode.getWorldPosition();
        /** 掉落生成任务列表 */
        const spawnTaskList: Promise<Node>[] = [];
        for (let i = 0; i < itemCount; i++) {
            /** 当前掉落目标世界坐标 */
            const targetWorldPosition = new Vec3(
                heroWorldPosition.x + (Math.random() - 0.5) * 36,
                heroWorldPosition.y + (Math.random() - 0.5) * 36,
                heroWorldPosition.z,
            );
            /** 当前掉落初始化参数 */
            const initData: DropItemInitData = {
                itemId: itemId,
                count: 1,
                spawnWorldPosition: heroWorldPosition.clone(),
                targetWorldPosition: targetWorldPosition,
                spawnDelaySec: i * 0.03,
                experienceMultiplier: 1,
                autoRecycleDelaySec: 10,
                isBossDrop: false,
            };
            /** 当前掉落物运行时数据 */
            const itemRuntime = app.itemRuntimeData.getItemRuntime(initData.itemId);
            spawnTaskList.push(
                app.objectPoolManager.spawnAndInit(
                    getDropItemPoolKey(itemRuntime),
                    initData,
                    app.combatData.worldRoot.entityRoot,
                    heroWorldPosition,
                )
            );
        }
        await Promise.all(spawnTaskList);
    }

    /** 点击追加生成 Boss */
    private async onClickEnterBossBattle() {
        this.closeGmWindow();
        await this.enterBossBattleByGm();
    }

    /** 点击进入胜利结算 */
    private onClickEnterVictory() {
        this.closeGmWindow();
        app.notification.emit(AppEventType.GAME_VICTORY_EVENT);
    }

    /** 点击进入失败结算 */
    private onClickEnterGameOver() {
        this.closeGmWindow();
        app.notification.emit(AppEventType.GAME_OVER_EVENT);
    }

    /** 点击返回主页 */
    private onClickReturnHome() {
        this.closeGmWindow();
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    /** 点击增加当前英雄技能伤害 */
    private onClickAddSkillDamage() {
        /** 当前英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[GmWindow] 当前英雄属性脚本不存在');
        }
        heroStats.addSkillDamagePercent(GM_ADD_SKILL_DAMAGE_PERCENT);
    }

    /** 点击提升当前等级 1 级 */
    private onClickLevelUpOnce() {
        /** 当前英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[GmWindow] 当前英雄属性脚本不存在');
        }
        /** 当前升级所需剩余经验 */
        const remainExp = heroStats.currentNextLevelExp - heroStats.currentExperience;
        if (remainExp <= 0) {
            return;
        }
        heroStats.updateExperience(remainExp);
    }

    /** 点击恢复当前生命值为满血 */
    private onClickRestoreFullHp() {
        /** 当前英雄属性脚本 */
        const heroStats = app.combatData.heroData.stats;
        if (!(heroStats instanceof HeroStats)) {
            throw new Error('[GmWindow] 当前英雄属性脚本不存在');
        }
        heroStats.currentHp = heroStats.maxHealth;
    }

    /** 点击进入 Boss 靶场 */
    private onClickEnterBossTargetRange() {
        this.closeGmWindow();
        this.enterBossTargetRangeByGm();
    }

    /** 点击开始每种两只的怪物逐波测试 */
    private onClickSpawnTargetRangeEnemy() {
        this.closeGmWindow();
        this.spawnTargetRangeEnemyByGm().catch(error => {
            console.error('[GmWindow] 开始怪物逐波测试失败', error);
        });
    }

    /** 点击清空小怪并暂停后续波次刷新 */
    private onClickClearNormalEnemies() {
        app.combatData.enemySpawnSystems.clearNormalEnemiesAndPauseWavesByGm();
        this.closeGmWindow();
    }

    /** 点击恢复普通怪 AI */
    private onClickResumeEnemyAi() {
        app.combatData.enemyAiScheduler.setAiPaused(false);
    }

    /** 点击暂停普通怪 AI */
    private onClickPauseEnemyAi() {
        app.combatData.enemyAiScheduler.setAiPaused(true);
    }

    /** 点击播放全部怪物移动动画 */
    private onClickPlayAllEnemyMoveAnimation() {
        /** 当前场上敌人运行时列表 */
        const enemyRuntimeList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        for (let i = 0; i < enemyRuntimeList.length; i++) {
            /** 当前敌人控制器 */
            const unitController = enemyRuntimeList[i].controller;
            if (!(unitController instanceof UnitController)) {
                throw new Error('[GmWindow] 敌人运行时控制器类型非法，无法播放移动动画');
            }
            unitController.unitAnimation.playRunAnimation();
        }
    }

    /** 点击显示场上怪物数量 */
    private onClickShowFieldEnemyNum() {
        /** 当前场上敌人运行时列表 */
        const enemyRuntimeList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        app.combatData.commonBattleHUD.showFieldEnemyNum(enemyRuntimeList.length);
    }

    /** 点击增加金币 */
    private onClickAddGold() {
        app.userModel.gold = app.userModel.gold + GM_ADD_GOLD_AMOUNT;
    }

    /** 点击给予所有角色碎片及非碎片消耗品各 999 个，沿用现有存档与通知流程 */
    private onClickAddAllConsumables() {
        /** 当前角色运行时配置 */
        for (const hero of app.heroRuntimeData.heroRuntimeMap.values()) {
            app.heroDataSystem.addHeroFragments(hero.fragmentItemId, this._consumableAmount);
        }
        /** 当前消耗品配置，角色碎片及随机碎片不重复发放 */
        const consumableTable = app.dataConfig.getTable<Record<string, { itemType: string }>>('consumableData');
        for (const itemId of Object.keys(consumableTable)) {
            /** 当前道具类型，碎片已通过角色入口统一发放 */
            const itemType = consumableTable[itemId].itemType;
            if (itemType !== 'fragment' && itemType !== 'randomFragment') {
                app.userModel.addConsumableItem(Number(itemId), this._consumableAmount);
            }
        }
    }

    /** 点击立即生成一条奖励支线，成功后关闭GM并恢复战斗 */
    private async onClickTriggerSideQuest() {
        if (this._isSideQuestTriggering) {
            return;
        }
        this._isSideQuestTriggering = true;
        try {
            /** 本次强制触发结果 */
            const result = await app.combatData.commonBattleHUD.triggerSideQuestByGm();
            // 目标生成跨帧，玩家可能已经关闭GM窗口。
            if (!this.node.isValid) {
                return;
            }
            if (result === 'started') {
                this.closeGmWindow();
            } else {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW,
                    result === 'limit' ? '最多同时存在两条支线任务' : '当前状态无法触发支线任务');
            }
        } catch (error) {
            console.error('[GmWindow] 触发支线任务失败', error);
        } finally {
            this._isSideQuestTriggering = false;
        }
    }

    /** 点击增加体力 */
    private onClickAddPhysical() {
        app.userModel.addPhysicalByGm(GM_ADD_PHYSICAL_AMOUNT);
    }

    /** 点击将装备表中每种装备各添加一件到玩家仓库 */
    private onClickAddAllEquipment() {
        app.userModel.equipment.addAllItemsByGm();
    }

    /** 点击开启无广告模式 */
    private onClickEnableNoAdMode() {
        app.sdkMgr.enableGmNoAdMode();
        /** 无广告模式按钮文本组件 */
        const noAdModeLabel = this.views['layout_6']
            .getChildByName('btn_2')
            .getChildByName('label')
            .getComponent(Label);
        noAdModeLabel.string = '无广告已开启';
    }

    /** 点击解锁全部地图关卡 */
    private onClickUnlockAllMapLevels() {
        /** 地图配置表 */
        const mapDataTable = app.dataConfig.getTable<Record<string, MapDataRow>>('mapData');
        /** 各地图最高关卡记录 */
        const mapHighestUnlockedLevelRecord: { [mapKey: string]: number } = Object.create(null);
        /** 地图编号列表 */
        const mapIdList = Object.keys(mapDataTable);
        for (let i = 0; i < mapIdList.length; i++) {
            /** 当前地图编号 */
            const mapId = Number(mapIdList[i]);
            /** 当前地图配置 */
            const mapData = mapDataTable[String(mapId)];
            /** 当前记录的最高关卡 */
            const highestUnlockedLevel = mapHighestUnlockedLevelRecord[mapData.mapKey];
            if (highestUnlockedLevel === undefined || mapId > highestUnlockedLevel) {
                mapHighestUnlockedLevelRecord[mapData.mapKey] = mapId;
            }
        }
        app.userModel.unlockMapLevelList(mapHighestUnlockedLevelRecord);
    }

    /** 点击清理用户缓存 */
    private onClickClearUserCache() {
        app.localCacheMgr.clearModule(LocalCacheModule.USER);
    }

    /** 点击完成全部任务但不领取奖励 */
    private async onClickCompleteAllTasks() {
        await app.taskSystem.completeAllTasksByGm();
    }

    /** 点击解锁全部角色 */
    private onClickUnlockAllHeroes() {
        /** 全部角色运行时配置索引 */
        const heroRuntimeMap = app.heroRuntimeData.heroRuntimeMap;
        for (const heroId of heroRuntimeMap.keys()) {
            app.heroDataSystem.unlockHero(heroId);
        }
    }

    /** 点击开启彩词条专用三选一 */
    private onClickSelectColorAffix() {
        this.closeGmWindow();
        app.combatData.commonBattleHUD.openColorAffixThreeWindow();
    }

    /** 点击切换寻路调试网格显示状态 */
    private onClickToggleDebugGrid() {
        /** 当前地图寻路系统 */
        const pathfindingSystems = app.combatData.mapPathfindingSystems;
        if (pathfindingSystems.isDebugGridVisible) {
            pathfindingSystems.hideDebugGrid();
            return;
        }
        pathfindingSystems.showDebugGrid();
    }

    /** 关闭 GM 窗口并解除暂停 */
    private closeGmWindow() {
        this.closeSourceSettingWindow();
        this.resumeBattlePausedByGm();
        this.closeSelf();
    }

    /** 关闭打开 GM 的来源设置窗口 */
    private closeSourceSettingWindow() {
        const closeSourceSettingWindow = this._closeSourceSettingWindow;
        if (closeSourceSettingWindow === null) {
            return;
        }
        this._closeSourceSettingWindow = null;
        closeSourceSettingWindow();
    }

    /** 恢复本次 GM 窗口暂停的局内战斗 */
    private resumeBattlePausedByGm() {
        if (this._isBattlePausedByGm) {
            app.combatData.battlePauseSystem.resume(BattlePauseReason.GM);
            this._isBattlePausedByGm = false;
        }
    }

    /** GM 追加生成 Boss */
    private async enterBossBattleByGm() {
        const enemySpawnSystems = app.combatData.enemySpawnSystems;
        if (enemySpawnSystems === null) {
            throw new Error('[GmWindow] 当前敌人刷怪系统不存在');
        }
        await enemySpawnSystems.spawnBossByGm();
    }

    /** GM 进入 Boss 靶场 */
    private async enterBossTargetRangeByGm() {
        const enemySpawnSystems = app.combatData.enemySpawnSystems;
        if (enemySpawnSystems === null) {
            throw new Error('[GmWindow] 当前敌人刷怪系统不存在');
        }
        await enemySpawnSystems.enterBossTargetRangeByGm();
    }

    /** GM 开始按编号逐波生成怪物 */
    private async spawnTargetRangeEnemyByGm() {
        const enemySpawnSystems = app.combatData.enemySpawnSystems;
        if (enemySpawnSystems === null) {
            throw new Error('[GmWindow] 当前敌人刷怪系统不存在');
        }
        await enemySpawnSystems.spawnTargetRangeEnemyByGm();
    }

    /** 点击显示武器词条列表 */
    private onClickShowWeaponEntryConsole() {
        this.ensureWeaponEntryConsoleListInitialized();
        this.views['consoleData_1'].active = true;
    }

    /** 隐藏武器词条列表 */
    private hideWeaponEntryConsole() {
        this.views['consoleData_1'].active = false;
    }

    /** 点击显示属性词条列表 */
    private onClickShowStatsEntryConsole() {
        this.ensureStatsEntryConsoleListInitialized();
        this.views['consoleData_2'].active = true;
    }

    /** 隐藏属性词条列表 */
    private hideStatsEntryConsole() {
        this.views['consoleData_2'].active = false;
    }

    /** 点击显示物品列表 */
    private onClickShowItemConsole() {
        this.ensureItemConsoleListInitialized();
        this.views['consoleData_3'].active = true;
    }

    /** 隐藏物品列表 */
    private hideItemConsole() {
        this.views['consoleData_3'].active = false;
    }

    /** 初始化武器词条列表 */
    private async initWeaponEntryConsoleList() {
        /** 武器词条列表容器节点 */
        const contentRootNode = this.getWeaponEntryConsoleContentContainer();
        /** 武器词条模板节点 */
        const templateNode = this.getWeaponEntryConsoleTemplateNode();
        /** 全部武器词条运行时列表 */
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            /** 当前武器词条运行时数据 */
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            /** 当前武器词条条目节点 */
            const itemNode = instantiate(templateNode);
            itemNode.active = true;
            contentRootNode.addChild(itemNode);
            await this.fillWeaponEntryConsoleItem(itemNode, weaponEntryRuntime);
        }
        this._isWeaponEntryListInitialized = true;
    }

    /** 确保武器词条列表初始化完成 */
    private async ensureWeaponEntryConsoleListInitialized() {
        if (this._isWeaponEntryListInitialized) {
            return;
        }
        if (this._initWeaponEntryListTask !== null) {
            await this._initWeaponEntryListTask;
            return;
        }
        this._initWeaponEntryListTask = this.initWeaponEntryConsoleList();
        await this._initWeaponEntryListTask;
    }

    /** 初始化属性词条列表 */
    private async initStatsEntryConsoleList() {
        /** 属性词条列表容器节点 */
        const contentRootNode = this.getStatsEntryConsoleContentContainer();
        /** 属性词条模板节点 */
        const templateNode = this.getStatsEntryConsoleTemplateNode();
        /** 全部属性词条运行时列表 */
        const entryRuntimeList = app.entryRuntimeData.entryRuntimeList;
        for (let i = 0; i < entryRuntimeList.length; i++) {
            /** 当前属性词条运行时数据 */
            const entryRuntime = entryRuntimeList[i];
            /** 当前属性词条条目节点 */
            const itemNode = instantiate(templateNode);
            itemNode.active = true;
            contentRootNode.addChild(itemNode);
            await this.fillStatsEntryConsoleItem(itemNode, entryRuntime);
        }
        this._isStatsEntryListInitialized = true;
    }

    /** 确保属性词条列表初始化完成 */
    private async ensureStatsEntryConsoleListInitialized() {
        if (this._isStatsEntryListInitialized) {
            return;
        }
        if (this._initStatsEntryListTask !== null) {
            await this._initStatsEntryListTask;
            return;
        }
        this._initStatsEntryListTask = this.initStatsEntryConsoleList();
        await this._initStatsEntryListTask;
    }

    /** 初始化物品列表 */
    private async initItemConsoleList() {
        /** 物品列表容器节点 */
        const contentRootNode = this.getItemConsoleContentContainer();
        /** 物品列表模板节点 */
        const templateNode = this.getItemConsoleTemplateNode();
        /** 全部物品运行时列表 */
        const itemRuntimeList = Array.from(app.itemRuntimeData.itemRuntimeMap.values());
        for (let i = 0; i < itemRuntimeList.length; i++) {
            /** 当前物品运行时数据 */
            const itemRuntime = itemRuntimeList[i];
            /** 当前物品条目节点 */
            const itemNode = instantiate(templateNode);
            itemNode.active = true;
            contentRootNode.addChild(itemNode);
            await this.fillItemConsoleItem(itemNode, itemRuntime);
        }
        this._isItemListInitialized = true;
    }

    /** 确保物品列表初始化完成 */
    private async ensureItemConsoleListInitialized() {
        if (this._isItemListInitialized) {
            return;
        }
        if (this._initItemListTask !== null) {
            await this._initItemListTask;
            return;
        }
        this._initItemListTask = this.initItemConsoleList();
        await this._initItemListTask;
    }

    /** 填充单个属性词条条目 */
    private async fillStatsEntryConsoleItem(itemNode: Node, entryRuntime: EntryRuntime) {
        /** 属性词条首级运行时数据 */
        const firstLevelRuntime = entryRuntime.levelList[0];
        /** 词条图标组件 */
        const iconSprite = itemNode.getChildByName('icon').getComponent(Sprite);
        /** 词条名称文本组件 */
        const nameLabel = itemNode.getChildByName('txt').getComponent(Label);
        /** 词条编号文本组件 */
        const idLabel = itemNode.getChildByName('txt_1').getComponent(Label);
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            firstLevelRuntime.icon + '/spriteFrame',
            SpriteFrame,
            firstLevelRuntime.bundle,
        );
        iconSprite.spriteFrame = iconSpriteFrame;
        nameLabel.string = entryRuntime.name;
        idLabel.string = String(entryRuntime.entryId);
    }

    /** 填充单个武器词条条目 */
    private async fillWeaponEntryConsoleItem(itemNode: Node, weaponEntryRuntime: WeaponEntryRuntime) {
        /** 武器词条首级运行时数据 */
        const firstLevelRuntime = weaponEntryRuntime.levelList[0];
        /** 词条图标组件 */
        const iconSprite = itemNode.getChildByName('icon').getComponent(Sprite);
        /** 词条名称文本组件 */
        const nameLabel = itemNode.getChildByName('txt').getComponent(Label);
        /** 词条编号文本组件 */
        const idLabel = itemNode.getChildByName('txt_1').getComponent(Label);
        /** 词条图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            firstLevelRuntime.icon + '/spriteFrame',
            SpriteFrame,
            firstLevelRuntime.bundle,
        );
        iconSprite.spriteFrame = iconSpriteFrame;
        nameLabel.string = weaponEntryRuntime.name;
        idLabel.string = String(weaponEntryRuntime.entryId);
    }

    /** 填充单个物品条目 */
    private async fillItemConsoleItem(itemNode: Node, itemRuntime: ItemRuntime) {
        /** 物品图标组件 */
        const iconSprite = itemNode.getChildByName('icon').getComponent(Sprite);
        /** 物品名称文本组件 */
        const nameLabel = itemNode.getChildByName('txt').getComponent(Label);
        /** 物品编号文本组件 */
        const idLabel = itemNode.getChildByName('txt_1').getComponent(Label);
        /** 物品图标资源 */
        const iconSpriteFrame = await app.loadResMgr.loadAsset<SpriteFrame>(
            itemRuntime.itemPath + '/spriteFrame',
            SpriteFrame,
            'common',
        );
        iconSprite.spriteFrame = iconSpriteFrame;
        nameLabel.string = itemRuntime.name;
        idLabel.string = String(itemRuntime.itemId);
    }

    /** 获取武器词条列表容器节点 */
    private getWeaponEntryConsoleContentContainer() {
        return this.views['consoleData_1']
            .getChildByName('optionList')
            .getChildByName('view')
            .getChildByName('content');
    }

    /** 获取武器词条列表模板节点 */
    private getWeaponEntryConsoleTemplateNode() {
        return this.getWeaponEntryConsoleContentContainer().getChildByName('content');
    }

    /** 获取属性词条列表容器节点 */
    private getStatsEntryConsoleContentContainer() {
        return this.views['consoleData_2']
            .getChildByName('optionList')
            .getChildByName('view')
            .getChildByName('content');
    }

    /** 获取属性词条列表模板节点 */
    private getStatsEntryConsoleTemplateNode() {
        return this.getStatsEntryConsoleContentContainer().getChildByName('content');
    }

    /** 获取物品列表容器节点 */
    private getItemConsoleContentContainer() {
        return this.views['consoleData_3']
            .getChildByName('optionList')
            .getChildByName('view')
            .getChildByName('content');
    }

    /** 获取物品列表模板节点 */
    private getItemConsoleTemplateNode() {
        return this.getItemConsoleContentContainer().getChildByName('content');
    }

    

}
