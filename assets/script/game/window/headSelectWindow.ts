import { _decorator, Node } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
const { ccclass } = _decorator;


@ccclass('HeadSelectWindow')
export class HeadSelectWindow extends CommonPopupWindow {

    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
    }

}
