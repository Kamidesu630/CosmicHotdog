import { _decorator, EditBox } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { HeroStats } from '../entity/hero/heroStats';

const { ccclass } = _decorator;

@ccclass('GmWindow')
export class GmWindow extends BaseWindow {
    /** 属性词条编号最小值 */
    private static readonly STATS_ENTRY_MIN_ID: number = 101;

    /** 属性词条编号最大值 */
    private static readonly STATS_ENTRY_MAX_ID: number = 120;

    /** 武器词条编号最小值 */
    private static readonly WEAPON_ENTRY_MIN_ID: number = 1001;

    /** 武器词条编号最大值 */
    private static readonly WEAPON_ENTRY_MAX_ID: number = 1099;

    constructor(){
        super();
        this.views['node_1'] = null;
        this.views['editBox'] = null;
        this.views['btn'] = null;

        this.views['layout_1'] = null;

        this.views['close'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.bindClickEvent(this.views['close'], this.closeWindow);
        this.bindClickEvent(this.views['btn'], this.onClickConfirm);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_1'), this.onClickEnterBossBattle);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_2'), this.onClickEnterVictory);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_3'), this.onClickEnterGameOver);
        this.bindClickEvent(this.views['layout_1'].getChildByName('btn_4'), this.onClickReturnHome);
    }

    /** 关闭 GM 窗口 */
    private closeWindow() {
        app.combatData.battlePauseSystem.resume(BattlePauseReason.GM);
        this.closeSelf();
    }

    /** 点击确认执行 GM 指令 */
    private onClickConfirm() {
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
        }
    }

    /** 应用属性词条命令 */
    private applyStatsCommand(heroStats: HeroStats, entryId: number, level: number, slotIndex?: number) {
        /** 词条运行时数据 */
        const entryRuntime = app.entryRuntimeData.getEntryRuntime(entryId);
        if (level > entryRuntime.maxLevel) {
            return;
        }
        if (slotIndex !== undefined && slotIndex > heroStats.entryTypeLimit) {
            return;
        }

        /** 目标等级配置 */
        const entryLevelRuntime = entryRuntime.levelMap.get(level);
        if (entryLevelRuntime === undefined) {
            return;
        }
        heroStats.applyEntryLevelByGm(entryLevelRuntime, slotIndex);
    }

    /** 应用武器词条命令 */
    private applyWeaponCommand(heroStats: HeroStats, entryId: number, level: number, slotIndex?: number) {
        /** 武器词条运行时数据 */
        const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(entryId);
        if (level > weaponEntryRuntime.maxLevel) {
            return;
        }
        if (slotIndex !== undefined && slotIndex > heroStats.weaponEntryTypeLimit) {
            return;
        }

        /** 目标武器等级配置 */
        const weaponEntryLevelRuntime = weaponEntryRuntime.levelMap.get(level);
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
        return entryId >= GmWindow.WEAPON_ENTRY_MIN_ID && entryId <= GmWindow.WEAPON_ENTRY_MAX_ID;
    }

    /** 点击进入 Boss 战 */
    private onClickEnterBossBattle() {
        this.closeGmWindow();
        void this.enterBossBattleByGm();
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

    /** 关闭 GM 窗口并解除暂停 */
    private closeGmWindow() {
        app.combatData.battlePauseSystem.resume(BattlePauseReason.GM);
        this.closeSelf();
    }

    /** GM 强制进入 Boss 战 */
    private async enterBossBattleByGm() {
        const enemySpawnSystems = app.combatData.enemySpawnSystems;
        if (enemySpawnSystems === null) {
            throw new Error('[GmWindow] 当前敌人刷怪系统不存在');
        }
        await enemySpawnSystems.enterBossWaveByGm();
    }


}
