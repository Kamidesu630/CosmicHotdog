import { _decorator } from 'cc';
import app from '../../app';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { CommonPopupWindow } from './commonPopupWindow';
const { ccclass } = _decorator;

/** 教程弹窗初始化参数 */
interface BattleHelpWindowInitData {
    /** 教程弹窗关闭回调 */
    onTutorialClosed: () => void;
}

@ccclass('BattleHelpWindow')
export class BattleHelpWindow extends CommonPopupWindow {
    /** 首局教程弹窗关闭回调 */
    private _onTutorialClosed: (() => void) = null;

    constructor() {
        super();
        this.views['windowBg'] = null;
    }

    public initUI(data?: BattleHelpWindowInitData) {
        super.initUI(data);
        this.addListener(data);
    }

    /** 初始化帮助窗口 */
    private addListener(data?: BattleHelpWindowInitData) {
        if (data !== undefined) {
            this._onTutorialClosed = data.onTutorialClosed;
        }
        this.spawnWindowBg('教程', 'prefab/windowMinBg');
    }

    /** 关闭帮助窗口并释放本窗口的暂停来源 */
    public closeWindow() {
        if (this._onTutorialClosed !== null) {
            this._onTutorialClosed();
        }
        app.combatData.battlePauseSystem.resume(BattlePauseReason.HELP);
        this.closeSelf();
    }
}
