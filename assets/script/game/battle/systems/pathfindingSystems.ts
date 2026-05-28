import { _decorator, instantiate, Node, Prefab, UITransform } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
const { ccclass } = _decorator;

@ccclass('PathfindingSystems')
export class PathfindingSystems extends BaseWindow {
    private gridScale: number = 32;
    private mapSize:{width:number,height:number};
    constructor(){
        super();
        this.views["map"] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.initMapSize();
    }

    /**初始化地图尺寸*/
    public initMapSize(){
        const uiTransform = this.views["map"].getComponent(UITransform);
        this.mapSize = {
            width: uiTransform.width,
            height: uiTransform.height
        }
    }


} 
