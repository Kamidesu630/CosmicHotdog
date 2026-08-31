import { _decorator, Button, Label, RichText, Vec3 } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';

const { ccclass } = _decorator;


@ccclass('RankWindow')
export class RankWindow extends BaseWindow {

    constructor() {
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }

    public addListener() {
    }

}
