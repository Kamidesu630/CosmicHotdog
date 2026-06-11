import { _decorator, instantiate, Node, Prefab } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import app from '../../../app';
const { ccclass, property } = _decorator;

@ccclass('StatusIconList')
export class StatusIconList extends BaseWindow {
    /**状态栏*/
    private _statusMap: Map<number, Node> = new Map();
    constructor(){
        super();
    }

    public initUI(data?: any): void {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.initStatusIcon();
    }

    /**初始化状态栏*/
    public async initStatusIcon(){
        const statusIcon = await app.loadResMgr.loadAsset<Prefab>(
            'prefab/common/statusIcon',
            Prefab,
            'battleCommon'
        );

        for(let i = 0; i < 6; i++){
            const newStatusIcon = instantiate(statusIcon);
            this.node.addChild(newStatusIcon);
            this._statusMap.set(i, newStatusIcon);
        }
    }

} 