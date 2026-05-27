import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass, property } = _decorator;

@ccclass('topWindow')
export class TopWindow extends BaseWindow {
    /**缓存文本组件*/
    private _goldNum: Label = null!;
    constructor(){
        super();
        this.views["setting"] = null;
        this.views["goldNum"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.bindClickEvent(this.views["setting"],this.onClick);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD,this.updateGoldNum,this);
        this.updateGoldNum();
    }

    public onClick(){
        app.uiMgr.showWindow(AppEventType.GAME_SETTING_WINDOW);
    }

    /**更新金币数量*/
    public updateGoldNum(){
        if(!this._goldNum){
            this._goldNum = this.views["goldNum"].getComponent(Label);
            this._goldNum.string = app.userModel.gold.toString(); 
        }else{
            this._goldNum.string = app.userModel.gold.toString(); 
        }

    }

} 