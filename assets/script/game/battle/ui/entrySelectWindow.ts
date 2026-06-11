import { _decorator, Prefab } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
const { ccclass, property } = _decorator;

/** 窗口模式 */
export enum entryWindowModel {
    weapon = 1,
    stats = 2,
    mixing = 3
}

@ccclass('EntrySelectWindow')
export class EntrySelectWindow extends BaseWindow {
    /**池子模式*/
    public model: entryWindowModel = entryWindowModel.stats;
    constructor(){
        super();
        this.views['root'] = null;
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data){
        this.model = data;
    }

    /**动态加载词条*/
    public async loadEntryWindow(entryId: number): Promise<void> {
        const node = await app.loadResMgr.loadAsset<Prefab>
    }



} 