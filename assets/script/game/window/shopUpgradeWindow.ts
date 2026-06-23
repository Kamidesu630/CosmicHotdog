import { _decorator, Label } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';

const { ccclass } = _decorator;

@ccclass('shopUpgradeWindow')
export class ShopUpgradeWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;
    constructor() {
        super();
        this.views['home'] = null;
        this.views['gold'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }
}
