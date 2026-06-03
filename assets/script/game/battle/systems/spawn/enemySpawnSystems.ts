import { _decorator, Camera, Color, Component, instantiate, Label, Node, Prefab, ProgressBar, tween, UIOpacity, UITransform, Vec3 } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EnemySpawnData } from './enemySpawnData';
import app from 'db://assets/script/app';
const { ccclass, property } = _decorator;

@ccclass('EnemySpawnSystems')
export class EnemySpawnSystems extends BaseWindow {
    /**敌人生成数据*/
    private enemySpawnData:EnemySpawnData = null;

    /**敌人参数*/
    private enemyAllData:any = {};
    constructor(){
        super();
    }

    public initUI(data?: any) {
        super.initUI();
        this.addListener();
    }
    
    public addListener(){
        this.initSpawnSystems();
    }

    /**初始化生成系统*/
    private initSpawnSystems(){
        this.enemySpawnData = new EnemySpawnData();
        this.enemySpawnData.initUI();

        this.enemyAllData = app.dataConfig.getTable("enemyData");
        this.loadObjectPool();
    }

    /**预加载怪物对象池*/
    public loadObjectPool(){
        // 获取当前关卡的敌人列表
        const enemyIdList = this.enemySpawnData.getCurrentStageEnemyIdList();

        for (let i = 0; i < enemyIdList.length; i++) {
            const enemyId = enemyIdList[i];
            const enemyData = this.enemyAllData[String(enemyId)];
            const enemyNum = this.enemySpawnData.getCurrentStageWarmupCountByEnemyId();
            app.objectPoolManager.registerConfigByPath(enemyData.name, enemyData.prefab,enemyNum[enemyId],999,enemyData.bundle,enemyData.scriptName);
        }

    }

    /**取出怪物对象*/
    private async getEnemyObject(enemyId:number){
        const enemyData = this.enemyAllData[String(enemyId)];
        const enemyObject = await app.objectPoolManager.spawnAndInit(enemyData.name, enemyData,app.combatData.worldRoot.entityRoot);
        return enemyObject;
    }


} 