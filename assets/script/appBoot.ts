import { _decorator, Component, Node, game, director, AssetManager, physics, PhysicsSystem, JsonAsset, instantiate, Camera, Vec3, Quat, math, resources, BufferAsset } from 'cc';
import { JSB } from 'cc/env';
import app from './app';
import { BaseSceneBoot } from './framework/base/baseSceneBoot';
import { AudioMgr } from './framework/manager/audioMgr';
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
        this.listenDouyinLaunchOptions();
        this.initOnce();
    }

    /**监听抖音小游戏启动参数*/
    private listenDouyinLaunchOptions() {
        if (typeof tt === 'undefined') {
            return;
        }
        globalThis.cosmicHotdogLaunchOptions = tt.getLaunchOptionsSync();
        tt.onShow((launchOptions) => {
            globalThis.cosmicHotdogLaunchOptions = launchOptions;
            app.timeMgr.tick();
        });
    }

    /**游戏首次初始化 */
    private async initOnce(){
        console.log(this.name,`===== initOnce =====`);

        app.initBeforeAgree();

        //初始化
        app.init();
        app.timeMgr.tick();
        this.schedule(this.onTimeTick, 1);
        app.audioMgr = this.node.getComponent(AudioMgr);
        app.audioMgr.initSettingControl();

        /** 等待 Loading 界面自主完成节点绑定，避免启动进度早于 UI 初始化 */
        await app.uiMgr.waitLoadingGameWindowReady();
        /** 启动阶段先加载配置表并缓存到全局 app.dataConfig */
        await app.dataConfig.init((description) => {
            app.uiMgr.setLoadingGameWindowDescription(description);
        });
        app.uiMgr.setLoadingGameWindowDescription('正在初始化游戏数据...');
        /** 按最新配置修正历史局外属性等级并持久化 */
        app.userModel.normalizeShopUpgradeLevelsByConfig(app.dataConfig);
        /** 启动阶段同步整理词条运行时配置，尽早暴露配表问题 */
        await app.entryRuntimeData.ensureInitialized();
        /** 启动阶段同步整理彩词条运行时配置，尽早暴露配表问题 */
        await app.colorAffixRuntimeData.ensureInitialized();
        /** 启动阶段同步整理技能运行时配置，尽早暴露配表问题 */
        /** 启动阶段同步整理武器词条运行时配置，尽早暴露配表问题 */
        await app.weaponEntryRuntimeData.ensureInitialized();
        /** 启动阶段同步整理战斗规则配置，尽早暴露配表问题 */
        await app.battleRuleConfig.ensureInitialized();
        /** 启动阶段同步整理任务配置并初始化任务进度 */
        await app.taskSystem.ensureInitialized();

        app.uiMgr.setLoadingGameWindowDescription('正在进入游戏...');
        await this.initInteract();
        app.uiMgr.completeLoadingGameWindow();
    }

    /** 推进局外时间调度 */
    private onTimeTick() {
        app.timeMgr.tick();
    }

    //加载完成时执行
    onLoadComplete(assets:any):any{}

    /**初始化游戏交互内容*/
    async initInteract(){
        await this.showMainView();
    }

    /**显示主页面 */
    async showMainView(){
        this.GameUiController = this.gameView.addComponent(GameView);
        await this.GameUiController.initUI();
    }
}
