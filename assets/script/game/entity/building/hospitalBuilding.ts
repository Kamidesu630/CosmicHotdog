import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BuildingController, BuildingData } from './buildingController';
const { ccclass } = _decorator;


@ccclass('HospitalBuilding')
export class HospitalBuilding extends BaseWindow {
    /** 建筑控制器 */
    public buildingController: BuildingController = null;
    /** 建筑配置数据 */
    public buildingData: BuildingData = null;
    /** 激活建筑效果 */
    public avtiveEffect: boolean = false;

    constructor(){
        super();
    }

    public initUI(data?: BuildingController) {
        super.initUI();
        this.addListener(data);
    }
    
    public addListener(data?: BuildingController){
        this.buildingController = data;
        this.buildingData = data.buildingData;
    }


} 
