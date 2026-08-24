import { _decorator } from 'cc';
import app from '../../app';
import { BattlePauseReason } from '../battle/systems/battlePauseSystem';
import { CommonPopupWindow } from './commonPopupWindow';
const { ccclass } = _decorator;

@ccclass('BattleHelpWindow')
export class BattleHelpWindow extends CommonPopupWindow {
    constructor() {
        super();
        this.views['windowBg'] = null;
    }

    public initUI(data?: unknown) {
        super.initUI(data);
        this.addListener();
    }

    /** 初始化帮助窗口 */
    private addListener() {
        this.spawnWindowBg('教程', 'prefab/windowMinBg');
    }

    /** 关闭帮助窗口并释放本窗口的暂停来源 */
    public closeWindow() {
        app.combatData.battlePauseSystem.resume(BattlePauseReason.HELP);
        this.closeSelf();
    }
}
