import { _decorator } from 'cc';
import { BaseWindow } from '../../../framework/base/baseWindow';
import { BuildingController } from './buildingController';
import { SkillRuntime } from '../../../cfg/skillRuntimeData';
import app from '../../../app';
const { ccclass } = _decorator;


@ccclass('HospitalBuilding')
export class HospitalBuilding extends BaseWindow {
    /** 建筑控制器 */
    public buildingController: BuildingController = null;
    /** 激活建筑效果 */
    public avtiveEffect: boolean = false;
    /**技能数据*/
    public skillData:SkillRuntime = null;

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
        // const skillData = app.skillRuntimeData.getSkillRuntime(this.buildingController.buildingData.skillId);
        // this.skillData = skillData;

        // this.registerBattleSkill();
    }

    /** 注册战斗技能来源 */
    private registerBattleSkill() {
        if (this.skillData === null) {
            return;
        }
        app.combatData.battleSkillSystem.registerSkillById(
            this.node, 
            this.buildingController.campId, 
            this.skillData.skillId
        );
    }

    protected onDestroy() {
        if (this.skillData === null) {
            return;
        }
        app.combatData.battleSkillSystem.unregisterSkillById(this.node, this.skillData.skillId);
    }

} 
