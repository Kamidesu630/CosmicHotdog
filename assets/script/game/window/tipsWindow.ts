import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

@ccclass('tipsWindow')
export class TipsWindow extends BaseWindow {
    constructor(){
        super();
        this.views["txt"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
        if(data){
            this.showTips(data);
        }
    }

    /**显示提示*/
    public showTips(string: string) {
        this.views["txt"].getComponent(Label).string = string;
    }

} 