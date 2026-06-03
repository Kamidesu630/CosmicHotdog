import { _decorator } from 'cc';
import { BaseWindow } from 'db://assets/script/framework/base/baseWindow';
const { ccclass, property } = _decorator;

@ccclass('EnemySpawnerSystems')
export class EnemySpawnerSystems extends BaseWindow {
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