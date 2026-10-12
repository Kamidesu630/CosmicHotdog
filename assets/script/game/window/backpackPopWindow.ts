import { _decorator, Button, instantiate, isValid, Label, Layout, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CommonPopupWindow } from './commonPopupWindow';
import { ItemIcon } from '../common/itemIcon';

const { ccclass } = _decorator;

/** 背包弹窗 */
@ccclass('backpackPopWindow')
export class BackpackPopWindow extends CommonPopupWindow {

    constructor() {
        super();
    }

    public initUI(data: any) {
        super.initUI(data);
        this.spawnWindowBg('背包', 'prefab/windowBg');
        this.addListener(data);
    }

    private async addListener(data: any) {
    }
}
