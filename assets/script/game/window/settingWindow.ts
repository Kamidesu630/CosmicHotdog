import { _decorator, Node } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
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

@ccclass('settingWindow')
export class SettingWindow extends CommonPopupWindow {
    /** 开启 GM 窗口所需点击次数 */
    private static readonly GM_WINDOW_CLICK_COUNT: number = 99;

    /** 是否允许通过点击隐藏入口打开 GM 窗口 */
    public static isGmEnabled: boolean = false;

    /** 打开来源 */
    private _source: string = '';

    /** 关闭时是否恢复游戏 */
    private _resumeGameOnClose: boolean = false;

    /** 当前 GM 入口连续点击次数 */
    private _cheatingClickCount: number = 0;

    /** 窗口完成关闭回调 */
    private _onClosed: () => void = null;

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
    }

    /** 连续点击隐藏入口后打开 GM 窗口 */
    private onClickCheating() {
        if (!SettingWindow.isGmEnabled) {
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
        if (!isBattleSource) {
            return;
        }

        this.bindClickEvent(this.views['home'], this.onClickHome);
        this.bindClickEvent(this.views['retry'], this.onClickRetry);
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

    /** 技能施法模式控制 */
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
        app.sdkMgr.trackLevelExit(app.combatData.mapId, app.commonModel.battleElapsedSecond);
        app.battleSaveSystem.clearSave();
        this.closeWindow();
        app.notification.emit(AppEventType.GAME_INIT_GAME);
    }

    /** 点击重试当前关卡 */
    private onClickRetry() {
        app.sdkMgr.trackLevelExit(app.combatData.mapId, app.commonModel.battleElapsedSecond);
        this.closeWindow();
        app.notification.emit(AppEventType.GAME_RESTART_EVENT);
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
