import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, Toggle, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass, property } = _decorator;

@ccclass('startWindow')
export class StartWindow extends BaseWindow {
    // 游戏根节点
    gameRoot: Node = null;
    constructor(){
        super();
        this.views["startBtn"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
        this.bindClickEvent(this.views["startBtn"],this.startNormalGame);
        this.gameRoot = data;
    }

    /**启动正常游戏模式*/
    public async startNormalGame(){
        const topUi = app.uiMgr.residentWindowNode.getChildByName("topWindow");
        topUi.active = true;

        await app.uiMgr.showView(AppEventType.GAME_BATTLE_WINDOW,this.gameRoot);
        await app.uiMgr.showView(AppEventType.GAME_PROP_WINDOW,this.gameRoot);
        await app.uiMgr.showView(AppEventType.GAME_LEVEL_WINDOW,this.gameRoot);
    }


} 