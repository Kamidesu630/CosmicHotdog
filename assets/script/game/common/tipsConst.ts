import { _decorator, Label, RichText } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { RewardAdType } from '../window/rewardAdPopUpWindow';
const { ccclass } = _decorator;


@ccclass('TipsConst')
export class TipsConst extends BaseWindow {

    constructor() {
        super();
        this.views['txt'] = null;
        this.views['icon'] = null;
    }

    public initUI(data?: any) {
        super.initUI(data);
        this.addListener();
    }

    private addListener() {
    }

}
