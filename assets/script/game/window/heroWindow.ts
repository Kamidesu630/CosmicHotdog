import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

@ccclass('heroWindow')
export class HeroWindow extends BaseWindow {
    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
    }

} 