import { _decorator, Color, Node, Vec3, Sprite, Label } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';

const { ccclass } = _decorator;

@ccclass('BattleCommon')
export class BattleCommon extends BaseWindow {
    /**金币文本缓存*/
    private _goldText: Label = null;
    /**经验文本缓存*/
    private _expText: Label = null;
    /**经验进度条*/
    private _expProgress: Sprite = null;
    /**等级文本*/
    private _levelText: Label = null;
 
    constructor() {
        super();
        this.views["gold"] = null;
        this.views["exp"] = null;
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
        app.notification.on(AppEventType.GAME_UPDATE_GOLD, this.updateGold, this);
        app.notification.on(AppEventType.UPDATE_EXP_EVENT, this.updateExp, this);
        this.updateGold();
    }

    /**更新金币*/
    public updateGold() {
        if (this._goldText == null) {
            this._goldText = this.views["gold"].getChildByName('txt').getComponent(Label);
        }
        this._goldText.string = '' + app.userModel.gold;
    }

    /**更新经验*/
    public updateExp(experience:number,nextLevelExp:number,level:number) {
        if (this._expText == null || this._levelText == null) {
            this._expText = this.views["exp"].getChildByName('txt').getComponent(Label);
            this._levelText = this.views["exp"].getChildByName('level').getComponent(Label);
        }
        this._expText.string = experience + ' / ' + nextLevelExp;
        this._levelText.string = 'Lv. ' + level;
        this.updateExpProgress(experience,nextLevelExp);
    }

    /**更新经验进度条*/
    public updateExpProgress(experience:number,nextLevelExp:number) {
        if (!this._expProgress) {
            this._expProgress = this.views["exp"].getChildByName('bar').getComponent(Sprite);
            this._expProgress.fillRange = experience / nextLevelExp;
        }
        this._expProgress.fillRange = experience / nextLevelExp;
    }



}
