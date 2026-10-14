import { _decorator, instantiate, isValid, Label, Node, Prefab, Sprite, SpriteFrame, tween, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass } = _decorator;

@ccclass('shopWindow')
export class ShopWindow extends BaseWindow {
    constructor(){
        super();

    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener(data);
    }
    
    private addListener(data?:any){
    }

} 
