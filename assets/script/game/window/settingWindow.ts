import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
const { ccclass, property } = _decorator;

@ccclass('settingWindow')
export class SettingWindow extends BaseWindow {
    constructor(){
        super();
        this.views["closeWindow"] = null;
        this.views["loadSave"] = null;
        this.views["musicBtn"] = null;
        this.views["soundBtn"] = null;
        this.views["vibrationBtn"] = null;
        this.views["nightModeBtn"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.bindClickEvent(this.views["closeWindow"],this.closeWindow);
        this.bindClickEvent(this.views["loadSave"],this.loadSave);
        this.initSetting();
    }

    /**设置按钮初始化 */
    public initSetting(){
        // 音乐控制
        const music = this.views["musicBtn"].getChildByName("btn");
        this.setButtonState(this.views["musicBtn"],app.userModel.isMusic);
        this.bindClickEvent(music,this.musicControl);
        // 音效控制
        const sound = this.views["soundBtn"].getChildByName("btn");
        this.setButtonState(this.views["soundBtn"],app.userModel.isSound);
        this.bindClickEvent(sound,this.soundControl);
        // 震动控制
        const vibration = this.views["vibrationBtn"].getChildByName("btn");
        this.setButtonState(this.views["vibrationBtn"],app.userModel.isVibration);
        this.bindClickEvent(vibration,this.vibrationControl);
        // 夜间模式控制
        const nightMode = this.views["nightModeBtn"].getChildByName("btn");
        this.setButtonState(this.views["nightModeBtn"],app.userModel.isNightMode);
        this.bindClickEvent(nightMode,this.nightModeControl);
    }

    /**关闭设置窗口*/
    public closeWindow(){
        this.closeSelf();
    }

    /**加载存档*/
    public loadSave(){
        console.log("加载存档");
    }

    /**背景音乐控制*/
    public musicControl(){
        app.userModel.isMusic = !app.userModel.isMusic;
        this.setButtonState(this.views["musicBtn"],app.userModel.isMusic);
        console.log("背景音乐控制" + app.userModel.isMusic);
    }
    /**音效控制*/
    public soundControl(){
        app.userModel.isSound = !app.userModel.isSound;
        this.setButtonState(this.views["soundBtn"],app.userModel.isSound);
        console.log("音效控制" + app.userModel.isSound);
    }

    /**震动控制*/
    public vibrationControl(){
        app.userModel.isVibration = !app.userModel.isVibration;
        this.setButtonState(this.views["vibrationBtn"],app.userModel.isVibration);
        console.log("震动控制" + app.userModel.isVibration);
    }
    
    /**夜间模式控制*/
    public nightModeControl(){
        app.userModel.isNightMode = !app.userModel.isNightMode;
        this.setButtonState(this.views["nightModeBtn"],app.userModel.isNightMode);
        console.log("夜间模式控制" + app.userModel.isNightMode);
    }


    /**设置按钮状态*/
    public setButtonState(node:Node,state:boolean){
        const btn = node.getChildByName("btn");
        if(state){
            btn.getChildByName("close").active = false;
            btn.getChildByName("open").active = true;
        }else{
            btn.getChildByName("close").active = true;
            btn.getChildByName("open").active = false;
        }
    }



} 