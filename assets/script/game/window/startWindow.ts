import { _decorator, Label, Node } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { LocalCacheModule } from '../../framework/manager/localCacheMgr';
const { ccclass, property } = _decorator;

@ccclass('startWindow')
export class StartWindow extends BaseWindow {
    /**缓存金币文本组件*/
    private _goldText: Label = null;

    /** 按钮防重复点击时间戳 */
    private _buttonClickTimeMap: { [buttonKey: string]: number } = Object.create(null);

    /** 按钮防重复点击间隔毫秒 */
    private readonly _repeatClickIntervalMs: number = 300;

    constructor(){
        super();
        this.views["setting"] = null;
        this.views["startBtn"] = null;
        this.views['gold'] = null;

        this.views['shop'] = null;
        this.views['role'] = null;
        this.views['stats'] = null;
        this.views['setting'] = null;
        this.views['mail'] = null;
        this.views['task'] = null;

        this.views['but_cache'] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?:any){
        this.bindClickEvent(this.views['setting'].getChildByName('btn'), this.onClickSetting,true);
        this.bindClickEvent(this.views["startBtn"],this.openSceleMap,true);
        this.bindClickEvent(this.views['stats'].getChildByName('btn'), this.openShopAttributeWindow);
        this.bindClickEvent(this.views['task'].getChildByName('btn'), this.openTaskWindow);
        this.bindClickEvent(this.views['but_cache'], this.clearCacheAndRestartGame, true);
        app.notification.on(AppEventType.GAME_BATTLE_WINDOW, this.closeStartWindow, this);
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        this.updateGold();
        app.localCacheMgr.clearModule(LocalCacheModule.USER);
    }

    // 开启常规局内游戏窗口
    public openSceleMap(){
        if (!this.consumeOpenActionClick('startBtn')) {
            return;
        }
        app.uiMgr.showWindow(AppEventType.GAME_BATTLE_PREP_WINDOW);
    }

    // 点击设置
    public onClickSetting() {
        if (!this.consumeOpenActionClick('setting')) {
            return;
        }
        app.notification.emit(AppEventType.GAME_OPEN_SETTING_EVENT, {
            source: 'home',
            pauseGame: false,
            resumeGameOnClose: false,
        });
    }

    /**更新持有金币*/
    public updateGold() {
        if (!this._goldText) {
            this._goldText = this.views['gold'].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = app.userModel.gold.toString();
    }

    /**开启商店属性窗口*/
    public openShopAttributeWindow() {
        if (!this.consumeOpenActionClick('stats')) {
            return;
        }
        app.uiMgr.showWindow(AppEventType.GAME_SHOP_ATTRIBUTE_WINDOW);
    }

    /**游戏启动销毁窗口*/
    public closeStartWindow() {
        this.closeSelf();
    }

    /**开启任务系统窗口*/
    public openTaskWindow() {
        if (!this.consumeOpenActionClick('task')) {
            return;
        }
        app.uiMgr.showWindow(AppEventType.GAME_TASK_WINDOW);
    }

    /**清理用户缓存*/
    public clearCacheAndRestartGame() {
        app.localCacheMgr.clearModule(LocalCacheModule.USER);
    }

    /** 消耗一次打开类按钮点击 */
    private consumeOpenActionClick(buttonKey: string) {
        /** 当前时间戳 */
        const nowTime = Date.now();
        /** 上一次点击时间戳 */
        const lastClickTime = this._buttonClickTimeMap[buttonKey];
        if (typeof lastClickTime === 'number') {
            if (nowTime - lastClickTime < this._repeatClickIntervalMs) {
                return false;
            }
        }
        this._buttonClickTimeMap[buttonKey] = nowTime;
        return true;
    }

} 
