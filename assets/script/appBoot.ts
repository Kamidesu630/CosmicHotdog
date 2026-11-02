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
        /** 脚本启动计时起点，不含平台下载、引擎启动和首场景加载 */
        const startupStartMs = Date.now();
        /** 当前启动阶段的计时起点 */
        let stageStartMs = startupStartMs;

        app.initBeforeAgree();

        //初始化
        app.init();
        /** 公共包立即加载，新用户同时准备教程入场必需分包 */
        const startupBundleNameList = ['common'];
        if (!app.directPlayMgr.isActive && !app.userModel.hasCompletedTutorial) {
            startupBundleNameList.push('map_1', 'battleCommon', 'tutorial');
        }
        for (const bundleName of startupBundleNameList) {
            app.loadResMgr.loadBundle(bundleName).catch((error) => {
                console.error(`[AppBoot] 启动分包提前加载失败：${bundleName}`, error);
            });
        }
        app.timeMgr.tick();
        this.schedule(this.onTimeTick, 1);
        app.audioMgr = this.node.getComponent(AudioMgr);
        app.audioMgr.initSettingControl();

        /** 等待 Loading 界面自主完成节点绑定，避免启动进度早于 UI 初始化 */
        await app.uiMgr.waitLoadingGameWindowReady();
        console.log(`[启动耗时] 基础初始化与加载界面：${Date.now() - stageStartMs}ms`);
        stageStartMs = Date.now();
        /** 启动阶段先加载配置表并缓存到全局 app.dataConfig */
        await app.dataConfig.init((description) => {
            app.uiMgr.setLoadingGameWindowDescription(description);
        });
        console.log(`[启动耗时] 配置请求与校验：${Date.now() - stageStartMs}ms`);
        stageStartMs = Date.now();
        app.directPlayMgr.prepareMapConfig(app.dataConfig);
        app.uiMgr.setLoadingGameWindowDescription('正在初始化游戏数据...');
        /** 按最新配置修正历史局外属性等级并持久化 */
        app.userModel.normalizeShopUpgradeLevelsByConfig(app.dataConfig);
        /** 由 App 统一初始化全部运行时配置与缓存资源 */
        await app.initRuntimeData((description) => {
            app.uiMgr.setLoadingGameWindowDescription(description);
        });
        console.log(`[启动耗时] 运行时配置与物品图标：${Date.now() - stageStartMs}ms`);

        if (!app.directPlayMgr.isActive) {
            stageStartMs = Date.now();
            app.uiMgr.setLoadingGameWindowDescription('正在同步云存档...');
            try {
                await app.iaaMgr.synchronizeCloudSaveOnStartup();
                app.userModel.normalizeShopUpgradeLevelsByConfig(app.dataConfig);
                app.taskSystem.refreshAfterCloudSaveLoaded();
            } catch (error) {
                console.warn('[AppBoot] 启动云存档同步失败', error);
            }
            console.log(`[启动耗时] 登录与云存档同步：${Date.now() - stageStartMs}ms`);
        }

        stageStartMs = Date.now();
        // 云存档可能覆盖本地装备，最终存档确定后再迁移及发放默认武器。
        app.heroDataSystem.initializeDefaultWeapons();
        app.userModel.migrateBalanceV2Rewards();
        if (app.userModel.highestClearedMapId >= 3) app.heroDataSystem.unlockHero(2);
        app.uiMgr.setLoadingGameWindowDescription('正在进入游戏...');
        await this.initInteract();
        app.uiMgr.completeLoadingGameWindow();
        console.log(`[启动耗时] 进入游戏与战斗准备：${Date.now() - stageStartMs}ms`);
        console.log(`[启动耗时] 脚本启动至进入游戏合计：${Date.now() - startupStartMs}ms（不含引擎及首场景加载）`);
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
