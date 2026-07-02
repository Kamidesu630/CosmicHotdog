import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BuildingController } from './buildingController';
const { ccclass } = _decorator;


@ccclass('HospitalBuilding')
export class HospitalBuilding extends BaseWindow {
    /** 建筑控制器 */
    public buildingController: BuildingController = null;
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
        this.initSkillData();
    }

    /**初始化建筑技能*/
    public initSkillData(){
        if (this.buildingController.buildingData.skillId === 0) {
            return;
        }
        throw new Error(`[HospitalBuilding] 当前建筑技能已移除旧版兼容，请重新制作新技能 prefab: buildingId=${this.buildingController.buildingId}, skillId=${this.buildingController.buildingData.skillId}`);
    }

} 
