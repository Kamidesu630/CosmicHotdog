import { _decorator } from 'cc';
import app from '../../app';
import { CommonPopupWindow } from './commonPopupWindow';
const { ccclass } = _decorator;

/** 操作模式窗口初始化参数 */
interface ControlModeWindowInitData {
    /** 玩家确认自动施法模式后的回调 */
    onModeSelected: () => Promise<void>;
}

@ccclass('ControlModeWindow')
export class ControlModeWindow extends CommonPopupWindow {
    /** 玩家是否已经完成本次模式选择 */
    private _hasSelectedMode: boolean = false;

    constructor() {
        super();
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
    }

    public initUI(data?: ControlModeWindowInitData) {
        super.initUI(data);
        this.trackTutorialStart();
        this.addListener(data);
    }

    /** 上报首次展示操作模式窗口的新手教程开始 */
    private trackTutorialStart() {
        if (app.userModel.hasReportedTutorialStart) {
            return;
        }
        app.sdkMgr.trackTutorialStart();
        app.userModel.markTutorialStartReported();
    }

    /** 初始化自动施法模式选择按钮 */
    private addListener(data: ControlModeWindowInitData) {
        this.bindClickEvent(this.views['btn_1'], () => this.selectCastMode(true, data));
        this.bindClickEvent(this.views['btn_2'], () => this.selectCastMode(false, data));
    }

    /** 确认主动技能自动施法模式并进入首局教程 */
    private async selectCastMode(isAuto: boolean, data: ControlModeWindowInitData) {
        if (this._hasSelectedMode) {
            return;
        }
        this._hasSelectedMode = true;
        app.userModel.isCastModeAuto = isAuto;
        await data.onModeSelected();
        this.closeSelf();
    }
}
