import { _decorator, Component, Node, Constructor, director, EventTarget } from 'cc';
import { DEV } from 'cc/env';
import { LogMgr } from './framework/manager/logMgr';
import { SceneMgr } from './framework/manager/sceneMgr';
import { UIMgr } from './framework/manager/uiMgr';
import { LoadResMgr } from './framework/manager/loadResMgr';
import { UserModel } from './model/userModel';
import { AudioMgr } from './framework/manager/audioMgr';
import { GlobalFunc } from './globalFunc';
import { CommonModel } from './model/commonModel';
import { ObjectPoolManager } from './framework/manager/objectPoolManager';
import { LocalizationMgr } from './framework/manager/i18n/localizationMgr';
import { CombatData } from './model/combatData';
import { DataConfig } from './cfg/dataConfig';
import { EntryRuntimeData } from './cfg/entryRuntimeData';
import { EffectRuntimeData } from './cfg/effectRuntimeData';
import { HeroRuntimeData } from './cfg/heroRuntimeData';
import { ItemRuntimeData } from './cfg/itemRuntimeData';
import { EquipmentGrowthData } from './cfg/equipmentGrowthData';
import { CombatPowerWeightData } from './cfg/combatPowerWeightData';
import { SkillRuntimeData } from './cfg/skillRuntimeData';
import { WeaponEntryRuntimeData } from './cfg/weaponEntryRuntimeData';
import { GameRulesConfig } from './game/battle/config/gameRulesConfig';
import { TaskRuntimeData } from './cfg/taskRuntimeData';
import { HeroDataSystem } from './game/entity/hero/heroDataSystem';
import { TaskSystem } from './game/globalSystem/taskSystem';
import { LocalCacheMgr, LocalCacheModule } from './framework/manager/localCacheMgr';
import { ColorAffixRuntimeData } from './cfg/colorAffixRuntimeData';
import { BattleSaveSystem } from './game/globalSystem/battleSaveSystem';
import { SdkMgr } from './framework/manager/sdkMgr';
import { TimeMgr } from './framework/manager/timeMgr';
import { IaaMgr } from './framework/manager/iaaMgr';
import { DouyinRankMgr } from './framework/manager/douyinRankMgr';
import { DirectPlayMgr } from './framework/manager/directPlayMgr';

/** 退出直玩后恢复的正常模式默认关卡编号 */
const NORMAL_MODE_DEFAULT_MAP_ID = 1;

/** 运行时配置初始化进度回调 */
export type RuntimeDataLoadProgressHandler = (description: string) => void;

const { ccclass, property } = _decorator;

/** 开发试玩入口开关，关闭后按正式解锁条件运行。 */
const ENABLE_DEVELOPMENT_ACCESS = true;

class App{
    /** 仅限开发构建的普通大厅，正式包和直玩不开放试用。 */
    public get developmentAccess() {
        return DEV === true && ENABLE_DEVELOPMENT_ACCESS && !this._directPlayMgr.isActive;
    }

    private _hasInit = false;
    private _logMgr!:LogMgr;
    /**场景控制器 */
    private _sceneMgr!:SceneMgr
    /**ui控制器 */
    private _uiMgr:UIMgr;
    /**通知 */
    private _notification!:EventTarget;
    /**资源控制器 */
    private _loadResMgr!:LoadResMgr;

    /**音效控制器（由场景挂载组件注入） */
    private _audioMgr!:AudioMgr;
    /**全局常用函数*/
    private _globalFunc!:GlobalFunc;

    /**对象池管理器*/
    private _objectPoolManager!:ObjectPoolManager;
    /**全局对象池管理器，不随战斗流程清理*/
    private _globalObjectPoolManager!:ObjectPoolManager;

    /**通用模型*/
    private _commonModel:CommonModel;
    /**战斗数据 */
    private _combatData:CombatData;
    /**用户模型 */
    private _userModel:UserModel;
    /**配置表缓存中心 */
    private _dataConfig!:DataConfig;
    /**通用效果运行时整理器 */
    private _effectRuntimeData!:EffectRuntimeData;
    /**词条运行时整理器 */
    private _entryRuntimeData!:EntryRuntimeData;
    /**彩词条运行时整理器 */
    private _colorAffixRuntimeData!:ColorAffixRuntimeData;
    /**英雄运行时整理器 */
    private _heroRuntimeData!:HeroRuntimeData;
    /**物品运行时整理器 */
    private _itemRuntimeData!:ItemRuntimeData;
    /** 装备品质及强化成长配置 */
    private _equipmentGrowthData!: EquipmentGrowthData;
    /** 启动校验的统一战力评分配置 */
    private _combatPowerWeightData!: CombatPowerWeightData;
    /**技能 prefab 运行时整理器 */
    private _skillRuntimeData!:SkillRuntimeData;
    /**技能运行时整理器 */
    /**武器词条运行时整理器 */
    private _weaponEntryRuntimeData!:WeaponEntryRuntimeData;
    /**战斗规则配置 */
    private _gameRulesConfig!:GameRulesConfig;
    /**任务运行时整理器 */
    private _taskRuntimeData!:TaskRuntimeData;
    /**英雄数据访问系统 */
    private _heroDataSystem!:HeroDataSystem;
    /**任务系统 */
    private _taskSystem!:TaskSystem;
    /**全局本地缓存管理器 */
    private _localCacheMgr!: LocalCacheMgr;
    /**局外时间调度管理器 */
    private _timeMgr!: TimeMgr;
    /**局内战斗存档系统 */
    private _battleSaveSystem!: BattleSaveSystem;
    /**运行时配置初始化任务 */
    private _runtimeDataInitPromise: Promise<void> = null;

    /** 小游戏 SDK 管理器 */
    private _sdkMgr!: SdkMgr;
    /** IAA 服务端接口管理器 */
    private _iaaMgr!: IaaMgr;
    /** 抖音原生排行榜管理器 */
    private _douyinRankMgr!: DouyinRankMgr;
    /** 微信直玩入口管理器 */
    private _directPlayMgr!: DirectPlayMgr;

    /**
     * 在用户同意协议前的初始化
     * 防止提前获取用户权限，导致隐私政策无法通过
     */
    initBeforeAgree(){
        this._notification = new EventTarget()
    }

    /**
     * 启动时初始化
     */
    init(){
        // if(this._hasInit){
        //     return;
        // }
        // this._hasInit = true;
        this._runtimeDataInitPromise = null;
        this._directPlayMgr = new DirectPlayMgr();
        this._directPlayMgr.initialize();
        this._uiMgr = new UIMgr();
        this._loadResMgr = new LoadResMgr();
        this._localCacheMgr = new LocalCacheMgr();
        this._localCacheMgr.init('cosmic_hotdog');
        if (this._directPlayMgr.isActive) {
            this._localCacheMgr.disableModule(LocalCacheModule.USER);
            this._localCacheMgr.disableModule(LocalCacheModule.BATTLE);
        } else {
            this._localCacheMgr.prepareGameSave();
        }
        this._timeMgr = new TimeMgr(this._localCacheMgr);
        this._battleSaveSystem = new BattleSaveSystem(this._localCacheMgr, !this._directPlayMgr.isActive);

        this._userModel = new UserModel();
        this._userModel.loadFromLocalCache(this._localCacheMgr);
        this._commonModel = new CommonModel();
        this._combatData = new CombatData();
        this._dataConfig = DataConfig.instance;
        this._dataConfig.configure(this._localCacheMgr);
        this._effectRuntimeData = new EffectRuntimeData(this._dataConfig);
        this._entryRuntimeData = new EntryRuntimeData(this._dataConfig, this._effectRuntimeData);
        this._colorAffixRuntimeData = new ColorAffixRuntimeData(this._dataConfig);
        this._heroRuntimeData = new HeroRuntimeData(this._dataConfig);
        this._itemRuntimeData = new ItemRuntimeData(this._dataConfig, this._effectRuntimeData, this._loadResMgr);
        this._equipmentGrowthData = new EquipmentGrowthData(this._dataConfig);
        this._combatPowerWeightData = new CombatPowerWeightData(this._dataConfig);
        this._skillRuntimeData = new SkillRuntimeData(this._dataConfig);
        this._weaponEntryRuntimeData = new WeaponEntryRuntimeData(this._dataConfig);
        this._gameRulesConfig = new GameRulesConfig(this._dataConfig);
        this._taskRuntimeData = new TaskRuntimeData(this._dataConfig);
        this._heroDataSystem = new HeroDataSystem(this._userModel, this._heroRuntimeData);
        this._taskSystem = new TaskSystem(this._taskRuntimeData, this._userModel);
        this._objectPoolManager = new ObjectPoolManager();
        this._globalObjectPoolManager = new ObjectPoolManager();
        this._sdkMgr = new SdkMgr();
        this._sdkMgr.init();
        if (this._directPlayMgr.isActive) {
            this._sdkMgr.enableGmNoAdMode();
        }
        this._iaaMgr = new IaaMgr(this._localCacheMgr, this._userModel, !this._directPlayMgr.isActive);
        this._douyinRankMgr = new DouyinRankMgr();

        this._globalFunc = new GlobalFunc();

        if (!this._directPlayMgr.isActive) {
            // 默认开启多语言初始化
            this._initLocalization();
        }
    }

    /** 初始化全部依赖配置表的运行时数据 */
    public initRuntimeData(onProgress?: RuntimeDataLoadProgressHandler) {
        if (this._runtimeDataInitPromise === null) {
            this._runtimeDataInitPromise = this.initializeRuntimeData(onProgress);
        }
        return this._runtimeDataInitPromise;
    }

    /** 按依赖顺序整理全部运行时配置 */
    private async initializeRuntimeData(onProgress?: RuntimeDataLoadProgressHandler) {
        this.notifyRuntimeDataLoadProgress(onProgress, '正在整理词条配置...');
        await this._entryRuntimeData.ensureInitialized();
        this.notifyRuntimeDataLoadProgress(onProgress, '正在校验装备成长配置...');
        await this._equipmentGrowthData.ensureInitialized();
        this.notifyRuntimeDataLoadProgress(onProgress, '正在校验战力权重配置...');
        await this._combatPowerWeightData.ensureInitialized();
        this.notifyRuntimeDataLoadProgress(onProgress, '正在预加载物品图标...');
        await this._itemRuntimeData.ensureInitialized((completedCount, totalCount) => {
            this.notifyRuntimeDataLoadProgress(onProgress, `正在预加载物品图标 (${completedCount}/${totalCount})...`);
        });
        this.notifyRuntimeDataLoadProgress(onProgress, '正在整理英雄配置...');
        await this._heroRuntimeData.ensureInitialized();
        this.notifyRuntimeDataLoadProgress(onProgress, '正在整理技能配置...');
        await this._skillRuntimeData.ensureInitialized();
        this.notifyRuntimeDataLoadProgress(onProgress, '正在整理彩词条配置...');
        await this._colorAffixRuntimeData.ensureInitialized();
        this.notifyRuntimeDataLoadProgress(onProgress, '正在整理武器词条配置...');
        await this._weaponEntryRuntimeData.ensureInitialized();
        this.notifyRuntimeDataLoadProgress(onProgress, '正在读取游戏基础规则...');
        await this._gameRulesConfig.ensureInitialized();
        this._userModel.applyGameRules(this._gameRulesConfig);
        this.notifyRuntimeDataLoadProgress(onProgress, '正在整理任务配置...');
        await this._taskSystem.ensureInitialized();
    }

    /** 通知运行时配置初始化进度 */
    private notifyRuntimeDataLoadProgress(onProgress: RuntimeDataLoadProgressHandler, description: string) {
        if (onProgress) {
            onProgress(description);
        }
    }

    private _initLocalization(){
        try{
            LocalizationMgr.instance.initLanguage().catch((e)=>{
                console.warn('[App] Localization init failed:', e);
            });
        }catch(e){
            console.warn('[App] Localization init threw:', e);
        }
    }

    /** 退出直玩并恢复正常游戏所需的数据能力 */
    public async exitDirectPlayMode() {
        this._directPlayMgr.exit(this._dataConfig);
        /** 清除直玩关卡选择状态，避免正常界面继续读取直玩临时关卡 */
        this._combatData.mapId = NORMAL_MODE_DEFAULT_MAP_ID;
        this._localCacheMgr.enableModule(LocalCacheModule.USER);
        this._localCacheMgr.enableModule(LocalCacheModule.BATTLE);
        this._localCacheMgr.prepareGameSave();
        this._battleSaveSystem.enable();
        this._sdkMgr.disableGmNoAdMode();
        this._userModel.loadFromLocalCache(this._localCacheMgr);
        this._userModel.applyGameRules(this._gameRulesConfig);
        this._audioMgr.initSettingControl();
        this._userModel.normalizeShopUpgradeLevelsByConfig(this._dataConfig);
        this._taskSystem.refreshAfterCloudSaveLoaded();
        this._iaaMgr.enableBusinessData();
        this._initLocalization();
        try {
            await this._iaaMgr.synchronizeCloudSaveOnStartup();
            this._userModel.normalizeShopUpgradeLevelsByConfig(this._dataConfig);
            this._taskSystem.refreshAfterCloudSaveLoaded();
        }
        catch (error) {
            console.warn('[App] 退出直玩后的云存档同步失败', error);
        }
        this._heroDataSystem.initializeDefaultWeapons();
        this._userModel.migrateBalanceV2Rewards();
        if (this._userModel.highestClearedMapId >= 3) this._heroDataSystem.unlockHero(2);
    }

    public get hasInit() {
        return this._hasInit;
    }

    /**
     * 日志管理
     */
    public get logMgr(){
        return this._logMgr;
    }


    /**
     * 通知
     */
    public get notification():EventTarget{
        return this._notification;
    }

    /**
     * UI 管理
     */
    public get uiMgr() :UIMgr{
        return this._uiMgr;
    }
    /**资源控制器 */
    public get loadResMgr():LoadResMgr{
        return this._loadResMgr;
    }

    /** 获取小游戏 SDK 管理器 */
    public get sdkMgr(): SdkMgr {
        return this._sdkMgr;
    }

    /** 获取 IAA 服务端接口管理器 */
    public get iaaMgr(): IaaMgr {
        return this._iaaMgr;
    }

    /** 获取抖音原生排行榜管理器 */
    public get douyinRankMgr(): DouyinRankMgr {
        return this._douyinRankMgr;
    }

    /** 获取微信直玩入口管理器 */
    public get directPlayMgr(): DirectPlayMgr {
        return this._directPlayMgr;
    }

    /**
     * 场景管理
     */
    public get sceneMgr(){
        return this._sceneMgr;
    }
    /**获取用户模型 */
    public get userModel(){
        return this._userModel;
    }
    /**获取音效控制器 */
    public get audioMgr(){
        return this._audioMgr;
    }
    /**获取战斗数据 */
    public get combatData(){
        return this._combatData;
    }
    /**获取通用模型数据 */
    public get commonModel(){
        return this._commonModel;
    }
    /**设置音频管理*/
    public set audioMgr(value:AudioMgr){
        this._audioMgr = value;
    }

    /**获取常用函数*/
    public get globalFunc(){
        return this._globalFunc;
    }
    /**获取对象池管理器*/
    public get objectPoolManager(){
        return this._objectPoolManager;
    }
    /**获取全局对象池管理器*/
    public get globalObjectPoolManager() {
        return this._globalObjectPoolManager;
    }

    /**获取多语言管理器（便捷访问）*/
    public get localizationMgr(): LocalizationMgr {
        return LocalizationMgr.instance;
    }

    /**获取配置表缓存中心 */
    public get dataConfig(): DataConfig {
        return this._dataConfig;
    }

    /**获取通用效果运行时整理器 */
    public get effectRuntimeData(): EffectRuntimeData {
        return this._effectRuntimeData;
    }

    /**获取词条运行时整理器 */
    public get entryRuntimeData(): EntryRuntimeData {
        return this._entryRuntimeData;
    }
    /**获取彩词条运行时整理器 */
    public get colorAffixRuntimeData(): ColorAffixRuntimeData {
        return this._colorAffixRuntimeData;
    }

    /**获取英雄运行时整理器 */
    public get heroRuntimeData(): HeroRuntimeData {
        return this._heroRuntimeData;
    }

    /**获取物品运行时整理器 */
    public get itemRuntimeData(): ItemRuntimeData {
        return this._itemRuntimeData;
    }

    /** 获取装备品质及强化成长配置 */
    public get equipmentGrowthData() {
        return this._equipmentGrowthData;
    }

    /** 装备与角色共用的属性评分服务 */
    public get combatPowerWeightData() {
        return this._combatPowerWeightData;
    }

    /**获取技能 prefab 运行时整理器 */
    public get skillRuntimeData(): SkillRuntimeData {
        return this._skillRuntimeData;
    }

    /**获取技能运行时整理器 */
    /**获取武器词条运行时整理器 */
    public get weaponEntryRuntimeData(): WeaponEntryRuntimeData {
        return this._weaponEntryRuntimeData;
    }

    /**获取战斗规则配置 */
    public get gameRulesConfig(): GameRulesConfig {
        return this._gameRulesConfig;
    }

    /**获取任务运行时整理器 */
    public get taskRuntimeData(): TaskRuntimeData {
        return this._taskRuntimeData;
    }

    /**获取英雄数据访问系统 */
    public get heroDataSystem(): HeroDataSystem {
        return this._heroDataSystem;
    }

    /**获取任务系统 */
    public get taskSystem(): TaskSystem {
        return this._taskSystem;
    }

    /**获取全局本地缓存管理器 */
    public get localCacheMgr(): LocalCacheMgr {
        return this._localCacheMgr;
    }

    /**获取局外时间调度管理器 */
    public get timeMgr(): TimeMgr {
        return this._timeMgr;
    }

    /**获取局内战斗存档系统 */
    public get battleSaveSystem(): BattleSaveSystem {
        return this._battleSaveSystem;
    }

}


let  app = new App();
export default app;
