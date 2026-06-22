import { _decorator, Node } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass, property } = _decorator;

@ccclass('startWindow')
export class StartWindow extends BaseWindow {
    constructor(){
        super();
        this.views["setting"] = null;
        this.views["startBtn"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
        this.bindClickEvent(this.views['setting'].getChildByName('btn'), this.onClickSetting,true);
        this.bindClickEvent(this.views["startBtn"],this.startNormalGame1,true);
    }

    // 开启常规局内游戏窗口
    public startNormalGame1(){
        app.notification.emit(AppEventType.GAME_BATTLE_WINDOW);
        this.closeSelf();
    }

    // 点击设置
    public onClickSetting() {
        app.notification.emit(AppEventType.GAME_OPEN_SETTING_EVENT, {
            source: 'home',
            pauseGame: false,
            resumeGameOnClose: false,
        });
    }

} 
