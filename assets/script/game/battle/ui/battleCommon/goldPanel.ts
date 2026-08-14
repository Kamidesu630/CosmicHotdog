import { Label, Node } from 'cc';
import app from '../../../../app';

/** 战斗金币面板 */
export class GoldPanel {
    /** 金币根节点 */
    private _goldRoot: Node;

    /** 金币文本缓存 */
    private _goldText: Label = null;

    /** 金币目标值 */
    private _targetGold: number = 0;

    /** 金币显示值 */
    private _displayGold: number = 0;

    /** 金币过渡速度 */
    private _goldSmoothSpeed: number = 5;

    constructor(goldRoot: Node) {
        this._goldRoot = goldRoot;
    }

    /** 初始化金币显示 */
    public init() {
        this._goldText = this._goldRoot.getChildByName('txt').getComponent(Label);
        this._targetGold = this.getBattleDisplayGold();
        this._displayGold = this._targetGold;
        this.refreshGoldText(this._displayGold);
    }

    /** 更新金币目标值 */
    public updateGold() {
        this._targetGold = this.getBattleDisplayGold();
    }

    /** 逐帧刷新金币显示 */
    public tick(dt: number) {
        if (this._displayGold === this._targetGold) {
            return;
        }

        const nextGold = this.moveDisplayValue(this._displayGold, this._targetGold, dt, this._goldSmoothSpeed);
        if (nextGold === this._displayGold) {
            return;
        }

        this._displayGold = nextGold;
        this.refreshGoldText(this._displayGold);
    }

    /** 推进整数显示值 */
    private moveDisplayValue(currentValue: number, targetValue: number, dt: number, smoothSpeed: number) {
        if (currentValue === targetValue) {
            return currentValue;
        }

        const distance = targetValue - currentValue;
        let step = Math.ceil(Math.abs(distance) * dt * smoothSpeed);
        if (step < 1) {
            step = 1;
        }
        if (step > Math.abs(distance)) {
            step = Math.abs(distance);
        }

        if (distance > 0) {
            return currentValue + step;
        }
        return currentValue - step;
    }

    /** 刷新金币文本 */
    private refreshGoldText(goldValue: number) {
        this._goldText.string = '' + goldValue;
    }

    /** 获取局外金币与本局暂存金币之和 */
    private getBattleDisplayGold() {
        return app.userModel.gold + app.combatData.battleGoldGain;
    }
}
