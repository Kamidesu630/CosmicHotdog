import { _decorator, instantiate, Label, Layout, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { BaseWindow } from '../../framework/base/baseWindow';
import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TaskDisplayData } from '../globalSystem/taskSystem';

const { ccclass } = _decorator;

@ccclass('GmWindow')
export class GmWindow extends BaseWindow {

    constructor(){
        super();
        this.views['node_1'] = null;
        this.views['node_2'] = null;
        this.views['btn_1'] = null;
        this.views['btn_2'] = null;
        this.views['btn_3'] = null;
        this.views['close'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
    }
    
    public addListener(){
    }

    /***/


}
