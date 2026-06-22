import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
const { ccclass } = _decorator;

/** 设置界面初始化参数 */
interface SettingWindowInitData {
    /** 打开来源 */
    source?: string;
    /** 关闭时是否恢复游戏 */
    resumeGameOnClose?: boolean;
}

@ccclass('settingWindow')
export class SettingWindow extends BaseWindow {
    /** 打开来源 */
    private _source: string = '';

    /** 关闭时是否恢复游戏 */
    private _resumeGameOnClose: boolean = false;

    constructor() {
        super();
        this.views['closeWindow'] = null;
        this.views['musicBtn'] = null;
        this.views['soundBtn'] = null;
        this.views['vibrationBtn'] = null;
        this.views['nightModeBtn'] = null;
    }

    public initUI(data?: SettingWindowInitData): void {
        super.initUI();
        this.initWindowState(data);
        this.addListener();
    }

    public addListener() {
        this.bindClickEvent(this.views['closeWindow'], this.closeWindow);
        this.initSetting();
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
    }

    /**设置按钮初始化 */
    public initSetting() {
        const music = this.views['musicBtn'].getChildByName('btn');
        this.setButtonState(this.views['musicBtn'], app.userModel.isMusic);
        this.bindClickEvent(music, this.musicControl);

        const sound = this.views['soundBtn'].getChildByName('btn');
        this.setButtonState(this.views['soundBtn'], app.userModel.isSound);
        this.bindClickEvent(sound, this.soundControl);

        const vibration = this.views['vibrationBtn'].getChildByName('btn');
        this.setButtonState(this.views['vibrationBtn'], app.userModel.isVibration);
        this.bindClickEvent(vibration, this.vibrationControl);

        const nightMode = this.views['nightModeBtn'].getChildByName('btn');
        this.setButtonState(this.views['nightModeBtn'], app.userModel.isNightMode);
        this.bindClickEvent(nightMode, this.nightModeControl);
    }

    /**关闭设置窗口*/
    public closeWindow() {
        if (this._resumeGameOnClose) {
            app.commonModel.gameStatus = true;
        }
        this.closeSelf();
    }

    /**背景音乐控制*/
    public musicControl() {
        app.userModel.isMusic = !app.userModel.isMusic;
        this.setButtonState(this.views['musicBtn'], app.userModel.isMusic);
        console.log(`[SettingWindow] 背景音乐控制: ${app.userModel.isMusic}`);
    }

    /**音效控制*/
    public soundControl() {
        app.userModel.isSound = !app.userModel.isSound;
        this.setButtonState(this.views['soundBtn'], app.userModel.isSound);
        console.log(`[SettingWindow] 音效控制: ${app.userModel.isSound}`);
    }

    /**震动控制*/
    public vibrationControl() {
        app.userModel.isVibration = !app.userModel.isVibration;
        this.setButtonState(this.views['vibrationBtn'], app.userModel.isVibration);
        console.log(`[SettingWindow] 震动控制: ${app.userModel.isVibration}`);
    }

    /**夜间模式控制*/
    public nightModeControl() {
        app.userModel.isNightMode = !app.userModel.isNightMode;
        this.setButtonState(this.views['nightModeBtn'], app.userModel.isNightMode);
        console.log(`[SettingWindow] 夜间模式控制: ${app.userModel.isNightMode}`);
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
}
