import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, RichText, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass, property } = _decorator;
@ccclass('topWindow')
export class TopWindow extends BaseWindow {
    /**缓存金币文本组件*/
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
        this.bindClickEvent(this.views["setting"].getChildByName("btn"),this.onClickSetting,true);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD,this.updateGoldNum,this);
        this.updateGoldNum();
        this.stateChange(true);
    }

    //点击设置
    public onClickSetting(){
        app.notification.emit(AppEventType.GAME_OPEN_SETTING_EVENT, {
            source: 'battle',
            pauseGame: true,
            resumeGameOnClose: true,
        });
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

    /**状态切换*/
    public stateChange(boolean?:boolean){
        if(boolean){
            this.views["setting"].active = true;
        }else{
            this.views["setting"].active = false;
        }
    }

} 
