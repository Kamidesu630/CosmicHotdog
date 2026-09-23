import { _decorator, Button, Label, Node } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { BattleMode } from '../../model/combatData';
import { AppEventType } from '../../appEventType';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
const { ccclass } = _decorator;

/** 设置界面初始化参数 */
interface SettingWindowInitData {
    /** 打开来源 */
    source?: string;
    /** 关闭时是否恢复游戏 */
    resumeGameOnClose?: boolean;
    /** 窗口完成关闭回调 */
    onClosed?: () => void;
}

/** GM 工具白名单配置 */
interface GmWhitelistRow {
    /** 获准使用 GM 工具的账号编号 */
    uid: number;
}

@ccclass('settingWindow')
export class SettingWindow extends CommonPopupWindow {
    /** 开启 GM 窗口所需点击次数 */
    private static readonly GM_WINDOW_CLICK_COUNT: number = 5;

    /** 是否允许通过点击隐藏入口打开 GM 窗口 */
    public static isGmEnabled: boolean = true;

    /** 打开来源 */
    private _source: string = '';

    /** 关闭时是否恢复游戏 */
    private _resumeGameOnClose: boolean = false;

    /** 当前 GM 入口连续点击次数 */
    private _cheatingClickCount: number = 0;

    /** 窗口完成关闭回调 */
    private _onClosed: () => void = null;

    /** 是否正在下载云存档 */
    private _isLoadingCloudSave: boolean = false;

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['musicBtn'] = null;
        this.views['soundBtn'] = null;
        this.views['joystickBtn'] = null;
        this.views['vibrationBtn'] = null;
        this.views['castModeBtn'] = null;
        this.views['home'] = null;
        this.views['retry'] = null;
        this.views['cheating'] = null;
        this.views['layoutBtn'] = null;
        this.views['loadGame'] = null;
        this.views['uid'] = null;
    }

    public initUI(data?: SettingWindowInitData) {
        super.initUI();
        this.initWindowState(data);
        this.addListener();
    }

    public addListener() {
        this.bindClickEvent(this.views['cheating'], this.onClickCheating, false);
        this.spawnWindowBg('设置', 'prefab/windowMinBg');
        this.initSetting();
        this.initActionButtons();
        this.refreshUid();
    }

    /** 刷新当前登录账号编号 */
    private refreshUid() {
        /** 当前登录账号编号 */
        const uid = app.iaaMgr.currentUid;
        this.views['uid'].getComponent(Label).string = uid === null ? 'UID:未登录' : `UID:${uid}`;
    }

    /** 连续点击隐藏入口后打开 GM 窗口 */
    private onClickCheating() {
        if (!SettingWindow.isGmEnabled && !this.isCurrentUserInGmWhitelist()) {
            this._cheatingClickCount = 0;
            return;
        }

        this._cheatingClickCount = this._cheatingClickCount + 1;
        if (this._cheatingClickCount !== SettingWindow.GM_WINDOW_CLICK_COUNT) {
            return;
        }

        this._cheatingClickCount = 0;
        app.uiMgr.showWindow(AppEventType.GAME_GM_WINDOW, {
            closeSourceSettingWindow: () => this.closeWindow(),
        });
    }

    /** 当前登录用户是否在 GM 工具白名单中 */
    private isCurrentUserInGmWhitelist() {
        /** 当前登录账号编号 */
        const currentUid = app.iaaMgr.currentUid;
        if (currentUid === null) {
            return false;
        }
        /** GM 工具白名单 */
        const whitelist = app.dataConfig.getTable<Record<string, GmWhitelistRow>>('gmWhitelist');
        for (const rowId in whitelist) {
            /** 当前白名单配置 */
            const row = whitelist[rowId];
            if (row.uid === currentUid) {
                return true;
            }
        }
        return false;
    }

    /** 初始化窗口状态 */
    private initWindowState(data?: SettingWindowInitData) {
        const initData = data || Object.create(null);
        const source = initData.source;
        if (typeof source === 'string') {
            this._source = source;
        } else {
            this._source = '';
        }
        this._resumeGameOnClose = initData.resumeGameOnClose === true;
        if (typeof initData.onClosed === 'function') {
            this._onClosed = initData.onClosed;
        } else {
            this._onClosed = null;
        }
    }

    /**设置按钮初始化 */
    public initSetting() {
        const music = this.views['musicBtn'].getChildByName('btn');
        this.setButtonState(this.views['musicBtn'], app.userModel.isMusic);
        this.bindClickEvent(music, this.musicControl);

        const sound = this.views['soundBtn'].getChildByName('btn');
        this.setButtonState(this.views['soundBtn'], app.userModel.isSound);
        this.bindClickEvent(sound, this.soundControl);

        const joystick = this.views['joystickBtn'].getChildByName('btn');
        this.setButtonState(this.views['joystickBtn'], app.userModel.isJoystickAuto);
        this.bindClickEvent(joystick, this.joystickControl);

        const vibration = this.views['vibrationBtn'].getChildByName('btn');
        this.setButtonState(this.views['vibrationBtn'], app.userModel.isVibration);
        this.bindClickEvent(vibration, this.vibrationControl);

        const castMode = this.views['castModeBtn'].getChildByName('btn');
        this.setButtonState(this.views['castModeBtn'], app.userModel.isCastModeAuto);
        this.bindClickEvent(castMode, this.castModeControl);

        /** 技能栏布局切换按钮 */
        const layout = this.views['layoutBtn'].getChildByName('btn');
        this.setButtonState(this.views['layoutBtn'], app.userModel.isSkillLayoutOpen);
        this.bindClickEvent(layout, this.layoutControl);
    }

    /** 初始化局内操作按钮 */
    private initActionButtons() {
        /** 是否为局内打开设置 */
        const isBattleSource = this._source === 'battle';
        this.views['home'].active = isBattleSource;
        this.views['retry'].active = isBattleSource;
        this.views['loadGame'].active = !isBattleSource;
        if (!isBattleSource) {
            this.bindClickEvent(this.views['loadGame'], this.onClickLoadGame);
            return;
        }

        this.bindClickEvent(this.views['home'], this.onClickHome);
        this.bindClickEvent(this.views['retry'], this.onClickRetry);
    }

    /** 手动加载云端存档 */
    private async onClickLoadGame() {
        if (this._isLoadingCloudSave) {
            return;
        }
        this._isLoadingCloudSave = true;
        /** 云存档加载按钮组件 */
        const loadButton = this.views['loadGame'].getComponent(Button);
        loadButton.interactable = false;
        try {
            /** 本次云存档加载结果 */
            const result = await app.iaaMgr.loadCloudSaveManually();
            if (result === 'loaded') {
                app.userModel.normalizeShopUpgradeLevelsByConfig(app.dataConfig);
                app.taskSystem.refreshAfterCloudSaveLoaded();
                if (this.isValid) {
                    this.refreshSettingButtonState();
                }
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '云存档加载成功');
            } else if (result === 'local-newer') {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '本地存档更新，无需加载');
            } else {
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '当前已是最新存档');
            }
        } catch (error) {
            console.warn('[SettingWindow] 云存档下载失败', error);
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '云存档加载失败');
        } finally {
            this._isLoadingCloudSave = false;
            if (this.isValid) {
                loadButton.interactable = true;
            }
        }
    }

    /** 刷新设置按钮显示状态 */
    private refreshSettingButtonState() {
        this.setButtonState(this.views['musicBtn'], app.userModel.isMusic);
        this.setButtonState(this.views['soundBtn'], app.userModel.isSound);
        this.setButtonState(this.views['joystickBtn'], app.userModel.isJoystickAuto);
        this.setButtonState(this.views['vibrationBtn'], app.userModel.isVibration);
        this.setButtonState(this.views['castModeBtn'], app.userModel.isCastModeAuto);
        this.setButtonState(this.views['layoutBtn'], app.userModel.isSkillLayoutOpen);
    }

    /**关闭设置窗口*/
    public closeWindow() {
        if (this._resumeGameOnClose) {
            app.combatData.battlePauseSystem.resume(BattlePauseReason.SETTING);
        }
        this.notifyWindowClosed();
        this.closeSelf();
    }

    /**背景音乐控制*/
    public musicControl() {
        app.userModel.isMusic = !app.userModel.isMusic;
        this.setButtonState(this.views['musicBtn'], app.userModel.isMusic);
    }

    /**音效控制*/
    public soundControl() {
        app.userModel.isSound = !app.userModel.isSound;
        this.setButtonState(this.views['soundBtn'], app.userModel.isSound);
    }

    /**震动控制*/
    public vibrationControl() {
        app.userModel.isVibration = !app.userModel.isVibration;
        this.setButtonState(this.views['vibrationBtn'], app.userModel.isVibration);
    }

    /** 摇杆操作模式控制 */
    public joystickControl() {
        app.userModel.isJoystickAuto = !app.userModel.isJoystickAuto;
        this.setButtonState(this.views['joystickBtn'], app.userModel.isJoystickAuto);
    }

    /** 主动技能自动施法控制 */
    public castModeControl() {
        app.userModel.isCastModeAuto = !app.userModel.isCastModeAuto;
        this.setButtonState(this.views['castModeBtn'], app.userModel.isCastModeAuto);
    }

    /** 技能栏布局位置控制 */
    public layoutControl() {
        app.userModel.isSkillLayoutOpen = !app.userModel.isSkillLayoutOpen;
        this.setButtonState(this.views['layoutBtn'], app.userModel.isSkillLayoutOpen);
    }

    /** 点击返回启动界面 */
    private onClickHome() {
        if (app.combatData.battleMode === BattleMode.NORMAL) {
            app.sdkMgr.trackLevelExit(app.combatData.mapId, app.commonModel.battleElapsedSecond);
        }
        app.battleSaveSystem.clearSave();
        this.reportCloudSaveAfterSettlement('主动放弃');
        this.closeWindow();
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    /** 点击重试当前关卡 */
    private onClickRetry() {
        if (app.combatData.battleMode === BattleMode.NORMAL) {
            app.sdkMgr.trackLevelExit(app.combatData.mapId, app.commonModel.battleElapsedSecond);
        }
        this.reportCloudSaveAfterSettlement('重新挑战');
        this.closeWindow();
        app.notification.emit(AppEventType.GAME_RESTART_EVENT);
    }

    /** 结算操作后上报完整云存档 */
    private reportCloudSaveAfterSettlement(actionName: string) {
        app.iaaMgr.reportCloudSave().catch((error) => {
            console.warn(`[SettingWindow] ${actionName}云存档上报失败`, error);
        });
    }

    /**设置按钮状态*/
    public setButtonState(node: Node, state: boolean) {
        const btn = node.getChildByName('btn');
        if (state) {
            btn.getChildByName('close').active = false;
            btn.getChildByName('open').active = true;
        } else {
            btn.getChildByName('close').active = true;
            btn.getChildByName('open').active = false;
        }
    }

    /** 保存游戏并退出 */
    public saveAndExit() {
        app.battleSaveSystem.saveCurrentBattle();
        this.closeWindow();
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    /** 通知窗口管理方当前窗口已经开始关闭 */
    private notifyWindowClosed() {
        const onClosed = this._onClosed;
        this._onClosed = null;
        if (onClosed !== null) {
            onClosed();
        }
    }
}
