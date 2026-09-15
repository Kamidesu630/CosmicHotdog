import { Camera, Node, NodePool, Vec3 } from "cc";
import app from "../app";
import { AppEventType } from "../appEventType";
import { BattleEffectSystem } from "../game/battle/systems/battleEffectSystem/battleEffectSystem";
import { BattleStatusVfxSystem } from "../game/battle/systems/battleStatusVfxSystem";
import { BattleItemSystem } from "../game/battle/systems/battleItemSystem";
import { BattleSkillSystem } from "../game/battle/systems/battleSkillSystem/battleSkillSystem";
import { BattleCameraSystem } from "../game/battle/systems/battleCameraSystem";
import { DropRegistrySystem } from "../game/battle/systems/dropRegistrySystem";
import { PlayerCollisionSystem } from "../game/battle/systems/playerCollisionSystem";
import { Sorting2DSystem } from "../game/battle/systems/sorting2DSystem";
import { UnitRegistrySystem } from "../game/battle/systems/unitRegistrySystem";
import { BattleSpatialHashSystem } from "../game/battle/systems/battleSpatialHashSystem";
import { HeroStats } from "../game/entity/hero/heroStats";
import { PathfindingSystems } from "../game/battle/systems/pathfindingSystems/pathfindingSystems";
import { BattleCommon } from "../game/battle/ui/battleCommon/battleCommon";
import { BattlePauseSystem } from "../game/battle/systems/battlePauseSystem";
import { BattleTimeSystem } from "../game/battle/systems/battleTimeSystem";
import { BattleFrameScheduler } from "../game/battle/systems/battleFrameScheduler";
import type { EnemyAiScheduler } from "../game/battle/systems/enemyAiScheduler";
import type { DamageNumberSystem } from "../game/battle/systems/damageNumberSystem";
import type { EnemySpawnSystems } from "../game/battle/systems/spawn/enemySpawnSystems";
import type { HeroWeapon } from "../game/entity/hero/heroWeapon";
import type { HeroSkillController } from "../game/entity/hero/heroSkillController";

/** 游戏结束原因 */
export enum GameOverReason {
    /** 无结束原因 */
    NONE = '',
    /** 玩家角色死亡 */
    HERO_DEAD = 'hero_dead',
    /** 倒计时归零 */
    TIME_OUT = 'time_out',
}

/** 战斗模式 */
export enum BattleMode {
    /** 普通关卡 */
    NORMAL = 'normal',
    /** 无尽模式 */
    ENDLESS = 'endless',
}

export class CombatData{
    /** 当前战斗模式 */
    private _battleMode: BattleMode = BattleMode.NORMAL;

    /** 设置当前战斗模式 */
    public set battleMode(val: BattleMode) {
        this._battleMode = val;
    }

    /** 获取当前战斗模式 */
    public get battleMode() {
        return this._battleMode;
    }

    /** 当前是否为无尽模式 */
    public get isEndlessMode() {
        return this._battleMode === BattleMode.ENDLESS;
    }
    /** 当前是否处于战斗进入、战斗运行或结算流程 */
    private _isBattleFlowActive: boolean = false;

    /** 本局剩余免费刷新词条次数 */
    private _affixRerollRemainCount: number = 0;

    /** 本局剩余广告刷新词条次数 */
    private _affixAdRerollRemainCount: number = 0;

    /** 本局剩余全都要广告次数 */
    private _takeAllAdRemainCount: number = 0;

    /** 本局通过战斗拾取获得的金币总数 */
    private _battleGoldGain: number = 0;

    /** 本局金币是否已完成胜利结算 */
    private _hasBattleGoldSettled: boolean = false;

    /** 本局胜利结算实际发放的基础金币 */
    private _settledBattleGoldReward: number = 0;

    /** 本局关卡额外奖励是否已完成胜利结算 */
    private _hasMapRewardSettled: boolean = false;

    /** 本局关卡额外奖励是否已完成双倍结算 */
    private _hasMapRewardDoubled: boolean = false;

    /** 设置当前战斗流程状态 */
    public set isBattleFlowActive(val: boolean) {
        this._isBattleFlowActive = val;
    }

    /** 获取当前战斗流程状态 */
    public get isBattleFlowActive() {
        return this._isBattleFlowActive;
    }

    /** 初始化本局免费刷新词条次数 */
    public initializeAffixRerollRemainCount(count: number) {
        this._affixRerollRemainCount = Math.max(0, count | 0);
    }

    /** 获取本局剩余免费刷新词条次数 */
    public get affixRerollRemainCount() {
        return this._affixRerollRemainCount;
    }

    /** 尝试消耗一次本局免费刷新词条次数 */
    public tryConsumeAffixReroll() {
        if (this._affixRerollRemainCount <= 0) {
            return false;
        }
        this._affixRerollRemainCount -= 1;
        return true;
    }

    /** 初始化本局词条选择广告次数 */
    public initializeEntrySelectAdRemainCount(affixAdRerollCount: number, takeAllAdCount: number) {
        if (!Number.isInteger(affixAdRerollCount) || affixAdRerollCount < 0) {
            throw new Error(`[CombatData] 本局广告刷新词条次数非法: affixAdRerollCount=${affixAdRerollCount}`);
        }
        if (!Number.isInteger(takeAllAdCount) || takeAllAdCount < 0) {
            throw new Error(`[CombatData] 本局全都要广告次数非法: takeAllAdCount=${takeAllAdCount}`);
        }
        this._affixAdRerollRemainCount = affixAdRerollCount;
        this._takeAllAdRemainCount = takeAllAdCount;
    }

    /** 获取本局剩余广告刷新词条次数 */
    public get affixAdRerollRemainCount() {
        return this._affixAdRerollRemainCount;
    }

    /** 获取本局剩余全都要广告次数 */
    public get takeAllAdRemainCount() {
        return this._takeAllAdRemainCount;
    }

    /** 消耗一次本局广告刷新词条次数 */
    public consumeAffixAdReroll() {
        if (this._affixAdRerollRemainCount <= 0) {
            throw new Error('[CombatData] 本局广告刷新词条次数已耗尽');
        }
        this._affixAdRerollRemainCount -= 1;
    }

    /** 消耗一次本局全都要广告次数 */
    public consumeTakeAllAd() {
        if (this._takeAllAdRemainCount <= 0) {
            throw new Error('[CombatData] 本局全都要广告次数已耗尽');
        }
        this._takeAllAdRemainCount -= 1;
    }

    /** 累加本局通过战斗拾取获得的金币 */
    public addBattleGoldGain(gold: number) {
        this._battleGoldGain = this._battleGoldGain + gold;
    }

    /** 恢复本局通过战斗拾取获得的金币总数 */
    public setBattleGoldGain(gold: number) {
        this._battleGoldGain = gold;
    }

    /** 按奖励比例结算本局金币并返回本次应入账数量 */
    public settleBattleGoldGain(rewardRate: number) {
        if (this._hasBattleGoldSettled) {
            return 0;
        }
        this._hasBattleGoldSettled = true;
        this._settledBattleGoldReward = Math.round(this._battleGoldGain * rewardRate);
        return this._settledBattleGoldReward;
    }

    /** 获取本局通过战斗拾取获得的金币总数 */
    public get battleGoldGain() {
        return this._battleGoldGain;
    }

    /** 获取本局胜利结算实际发放的基础金币 */
    public get settledBattleGoldReward() {
        return this._settledBattleGoldReward;
    }

    /** 标记并判断本局关卡额外奖励是否允许结算 */
    public trySettleMapReward() {
        if (this._hasMapRewardSettled) {
            return false;
        }
        this._hasMapRewardSettled = true;
        return true;
    }

    /** 标记并判断本局关卡额外奖励是否允许双倍结算 */
    public tryDoubleMapReward() {
        if (!this._hasMapRewardSettled || this._hasMapRewardDoubled) {
            return false;
        }
        this._hasMapRewardDoubled = true;
        return true;
    }

    /** 本局已获得的彩词条编号，0 表示尚未获得 */
    private _colorAffixId: number = 0;

    /** 设置本局已获得的彩词条编号 */
    public set colorAffixId(val: number) {
        this._colorAffixId = val | 0;
    }

    /** 获取本局已获得的彩词条编号 */
    public get colorAffixId() {
        return this._colorAffixId;
    }
    /**摇杆数据*/
    private _joystickData:{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3} = {
        joystickDir:new Vec3(),
        joystickAngle:0,
        joystickRawDir:new Vec3()
    }

    /** 玩家最后一次有效移动方向 */
    private _heroLastMoveDirection: Vec3 = new Vec3(1, 0, 0);

    /**设置方向盘数据*/
    set joystickData(val:{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3}){
        this._joystickData = val;
    }
    /**获取方向盘数据*/
    get joystickData():{joystickDir:Vec3,joystickAngle:number,joystickRawDir:Vec3}{
        return this._joystickData;
    }

    /** 设置玩家最后一次有效移动方向 */
    set heroLastMoveDirection(val: Vec3) {
        this._heroLastMoveDirection.set(val);
    }
    /** 获取玩家最后一次有效移动方向 */
    get heroLastMoveDirection() {
        return this._heroLastMoveDirection;
    }

    /** 技能瞄准方向 */
    private _skillAimDirection: Vec3 = new Vec3();
    /** 设置技能瞄准方向 */
    set skillAimDirection(val: Vec3) {
        this._skillAimDirection.set(val);
    }
    /** 获取技能瞄准方向 */
    get skillAimDirection() {
        return this._skillAimDirection;
    }

    /**触摸坐标*/
    private _touchPos:Vec3 = new Vec3();
    /**设置触摸坐标*/
    set touchPos(val:Vec3) {
        this._touchPos = val;
    }
    /**获取触摸坐标*/
    get touchPos(){
        return this._touchPos;
    }
    /**选定的局内地图*/
    private _mapId:number = 1;
    /**设置选定的局内地图*/
    set mapId(val:number) {
        this._mapId = val;
    }
    /**获取选定的局内地图*/
    get mapId(){
        return this._mapId;
    }


    /**角色数据 角色状态 角色节点*/
    private _heroData:{
        stats:HeroStats,
        weapon: HeroWeapon,
        skillController: HeroSkillController,
        node:Node,
        bodyBack:Node,
        bodyFlip: Node,
        currentSkillList:number[],
        currentSkillLevelMap: Map<number, number>
    } = {
        stats:null,
        weapon: null,
        skillController: null,
        node:null,
        bodyBack:null,
        bodyFlip: null,
        currentSkillList:[],
        currentSkillLevelMap: new Map()
    };


    /**设置角色数据 角色状态 角色节点*/
    set heroData(val:{
        stats:HeroStats,
        weapon: HeroWeapon,
        skillController: HeroSkillController,
        node:Node,
        bodyBack:Node,
        bodyFlip: Node,
        currentSkillList:number[],
        currentSkillLevelMap: Map<number, number>
    }){
        this._heroData = val;
    }

    /**获取角色数据 角色状态 角色节点*/
    get heroData():{
        stats:HeroStats,
        weapon: HeroWeapon,
        skillController: HeroSkillController,
        node:Node,
        bodyBack:Node,
        bodyFlip: Node,
        currentSkillList:number[],
        currentSkillLevelMap: Map<number, number>
    }{
        return this._heroData;
    }

    /**世界根节点*/
    private _worldRoot:{mapRoot:Node,entityRoot:Node,bulletRoot:Node,effectRoot:Node,uiRoot:Node} = null;
    /**设置地图根节点*/
    set worldRoot(val:{mapRoot:Node,entityRoot:Node,bulletRoot:Node,effectRoot:Node,uiRoot:Node}){
        this._worldRoot = val;
    }
    /**获取地图根节点*/
    get worldRoot():{mapRoot:Node,entityRoot:Node,bulletRoot:Node,effectRoot:Node,uiRoot:Node}{
        return this._worldRoot;
    }

    /**通用战斗HUD*/
    private _commonBattleHUD:BattleCommon = null;
    /**设置通用战斗HUD*/
    set commonBattleHUD(val:BattleCommon){
        this._commonBattleHUD = val;
    }
    /**获取通用战斗HUD*/
    get commonBattleHUD():BattleCommon{
        return this._commonBattleHUD;
    }

    /** 战斗暂停状态管理器 */
    private _battlePauseSystem: BattlePauseSystem = null;
    /** 设置战斗暂停状态管理器 */
    public set battlePauseSystem(val: BattlePauseSystem) {
        this._battlePauseSystem = val;
    }
    /** 获取战斗暂停状态管理器 */
    public get battlePauseSystem(): BattlePauseSystem {
        return this._battlePauseSystem;
    }

    /** 战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;
    /** 设置战斗分帧调度器 */
    public set battleFrameScheduler(val: BattleFrameScheduler) {
        this._battleFrameScheduler = val;
    }
    /** 获取战斗分帧调度器 */
    public get battleFrameScheduler(): BattleFrameScheduler {
        return this._battleFrameScheduler;
    }

    /** 普通怪距离分层 AI 调度器 */
    private _enemyAiScheduler: EnemyAiScheduler = null;
    /** 设置普通怪距离分层 AI 调度器 */
    public set enemyAiScheduler(val: EnemyAiScheduler) {
        this._enemyAiScheduler = val;
    }
    /** 获取普通怪距离分层 AI 调度器 */
    public get enemyAiScheduler(): EnemyAiScheduler {
        return this._enemyAiScheduler;
    }

    /** 伤害飘字分帧系统 */
    private _damageNumberSystem: DamageNumberSystem = null;
    /** 设置伤害飘字分帧系统 */
    public set damageNumberSystem(val: DamageNumberSystem) {
        this._damageNumberSystem = val;
    }
    /** 获取伤害飘字分帧系统 */
    public get damageNumberSystem(): DamageNumberSystem {
        return this._damageNumberSystem;
    }

    /** 敌人刷怪系统 */
    private _enemySpawnSystems: EnemySpawnSystems = null;
    /** 设置敌人刷怪系统 */
    public set enemySpawnSystems(val: EnemySpawnSystems) {
        this._enemySpawnSystems = val;
    }
    /** 获取敌人刷怪系统 */
    public get enemySpawnSystems(): EnemySpawnSystems {
        return this._enemySpawnSystems;
    }
    

    /** 寻路系统 */
    private _mapPathfindingSystems:PathfindingSystems = null;
    /** 设置寻路系统 */
    public set mapPathfindingSystems(val:PathfindingSystems){ 
        this._mapPathfindingSystems = val;
    }
    /** 获取寻路系统 */
    public get mapPathfindingSystems():PathfindingSystems{
        return this._mapPathfindingSystems;
    }

    /** 玩家碰撞系统 */
    private _playerCollisionSystem: PlayerCollisionSystem = null;
    /** 设置玩家碰撞系统 */
    public set playerCollisionSystem(val: PlayerCollisionSystem) {
        this._playerCollisionSystem = val;
    }
    /** 获取玩家碰撞系统 */
    public get playerCollisionSystem(): PlayerCollisionSystem {
        return this._playerCollisionSystem;
    }

    /** 单位注册系统 */
    private _unitRegistrySystem: UnitRegistrySystem = null;
    /** 设置单位注册系统 */
    public set unitRegistrySystem(val: UnitRegistrySystem) {
        this._unitRegistrySystem = val;
    }
    /** 获取单位注册系统 */
    public get unitRegistrySystem(): UnitRegistrySystem {
        return this._unitRegistrySystem;
    }

    /** 战斗通用空间哈希系统 */
    private _battleSpatialHashSystem: BattleSpatialHashSystem = null;
    /** 设置战斗通用空间哈希系统 */
    public set battleSpatialHashSystem(val: BattleSpatialHashSystem) {
        this._battleSpatialHashSystem = val;
    }
    /** 获取战斗通用空间哈希系统 */
    public get battleSpatialHashSystem(): BattleSpatialHashSystem {
        return this._battleSpatialHashSystem;
    }

    /** 2D 排序系统 */
    private _sorting2DSystem: Sorting2DSystem = null;
    /** 设置 2D 排序系统 */
    public set sorting2DSystem(val: Sorting2DSystem) {
        this._sorting2DSystem = val;
    }
    /** 获取 2D 排序系统 */
    public get sorting2DSystem(): Sorting2DSystem {
        return this._sorting2DSystem;
    }

    /** 战斗效果执行系统 */
    private _battleEffectSystem: BattleEffectSystem = null;
    /** 设置战斗效果执行系统 */
    public set battleEffectSystem(val: BattleEffectSystem) {
        this._battleEffectSystem = val;
    }
    /** 获取战斗效果执行系统 */
    public get battleEffectSystem(): BattleEffectSystem {
        return this._battleEffectSystem;
    }

    /** 战斗状态视觉特效系统 */
    private _battleStatusVfxSystem: BattleStatusVfxSystem = null;
    /** 设置战斗状态视觉特效系统 */
    public set battleStatusVfxSystem(val: BattleStatusVfxSystem) {
        this._battleStatusVfxSystem = val;
    }
    /** 获取战斗状态视觉特效系统 */
    public get battleStatusVfxSystem(): BattleStatusVfxSystem {
        return this._battleStatusVfxSystem;
    }

    /** 物品效果入口系统 */
    private _battleItemSystem: BattleItemSystem = null;
    /** 设置物品效果入口系统 */
    public set battleItemSystem(val: BattleItemSystem) {
        this._battleItemSystem = val;
    }
    /** 获取物品效果入口系统 */
    public get battleItemSystem(): BattleItemSystem {
        return this._battleItemSystem;
    }

    /** 技能效果入口系统 */
    private _battleSkillSystem: BattleSkillSystem = null;
    /** 设置技能效果入口系统 */
    public set battleSkillSystem(val: BattleSkillSystem) {
        this._battleSkillSystem = val;
    }
    /** 获取技能效果入口系统 */
    public get battleSkillSystem(): BattleSkillSystem {
        return this._battleSkillSystem;
    }

    /** 局内游戏时间系统 */
    private _battleTimeSystem: BattleTimeSystem = null;
    /** 设置局内游戏时间系统 */
    public set battleTimeSystem(val: BattleTimeSystem) {
        this._battleTimeSystem = val;
    }
    /** 获取局内游戏时间系统 */
    public get battleTimeSystem(): BattleTimeSystem {
        return this._battleTimeSystem;
    }

    /** 战斗镜头系统 */
    private _battleCameraSystem: BattleCameraSystem = null;
    /** 设置战斗镜头系统 */
    public set battleCameraSystem(val: BattleCameraSystem) {
        this._battleCameraSystem = val;
    }
    /** 获取战斗镜头系统 */
    public get battleCameraSystem(): BattleCameraSystem {
        return this._battleCameraSystem;
    }

    /** 掉落注册系统 */
    private _dropRegistrySystem: DropRegistrySystem = null;
    /** 设置掉落注册系统 */
    public set dropRegistrySystem(val: DropRegistrySystem) {
        this._dropRegistrySystem = val;
    }
    /** 获取掉落注册系统 */
    public get dropRegistrySystem(): DropRegistrySystem {
        return this._dropRegistrySystem;
    }

    /** 当前战斗剩余时间 */
    private _battleRemainTime:number = 0;
    /** 设置当前战斗剩余时间 */
    public set battleRemainTime(val:number) {
        this._battleRemainTime = val;
    }
    /** 获取当前战斗剩余时间 */
    public get battleRemainTime():number {
        return this._battleRemainTime;
    }

    /** 本局已使用复活次数 */
    private _reviveCount: number = 0;
    /** 获取本局已使用复活次数 */
    public get reviveCount(): number {
        return this._reviveCount;
    }
    /** 增加本局已使用复活次数 */
    public addReviveCount() {
        this._reviveCount += 1;
    }

    /** 当前正在进行的关卡波次，未进入波次时为 0 */
    private _currentBattleWave: number = 0;
    /** 设置当前正在进行的关卡波次 */
    public set currentBattleWave(val: number) {
        this._currentBattleWave = val | 0;
    }
    /** 获取当前正在进行的关卡波次 */
    public get currentBattleWave(): number {
        return this._currentBattleWave;
    }

    /** 是否已经抵达 Boss 波次 */
    private _isBossWaveReached: boolean = false;
    /** 设置是否已经抵达 Boss 波次 */
    public set isBossWaveReached(val: boolean) {
        this._isBossWaveReached = val;
    }
    /** 获取是否已经抵达 Boss 波次 */
    public get isBossWaveReached(): boolean {
        return this._isBossWaveReached;
    }

    /** 当前战斗结束原因 */
    private _gameOverReason:GameOverReason = GameOverReason.NONE;
    /** 设置当前战斗结束原因 */
    public set gameOverReason(val:GameOverReason) {
        this._gameOverReason = val;
    }
    /** 获取当前战斗结束原因 */
    public get gameOverReason():GameOverReason {
        return this._gameOverReason;
    }

    /** 是否请求重置失败预警显示 */
    private _resetGameOverWarningRequested:boolean = false;
    /** 设置是否请求重置失败预警显示 */
    public set resetGameOverWarningRequested(val:boolean) {
        this._resetGameOverWarningRequested = val;
    }
    /** 获取是否请求重置失败预警显示 */
    public get resetGameOverWarningRequested():boolean {
        return this._resetGameOverWarningRequested;
    }

    /** 复活点世界坐标列表 */
    private _respawnWorldPositionList: Vec3[] = [];
    /** 设置复活点世界坐标列表 */
    public set respawnWorldPositionList(val: Vec3[]) {
        this._respawnWorldPositionList = val;
    }
    /** 获取复活点世界坐标列表 */
    public get respawnWorldPositionList(): Vec3[] {
        return this._respawnWorldPositionList;
    }

    /** 地图事件点世界坐标列表 */
    private _mapEventWorldPositionList: Vec3[] = [];
    /** 设置地图事件点世界坐标列表 */
    public set mapEventWorldPositionList(val: Vec3[]) {
        this._mapEventWorldPositionList = val;
    }
    /** 获取地图事件点世界坐标列表 */
    public get mapEventWorldPositionList(): Vec3[] {
        return this._mapEventWorldPositionList;
    }

    /** 地图掉落区域世界坐标多边形列表 */
    private _itemDropWorldPolygonList: Vec3[][] = [];
    /** 设置地图掉落区域世界坐标多边形列表 */
    public set itemDropWorldPolygonList(val: Vec3[][]) {
        this._itemDropWorldPolygonList = val;
    }
    /** 获取地图掉落区域世界坐标多边形列表 */
    public get itemDropWorldPolygonList(): Vec3[][] {
        return this._itemDropWorldPolygonList;
    }

    /** Boss 出生点世界坐标 */
    private _bossSpawnWorldPosition: Vec3 = new Vec3();
    /** 设置 Boss 出生点世界坐标 */
    public set bossSpawnWorldPosition(val: Vec3) {
        this._bossSpawnWorldPosition.set(val);
    }
    /** 获取 Boss 出生点世界坐标 */
    public get bossSpawnWorldPosition(): Vec3 {
        return this._bossSpawnWorldPosition;
    }

    /** 是否正在播放 Boss 战转场 */
    private _isBossBattleTransitionPlaying: boolean = false;
    /** 设置 Boss 战转场状态 */
    public set isBossBattleTransitionPlaying(val: boolean) {
        this._isBossBattleTransitionPlaying = val;
    }
    /** 获取 Boss 战转场状态 */
    public get isBossBattleTransitionPlaying(): boolean {
        return this._isBossBattleTransitionPlaying;
    }

    /** Boss 战活动区域世界坐标顶点列表 */
    private _bossArenaWorldPointList: Vec3[] = [];
    /** 设置 Boss 战活动区域世界坐标顶点列表 */
    public set bossArenaWorldPointList(val: Vec3[]) {
        this._bossArenaWorldPointList = val;
    }
    /** 获取 Boss 战活动区域世界坐标顶点列表 */
    public get bossArenaWorldPointList(): Vec3[] {
        return this._bossArenaWorldPointList;
    }

    /** 是否启用 Boss 战活动区域限制 */
    private _isBossArenaActive: boolean = false;
    /** 设置 Boss 战活动区域限制状态 */
    public set isBossArenaActive(val: boolean) {
        this._isBossArenaActive = val;
    }
    /** 获取 Boss 战活动区域限制状态 */
    public get isBossArenaActive(): boolean {
        return this._isBossArenaActive;
    }

    /** 是否处于 GM 靶场模式 */
    private _isTargetRangeActive: boolean = false;
    /** 设置 GM 靶场模式状态 */
    public set isTargetRangeActive(val: boolean) {
        this._isTargetRangeActive = val;
    }
    /** 获取 GM 靶场模式状态 */
    public get isTargetRangeActive(): boolean {
        return this._isTargetRangeActive;
    }

    /** 玩家死亡世界坐标 */
    private _heroDeathWorldPosition: Vec3 = new Vec3();
    /** 设置玩家死亡世界坐标 */
    public set heroDeathWorldPosition(val: Vec3) {
        this._heroDeathWorldPosition.set(val);
    }
    /** 获取玩家死亡世界坐标 */
    public get heroDeathWorldPosition(): Vec3 {
        return this._heroDeathWorldPosition;
    }

    /** 重置当前战斗运行时数据 */
    public resetBattleRuntimeState() {
        this._isBattleFlowActive = false;
        this._affixRerollRemainCount = 0;
        this._affixAdRerollRemainCount = 0;
        this._takeAllAdRemainCount = 0;
        this._battleGoldGain = 0;
        this._hasBattleGoldSettled = false;
        this._settledBattleGoldReward = 0;
        this._hasMapRewardSettled = false;
        this._hasMapRewardDoubled = false;
        this._colorAffixId = 0;
        this._heroData = {
            stats: null,
            weapon: null,
            skillController: null,
            node: null,
            bodyBack: null,
            bodyFlip: null,
            currentSkillList: [],
            currentSkillLevelMap: new Map(),
        };
        this._worldRoot = null;
        this._commonBattleHUD = null;
        this._battlePauseSystem = null;
        this._battleFrameScheduler = null;
        this._enemyAiScheduler = null;
        this._damageNumberSystem = null;
        this._enemySpawnSystems = null;
        this._mapPathfindingSystems = null;
        this._playerCollisionSystem = null;
        this._battleSpatialHashSystem = null;
        this._unitRegistrySystem = null;
        this._sorting2DSystem = null;
        this._battleEffectSystem = null;
        this._battleItemSystem = null;
        this._battleSkillSystem = null;
        this._battleTimeSystem = null;
        this._battleCameraSystem = null;
        this._dropRegistrySystem = null;
        this._battleRemainTime = 0;
        this._reviveCount = 0;
        this._currentBattleWave = 0;
        this._isBossWaveReached = false;
        this._gameOverReason = GameOverReason.NONE;
        this._resetGameOverWarningRequested = false;
        this._respawnWorldPositionList = [];
        this._mapEventWorldPositionList = [];
        this._itemDropWorldPolygonList = [];
        this._bossSpawnWorldPosition.set(0, 0, 0);
        this._isBossBattleTransitionPlaying = false;
        this._bossArenaWorldPointList = [];
        this._isBossArenaActive = false;
        this._isTargetRangeActive = false;
        this._heroDeathWorldPosition.set(0, 0, 0);
        this._heroLastMoveDirection.set(1, 0, 0);
        this._skillAimDirection.set(0, 0, 0);
        app.commonModel.battleElapsedSecond = 0;
        app.commonModel.gameStatus = false;
    }

}
