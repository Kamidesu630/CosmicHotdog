import { _decorator, assetManager, ImageAsset, isValid, Label, Node, ScrollView, Sprite, SpriteFrame, Texture2D, tween, UITransform, Vec3 } from 'cc';
import app from '../../app';
import { CommonPopupWindow } from './commonPopupWindow';

const { ccclass } = _decorator;

/** 装备详情弹窗 */
@ccclass('equipPopWindow')
export class EquipPopWindow extends CommonPopupWindow {
    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }

    private addListener(data?: any) {
        this.spawnWindowBg('装备详情', 'prefab/windowBg');
    }


}
