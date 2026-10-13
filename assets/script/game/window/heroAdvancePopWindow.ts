import { _decorator, Button, instantiate, isValid, Label, Layout, Node, Sprite, SpriteFrame } from 'cc';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { CommonPopupWindow } from './commonPopupWindow';
import { ItemIcon } from '../common/itemIcon';
import type { EquipmentInstance } from '../../model/equipmentData';

const { ccclass } = _decorator;

/** 角色进阶弹窗 */
@ccclass('heroAdvancePopWindow')
export class HeroAdvancePopWindow extends CommonPopupWindow {

    constructor() {
        super();
    }

    public initUI(data: any) {
        super.initUI(data);
        this.spawnWindowBg('进阶成功', 'prefab/windowBg');
        this.addListener(data);
    }

    private async addListener(data: any) {
    }

}
