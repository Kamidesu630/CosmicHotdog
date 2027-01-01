import { _decorator, Button, Label, Node } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
import app from '../../app';
import { CitySettlement } from './citySettlement';
import { AppEventType } from '../../appEventType';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { TipsPopUpConfirmType, TipsPopUpWindowData } from './tipsPopUpWindow';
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
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data?: SettingWindowInitData) {
        this.initWindowState(data);
        this.bindClickEvent(this.views['cheating'], this.onClickCheating, false);
        this.bindClickEvent(this.views['windowBg'].getChildByName('closeBtn'), this.closeWindow, true, 'close');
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

        // 自动技能由战斗界面的独立按钮控制，不再提供重复设置入口。
        this.views['castModeBtn'].active = false;

        /** 技能栏布局切换按钮 */
        const layout = this.views['layoutBtn'].getChildByName('btn');
        this.setButtonState(this.views['layoutBtn'], app.userModel.isSkillLayoutOpen);
        // 只响应当前未选中的一侧，保持已选侧不变。
        this.bindClickEvent(layout.getChildByName('open').getChildByName('txt'), this.layoutControl);
        this.bindClickEvent(layout.getChildByName('close').getChildByName('rightLabel'), this.layoutControl);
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

        this.bindClickEvent(this.views['home'], () => this.confirmExit(false));
        this.bindClickEvent(this.views['retry'], () => this.confirmExit(true));
    }

    /** 确认期间保留设置窗口的暂停来源 */
    private async confirmExit(save: boolean) {
        if (this.isClosing) return;
        /** 确认只对发起时的战斗有效。 */
        const clock = app.combatData.battleTimeSystem;
        /** 取消与确认只能消费一次。 */
        let finished = false;
        /** 确认之前不改变存档、战斗状态或设置窗口 */
        const data: TipsPopUpWindowData = {
            title: save ? '保存并退出' : '放弃战斗',
            content: save ? '确定保存当前战斗进度并退出吗？' : '确定放弃本次战斗吗？放弃后无法继续本局。',
            confirmType: TipsPopUpConfirmType.NORMAL,
            onConfirm: () => {
                if (finished) return;
                finished = true;
                // 结算或切场景可能已经关闭了发起确认的设置窗口。
                if (this.isClosing || !this.isValid || clock !== app.combatData.battleTimeSystem) return;
                if (save) this.saveAndExit();
                else this.onClickHome();
            },
            onCancel: () => { finished = true; },
        };
        try {
            /** 资源加载期间用户仍可能点叉返回战斗 */
            const popup = await app.uiMgr.showUniqueWindow(AppEventType.GAME_TIPS_POP_UP_WINDOW, data);
            if (popup !== null && (this.isClosing || !this.isValid)) popup.closeImmediately();
        } catch (error) {
            console.warn('[SettingWindow] 退出确认窗口加载失败', error);
            if (this.isValid && !this.isClosing) app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '确认窗口加载失败，请重试');
        }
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
                app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '本地存档更新，已同步云端');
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
        this.setButtonState(this.views['layoutBtn'], app.userModel.isSkillLayoutOpen);
    }

    /**关闭设置窗口*/
    public closeWindow(leaving = false) {
        if (this.isClosing) return;
        if (this._resumeGameOnClose) {
            // 退出时由场景切换接管暂停，避免移除设置暂停时短暂派发战斗恢复事件。
            if (leaving) app.combatData.battlePauseSystem.pause(BattlePauseReason.FLOW);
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

    /** 技能栏布局位置控制 */
    public layoutControl() {
        app.userModel.isSkillLayoutOpen = !app.userModel.isSkillLayoutOpen;
        this.setButtonState(this.views['layoutBtn'], app.userModel.isSkillLayoutOpen);
    }

    /** 点击返回启动界面 */
    private onClickHome() {
        if (!this.isValid || this.isClosing || !CitySettlement.active) return;
        app.sdkMgr.trackLevelExit(app.combatData.mapId, app.commonModel.battleElapsedSecond);
        app.battleSaveSystem.clearSave();
        this.reportCloudSaveAfterSettlement('主动放弃');
        this.closeWindow(true);
        app.notification.emit(AppEventType.GAME_INIT_GAME);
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
        if (!this.isValid || this.isClosing || !CitySettlement.active) return;
        try {
            app.battleSaveSystem.saveCurrentBattle();
        } catch (error) {
            console.warn('[SettingWindow] 战斗存档保存失败', error);
            app.uiMgr.showTopWindow(AppEventType.GAME_TIPS_WINDOW, '保存失败，请重试');
            return;
        }
        this.closeWindow(true);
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
