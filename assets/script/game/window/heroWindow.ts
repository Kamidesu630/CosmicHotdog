import { _decorator } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
const { ccclass } = _decorator;

@ccclass('heroWindow')
export class HeroWindow extends BaseWindow {
    constructor(){
        super();
        this.views['home'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
        this.bindClickEvent(this.views['home'].getChildByName('btn'), this.onClickHome);
    }

    /**点击返回启动页*/
    private onClickHome() {
        this.node.destroy();
        app.notification.emit(AppEventType.GAME_START_TAB_WINDOW_CLOSE, 'hero');
    }

}
