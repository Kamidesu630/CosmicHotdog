import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
const { ccclass, property } = _decorator;

/** 窗口模式 */
export enum entryWindowModel {
    weapon = 1,
    stats = 2,
    mixing = 3
}

@ccclass('EntrySelectWindow')
export class EntrySelectWindow extends BaseWindow {
    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
    }

} 