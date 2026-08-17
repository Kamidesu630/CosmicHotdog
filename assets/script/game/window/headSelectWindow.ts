import { _decorator, Node } from 'cc';
import { CommonPopupWindow } from './commonPopupWindow';
const { ccclass } = _decorator;


@ccclass('HeadSelectWindow')
export class HeadSelectWindow extends CommonPopupWindow {

    constructor() {
        super();
        this.views['windowBg'] = null;
        this.views['layout'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this.spawnWindowBg('选择看板娘', 'prefab/windowMinBg');
    }

}
