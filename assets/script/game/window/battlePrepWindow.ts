import { _decorator, Label } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;

@ccclass('battlePrepWindow')
export class BattlePrepWindow extends BaseWindow {
    constructor() {
        super();
        this.views['btnReady'] = null;
        this.views['btnBack'] = null;

    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        this.bindClickEvent(this.views["btnBack"].getChildByName('btn'),this.onClickHome);
        this.bindClickEvent(this.views["btnReady"].getChildByName('btn'),this.startGame);
    }

    /**返回界面*/
    public onClickHome() {
        this.closeSelf();
    }

    /**启动游戏*/
    public startGame() {
        app.notification.emit(AppEventType.GAME_BATTLE_WINDOW);
        this.closeSelf();
    }

}
