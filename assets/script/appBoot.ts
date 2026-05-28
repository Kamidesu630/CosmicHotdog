import { _decorator, Component, Node, game, director, AssetManager, physics, PhysicsSystem, JsonAsset, instantiate, Camera, Vec3, Quat, math, resources, BufferAsset } from 'cc';
import { JSB } from 'cc/env';
import app from './app';
import { BaseSceneBoot } from './framework/base/baseSceneBoot';
import { AudioMgr } from './framework/manager/audioMgr';
import { ObjectPoolManager } from './framework/manager/objectPoolManager';
import { GameView } from './game/gameView';
const { ccclass, property } = _decorator;

@ccclass('AppBoot')
export class AppBoot extends BaseSceneBoot {
    @property(Node)
    private gameView:Node = null;


    private GameUiController:GameView = null;

    protected onLoad(){
        //修改当前场景帧率帧率
        game.frameRate = 60;
        this.initOnce();
    }

    /**游戏首次初始化 */
    private async initOnce(){
        console.log(this.name,`===== initOnce =====`);

        // //设置常驻节点
        // let persistRootNode:any = director.getScene().getChildByName('persistRootNode')
        // director.addPersistRootNode(persistRootNode);

        app.initBeforeAgree();

        //初始化
        app.init();
        app.audioMgr = this.node.getComponent(AudioMgr);
        app.objectPoolManager = this.node.getComponent(ObjectPoolManager);
        app.audioMgr.initSettingControl();

        /** 启动阶段先加载配置表并缓存到全局 app.dataConfig */
        await app.dataConfig.init();
        
        // 【第一阶段】快速预热 1/4 数量的对象池实例（每帧10个实例，确保基础资源可用）
        await app.objectPoolManager.preloadMinimal(10);

        this.initInteract();

        // 【第二阶段】后台缓慢预热剩余 3/4 数量（每帧1个，非阻塞）
        app.objectPoolManager.preloadRemaining(1);
    }

    //加载完成时执行
    onLoadComplete(assets:any):any{}

    /**初始化游戏交互内容*/
    initInteract(){
        this.showMainView();
    }

    /**显示主页面 */
    showMainView(){
        this.GameUiController = this.gameView.addComponent(GameView);
        this.GameUiController.initUI();
    }
}
