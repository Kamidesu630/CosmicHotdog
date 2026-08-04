import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

@ccclass('entryRewardWindow')
export class EntryRewardWindow extends BaseWindow {
    constructor(){
        super();
        this.views["close"] = null;
        this.views["normal"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.bindClickEvent(this.views["close"],this.closeWindow,true);
        this.bindClickEvent(this.views["normal"],this.getReward,true);
    }

    public closeWindow(){
        this.closeSelf();
    }

    /**领取奖励*/
    public getReward(){
        
    }

} 