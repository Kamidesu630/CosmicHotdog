import { _decorator, instantiate, Node, Prefab } from 'cc';
import app from '../../../app';
import { AppEventType } from '../../../appEventType';
import { BaseWindow } from '../../../framework/base/baseWindow';
const { ccclass } = _decorator;

@ccclass('PathfindingSystems')
export class PathfindingSystems extends BaseWindow {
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
