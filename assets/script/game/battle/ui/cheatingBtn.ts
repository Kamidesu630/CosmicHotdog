import { _decorator, Component, Node } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BattlePauseReason } from '../systems/battlePauseSystem';

const { ccclass } = _decorator;

/** GM 作弊按钮组件 */
@ccclass('CheatingBtn')
export class CheatingBtn extends Component {
    /** 初始化作弊按钮点击事件 */
    public onLoad() {
        /** 作弊按钮节点 */
        const cheatingNode = this.node.getChildByName('cheating');
        cheatingNode.on(Node.EventType.TOUCH_END, this.onClickCheating, this);
    }

    /** 点击显示 GM 作弊弹窗 */
    private onClickCheating() {
        if (app.combatData.isBattleFlowActive) {
            app.combatData.battlePauseSystem.pause(BattlePauseReason.GM);
        }
        app.uiMgr.showWindow(AppEventType.GAME_GM_WINDOW);
    }
}
