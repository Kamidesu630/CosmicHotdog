import { _decorator, Camera, Node, Vec3, view } from 'cc';
import { BaseWindow } from '../../../../framework/base/baseWindow';
import { EnemySpawnData, SpawnEnemyRuntime, SpawnStageRuntime, SpawnWaveRuntime } from './enemySpawnData';
import app from '../../../../app';
import { AppEventType } from '../../../../appEventType';
import { BattleUnitType, BattleWavePopulation } from '../unitRegistrySystem';
import type { UnitController, UnitInitData } from '../../../entity/unit/unitController';
import type { BossBrain } from '../../../entity/unit/bossBrain';
import type { BuildingController } from '../../../entity/building/buildingController';
import { BattleFrameTaskCategory } from '../battleFrameScheduler';
import type { BattleFrameScheduler } from '../battleFrameScheduler';
import type { SideQuestRules } from '../battleSideQuestSystem';
import { BattleMode } from '../../../../model/combatData';
import { applyCombatPowerCorrection, buildCombatPowerCorrection, BASE_ENEMY_SPAWN_SCALING, EnemySpawnScaling } from './enemyStageBalance';
import { ELITE_INDICATOR_ICON_PATH } from '../../ui/battleCommon/enemyWaveIndicator';
import { SummonEffect } from '../../ui/summonEffect';
import { buildClusterWaveEntries } from './monsterEcology';
import { endlessModeRules, EndlessReferenceMap } from './endlessModeRules';
const { ccclass } = _decorator;

/** GM 默认 Boss 配置编号 */
const GM_DEFAULT_BOSS_ID = 301;

/** 独立保存的 Boss 或支线精英状态，不保存普通怪物 */
export interface BattleEnemySaveState {
    /** 目标出生时的半场倍率，旧存档保持原强度。 */
    spawnScaling?: Readonly<EnemySpawnScaling>;
    /** 怪物配置编号 */
    enemyId: number;
    /** 世界坐标 */
    position: { x: number; y: number; z: number };
    /** 当前生命值 */
    hp: number;
    /** 生成时使用的基础倍率 */
    baseMultiplier: number;
    /** 当前是否已经激活仇恨 */
    hatred: boolean;
    /** 是否跳过主线 Boss 死亡结算 */
    skipBossDeathSettlement: boolean;
    /** 波次生成来源，独立生成目标没有此字段 */
    wave?: number;
    /** 来源波次内的怪物配置下标 */
    entryIndex?: number;
}

/** 已生成的 Boss 及其波次生成进度 */
export interface BattleBossSaveData {
    /** 独立无尽考核、有效战斗时间及已通过的首领阶段。 */
    endlessSchedule?: {
        /** 本局实际累计战斗秒数，暂停期间不增加。 */
        elapsedSeconds: number;
        /** 已触发的最后一次五波考核。 */
        lastWave: number;
        /** 已完成的最后一个十波阶段。 */
        completedBossWave: number;
        /** 已连续完成并上报的波数。 */
        completedWave: number;
        /** 尚未通过或仍有待生成单位的独立考核。 */
        assessments: { wave: number; eliteIds: number[]; spawnedCounts: number[] }[];
    };
    /** 无尽普通波生成进度及跨波精英快照，旧版仍保留当前波考核名单。 */
    endlessWave?: {
        /** 当前波已经抽定的精英名单，包含尚未生成和已死亡的精英。 */
        eliteIds?: number[];
        /** 当前波每个条目的已生成数量。 */
        spawnedCounts: number[];
        /** 所有独立考核中仍存活的精英。 */
        elites: BattleEnemySaveState[];
    };
    /** 主表精英独立队列及冷却，旧存档沿用当前波重开规则。 */
    eliteSchedule?: {
        /** 已到达的精英波及各条目生成进度。 */
        waves: { wave: number; spawnedCounts: number[] }[];
        /** 当前存活的主表精英。 */
        entries: BattleEnemySaveState[];
        /** 上一次实际生成的精英波。 */
        lastWave?: number;
        /** 距离允许下一批精英的剩余战斗秒数。 */
        cooldownRemaining: number;
    };
    /** 顺序模式已进入独立Boss支援，开局Boss关续局不重刷主序列。 */
    sequenceSupport?: boolean;
    /** 第一关通关精英是否已生成，用于跨普通波续局 */
    finalEliteSpawned?: boolean;
    /** 第一关仍存活的通关精英，独立保存血量及位置 */
    finalElite?: BattleEnemySaveState;
    /** 首领战程序刷怪已进行秒数，旧存档从恢复首领时重新计时 */
    supportElapsedSeconds?: number;
    /** 主表结束后已触发的支援轮数，读档继续独立种子序列。 */
    supportRound?: number;
    /** 当前仍存活的 Boss */
    entries: BattleEnemySaveState[];
    /** 已执行的 Boss 生成数量，避免恢复当前波时重复生成 */
    spawnCounts: { wave: number; entryIndex: number; count: number }[];
    /** Boss 已死亡后的结算阶段，剩余秒数在 0 至 -1 时表示第十至十一秒的收取宽限期 */
    settlement?: { remainingSeconds: number; ready: boolean };
}

/** 怪物建筑与地图阻塞判定半径，始终按怪物中心点通行 */
const ENEMY_OBSTACLE_COLLISION_RADIUS = 0;

/** 集群冲锋波出生区域沿圆周切线的长度 */
const CLUSTER_WAVE_SPAWN_LENGTH = 700;

/** 集群冲锋波出生区域朝屏幕外延伸的宽度 */
const CLUSTER_WAVE_SPAWN_DEPTH = 100;

/** 同一集群冲锋波出生点之间的最小距离 */
const CLUSTER_WAVE_MIN_SPAWN_DISTANCE = 20;

/** 集群冲锋波锁定的矩形出生区域 */
interface ClusterWaveSpawnArea {
    /** 靠近玩家一侧的长边中点 */
    innerEdgeCenter: Vec3;
    /** 从玩家指向出生区域的单位方向 */
    outwardDirection: Vec3;
    /** 本波已经使用的出生坐标 */
    spawnedPositions: Vec3[];
}

/** Boss 死亡后的全场掉落拾取倒计时时长 */
const BOSS_DEATH_SETTLEMENT_DELAY = 10;

/** Boss 死亡后触发全场掉落拾取时的剩余时间 */
const BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME = 1;

/** 激活中的单种怪物生成状态 */
interface ActiveSpawnEnemyState {
    /** 怪物运行时配置 */
    enemySpawnRuntime: SpawnEnemyRuntime;
    /** 已生成数量 */
    spawnedCount: number;
    /** 下次生成时间 */
    nextSpawnTime: number;
}

/** 激活中的波次状态 */
interface ActiveWaveState {
    /** 独立考核按所属波数锁定倍率，不受普通波进度影响。 */
    assessmentScaling?: ReturnType<typeof endlessModeRules.buildSpawnScalings>;
    /** 无尽每个集群的独立人口，混搭怪物共用同一群计数。 */
    clusterPopulations: BattleWavePopulation[];
    /** 无尽考核精英独立计数，全部死亡后才允许该次考核通过。 */
    elitePopulation?: BattleWavePopulation;
    /** 主表精英独立排队，不阻塞后续普通波。 */
    isScheduledElite?: boolean;
    /** 主表波次清场计数，附加精英也计入，循环支援不计入。 */
    mainPopulation?: BattleWavePopulation;
    /** 当前波独立剩余量，旧波和事件追加不设置。 */
    population?: BattleWavePopulation;
    /** 首领战集群同一时刻最多保留一批，避免人口满后累积 */
    isBossSupportCluster?: boolean;
    /** 首领战普通怪按实际生成时间排期，人口满时不积压补刷 */
    isBossSupportNormal?: boolean;
    /** 月升追加狼群沿用集群调度，但独立覆盖出生速度并允许额外生成 */
    isMoonriseWolfCluster?: boolean;
    /** 波次运行时配置 */
    waveRuntime: SpawnWaveRuntime;
    /** 当前波次实际开始生成时间 */
    spawnStartTime: number;
    /** 当前波次各怪物生成状态 */
    enemyStateList: ActiveSpawnEnemyState[];
    /** 集群冲锋波锁定的矩形出生区域列表 */
    clusterSpawnAreas: ClusterWaveSpawnArea[];
    /** 是否已经显示敌群来袭警告 */
    hasShownEnemyWaveWarning: boolean;
}

/** 怪物生成系统初始化数据 */
export interface EnemySpawnSystemsInitData {
    /** 地图编号 */
    mapId: number;
}

@ccclass('EnemySpawnSystems')
export class EnemySpawnSystems extends BaseWindow {
    /** 独立考核保留生成进度和精英存活计数，不阻塞普通波。 */
    private _endlessAssessmentStates: ActiveWaveState[] = [];
    /** 已触发考核的最高波号，时间和波数共用去重进度。 */
    private _endlessLastAssessmentWave = 0;
    /** 已通过的最高首领阶段，用于跳波及视野外旧怪回收。 */
    private _endlessCompletedBossWave = 0;
    /** 已上报的连续完成波数。 */
    private _endlessCompletedWave = 0;
    /** 仅在考核生成或单位死亡后检查通过条件。 */
    private _endlessAssessmentCheckPending = true;
    /** 无尽每秒最多回收八只旧普通怪，平滑释放人口。 */
    private readonly _endlessRecycleBatch = 8;
    /** 已完成阶段的旧普通怪在视野外额外保留的边距。 */
    private readonly _endlessCompletedEnemyPadding = 100;
    /** 无尽当前主波，生成完毕后仍保留剩余名额。 */
    private _endlessWaveState: ActiveWaveState = null;
    /** 无尽每次开波缓存出生倍率，生成单只怪物时不再解析数组。 */
    private _endlessSpawnScaling: ReturnType<typeof endlessModeRules.buildSpawnScalings>;
    /** 无尽开局锁定局外战力，局内词条及临时装备不改变差额修正。 */
    private _endlessHeroPower = 0;
    /** 已到达的主表精英队列，保留生成结束后的存活计数。 */
    private _eliteWaveStates: ActiveWaveState[] = [];
    /** 最近一次实际生成的精英波。 */
    private _lastEliteWaveState: ActiveWaveState = null;
    /** 最近一批精英实际出生的战斗时间。 */
    private _lastEliteSpawnTime = 0;
    /** 前一批仍存活时，精英波之间的最短战斗秒数。 */
    private readonly _eliteWaveMinInterval = 45;
    /** 当前控制下一波推进的普通波，生成结束后继续持有剩余计数。 */
    private _remainingWaveState: ActiveWaveState = null;
    /** 已实际入场的Boss及其独立支援模板。 */
    private _sequenceBossWave: SpawnWaveRuntime = null;
    /** 主表之后实际触发的支援轮数，人口阻塞不增加轮次。 */
    private _bossSupportRound = 0;
    /** 已激活主表波次的剩余名额，死亡与回收沿用单位登记计数。 */
    private _mainWavePopulations: BattleWavePopulation[] = [];
    /** 本局白天清场强制入战只触发一次。 */
    private _hasForcedDaytimeBossBattle = false;
    /** 前十关独立补刷的散怪蜘蛛批次，不参与主波推进计数。 */
    private _earlySpiderWave: ActiveWaveState = null;
    /** 下一批散怪蜘蛛允许开始的战斗时间。 */
    private _nextEarlySpiderTime = 0;
    /** 第一关最后一只配表精英已完成生成 */
    private _finalEliteSpawned = false;
    /** 首领战集群刷新间隔秒数 */
    private readonly _bossSupportClusterInterval = 30;
    /** Boss集群最小刷新间隔，开局按关卡计算后复用 */
    private _bossSupportClusterMinInterval = 10;
    /** 首领战程序刷怪已进行秒数，负数表示尚未开始 */
    private _bossSupportElapsed = -1;
    /** 下一次集群刷新的首领战秒数 */
    private _bossSupportNextClusterTime = 30;
    /** 首领战来源波次，用于续局恢复原首领而非普通怪模板 */
    private _bossSupportSourceWave: SpawnWaveRuntime = null;
    /** 本关末段普通怪模板，开始首领战后只构建一次 */
    private _bossSupportNormalWave: SpawnWaveRuntime = null;
    /** 本关末段集群模板，复用原有集群出生区域及对象池 */
    private _bossSupportClusterWave: SpawnWaveRuntime = null;
    /** 敌人生成数据 */
    private enemySpawnData: EnemySpawnData = null;

    /** 单位配置总表 */
    private _unitAllData: Record<string, UnitInitData> = {};

    /** 当前关卡刷怪运行时数据 */
    private currentStageRuntime: SpawnStageRuntime = null;

    /** 已进行战斗时间 */
    private elapsedBattleTime: number = 0;

    /** 下一个待激活波次下标 */
    private nextWaveIndex: number = 0;
    /** Boss 波次条目已经生成的数量，跨普通波保存 */
    private _bossSpawnCountMap = new Map<string, { wave: number; entryIndex: number; count: number }>();

    /** 下一个待处理清场触发波次下标 */
    private nextClearPrevWaveIndex: number = -1;

    /** 激活中的波次列表 */
    private activeWaveStateList: ActiveWaveState[] = [];

    /** 是否已完成初始化 */
    private isReady: boolean = false;
    /** 入场等待同一份初始化任务，资源加载失败时将异常传回地图。 */
    private _initTask: Promise<void> = null;

    /** 是否已刷完全部波次 */
    private isFinished: boolean = false;

    /** 是否正在处理刷怪 */
    private isProcessingSpawn: boolean = false;

    /** 是否已经触发过胜利事件 */
    private _hasTriggeredVictory: boolean = false;

    /** Boss 死亡结算延迟剩余时间 */
    private _bossDeathSettlementRemainingTime: number = 0;

    /** Boss 死亡后尚未完成拾取的掉落节点数量 */
    private _remainingBossDropCount: number = 0;

    /** Boss 死亡后的全场掉落拾取流程是否生效 */
    private _isBossDeathSettlementActive: boolean = false;

    /** Boss 死亡后的全场掉落拾取流程是否允许结算 */
    private _isBossDeathSettlementReady: boolean = false;

    /** 是否已经触发 Boss 死亡后的全场掉落拾取 */
    private _hasTriggeredBossDeathPickup: boolean = false;

    /** Boss 死亡拾取流程轮次标识 */
    private _bossDeathSettlementVersion: number = 0;

    /** 当前是否被 Boss 波次阻塞 */
    private _isBossWaveBlocked: boolean = false;

    /** 当前阻塞后续波次的 Boss 节点 */
    private _blockingBossNode: Node = null;

    /** 玩家世界坐标缓存 */
    private heroWorldPosition: Vec3 = new Vec3();

    /** 临时生成世界坐标缓存 */
    private spawnWorldPosition: Vec3 = new Vec3();

    /** 战斗主相机 */
    private _mainCamera: Camera = null;

    /** 可视范围外最小额外边距 */
    private spawnOutsidePadding: number = 200;
    /** Boss 在相机可视长边长度之外额外增加的出生距离 */
    private _bossSpawnOutsidePadding: number = 1000;
    /** 普通怪回收范围在相机可视长边一半之外的额外边距 */
    private readonly _enemyRecycleOutsidePadding: number = 1000;
    /** 普通怪超距回收检查间隔，单位为秒 */
    private readonly _enemyRecycleInterval: number = 1;
    /** 普通怪超距回收检查累计时间 */
    private _enemyRecycleElapsed: number = 0;

    /** 单帧单只怪物找点最大尝试次数 */
    private readonly _spawnPositionTryCountPerFrame: number = 8;

    /** 当前是否处于暂停状态 */
    private _isPaused: boolean = false;

    /** GM 清空小怪后是否暂停关卡波次生成 */
    private _isWaveSpawnPausedByGm = false;

    /** 是否已经注册暂停事件 */
    private _isPauseListenerRegistered: boolean = false;

    /** 注册时绑定的战斗分帧调度器 */
    private _battleFrameScheduler: BattleFrameScheduler = null;

    /** 怪物数量日志累计时间 */
    private _enemyCountLogElapsed: number = 0;

    /** 场上敌人数量上限 */
    private _enemyMaxCount: number = 0;
    /** 异步取池中已预留的人口，防止并发召唤越过上限 */
    private _pendingEnemySpawnCount = 0;

    /** GM 按升序测试的全部怪物编号 */
    private _targetRangeEnemyIdList: number[] = [];

    /** 靶场怪物批量生成任务 */
    private _targetRangeEnemySpawnTask: Promise<void> = null;
    /** GM 当前怪物波次下标 */
    private _gmEnemyWaveIndex = 0;
    /** GM 本波已经生成的怪物数量 */
    private _gmEnemySpawnedCount = 0;
    /** GM 本波尚未死亡的目标，死亡事件按节点移除 */
    private readonly _gmEnemyAliveNodes = new Set<Node>();
    /** GM 连续点击及异步生成的操作轮次 */
    private _gmEnemySequenceVersion = 0;

    /** 当前是否为普通怪靶场 */
    private _isEnemyTargetRangeActive: boolean = false;

    /** 按主表已进入的波次划分半场，奇数波时上半场多一波，附加支援不增加总波数。 */
    private get isFirstHalf() {
        return this.nextWaveIndex <= Math.ceil(this.currentStageRuntime.waveList.length * 0.5);
    }

    /** 当前关卡是否已达到彩词条解锁波次 */
    public get isColorAffixAvailable() {
        if (this.currentStageRuntime === null) {
            return false;
        }
        const totalWaveCount = this.currentStageRuntime.waveList.length;
        if (totalWaveCount <= 0) {
            throw new Error('[EnemySpawnSystems] 当前关卡波次列表为空');
        }
        return this.nextWaveIndex >= Math.ceil(totalWaveCount * 0.7);
    }

    constructor() {
        super();
    }

    public initUI(data: EnemySpawnSystemsInitData) {
        super.initUI();
        this.addListener(data);
    }

    public addListener(data: EnemySpawnSystemsInitData) {
        this._registerPauseListener();
        this._battleFrameScheduler = app.combatData.battleFrameScheduler;
        this._battleFrameScheduler.registerTask(BattleFrameTaskCategory.SPAWN, this);
        this._initTask = this.initSpawnSystems(data);
    }

    /** 注册暂停事件 */
    private _registerPauseListener() {
        this._isPaused = !app.commonModel.gameStatus;
        if (this._isPauseListenerRegistered) {
            return;
        }

        app.notification.on(AppEventType.GAME_PAUSE, this._onGamePause, this);
        app.notification.on(AppEventType.GAME_START, this._onGameStart, this);
        app.notification.on(AppEventType.BOSS_DEAD_EVENT, this._onBossDead, this);
        app.notification.on(AppEventType.ENEMY_DEAD_EVENT, this.onGmSequenceEnemyDead, this);
        app.notification.on(AppEventType.ENEMY_DEAD_EVENT, this.onEndlessEnemyDead, this);
        app.notification.on(AppEventType.BOSS_DROP_PICKUP_FINISHED_EVENT, this._onBossDropPickupFinished, this);
        this._isPauseListenerRegistered = true;
    }

    /** 游戏暂停 */
    private _onGamePause() {
        this._isPaused = true;
    }

    /** 游戏恢复 */
    private _onGameStart() {
        this._isPaused = false;
    }

    /** 单位死亡后按需检查无尽考核，不逐帧扫描存活首领。 */
    private onEndlessEnemyDead() {
        if (app.combatData.battleMode === BattleMode.ENDLESS) this._endlessAssessmentCheckPending = true;
    }

    /** Boss 死亡后开启掉落拾取倒计时 */
    private _onBossDead(deathDropCount: number, isFinalElite = false) {
        app.combatData.commonBattleHUD.recordMainQuestBossKilled(isFinalElite);
        this._bossDeathSettlementVersion += 1;
        this._bossDeathSettlementRemainingTime = BOSS_DEATH_SETTLEMENT_DELAY;
        this._remainingBossDropCount = deathDropCount;
        this._isBossDeathSettlementActive = true;
        this._isBossDeathSettlementReady = false;
        this._hasTriggeredBossDeathPickup = false;
        app.combatData.commonBattleHUD.refreshBossSettlementCountdown(this._bossDeathSettlementRemainingTime);
        if (this._remainingBossDropCount <= 0 && !app.combatData.dropRegistrySystem.hasPendingBossPickup) {
            /** 当前死亡流程版本，旧的跨帧回调不能结束下一轮。 */
            const settlementVersion = this._bossDeathSettlementVersion;
            this.scheduleOnce(() => {
                if (this._remainingBossDropCount <= 0 && !app.combatData.dropRegistrySystem.hasPendingBossPickup) {
                    this.finishBossDeathSettlementWait(settlementVersion);
                }
            }, 0);
        }
    }

    /** Boss 掉落完成拾取后检查是否可以提前结算 */
    private _onBossDropPickupFinished() {
        if (!this._isBossDeathSettlementActive) {
            return;
        }
        this._remainingBossDropCount -= 1;
        if (this._remainingBossDropCount <= 0 && !app.combatData.dropRegistrySystem.hasPendingBossPickup) {
            this.finishBossDeathSettlementWait(this._bossDeathSettlementVersion);
        }
    }

    /** 初始化生成系统 */
    private async initSpawnSystems(data: EnemySpawnSystemsInitData) {
        this.enemySpawnData = new EnemySpawnData();
        this.enemySpawnData.initUI(data.mapId);

        this._mainCamera = app.combatData.heroData.node.getChildByName('mainCamera').getComponent(Camera);
        this._unitAllData = app.dataConfig.getTable('unitData');
        // 城市首关本局外观，精英和首领沿用原池键，预热、补刷和读档共用。
        if (app.combatData.useCityRifle) {
            this._unitAllData = {
                ...this._unitAllData,
                110: { ...this._unitAllData[110], key: 'city_zombie_110', name: '普通感染者', prefab: 'enemy/cityZombie/prefab/enemy' },
                201: { ...this._unitAllData[201], prefab: 'enemy/cityCarrier201/prefab/enemy' },
                301: { ...this._unitAllData[301], prefab: 'cityRed301/prefab/enemy' },
            };
        }
        this.currentStageRuntime = this.enemySpawnData.getCurrentStageRuntime();
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            this._endlessHeroPower = app.heroDataSystem.getHeroPower(app.userModel.useHeroId).totalPower;
        }
        if (app.combatData.battleMode === BattleMode.NORMAL && data.mapId > 0) {
            /** 只读取局外账号养成，不把局内词条和临时装备计入难度。 */
            const heroPower = app.heroDataSystem.getHeroPower(app.userModel.useHeroId).totalPower;
            /** 本次开局固定的生命与攻击修正。 */
            const correction = buildCombatPowerCorrection(this.currentStageRuntime.recommendedPower, heroPower);
            for (const key of ['firstHalfScaling', 'firstHalfEliteScaling', 'firstHalfBossScaling', 'secondHalfScaling',
                'secondHalfNormalScaling', 'secondHalfClusterScaling', 'secondHalfClusterWolfScaling',
                'secondHalfEliteScaling', 'secondHalfBossScaling'] as const) {
                this.currentStageRuntime[key] = applyCombatPowerCorrection(this.currentStageRuntime[key], correction);
            }
        }
        this._enemyMaxCount = this.currentStageRuntime.enemyMaxCount;
        await this.loadObjectPool();
        this.resetWaveState();
        if (app.combatData.battleMode === BattleMode.ENDLESS) this.setEndlessWave(1);
        this.isReady = true;
    }

    /** 等待生成系统准备完成 */
    public async waitUntilReady() {
        if (!this._initTask) throw new Error('生成系统尚未开始初始化');
        await this._initTask;
    }

    /** 获取用于局内存档的当前波次进度 */
    public getSaveWaveProgress() {
        if (!this.isReady) {
            throw new Error('[EnemySpawnSystems] 刷怪系统尚未就绪，无法获取存档波次');
        }
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            return { wave: this.currentStageRuntime.waveList[0].wave, isBossWave: this.currentStageRuntime.waveList[0].bossWave };
        }
        if (this.currentStageRuntime.advanceByRemaining && this._remainingWaveState !== null
            && this._remainingWaveState.isBossSupportCluster && this._sequenceBossWave !== null) {
            return { wave: this._sequenceBossWave.wave, isBossWave: true };
        }
        if (this._bossSupportSourceWave !== null) {
            return { wave: this._bossSupportSourceWave.wave, isBossWave: true };
        }
        const latestWaveIndex = Math.max(0, this.nextWaveIndex - 1);
        const waveRuntime = this.currentStageRuntime.waveList[latestWaveIndex];
        if (waveRuntime === undefined) {
            throw new Error(`[EnemySpawnSystems] 当前存档波次不存在: index=${latestWaveIndex}`);
        }
        return {
            wave: waveRuntime.wave,
            isBossWave: waveRuntime.bossWave,
        };
    }

    /** 按局内存档指定波次重开战斗 */
    public async resumeFromSaveWave(wave: number, isBossWave: boolean, bosses?: BattleBossSaveData) {
        if (!this.isReady) {
            throw new Error('[EnemySpawnSystems] 刷怪系统尚未就绪，无法恢复局内进度');
        }
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            await this.resumeEndlessWave(wave, isBossWave, bosses);
            return;
        }
        this.validateSaveWave(wave, isBossWave);
        const waveRuntime = this.currentStageRuntime.waveMap.get(wave) as SpawnWaveRuntime;
        const waveIndex = this.currentStageRuntime.waveList.indexOf(waveRuntime);
        /** 普通关卡同一时刻触发的波次共同重开，避免末尾 Boss 波覆盖小怪波。 */
        let restartWaveIndex = waveIndex;
        if (app.combatData.battleMode === BattleMode.NORMAL) {
            while (restartWaveIndex > 0
                && this.currentStageRuntime.waveList[restartWaveIndex - 1].startTime === waveRuntime.startTime) {
                restartWaveIndex -= 1;
            }
        }
        this.resetWaveState();
        if (bosses !== undefined) {
            if (bosses.supportRound !== undefined) this._bossSupportRound = bosses.supportRound;
            this._finalEliteSpawned = bosses.finalEliteSpawned === true;
            for (const progress of bosses.spawnCounts) {
                this._bossSpawnCountMap.set(`${progress.wave}:${progress.entryIndex}`, { ...progress });
            }
        }
        this.elapsedBattleTime = waveRuntime.startTime;
        if (bosses !== undefined && bosses.entries.length > 0) {
            // 激活恢复波次前确定Boss阶段，使群怪减半规则在续局时一致。
            app.combatData.isBossWaveReached = true;
            if (this.currentStageRuntime.advanceByRemaining) {
                /** 先确定已恢复的首领模板，再按Boss阶段数量重建当前群怪。 */
                const source = this.currentStageRuntime.waveList.find(value => value.bossWave && bosses.entries.some(entry => entry.wave === value.wave));
                if (source !== undefined) this._sequenceBossWave = source;
            }
        }
        this.nextWaveIndex = waveIndex + 1;
        for (let i = restartWaveIndex; i <= waveIndex
            && !(this.currentStageRuntime.advanceByRemaining && bosses !== undefined && bosses.sequenceSupport === true); i++) {
            /** 恢复波次重新建立独立计数，不把原场其他怪物算入当前波。 */
            const state = this.currentStageRuntime.advanceByRemaining
                ? this.buildSequenceWaveState(this.currentStageRuntime.waveList[i]) : this.buildActiveWaveState(this.currentStageRuntime.waveList[i]);
            this.activeWaveStateList.push(state);
            if (this.currentStageRuntime.advanceByRemaining && state.population !== undefined) this._remainingWaveState = state;
        }
        if (this.currentStageRuntime.advanceByRemaining && bosses !== undefined && bosses.sequenceSupport === true) {
            this.nextWaveIndex = this.currentStageRuntime.waveList.length;
            this._sequenceBossWave = waveRuntime;
            /** 当前支援重开同一轮种子，既有旧存档没有轮次时从首轮支援恢复。 */
            this._bossSupportRound = Math.max(0, this._bossSupportRound - 1);
            /** 恢复同一批各组物种和伴随，下一批再推进种子。 */
            const supportState: ActiveWaveState = this.buildActiveWaveState(waveRuntime.bossSupportWave);
            supportState.isBossSupportCluster = true;
            this.activeWaveStateList.push(supportState);
            this._remainingWaveState = supportState;
        }
        if (this.currentStageRuntime.advanceByRemaining && bosses !== undefined && bosses.eliteSchedule !== undefined) {
            /** 当前波重开产生的精英状态由独立队列存档替换，防止重复生成。 */
            const replacedPopulations = new Set(this._eliteWaveStates.map(state => state.mainPopulation));
            this.activeWaveStateList = this.activeWaveStateList.filter(state => !state.isScheduledElite);
            this._mainWavePopulations = this._mainWavePopulations.filter(population => !replacedPopulations.has(population));
            this._eliteWaveStates = [];
            for (const progress of bosses.eliteSchedule.waves) {
                /** 恢复每批未生成名额及仍存活精英的独立计数。 */
                const state = this.buildActiveWaveState(this.currentStageRuntime.waveMap.get(progress.wave));
                state.enemyStateList.forEach((entry, index) => { entry.spawnedCount = progress.spawnedCounts[index]; });
                state.mainPopulation.remaining = state.enemyStateList.reduce((sum, entry) => sum
                    + entry.enemySpawnRuntime.count - entry.spawnedCount, 0)
                    + bosses.eliteSchedule.entries.filter(entry => entry.wave === progress.wave).length;
                if (!this.isWaveFinished(state)) this.activeWaveStateList.push(state);
                if (progress.wave === bosses.eliteSchedule.lastWave) this._lastEliteWaveState = state;
            }
            this._lastEliteSpawnTime = this.elapsedBattleTime - this._eliteWaveMinInterval + bosses.eliteSchedule.cooldownRemaining;
        }
        app.combatData.currentBattleWave = waveRuntime.wave;
        if (bosses !== undefined) {
            if (bosses.settlement !== undefined) {
                this._bossDeathSettlementRemainingTime = bosses.settlement.remainingSeconds;
                this._isBossDeathSettlementReady = bosses.settlement.ready;
                this._isBossDeathSettlementActive = !bosses.settlement.ready;
                app.combatData.commonBattleHUD.activateNightBossQuest();
                app.combatData.commonBattleHUD.recordMainQuestBossKilled(app.combatData.mapId === 1 && !this.currentStageRuntime.advanceByRemaining);
                app.combatData.commonBattleHUD.refreshBossSettlementCountdown(bosses.settlement.ready ? -1 : Math.max(0, bosses.settlement.remainingSeconds));
            }
            /** 已恢复过待生成 Boss 的来源波次 */
            const pendingBossWaves = new Set<number>();
            for (const progress of bosses.spawnCounts) {
                /** 当前生成进度的来源波次 */
                const sourceWave = this.currentStageRuntime.waveMap.get(progress.wave) as SpawnWaveRuntime;
                if (this.currentStageRuntime.waveList.indexOf(sourceWave) < restartWaveIndex
                    && progress.count < sourceWave.enemySpawnList[progress.entryIndex].count
                    && !pendingBossWaves.has(progress.wave)) {
                    /** 只续生成前置波尚未生成的 Boss，不重开前置普通怪 */
                    const pendingState = this.buildActiveWaveState(sourceWave);
                    for (const state of pendingState.enemyStateList) {
                        if (this._unitAllData[String(state.enemySpawnRuntime.enemyId)].unitType !== 'boss') {
                            state.spawnedCount = state.enemySpawnRuntime.count;
                        }
                    }
                    this.activeWaveStateList.push(pendingState);
                    pendingBossWaves.add(progress.wave);
                }
            }
            for (const entry of bosses.entries) {
                /** 恢复后的 Boss 节点 */
                const bossNode = await this.restoreSavedEnemy(entry);
                if (entry.wave !== undefined) {
                    /** Boss 的原始来源波次，表现按当前仇恨恢复 */
                    const bossWave = this.currentStageRuntime.waveMap.get(entry.wave) as SpawnWaveRuntime;
                    await this.tryBlockByBossWave({ ...bossWave, hatred: entry.hatred }, bossNode);
                }
            }
            if (bosses.finalElite !== undefined) {
                await this.restoreSavedEnemy(bosses.finalElite);
            }
            if (this.currentStageRuntime.advanceByRemaining && bosses.eliteSchedule !== undefined) {
                for (const entry of bosses.eliteSchedule.entries) {
                    /** 将恢复精英的死亡扣数绑定回原队列。 */
                    const state = this._eliteWaveStates.find(value => value.waveRuntime.wave === entry.wave);
                    await this.restoreSavedEnemy(entry, state.mainPopulation);
                }
            }
            if (bosses.supportElapsedSeconds !== undefined && this.currentStageRuntime.clusterInterval === undefined) {
                this._bossSupportElapsed = bosses.supportElapsedSeconds;
                this._bossSupportSourceWave = waveRuntime;
            }
            if (this._bossSupportElapsed >= 0) {
                this.initBossSupportWaves();
            }
        }
        if (app.combatData.battleMode === BattleMode.NORMAL && app.combatData.mapId === 1 && !this.currentStageRuntime.advanceByRemaining
            && !this._finalEliteSpawned && !app.combatData.isEnemyRetreating) {
            /** 旧存档没有独立精英状态，推进到后续普通波时补回必要胜利目标 */
            const target = this.currentStageRuntime.finalEliteTarget;
            /** 通关精英所属波次 */
            const targetWave = this.currentStageRuntime.waveMap.get(target.wave);
            if (targetWave.startTime < waveRuntime.startTime) {
                /** 只补目标条目，不重新刷前置普通怪或其他精英 */
                const targetState = this.buildActiveWaveState(targetWave);
                targetState.enemyStateList.forEach((state, index) => {
                    if (index !== target.entryIndex) state.spawnedCount = state.enemySpawnRuntime.count;
                });
                this.activeWaveStateList.push(targetState);
            }
        }
    }

    /** 读取一个目标的独立存档状态 */
    public getEnemySaveState(controller: UnitController): BattleEnemySaveState {
        /** 目标当前世界坐标 */
        const position = controller.node.worldPosition;
        return {
            enemyId: controller.unitData.battleEnemyId,
            position: { x: position.x, y: position.y, z: position.z },
            hp: controller.unitStats.currentHp,
            baseMultiplier: controller.originalBaseMultiplier,
            spawnScaling: controller.unitData.spawnScaling,
            hatred: controller.getSaveHatred(),
            skipBossDeathSettlement: controller.unitData.skipBossDeathSettlement === true,
            wave: controller.unitData.battleSpawnWave,
            entryIndex: controller.unitData.battleSpawnEntryIndex,
        };
    }

    /** 按需扫描场上 Boss，不增加逐帧存档工作 */
    public getBossSaveData(): BattleBossSaveData {
        /** 当前存活 Boss 的必要状态 */
        const entries: BattleEnemySaveState[] = [];
        /** 主表精英存活快照，与支线和首领分别保存。 */
        const eliteEntries: BattleEnemySaveState[] = [];
        /** 第一关通关精英独立记录，不混入首领生成进度 */
        let finalElite: BattleEnemySaveState;
        for (const runtime of app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY)) {
            /** 当前敌方单位控制器 */
            const controller = runtime.controller as UnitController;
            if (controller.unitData.unitType === 'boss' && controller.unitStats.currentHp > 0) {
                entries.push(this.getEnemySaveState(controller));
            }
            if (controller.unitData.isStageVictoryElite === true && controller.unitStats.currentHp > 0) {
                finalElite = this.getEnemySaveState(controller);
            }
            if (this.currentStageRuntime.advanceByRemaining && controller.unitData.unitType === 'elites'
                && controller.unitStats.currentHp > 0
                && this._eliteWaveStates.some(state => state.waveRuntime.wave === controller.unitData.battleSpawnWave)) {
                eliteEntries.push(this.getEnemySaveState(controller));
            }
            if (app.combatData.battleMode === BattleMode.ENDLESS && controller.unitData.unitType === 'elites'
                && controller.unitStats.currentHp > 0 && this._endlessAssessmentStates.some(state =>
                    state.waveRuntime.wave === controller.unitData.battleSpawnWave)) {
                eliteEntries.push(this.getEnemySaveState(controller));
            }
        }
        return {
            endlessSchedule: app.combatData.battleMode === BattleMode.ENDLESS ? {
                elapsedSeconds: this.elapsedBattleTime,
                lastWave: this._endlessLastAssessmentWave,
                completedBossWave: this._endlessCompletedBossWave,
                completedWave: this._endlessCompletedWave,
                assessments: this._endlessAssessmentStates.map(state => ({ wave: state.waveRuntime.wave,
                    eliteIds: state.waveRuntime.enemySpawnList.filter(entry => this._unitAllData[String(entry.enemyId)].unitType === 'elites')
                        .map(entry => entry.enemyId),
                    spawnedCounts: state.enemyStateList.map(entry => entry.spawnedCount) })),
            } : undefined,
            endlessWave: app.combatData.battleMode === BattleMode.ENDLESS
                ? { eliteIds: this.currentStageRuntime.waveList[0].enemySpawnList
                    .filter(entry => this._unitAllData[String(entry.enemyId)].unitType === 'elites').map(entry => entry.enemyId),
                    spawnedCounts: this._endlessWaveState === null ? this.currentStageRuntime.waveList[0].enemySpawnList.map(() => 0)
                    : this._endlessWaveState.enemyStateList.map(entry => entry.spawnedCount), elites: eliteEntries } : undefined,
            eliteSchedule: this.currentStageRuntime.advanceByRemaining ? {
                waves: this._eliteWaveStates.map(state => ({ wave: state.waveRuntime.wave,
                    spawnedCounts: state.enemyStateList.map(entry => entry.spawnedCount) })),
                entries: eliteEntries,
                lastWave: this._lastEliteWaveState === null ? undefined : this._lastEliteWaveState.waveRuntime.wave,
                cooldownRemaining: this._lastEliteWaveState === null ? 0
                    : Math.max(0, this._eliteWaveMinInterval - (this.elapsedBattleTime - this._lastEliteSpawnTime)),
            } : undefined,
            sequenceSupport: this.currentStageRuntime.advanceByRemaining && this._remainingWaveState !== null
                && this._remainingWaveState.isBossSupportCluster === true ? true : undefined,
            entries,
            finalEliteSpawned: this._finalEliteSpawned || finalElite !== undefined,
            finalElite,
            supportElapsedSeconds: this._bossSupportElapsed >= 0 ? this._bossSupportElapsed : undefined,
            supportRound: this._bossSupportRound,
            spawnCounts: Array.from(this._bossSpawnCountMap.values(), progress => ({ ...progress })),
            settlement: this._isBossDeathSettlementActive || this._isBossDeathSettlementReady
                ? { remainingSeconds: this._bossDeathSettlementRemainingTime, ready: this._isBossDeathSettlementReady }
                : undefined,
        };
    }

    /** 从存档坐标生成独立目标并恢复生命值 */
    public async restoreSavedEnemy(entry: BattleEnemySaveState, wavePopulation?: BattleWavePopulation) {
        await this.ensureEnemyPoolLoaded(entry.enemyId);
        /** 存档目标世界坐标 */
        const position = new Vec3(entry.position.x, entry.position.y, entry.position.z);
        /** 恢复后的目标节点 */
        const node = await this.spawnEnemyByInitData(entry.enemyId, position, entry.baseMultiplier, {
            wavePopulation,
            spawnScaling: entry.spawnScaling === undefined ? BASE_ENEMY_SPAWN_SCALING : entry.spawnScaling,
            hatred: entry.hatred,
            skipBossDeathSettlement: entry.skipBossDeathSettlement,
            battleSpawnWave: entry.wave,
            battleSpawnEntryIndex: entry.entryIndex,
            isStageVictoryElite: app.combatData.battleMode === BattleMode.NORMAL && app.combatData.mapId === 1 && !this.currentStageRuntime.advanceByRemaining
                && this.currentStageRuntime.finalEliteTarget.wave === entry.wave
                && this.currentStageRuntime.finalEliteTarget.entryIndex === entry.entryIndex,
        });
        /** 恢复后的目标控制器 */
        const controller = app.combatData.unitRegistrySystem.getUnitByNode(node).controller as UnitController;
        controller.unitStats.currentHp = entry.hp;
        return node;
    }

    /** 校验局内存档波次 */
    public validateSaveWave(wave: number, isBossWave: boolean) {
        const waveRuntime = this.currentStageRuntime.waveMap.get(wave);
        if (waveRuntime === undefined) {
            throw new Error(`[EnemySpawnSystems] 存档波次不存在: wave=${wave}`);
        }
        if (waveRuntime.bossWave !== isBossWave) {
            throw new Error(`[EnemySpawnSystems] 存档波次类型不匹配: wave=${wave}`);
        }
    }

    /** 预加载怪物对象池 */
    public async loadObjectPool() {
        const enemyIdList = this.enemySpawnData.getCurrentStageEnemyIdList();
        const enemyWarmupCountMap = this.enemySpawnData.getCurrentStageWarmupCountByEnemyId();
        const loadTaskList: Promise<void>[] = [];
        // 白天地图即使常规波次没有狼，也在入场阶段准备月升狼群资源。
        if (app.combatData.battleMode === BattleMode.NORMAL
            && app.dataConfig.getTable('mapData')[String(app.combatData.mapId)].daytime
            && !enemyIdList.includes(101)) {
            loadTaskList.push(this.ensureEnemyPoolLoaded(101));
        }

        for (let i = 0; i < enemyIdList.length; i++) {
            const enemyId = enemyIdList[i];
            const unitData = this._unitAllData[String(enemyId)];
            /** 减半后的怪物初始预热数量，后续由对象池按需扩容 */
            const warmCount = Math.ceil(Math.min(enemyWarmupCountMap.get(enemyId) || 0, this._enemyMaxCount) * 0.5);
            loadTaskList.push(
                app.objectPoolManager.registerConfigByPath(
                    String(unitData.key),
                    String(unitData.prefab),
                    warmCount,
                    100,
                    String(unitData.bundle),
                    'UnitController',
                )
            );
        }

        await Promise.all(loadTaskList);
    }

    /** 重置关卡波次状态 */
    private resetWaveState() {
        this._endlessAssessmentStates = [];
        this._endlessLastAssessmentWave = 0;
        this._endlessCompletedBossWave = 0;
        this._endlessCompletedWave = 0;
        this._endlessAssessmentCheckPending = true;
        this._endlessWaveState = null;
        this._eliteWaveStates = [];
        this._lastEliteWaveState = null;
        this._lastEliteSpawnTime = 0;
        /** 第一关10秒、第二十五关5秒、第五十关起0秒，区间内线性递减。 */
        const mapId = app.combatData.mapId;
        this._bossSupportClusterMinInterval = mapId <= 25
            ? 10 - Math.max(0, mapId - 1) * 5 / 24
            : Math.max(0, (50 - mapId) / 5);
        this._remainingWaveState = null;
        this._sequenceBossWave = null;
        this._bossSupportRound = 0;
        this._mainWavePopulations = [];
        this._hasForcedDaytimeBossBattle = false;
        this._earlySpiderWave = null;
        this._nextEarlySpiderTime = 0;
        this._finalEliteSpawned = false;
        this._bossSupportElapsed = -1;
        this._bossSupportNextClusterTime = this._bossSupportClusterInterval;
        this._bossSupportSourceWave = null;
        this._bossSupportNormalWave = null;
        this._bossSupportClusterWave = null;
        this._isWaveSpawnPausedByGm = false;
        this._bossSpawnCountMap.clear();
        this.resetBossDeathSettlementState();
        this.elapsedBattleTime = 0;
        this.nextWaveIndex = 0;
        this.nextClearPrevWaveIndex = -1;
        this.activeWaveStateList = [];
        this.isFinished = false;
        this.isProcessingSpawn = false;
        this._hasTriggeredVictory = false;
        this._enemyCountLogElapsed = 0;
        this._enemyRecycleElapsed = 0;
        this._isBossWaveBlocked = false;
        this._blockingBossNode = null;
        this._isEnemyTargetRangeActive = false;
    }

    /** 执行一次怪物生成分帧任务 */
    public processFrameTask(deltaTime: number) {
        if (app.combatData.mapId === 0) return;
        // 日出退散阶段停止新增波次与首领入场表现。
        if (app.combatData.isSunriseVictoryPending) return;
        if (!this.isReady || this._isPaused || !app.commonModel.gameStatus) {
            return;
        }
        if (!app.combatData.heroData.node) {
            return;
        }

        this.recycleDistantEnemies(deltaTime);
        this.updateBossDeathSettlementDelay(deltaTime);
        this.updateEnemyCountLog(deltaTime);
        if (this._isEnemyTargetRangeActive) {
            if (this._targetRangeEnemySpawnTask === null && this._gmEnemyWaveIndex < this._targetRangeEnemyIdList.length
                && (this._gmEnemySpawnedCount < 2 || this._gmEnemyAliveNodes.size === 0)) {
                this._targetRangeEnemySpawnTask = this.processGmEnemySequence().catch(error => {
                    this._targetRangeEnemyIdList.length = 0;
                    console.error('[EnemySpawnSystems] GM怪物逐波测试生成失败', error);
                }).finally(() => { this._targetRangeEnemySpawnTask = null; });
            }
            return;
        }
        this.updateBossWaveBlockState();
        this.checkVictoryCondition();
        // Boss胜利后只推进掉落结算，停止后续波次生成。
        if (app.combatData.isEnemyRetreating) return;
        if (this.isFinished) {
            return;
        }
        if (this._isWaveSpawnPausedByGm) {
            return;
        }
        this.elapsedBattleTime += deltaTime;
        if (this._bossSupportElapsed >= 0) {
            // 首领入场表现跨帧完成后才构建模板，此前不推进程序刷怪。
            if (this._bossSupportNormalWave !== null) this.updateBossSupportWaves(deltaTime);
        } else {
            this.activateReadyWaveList();
            if (this.currentStageRuntime.clusterInterval !== undefined) this.updateBossSupportWaves(deltaTime);
        }
        if (this.isProcessingSpawn) {
            return;
        }
        // 暂停首波结束后的额外散怪蜘蛛刷新。
        this.processActiveWaveList();
    }

    /** 前十关开场散怪结束后每秒补一只蜘蛛，人口阻塞时不积压批次。 */
    private updateEarlySpiderWave() {
        if (app.combatData.battleMode !== BattleMode.NORMAL || app.combatData.mapId < 1 || app.combatData.mapId > 10
            || this.elapsedBattleTime < this._nextEarlySpiderTime || this.hasReachedEnemyMaxCount()
            || (this._earlySpiderWave !== null && !this.isWaveFinished(this._earlySpiderWave))) return;
        /** 沿用本关开局散怪的基础强度，独立追加不改动主表。 */
        const scatter = this.currentStageRuntime.waveList.find(wave => !wave.bossWave && !wave.isClusterWave && wave.duration > 0);
        if (this.elapsedBattleTime < scatter.startTime + scatter.duration) return;
        this._earlySpiderWave = this.buildActiveWaveState({
            wave: 0, startTime: this.elapsedBattleTime, duration: 1, baseMultiplier: scatter.baseMultiplier,
            enemySpawnList: [{ enemyId: 110, count: 1, spawnInterval: 1 }], totalCount: 1,
            bossWave: false, hatred: scatter.hatred, clearPrevEnemy: false, isClusterWave: false, clusterCount: 0,
        });
        this._nextEarlySpiderTime = this.elapsedBattleTime + 1;
        this.activeWaveStateList.push(this._earlySpiderWave);
    }

    /** 低频回收超距普通怪，同步释放单位人口及战斗调度 */
    private recycleDistantEnemies(deltaTime: number) {
        this._enemyRecycleElapsed += deltaTime;
        if (this._enemyRecycleElapsed < this._enemyRecycleInterval) {
            return;
        }
        this._enemyRecycleElapsed %= this._enemyRecycleInterval;
        /** 普通怪回收距离 */
        const recycleDistance = this.getCameraVisibleHalfLongSide() + this._enemyRecycleOutsidePadding;
        /** 普通怪回收距离平方，避免逐只开方 */
        const recycleDistanceSq = recycleDistance * recycleDistance;
        /** 已完成阶段的旧怪回收阈值每轮只计算一次。 */
        const completedRecycleDistanceSq = Math.pow(this.getCameraVisibleHalfLongSide() + this._endlessCompletedEnemyPadding, 2);
        /** 当前单位注册系统 */
        const registry = app.combatData.unitRegistrySystem;
        registry.getUnitWorldPositionByNode(app.combatData.heroData.node, this.heroWorldPosition);
        /** 当前敌方单位快照，允许遍历期间回收 */
        const enemies = registry.getUnitsByType(BattleUnitType.ENEMY);
        /** 无尽回收分批执行，避免一次性清空远处人口。 */
        let recycledCount = 0;
        for (const enemy of enemies) {
            /** 当前敌方单位控制器 */
            const controller = enemy.controller as UnitController;
            if (controller.unitType !== 'enemy') {
                continue;
            }
            registry.getUnitWorldPositionByNode(enemy.node, this.spawnWorldPosition);
            /** 怪物与玩家的横向距离 */
            const offsetX = this.spawnWorldPosition.x - this.heroWorldPosition.x;
            /** 怪物与玩家的纵向距离 */
            const offsetY = this.spawnWorldPosition.y - this.heroWorldPosition.y;
            /** 已通过阶段的旧普通怪在离开视野后即可回收，新增怪仍沿用远距阈值。 */
            const isCompletedEndlessEnemy = app.combatData.battleMode === BattleMode.ENDLESS
                && controller.unitData.battleSpawnWave <= this._endlessCompletedBossWave;
            /** 旧怪额外保留一百单位边距，避免视野边缘突然消失。 */
            const thresholdSq = isCompletedEndlessEnemy
                ? completedRecycleDistanceSq : recycleDistanceSq;
            if (offsetX * offsetX + offsetY * offsetY > thresholdSq) {
                controller.recycle();
                recycledCount++;
                if (app.combatData.battleMode === BattleMode.ENDLESS && recycledCount >= this._endlessRecycleBatch) break;
            }
        }
    }

    /** 每秒刷新一次场上怪物数量显示 */
    private updateEnemyCountLog(dt: number) {
        this._enemyCountLogElapsed += dt;
        if (this._enemyCountLogElapsed < 1) {
            return;
        }

        const fieldEnemyCount = this.getFieldEnemyCount();
        if (app.combatData.commonBattleHUD.isFieldEnemyNumVisible) {
            app.combatData.commonBattleHUD.refreshFieldEnemyNum(fieldEnemyCount);
        }
        this._enemyCountLogElapsed -= Math.floor(this._enemyCountLogElapsed);
    }

    /** 激活所有满足条件的波次 */
    private activateReadyWaveList() {
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            this.activateEndlessWave();
            return;
        }
        if (this.currentStageRuntime.advanceByRemaining) {
            this.activateRemainingWaveList();
            return;
        }
        if (this._isBossWaveBlocked) {
            return;
        }
        while (this.nextWaveIndex < this.currentStageRuntime.waveList.length) {
            const waveRuntime = this.currentStageRuntime.waveList[this.nextWaveIndex];
            if (waveRuntime.startTime > this.elapsedBattleTime) {
                return;
            }
            if (waveRuntime.clearPrevEnemy) {
                this.nextClearPrevWaveIndex = this.nextWaveIndex;
                if (!this.hasClearedPreviousEnemyForWave()) {
                    return;
                }
                this.nextClearPrevWaveIndex = -1;
            }

            const activeWaveState = this.buildActiveWaveState(waveRuntime);
            this.activeWaveStateList.push(activeWaveState);
            this.nextWaveIndex += 1;
            app.combatData.currentBattleWave = waveRuntime.wave;
            this.triggerFirstStageSkeletonQuest(waveRuntime);
            // 波次开始时写入重开点，闪退后从当前波重新开始
            app.battleSaveSystem.saveCurrentBattle();
        }
    }

    /** 设置无尽波数与奖励档位，地图本身保持不变。 */
    private setEndlessWave(wave: number) {
        app.combatData.currentBattleWave = wave;
        app.combatData.endlessRewardMapId = endlessModeRules.getMapId(wave,
            app.dataConfig.getTable<Record<string, EndlessReferenceMap>>('mapData'));
        /** 当前对标主线下半场倍率，叠加本阶段目标战力差额修正。 */
        const map = app.dataConfig.getTable<Record<string, EndlessReferenceMap>>('mapData')[String(app.combatData.endlessRewardMapId)];
        this._endlessSpawnScaling = endlessModeRules.buildSpawnScalings(wave, map, this._endlessHeroPower);
        app.combatData.commonBattleHUD.refreshEndlessWave();
    }

    /** 普通波剥离精英和首领，考核使用独立生成状态。 */
    private buildEndlessNormalState(runtime: SpawnWaveRuntime) {
        /** 普通怪保留原集群归属。 */
        const entries = runtime.enemySpawnList.filter(entry => this._unitAllData[String(entry.enemyId)].unitType === 'enemy');
        return this.buildActiveWaveState({ ...runtime, bossWave: false, enemySpawnList: entries,
            totalCount: entries.reduce((sum, entry) => sum + entry.count, 0) });
    }

    /** 切换普通波，取消被跨过波次尚未出生的名额。 */
    private startEndlessNormalWave(wave: number) {
        if (this._endlessWaveState !== null) {
            /** 首领考核完成时可能跨过未刷完的普通波。 */
            const index = this.activeWaveStateList.indexOf(this._endlessWaveState);
            if (index >= 0) this.activeWaveStateList.splice(index, 1);
        }
        this.setEndlessWave(wave);
        this._endlessWaveState = this.buildEndlessNormalState(this.enemySpawnData.prepareEndlessWave(wave));
        this.activeWaveStateList.unshift(this._endlessWaveState);
        this.nextWaveIndex = 1;
    }

    /** 考核强度按自身所属波数计算，每次考核只构建一次。 */
    private buildEndlessAssessmentState(wave: number, eliteIds?: number[]) {
        /** 不改变普通波缓存的独立考核状态。 */
        const state = this.buildActiveWaveState(this.enemySpawnData.buildEndlessAssessment(wave, eliteIds));
        /** 考核对标的主线档位。 */
        const maps = app.dataConfig.getTable<Record<string, EndlessReferenceMap>>('mapData');
        state.assessmentScaling = endlessModeRules.buildSpawnScalings(wave,
            maps[String(endlessModeRules.getMapId(wave, maps))], this._endlessHeroPower);
        return state;
    }

    /** 每五波或每一百五十战斗秒触发一次，两个入口共用去重进度。 */
    private activateEndlessAssessments() {
        /** 波次和累计时间中先达到的考核。 */
        const target = endlessModeRules.getAssessmentWave(app.combatData.currentBattleWave, this.elapsedBattleTime);
        while (this._endlessLastAssessmentWave < target) {
            this._endlessLastAssessmentWave += 5;
            /** 不改变当前普通波缓存的独立考核。 */
            const state = this.buildEndlessAssessmentState(this._endlessLastAssessmentWave);
            this._endlessAssessmentStates.push(state);
            this.activeWaveStateList.push(state);
            this._endlessAssessmentCheckPending = true;
        }
    }

    /** 记录连续完成波数，尚未清理的考核截断成绩。 */
    private recordEndlessProgress(wave: number) {
        for (const state of this._endlessAssessmentStates) wave = Math.min(wave, state.waveRuntime.wave - 1);
        if (wave <= this._endlessCompletedWave) return;
        this._endlessCompletedWave = wave;
        app.userModel.recordEndlessWave(wave);
        if (typeof tt !== 'undefined') {
            app.douyinRankMgr.reportEndlessRank(app.userModel.highestEndlessWave).catch(error => {
                console.warn('[EnemySpawnSystems] 抖音无尽榜成绩上报失败: wave=' + wave, error);
            });
        }
        app.iaaMgr.reportEndlessWaveLog(app.heroRuntimeData.getHeroRuntime(app.userModel.useHeroId).name, wave).catch(error => {
            console.warn('[EnemySpawnSystems] 无尽波次成绩上报失败: wave=' + wave, error);
        });
    }

    /** 首领与精英清完且首领掉落收集结束后通过，普通怪不参与。 */
    private completeEndlessAssessments() {
        if (!this._endlessAssessmentCheckPending) return;
        this._endlessAssessmentCheckPending = false;
        for (let index = 0; index < this._endlessAssessmentStates.length;) {
            /** 最早未完成的独立考核，首领必须等待前置精英。 */
            const state = this._endlessAssessmentStates[index];
            if (!this.isWaveFinished(state) || state.elitePopulation.remaining > 0 || (state.waveRuntime.bossWave
                && (index > 0 || this._isBossDeathSettlementActive
                    || app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY).some(runtime => {
                    /** 只统计本次正式考核的存活首领。 */
                    const controller = runtime.controller as UnitController;
                    return controller.unitData.unitType === 'boss' && controller.unitStats.currentHp > 0
                        && controller.unitData.battleSpawnWave === state.waveRuntime.wave;
                })))) {
                index++;
                continue;
            }
            this._endlessAssessmentStates.splice(index, 1);
            if (state.waveRuntime.bossWave) {
                this._endlessCompletedBossWave = state.waveRuntime.wave;
                /** 已通过首领阶段不再保存生成记录，避免历史进度持续累积。 */
                for (const [key, progress] of this._bossSpawnCountMap) {
                    if (progress.wave <= state.waveRuntime.wave) this._bossSpawnCountMap.delete(key);
                }
                if (app.combatData.currentBattleWave <= state.waveRuntime.wave) this.startEndlessNormalWave(state.waveRuntime.wave + 1);
                this.recordEndlessProgress(state.waveRuntime.wave);
                if (!this._endlessAssessmentStates.some(value => value.waveRuntime.bossWave)) {
                    app.combatData.isBossWaveReached = false;
                    app.audioMgr.playBattleLoopAudio();
                }
            }
        }
    }

    /** 普通波推进到未通过的首领关口后只刷新本波，考核仍独立计时。 */
    private activateEndlessWave() {
        if (this.isProcessingSpawn) return;
        /** 保存调度前的进度，仅在实际切波或考核变化时写档。 */
        const previousWave = this._endlessWaveState;
        /** 上次已触发的考核波号。 */
        const previousAssessmentWave = this._endlessLastAssessmentWave;
        /** 通过考核时也需要保存精英名单的删除。 */
        const previousAssessmentCount = this._endlessAssessmentStates.length;
        if (this._endlessWaveState === null) this.startEndlessNormalWave(1);
        this.activateEndlessAssessments();
        this.completeEndlessAssessments();
        /** 当前普通波只读取生成进度及事件维护的人口计数。 */
        const state = this._endlessWaveState;
        if (this.isWaveFinished(state) && (this.elapsedBattleTime - state.spawnStartTime >= state.waveRuntime.advanceTimeout
            || this.isEndlessPopulationReady(state))) {
            /** 未通过十波考核时继续补充当前普通怪，不允许进入下一个十波阶段。 */
            const nextWave = state.waveRuntime.wave < this._endlessCompletedBossWave + 10
                ? state.waveRuntime.wave + 1 : state.waveRuntime.wave;
            this.startEndlessNormalWave(nextWave);
            this.activateEndlessAssessments();
        }
        this.recordEndlessProgress(app.combatData.currentBattleWave - 1);
        if (previousWave !== this._endlessWaveState || previousAssessmentWave !== this._endlessLastAssessmentWave
            || previousAssessmentCount !== this._endlessAssessmentStates.length) app.battleSaveSystem.saveCurrentBattle();
    }

    /** 续局重开当前普通集群，精英与首领保留生成进度、血量和位置。 */
    private async resumeEndlessWave(wave: number, isBossWave: boolean, bosses: BattleBossSaveData) {
        this.resetWaveState();
        /** 旧版当前波模板保留迁移所需的条目顺序。 */
        const runtime = this.enemySpawnData.prepareEndlessWave(wave, bosses.endlessWave.eliteIds);
        if (runtime.bossWave !== isBossWave) throw new Error('[EnemySpawnSystems] 无尽存档考核类型不匹配');
        /** 独立考核不再包含普通怪条目，旧下标需要减去这些条目。 */
        const normalCount = runtime.enemySpawnList.filter(entry => this._unitAllData[String(entry.enemyId)].unitType === 'enemy').length;
        /** 当前仍存活的跨波精英和首领。 */
        const elites = bosses.endlessWave.elites.map(entry => ({ ...entry }));
        /** 调试追加首领同样保留，但不参与考核。 */
        const bossEntries = bosses.entries.map(entry => ({ ...entry }));
        /** 旧存档仅迁移当前考核，不重复生成之前通过的目标。 */
        const schedule = bosses.endlessSchedule === undefined ? {
            elapsedSeconds: runtime.startTime, lastWave: Math.floor(wave / 5) * 5,
            completedBossWave: Math.floor((wave - 1) / 10) * 10, completedWave: wave - 1,
            assessments: wave % 5 === 0 ? [{ wave, eliteIds: bosses.endlessWave.eliteIds,
                spawnedCounts: bosses.endlessWave.spawnedCounts.slice(normalCount) }] : [],
        } : bosses.endlessSchedule;
        if (bosses.endlessSchedule === undefined) {
            for (const entry of [...elites, ...bossEntries]) {
                if (entry.wave === wave) entry.entryIndex -= normalCount;
            }
        }
        this.elapsedBattleTime = schedule.elapsedSeconds;
        this._endlessLastAssessmentWave = schedule.lastWave;
        this._endlessCompletedBossWave = schedule.completedBossWave;
        this._endlessCompletedWave = schedule.completedWave;
        this.startEndlessNormalWave(wave);
        for (const saved of schedule.assessments) {
            /** 恢复原名单及已生成数量，死亡的目标不重刷。 */
            const state = this.buildEndlessAssessmentState(saved.wave, saved.eliteIds);
            state.enemyStateList.forEach((entry, index) => { entry.spawnedCount = saved.spawnedCounts[index]; });
            state.elitePopulation.remaining = state.enemyStateList.reduce((sum, entry) => sum
                + (this._unitAllData[String(entry.enemySpawnRuntime.enemyId)].unitType === 'elites'
                    ? entry.enemySpawnRuntime.count - entry.spawnedCount : 0), 0)
                + elites.filter(entry => entry.wave === saved.wave).length;
            state.hasShownEnemyWaveWarning = saved.spawnedCounts.some(count => count > 0);
            this._endlessAssessmentStates.push(state);
            this.activeWaveStateList.push(state);
            state.enemyStateList.forEach((entry, index) => {
                if (this._unitAllData[String(entry.enemySpawnRuntime.enemyId)].unitType === 'boss') {
                    this._bossSpawnCountMap.set(saved.wave + ':' + index, { wave: saved.wave, entryIndex: index, count: entry.spawnedCount });
                }
            });
        }
        for (const entry of elites) {
            /** 精英死亡继续扣减原考核的独立人口。 */
            const state = this._endlessAssessmentStates.find(state => state.waveRuntime.wave === entry.wave);
            await this.restoreSavedEnemy(entry, state.elitePopulation);
        }
        for (const entry of bossEntries) {
            /** 首领仍按原考核波次恢复入场表现。 */
            const node = await this.restoreSavedEnemy(entry);
            if (!entry.skipBossDeathSettlement) await this.tryBlockByBossWave(
                { ...this.enemySpawnData.buildEndlessAssessment(entry.wave), hatred: entry.hatred }, node);
        }
        if (bosses.settlement !== undefined) {
            this._isBossDeathSettlementActive = true;
            this._bossDeathSettlementRemainingTime = bosses.settlement.remainingSeconds;
            app.combatData.commonBattleHUD.refreshBossSettlementCountdown(Math.max(0, bosses.settlement.remainingSeconds));
        }
    }

    /** 单群达到提前刷新阈值由回收事件锁定，调度只读取结果，不遍历单位或集群。 */
    private isEndlessPopulationReady(state: ActiveWaveState) {
        return state.waveRuntime.isClusterWave
            ? state.population.hasClusterRefreshReady === true
            : state.population.remaining < state.population.total * state.waveRuntime.advanceRemainingRatio;
    }

    /** 单波待生成和在场名额共同参与判断，不依赖全场数量。 */
    private isRemainingWaveReady() {
        if (this._remainingWaveState === null) return true;
        /** 固定等待上限与当前波剩余名额。 */
        const state = this._remainingWaveState;
        /** Boss阶段即使提前清完集群，也必须等待最小刷新间隔。 */
        const elapsed = this.elapsedBattleTime - state.spawnStartTime;
        if (this._sequenceBossWave !== null && state.waveRuntime.isClusterWave
            && elapsed < this._bossSupportClusterMinInterval) return false;
        return elapsed >= state.waveRuntime.advanceTimeout
            || state.population.remaining < state.population.total * state.waveRuntime.advanceRemainingRatio;
    }

    /** 开局Boss关仍按主表推进，但群怪数量使用独立Boss配置。 */
    private buildSequenceWaveState(wave: SpawnWaveRuntime) {
        if (this._sequenceBossWave !== null && wave.isClusterWave) {
            /** Boss阶段全部群怪使用独立支援配置，首次群怪也保持相同组数。 */
            const support = this._sequenceBossWave.bossSupportWave;
            return this.buildActiveWaveState({ ...support, wave: wave.wave, startTime: wave.startTime,
                clusterRound: wave.clusterRound, clusterTotal: wave.clusterTotal });
        }
        return this.buildActiveWaveState(wave);
    }

    /** 按表顺序一次只推进一个普通波；精英附加波不延长30秒规划基准。 */
    private activateRemainingWaveList() {
        this.tryActivateDaytimeBossAfterMainWaves();
        if (this._isBossWaveBlocked || !this.isRemainingWaveReady()) return;
        while (this.nextWaveIndex < this.currentStageRuntime.waveList.length) {
            /** 当前待激活的配置波。 */
            const wave = this.currentStageRuntime.waveList[this.nextWaveIndex];
            const state = this.buildSequenceWaveState(wave);
            this.activeWaveStateList.push(state);
            this.nextWaveIndex += 1;
            app.combatData.currentBattleWave = wave.wave;
            this.triggerFirstStageSkeletonQuest(wave);
            if (state.population !== undefined) this._remainingWaveState = state;
            app.battleSaveSystem.saveCurrentBattle();
            if (state.population !== undefined || wave.bossWave && this.nextWaveIndex === this.currentStageRuntime.waveList.length) return;
        }
        if (this._sequenceBossWave !== null) {
            // 满人口或上一批支援尚未生成完时不积攒新批次，避免长Boss战无限排队。
            if (this.hasReachedEnemyMaxCount() || this.activeWaveStateList.some(state => state.isBossSupportCluster
                && state.enemyStateList.some(entry => entry.spawnedCount < entry.enemySpawnRuntime.count))) return;
            /** 支援使用独立配置，且由上一轮的剩余比例或等待上限共同驱动。 */
            const state: ActiveWaveState = this.buildActiveWaveState(this._sequenceBossWave.bossSupportWave);
            state.isBossSupportCluster = true;
            this.activeWaveStateList.push(state);
            this._remainingWaveState = state;
            app.battleSaveSystem.saveCurrentBattle();
        }
    }

    /** 首领出场后替换配表波次，只保留普通怪持续生成和定时集群 */
    private initBossSupportWaves() {
        /** 从末段向前查找本关普通怪和集群各自的模板 */
        for (let i = this.currentStageRuntime.waveList.length - 1; i >= 0; i--) {
            /** 当前候选波次 */
            const wave = this.currentStageRuntime.waveList[i];
            if (wave.bossWave) continue;
            /** 程序刷怪只复用普通怪，排除精英与首领 */
            const entries = wave.enemySpawnList.filter(entry => this._unitAllData[String(entry.enemyId)].unitType === 'enemy' && entry.count > 0);
            if (entries.length === 0) continue;
            if (wave.isClusterWave && this._bossSupportClusterWave === null) {
                this._bossSupportClusterWave = { ...wave, enemySpawnList: entries, clearPrevEnemy: false };
            } else if (!wave.isClusterWave && wave.duration > 0 && this._bossSupportNormalWave === null) {
                this._bossSupportNormalWave = { ...wave, enemySpawnList: entries, clearPrevEnemy: false };
            }
            if (this._bossSupportNormalWave !== null && this._bossSupportClusterWave !== null) break;
        }
        if (this._bossSupportNormalWave === null || this._bossSupportClusterWave === null) {
            throw new Error(`[EnemySpawnSystems] 首领战缺少普通怪或集群模板: mapId=${app.combatData.mapId}`);
        }
        /** 普通怪沿用末段各怪物生成频率，持续生成至首领死亡 */
        const normalState: ActiveWaveState = this.buildActiveWaveState({
            ...this._bossSupportNormalWave, startTime: this.elapsedBattleTime,
            enemySpawnList: this._bossSupportNormalWave.enemySpawnList.map(entry => ({ ...entry, count: Infinity })),
        });
        normalState.isBossSupportNormal = true;
        this.activeWaveStateList = [normalState];
        this.nextClearPrevWaveIndex = -1;
        this._bossSupportNextClusterTime = (Math.floor(this._bossSupportElapsed / this._bossSupportClusterInterval) + 1) * this._bossSupportClusterInterval;
        this.isFinished = false;
    }

    /** 只推进战斗时间；人口满或上批集群未刷完时跳过本次，不积累待刷波次 */
    private updateBossSupportWaves(deltaTime: number) {
        if (this.currentStageRuntime.clusterInterval !== undefined) {
            /** 原计划结束后继续沿相同45秒网格刷群怪，不重新引入散怪。 */
            const start = this.currentStageRuntime.clusterStartTime;
            const interval = this.currentStageRuntime.clusterInterval;
            const firstTail = start + Math.ceil((this.currentStageRuntime.plannedDuration - start) / interval) * interval;
            const next = Math.max(firstTail, this._bossSupportNextClusterTime);
            if (this.elapsedBattleTime < next) return;
            this._bossSupportNextClusterTime = start + (Math.floor((this.elapsedBattleTime - start) / interval) + 1) * interval;
            if (this.hasReachedEnemyMaxCount() || this.activeWaveStateList.some(state => state.isBossSupportCluster)) return;
            if (this._bossSupportClusterWave === null) {
                /** 末段群怪模板只在首次超时续刷时查找一次。 */
                const clusters = this.currentStageRuntime.waveList.filter(wave => wave.isClusterWave && !wave.bossWave);
                this._bossSupportClusterWave = clusters[clusters.length - 1];
                if (this._bossSupportClusterWave === undefined) throw new Error('[EnemySpawnSystems] 新群怪计划缺少末段模板');
            }
            /** 出生时仍走统一Boss阶段数量减半及同组避让流程。 */
            const state: ActiveWaveState = this.buildActiveWaveState({ ...this._bossSupportClusterWave, startTime: this.elapsedBattleTime });
            state.isBossSupportCluster = true;
            this.activeWaveStateList.push(state);
            this.isFinished = false;
            return;
        }
        this._bossSupportElapsed += deltaTime;
        if (this._bossSupportElapsed < this._bossSupportNextClusterTime) return;
        this._bossSupportNextClusterTime = this._bossSupportElapsed + this._bossSupportClusterInterval;
        if (this.hasReachedEnemyMaxCount() || this.activeWaveStateList.some(state => state.isBossSupportCluster)) return;
        /** 本次集群独立锁定出生区域，数量和强度沿用末段配置 */
        const clusterState: ActiveWaveState = this.buildActiveWaveState({ ...this._bossSupportClusterWave, startTime: this.elapsedBattleTime });
        clusterState.isBossSupportCluster = true;
        this.activeWaveStateList.push(clusterState);
    }

    /** 每次追加三十只月升强化狼，复用常规集群出生点、分帧调度和来袭警告 */
    public spawnMoonriseWolfCluster() {
        /** 当前地图常规基础系数 */
        const mapRow = app.dataConfig.getTable<Record<string, { globalMultiplier: number }>>('mapData')[String(app.combatData.mapId)];
        /** 独立追加集群，不占用配表波次编号或改变存档重开波次 */
        const wolfWave: SpawnWaveRuntime = {
            wave: -1,
            startTime: this.elapsedBattleTime,
            duration: 0,
            baseMultiplier: mapRow.globalMultiplier * 10,
            enemySpawnList: [{ enemyId: 101, count: 30, spawnInterval: 0 }],
            totalCount: 30,
            bossWave: false,
            hatred: true,
            clearPrevEnemy: false,
            isClusterWave: true,
            clusterCount: 1,
        };
        /** 交给现有生成调度处理的月升集群 */
        const wolfState: ActiveWaveState = this.buildActiveWaveState(wolfWave);
        wolfState.isMoonriseWolfCluster = true;
        this.activeWaveStateList.push(wolfState);
        this.isFinished = false;
    }

    /** 事件生成时按半场和关卡锁定二十秒档集群数，上半场不追加。 */
    public getObeliskSecondWaveClusters() {
        /** 支线任务通用数值 */
        const rules = app.dataConfig.getTable<Record<string, SideQuestRules>>('sideQuestRules')['1'];
        if (app.combatData.battleMode === BattleMode.ENDLESS ? app.combatData.currentBattleWave === 1 : this.isFirstHalf) {
            return 0;
        }
        return Math.min(rules.obeliskSecondWaveMaxClusters, Math.ceil((app.combatData.battleMode === BattleMode.ENDLESS
            ? app.combatData.endlessRewardMapId : app.combatData.mapId) / rules.obeliskSecondWaveLevelStep));
    }

    /** 方尖碑进度追加普通狼集群，复用人口限制及常规集群生成流程 */
    public spawnObeliskWolfClusters(clusterCount: number) {
        /** 沿用当前阶段最近的普通波强度，独立于月升特殊狼群 */
        let normalWave = app.combatData.battleMode === BattleMode.ENDLESS ? this.currentStageRuntime.waveList[0]
            : this.currentStageRuntime.waveList.find(wave => !wave.bossWave);
        for (const wave of this.currentStageRuntime.waveList) {
            if (wave.startTime > this.elapsedBattleTime) {
                break;
            }
            if (!wave.bossWave) {
                normalWave = wave;
            }
        }
        /** 本次追加狼群的总数量 */
        const count = app.dataConfig.getTable<Record<string, SideQuestRules>>('sideQuestRules')['1'].obeliskWolfCountPerCluster * clusterCount;
        /** 独立追加集群，不消耗后续波次数量或推进波次时间 */
        const wolfWave: SpawnWaveRuntime = {
            wave: -2, startTime: this.elapsedBattleTime, duration: 0,
            baseMultiplier: normalWave.baseMultiplier,
            enemySpawnList: [{ enemyId: 101, count, spawnInterval: 0 }], totalCount: count,
            bossWave: false, hatred: true, clearPrevEnemy: false, isClusterWave: true, clusterCount,
        };
        this.activeWaveStateList.push(this.buildActiveWaveState(wolfWave));
        this.isFinished = false;
    }

    /** 白天主表怪物全部清完后入战，循环支援不阻止触发，也不重复清零冷却。 */
    private tryActivateDaytimeBossAfterMainWaves() {
        if (this._hasForcedDaytimeBossBattle || this._sequenceBossWave === null
            || this.nextWaveIndex < this.currentStageRuntime.waveList.length || app.combatData.isEnemyRetreating
            || app.dataConfig.getTable('mapData')[String(app.combatData.mapId)].daytime !== true
            || this._mainWavePopulations.some(population => population.remaining > 0)) return;
        for (const runtime of app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY)) {
            /** 当前仍存活的主线首领控制器。 */
            const controller = runtime.controller as UnitController;
            if (controller.unitData.unitType === 'boss' && !runtime.stats.isDead && controller.unitData.skipBossDeathSettlement !== true) {
                if ((controller.unitBrain as BossBrain).activateAfterMainWavesCleared()) {
                    this._hasForcedDaytimeBossBattle = true;
                    return;
                }
            }
        }
    }

    /** 构建激活波次状态 */
    private buildActiveWaveState(waveRuntime: SpawnWaveRuntime) {
        if (waveRuntime.clusterRound !== undefined) {
            /** 主表使用固定关内轮次，重复支援使用实际触发计数生成独立种子。 */
            const seedRound = waveRuntime.wave < 0 ? waveRuntime.clusterTotal + this._bossSupportRound : waveRuntime.clusterRound;
            waveRuntime = { ...waveRuntime, enemySpawnList: buildClusterWaveEntries(this.currentStageRuntime.mapId,
                waveRuntime.clusterRound, waveRuntime.clusterTotal, waveRuntime.totalCount, waveRuntime.clusterCount,
                Math.imul(this.currentStageRuntime.mapId, 65537) + seedRound) };
            if (waveRuntime.wave < 0) this._bossSupportRound += 1;
        }
        const spawnStartTime = this.currentStageRuntime.advanceByRemaining || app.combatData.battleMode === BattleMode.ENDLESS
            ? this.elapsedBattleTime : waveRuntime.startTime;
        /** 集群冲锋波矩形出生区域列表 */
        const clusterSpawnAreas = waveRuntime.isClusterWave
            ? this.buildClusterWaveSpawnAreas(waveRuntime.clusterCount)
            : [];
        const enemyStateList: ActiveSpawnEnemyState[] = [];
        for (let i = 0; i < waveRuntime.enemySpawnList.length; i++) {
            /** 本次波次锁定数量，不改动配置缓存或已激活的旧波。 */
            let enemySpawnRuntime = waveRuntime.enemySpawnList[i];
            if (this.currentStageRuntime.clusterInterval !== undefined && app.combatData.isBossWaveReached
                && waveRuntime.isClusterWave && !waveRuntime.bossWave && waveRuntime.wave > 0
                && this._unitAllData[String(enemySpawnRuntime.enemyId)].unitType === 'enemy') {
                /** Boss阶段只减怪物数量，群组数量及45秒周期保持原值。 */
                const count = Math.max(1, Math.ceil(enemySpawnRuntime.count * 0.5));
                enemySpawnRuntime = { ...enemySpawnRuntime, count,
                    spawnInterval: waveRuntime.duration > 0 ? waveRuntime.duration / count : 0 };
            }
            /** 已独立恢复的 Boss 生成进度 */
            const bossProgress = this._bossSpawnCountMap.get(`${waveRuntime.wave}:${i}`);
            if (bossProgress === undefined && this._unitAllData[String(enemySpawnRuntime.enemyId)].unitType === 'boss') {
                this._bossSpawnCountMap.set(`${waveRuntime.wave}:${i}`, { wave: waveRuntime.wave, entryIndex: i, count: 0 });
            }
            enemyStateList.push({
                enemySpawnRuntime: enemySpawnRuntime,
                spawnedCount: this._finalEliteSpawned && this.currentStageRuntime.finalEliteTarget !== undefined
                    && this.currentStageRuntime.finalEliteTarget.wave === waveRuntime.wave
                    && this.currentStageRuntime.finalEliteTarget.entryIndex === i ? enemySpawnRuntime.count
                    : bossProgress === undefined ? 0 : bossProgress.count,
                nextSpawnTime: bossProgress === undefined ? spawnStartTime
                    : this.buildNextSpawnTime(spawnStartTime, enemySpawnRuntime, bossProgress.count),
            });
        }
        /** 控制主波推进的原始计数，附加精英不参与推进等待。 */
        const population = app.combatData.battleMode === BattleMode.ENDLESS
            ? { total: waveRuntime.enemySpawnList.reduce((sum, entry) => sum + (this._unitAllData[String(entry.enemyId)].unitType === 'enemy' ? entry.count : 0), 0),
                remaining: 0, refreshRemainingRatio: waveRuntime.advanceRemainingRatio }
            : this.currentStageRuntime.advanceByRemaining && !waveRuntime.bossWave && waveRuntime.advanceTimeout > 0
                ? { total: waveRuntime.totalCount, remaining: waveRuntime.totalCount } : undefined;
        if (app.combatData.battleMode === BattleMode.ENDLESS) population.remaining = population.total;
        /** 单群绑定整波人口，单位回收同时扣减两级计数，不逐帧遍历怪物。 */
        const clusterPopulations: BattleWavePopulation[] = app.combatData.battleMode === BattleMode.ENDLESS && waveRuntime.isClusterWave
            && (waveRuntime.wave > 0 || waveRuntime.wave === -3)
            ? Array.from({ length: waveRuntime.clusterCount }, () => ({ total: 0, remaining: 0, parent: population })) : [];
        if (clusterPopulations.length > 0) {
            for (const entry of waveRuntime.enemySpawnList) {
                if (this._unitAllData[String(entry.enemyId)].unitType === 'enemy') {
                    clusterPopulations[entry.clusterIndex].total += entry.count;
                    clusterPopulations[entry.clusterIndex].remaining += entry.count;
                }
            }
        }
        /** 考核精英使用独立人口，不与常规怪的提前推进阈值混算。 */
        const eliteCount = app.combatData.battleMode === BattleMode.ENDLESS
            ? waveRuntime.enemySpawnList.reduce((sum, entry) => sum + (this._unitAllData[String(entry.enemyId)].unitType === 'elites' ? entry.count : 0), 0) : 0;
        /** 主表清场同时统计附加精英，正数波号以外的事件和支援不登记。 */
        const mainPopulation = this.currentStageRuntime.advanceByRemaining && waveRuntime.wave > 0 && !waveRuntime.bossWave
            ? population === undefined ? { total: waveRuntime.totalCount, remaining: waveRuntime.totalCount } : population : undefined;
        if (mainPopulation !== undefined) this._mainWavePopulations.push(mainPopulation);
        /** 精英生成状态与普通波分开保留，生成结束后仍用于判断前一批是否死亡。 */
        const state: ActiveWaveState = {
            clusterPopulations,
            elitePopulation: app.combatData.battleMode === BattleMode.ENDLESS ? { total: eliteCount, remaining: eliteCount } : undefined,
            mainPopulation,
            population,
            waveRuntime: waveRuntime,
            spawnStartTime: spawnStartTime,
            enemyStateList: enemyStateList,
            clusterSpawnAreas: clusterSpawnAreas,
            hasShownEnemyWaveWarning: false,
        };
        if (this.currentStageRuntime.advanceByRemaining && !waveRuntime.bossWave
            && waveRuntime.enemySpawnList.every(entry => this._unitAllData[String(entry.enemyId)].unitType === 'elites')) {
            state.isScheduledElite = true;
            this._eliteWaveStates.push(state);
        }
        return state;
    }

    /** 处理激活中的波次列表 */
    private async processActiveWaveList() {
        this.isProcessingSpawn = true;
        try {
            for (let i = this.activeWaveStateList.length - 1; i >= 0; i--) {
                const activeWaveState = this.activeWaveStateList[i];
                const hasSpawned = await this.processSingleWave(activeWaveState);
                if (this._isEnemyTargetRangeActive) {
                    return;
                }
                // 首领异步生成完成后再切换列表，避免旧循环下标误删程序刷怪状态。
                if (this._bossSupportElapsed >= 0 && this._bossSupportNormalWave === null) {
                    this.initBossSupportWaves();
                    app.battleSaveSystem.saveCurrentBattle();
                    return;
                }
                const isWaveFinished = this.isWaveFinished(activeWaveState);
                if (isWaveFinished) {
                    this.activeWaveStateList.splice(i, 1);
                }
                if (hasSpawned) {
                    break;
                }
            }

            if (this.nextWaveIndex >= this.currentStageRuntime.waveList.length && this.activeWaveStateList.length <= 0
                && this.currentStageRuntime.clusterInterval === undefined && !this.currentStageRuntime.advanceByRemaining
                && app.combatData.battleMode !== BattleMode.ENDLESS) {
                this.isFinished = true;
            }
        } finally {
            this.isProcessingSpawn = false;
        }
    }

    /** 处理单个波次 */
    private async processSingleWave(activeWaveState: ActiveWaveState) {
        if (activeWaveState.isScheduledElite) {
            // 先到的精英优先生成，后续普通波仍由原调度器独立推进。
            if (this._eliteWaveStates.find(state => !this.isWaveFinished(state)) !== activeWaveState) return false;
            if (this._lastEliteWaveState !== null && this._lastEliteWaveState !== activeWaveState
                && this._lastEliteWaveState.mainPopulation.remaining > 0
                && this.elapsedBattleTime - this._lastEliteSpawnTime < this._eliteWaveMinInterval) {
                /** 常规怪既包含场上存活单位，也包含已激活波中尚未生成的名额。 */
                const hasRegularEnemies = this.activeWaveStateList.some(state => state.enemyStateList.some(entry =>
                    this._unitAllData[String(entry.enemySpawnRuntime.enemyId)].unitType === 'enemy'
                    && entry.spawnedCount < entry.enemySpawnRuntime.count))
                    || app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY).some(runtime =>
                        (runtime.controller as UnitController).unitData.unitType === 'enemy'
                        && !(runtime.controller as UnitController).unitStats.isDead);
                if (hasRegularEnemies) return false;
            }
        }
        for (let i = 0; i < activeWaveState.enemyStateList.length; i++) {
            const enemyState = activeWaveState.enemyStateList[i];
            if (enemyState.spawnedCount >= enemyState.enemySpawnRuntime.count) {
                continue;
            }
            if ((this.currentStageRuntime.advanceByRemaining || app.combatData.battleMode === BattleMode.ENDLESS)
                && activeWaveState.population !== undefined && !activeWaveState.waveRuntime.isClusterWave
                && activeWaveState.waveRuntime.duration > 0
                && this.elapsedBattleTime - activeWaveState.spawnStartTime >= activeWaveState.waveRuntime.duration) {
                // 开局散怪阶段结束后取消尚未生成的名额，保留已出生单位。
                activeWaveState.population.remaining -= enemyState.enemySpawnRuntime.count - enemyState.spawnedCount;
                enemyState.spawnedCount = enemyState.enemySpawnRuntime.count;
                continue;
            }
            if (this.currentStageRuntime.clusterInterval !== undefined && this.elapsedBattleTime >= this.currentStageRuntime.clusterStartTime
                && !activeWaveState.waveRuntime.isClusterWave && activeWaveState.waveRuntime.wave > 0
                && this._unitAllData[String(enemyState.enemySpawnRuntime.enemyId)].unitType === 'enemy') {
                // 人口阻塞后遗留的散怪名额到边界即结束，不挤入后续群怪阶段。
                enemyState.spawnedCount = enemyState.enemySpawnRuntime.count;
                continue;
            }
            if (enemyState.nextSpawnTime > this.elapsedBattleTime) {
                continue;
            }
            await this.waitUntilGameResumed();
            if (this._isEnemyTargetRangeActive || this._isWaveSpawnPausedByGm || app.combatData.isEnemyRetreating) {
                return false;
            }
            // 独立考核不受普通怪人口堵塞，避免到时后首领仍无法出现。
            if (this.hasReachedEnemyMaxCount() && !(app.combatData.battleMode === BattleMode.ENDLESS
                && activeWaveState.assessmentScaling !== undefined)) {
                return false;
            }
            /** 按实际战斗时间切换散怪，人口阻塞后不补刷过期的蜘蛛。 */
            const enemyId = enemyState.enemySpawnRuntime.subsequentEnemyId !== undefined
                && this.elapsedBattleTime - activeWaveState.spawnStartTime >= enemyState.enemySpawnRuntime.enemySwitchTime
                ? enemyState.enemySpawnRuntime.subsequentEnemyId : enemyState.enemySpawnRuntime.enemyId;
            /** 本次怪物出生坐标 */
            let spawnPosition: Vec3 | null;
            /** 本只怪物所属的集群下标 */
            let clusterIndex = -1;
            if (activeWaveState.waveRuntime.isClusterWave
                && this._unitAllData[String(enemyId)].unitType !== 'boss') {
                clusterIndex = enemyState.enemySpawnRuntime.clusterIndex === undefined
                    ? enemyState.spawnedCount % activeWaveState.clusterSpawnAreas.length : enemyState.enemySpawnRuntime.clusterIndex;
                /** 本只怪物所属的集群出生区域 */
                const clusterSpawnArea = activeWaveState.clusterSpawnAreas[clusterIndex];
                spawnPosition = this.findClusterWaveSpawnWorldPosition(clusterSpawnArea);
            } else {
                spawnPosition = this.findSpawnWorldPosition(enemyId);
            }
            if (spawnPosition === null) {
                return false;
            }
            /** 当前目标类型及是否需要独立保留波次生成进度 */
            const unitType = this._unitAllData[String(enemyId)].unitType;
            const isBoss = unitType === 'boss';
            /** 只将最后一个精英条目的最后一只标记为第一关胜利目标 */
            const isFinalElite = unitType === 'elites' && app.combatData.battleMode === BattleMode.NORMAL && app.combatData.mapId === 1 && !this.currentStageRuntime.advanceByRemaining
                && this.currentStageRuntime.finalEliteTarget.wave === activeWaveState.waveRuntime.wave
                && this.currentStageRuntime.finalEliteTarget.entryIndex === i
                && enemyState.spawnedCount + 1 === enemyState.enemySpawnRuntime.count;
            /** 只为对应来源附加初始化标记，不让事件波继承配表集群强化。 */
            let spawnOverride: Partial<UnitInitData>;
            if (activeWaveState.isMoonriseWolfCluster) {
                spawnOverride = { isMoonriseWolf: true };
            } else if (isBoss || isFinalElite) {
                spawnOverride = { battleSpawnWave: activeWaveState.waveRuntime.wave, battleSpawnEntryIndex: i };
                if (isFinalElite) {
                    spawnOverride.isStageVictoryElite = true;
                    spawnOverride.canBeExecuted = false;
                }
            } else if (unitType === 'enemy' && (activeWaveState.waveRuntime.wave > 0 || activeWaveState === this._earlySpiderWave)
                && !activeWaveState.waveRuntime.bossWave) {
                spawnOverride = { normalWaveKind: activeWaveState.waveRuntime.isClusterWave ? 'cluster' : 'normal' };
            }
            if (activeWaveState.population !== undefined && unitType === 'enemy') {
                spawnOverride = { ...spawnOverride, normalWaveKind: activeWaveState.waveRuntime.isClusterWave ? 'cluster' : 'normal',
                    wavePopulation: activeWaveState.clusterPopulations.length > 0
                        ? activeWaveState.clusterPopulations[enemyState.enemySpawnRuntime.clusterIndex] : activeWaveState.population };
            } else if (app.combatData.battleMode === BattleMode.ENDLESS && unitType === 'elites') {
                spawnOverride = { ...spawnOverride, wavePopulation: activeWaveState.elitePopulation,
                    battleSpawnWave: activeWaveState.waveRuntime.wave, battleSpawnEntryIndex: i };
            } else if (activeWaveState.mainPopulation !== undefined && unitType === 'elites') {
                spawnOverride = { ...spawnOverride, wavePopulation: activeWaveState.mainPopulation,
                    battleSpawnWave: activeWaveState.waveRuntime.wave, battleSpawnEntryIndex: i };
            }
            if (app.combatData.battleMode === BattleMode.ENDLESS && unitType === 'enemy') {
                spawnOverride = { ...spawnOverride, battleSpawnWave: activeWaveState.waveRuntime.wave };
            }
            if (activeWaveState.assessmentScaling !== undefined) {
                spawnOverride = { ...spawnOverride, spawnScaling: isBoss
                    ? activeWaveState.assessmentScaling.boss : activeWaveState.assessmentScaling.elites };
            }
            const enemyNode = await this.spawnEnemy(
                enemyId,
                spawnPosition,
                activeWaveState.waveRuntime.baseMultiplier,
                activeWaveState.waveRuntime.hatred,
                spawnOverride,
            );
            // 首领死亡可能发生在异步取池期间，回收这一只尚未完成生成的援军。
            if ((activeWaveState.isBossSupportNormal || activeWaveState.isBossSupportCluster || this.currentStageRuntime.advanceByRemaining) && app.combatData.isEnemyRetreating) {
                (app.combatData.unitRegistrySystem.getUnitByNode(enemyNode).controller as UnitController).recycle();
                return false;
            }
            // GM 清场期间可能刚完成异步取池，不让旧波次单位漏入测试场。
            if (this._isEnemyTargetRangeActive) {
                (app.combatData.unitRegistrySystem.getUnitByNode(enemyNode).controller as UnitController).recycle();
                return false;
            }
            // 清场时可能仍有跨帧取池中的小怪，只回收这类延迟生成的小怪。
            if (this._isWaveSpawnPausedByGm && unitType === 'enemy') {
                app.combatData.battleEffectSystem.clearEffectsByUnitNode(enemyNode);
                (app.combatData.unitRegistrySystem.getUnitByNode(enemyNode).controller as UnitController).recycle();
                return false;
            }
            if (isBoss) {
                this._bossSpawnCountMap.set(`${activeWaveState.waveRuntime.wave}:${i}`, {
                    wave: activeWaveState.waveRuntime.wave, entryIndex: i, count: enemyState.spawnedCount + 1,
                });
            }
            // 出生计数必须先于首领跨帧表现入账，表现期间切后台也能保存一致快照。
            enemyState.spawnedCount += 1;
            if (activeWaveState.assessmentScaling !== undefined) this._endlessAssessmentCheckPending = true;
            if (isFinalElite) this._finalEliteSpawned = true;
            if (unitType === 'elites') {
                if (activeWaveState.isScheduledElite && this._lastEliteWaveState !== activeWaveState) {
                    this._lastEliteWaveState = activeWaveState;
                    this._lastEliteSpawnTime = this.elapsedBattleTime;
                }
                if (app.combatData.battleMode !== BattleMode.ENDLESS
                    || (!activeWaveState.waveRuntime.bossWave && activeWaveState.waveRuntime.wave > 0
                        && activeWaveState.waveRuntime.wave % 5 === 0 && !activeWaveState.hasShownEnemyWaveWarning)) {
                    if (app.combatData.battleMode === BattleMode.ENDLESS) activeWaveState.hasShownEnemyWaveWarning = true;
                    app.combatData.commonBattleHUD.showEnemyWaveWarning(false, '精英怪物来袭');
                }
            }
            this.showClusterWaveArrival(activeWaveState);
            if (isBoss) await this.tryBlockByBossWave(activeWaveState.waveRuntime, enemyNode);
            enemyState.nextSpawnTime = activeWaveState.isBossSupportNormal
                ? this.elapsedBattleTime + enemyState.enemySpawnRuntime.spawnInterval
                : this.buildNextSpawnTime(
                activeWaveState.spawnStartTime,
                enemyState.enemySpawnRuntime,
                enemyState.spawnedCount,
            );
            return true;
        }
        return false;
    }

    /** 第一关第二个配表集群波次激活时触发固定事件，附加狼群和Boss支援不计入 */
    private triggerFirstStageSkeletonQuest(wave: SpawnWaveRuntime) {
        if (app.combatData.mapId !== 1 || app.combatData.battleMode !== BattleMode.NORMAL || !wave.isClusterWave || wave.bossWave) return;
        /** 主波次表中的第二个普通集群波次 */
        const secondClusterWave = this.currentStageRuntime.waveList.filter(value => value.isClusterWave && !value.bossWave)[1];
        if (wave !== secondClusterWave) return;
        app.combatData.commonBattleHUD.triggerFirstStageSkeletonQuest()
            .catch(error => console.error('[EnemySpawnSystems] 第一关固定傀儡任务触发失败', error));
    }

    /** 单波至少四组集群时，首只怪物出现后整波只播放一次警告 */
    private showClusterWaveArrival(activeWaveState: ActiveWaveState) {
        if (app.combatData.battleMode === BattleMode.ENDLESS || !activeWaveState.waveRuntime.isClusterWave || activeWaveState.waveRuntime.bossWave
            || activeWaveState.waveRuntime.clusterCount < 4) {
            return;
        }
        if (!activeWaveState.hasShownEnemyWaveWarning) {
            activeWaveState.hasShownEnemyWaveWarning = true;
            app.combatData.commonBattleHUD.showEnemyWaveWarning(false);
        }
    }

    /** 判断当前波次是否已经刷完 */
    private isWaveFinished(activeWaveState: ActiveWaveState) {
        for (let i = 0; i < activeWaveState.enemyStateList.length; i++) {
            const enemyState = activeWaveState.enemyStateList[i];
            if (enemyState.spawnedCount < enemyState.enemySpawnRuntime.count) {
                return false;
            }
        }
        return true;
    }

    /** 计算下一次生成时间 */
    private buildNextSpawnTime(
        spawnStartTime: number,
        enemySpawnRuntime: SpawnEnemyRuntime,
        spawnedCount: number,
    ) {
        if (enemySpawnRuntime.spawnRateStart !== undefined) {
            // 反解线性密度的累计数量，按出生序号直接排期，不增加逐秒调度器。
            return spawnStartTime + 2 * spawnedCount / (enemySpawnRuntime.spawnRateStart
                + Math.sqrt(enemySpawnRuntime.spawnRateStart * enemySpawnRuntime.spawnRateStart
                    + 2 * enemySpawnRuntime.spawnRateAcceleration * spawnedCount));
        }
        if (enemySpawnRuntime.spawnInterval <= 0) {
            return spawnStartTime;
        }
        return spawnStartTime + enemySpawnRuntime.spawnInterval * spawnedCount;
    }

    /** 检查当前关卡胜利条件 */
    private checkVictoryCondition() {
        if (app.combatData.isSunriseVictoryPending || this._hasTriggeredVictory) {
            return;
        }
        if (this._isBossWaveBlocked) {
            return;
        }
        if (this._isBossDeathSettlementActive) {
            return;
        }
        // 暂停使用刷完全部波次且清空敌人的胜利条件，保留供后续其他模式复用。
        // if (!this._isBossDeathSettlementReady && !this.isDefaultVictoryConditionReached()) {
        if (!this._isBossDeathSettlementReady) {
            return;
        }
        // 白天主线或夜晚隐藏Boss任务完成后，统一沿用Boss掉落结算。
        if (app.combatData.battleMode === BattleMode.NORMAL && !app.combatData.commonBattleHUD.isMainQuestCompleted
            && !app.combatData.commonBattleHUD.isNightBossQuestCompleted) {
            return;
        }
        this._hasTriggeredVictory = true;
        app.notification.emit(AppEventType.GAME_VICTORY_EVENT);
    }

    /** 更新 Boss 死亡后的掉落拾取时间 */
    private updateBossDeathSettlementDelay(deltaTime: number) {
        if (!this._isBossDeathSettlementActive) {
            return;
        }
        // 无尽保留完整十秒收集时间，普通模式仍允许提前收完后结束。
        if (this._remainingBossDropCount <= 0 && !app.combatData.dropRegistrySystem.hasPendingBossPickup
            && (app.combatData.battleMode !== BattleMode.ENDLESS || this._bossDeathSettlementRemainingTime <= 0)) {
            this.finishBossDeathSettlementWait(this._bossDeathSettlementVersion);
            return;
        }
        // 显示归零后继续等待收取，内部 -1 对应死亡后第十一秒的强制结算。
        this._bossDeathSettlementRemainingTime = Math.max(-1, this._bossDeathSettlementRemainingTime - deltaTime);
        app.combatData.commonBattleHUD.refreshBossSettlementCountdown(Math.max(0, this._bossDeathSettlementRemainingTime));
        if (app.combatData.battleMode === BattleMode.ENDLESS && this._bossDeathSettlementRemainingTime <= 0
            && this._remainingBossDropCount <= 0 && !app.combatData.dropRegistrySystem.hasPendingBossPickup) {
            this.finishBossDeathSettlementWait(this._bossDeathSettlementVersion);
            return;
        }
        if (!this._hasTriggeredBossDeathPickup
            && this._bossDeathSettlementRemainingTime <= BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME) {
            this._hasTriggeredBossDeathPickup = true;
            /** 磁吸完成回调只能结束本轮死亡流程。 */
            const settlementVersion = this._bossDeathSettlementVersion;
            app.combatData.dropRegistrySystem.pickupAllDropsByHero(() => this.finishBossDeathSettlementWait(settlementVersion));
        }
        if (this._isBossDeathSettlementActive && this._bossDeathSettlementRemainingTime === -1) {
            app.combatData.dropRegistrySystem.finishBossMagnet();
            this.finishBossDeathSettlementWait(this._bossDeathSettlementVersion);
        }
    }

    /** 结束 Boss 死亡后的掉落拾取等待 */
    private finishBossDeathSettlementWait(settlementVersion: number) {
        if (settlementVersion !== this._bossDeathSettlementVersion || !this._isBossDeathSettlementActive) {
            return;
        }
        // 提前拾取完成的回调不能跳过无尽首领死亡后的十秒等待。
        if (app.combatData.battleMode === BattleMode.ENDLESS && this._bossDeathSettlementRemainingTime > 0) return;
        this._bossDeathSettlementRemainingTime = 0;
        this._remainingBossDropCount = 0;
        this._isBossDeathSettlementActive = false;
        app.combatData.dropRegistrySystem.stopPickupAllDrops();
        app.combatData.commonBattleHUD.refreshBossSettlementCountdown(-1);
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            this._isBossDeathSettlementReady = false;
            this._endlessAssessmentCheckPending = true;
            app.combatData.isBossWaveReached = this._endlessAssessmentStates.some(state => state.waveRuntime.bossWave);
            return;
        }
        this._isBossDeathSettlementReady = true;
    }

    /** 重置 Boss 死亡后的掉落拾取状态 */
    private resetBossDeathSettlementState() {
        if (this._isBossDeathSettlementActive || this._isBossDeathSettlementReady) {
            app.combatData.commonBattleHUD.refreshBossSettlementCountdown(-1);
        }
        this._bossDeathSettlementRemainingTime = 0;
        this._remainingBossDropCount = 0;
        this._isBossDeathSettlementActive = false;
        this._isBossDeathSettlementReady = false;
        this._hasTriggeredBossDeathPickup = false;
    }

    /** 默认胜利条件：最后一波已刷完且场上已无敌人 */
    private isDefaultVictoryConditionReached() {
        if (!this.isFinished) {
            return false;
        }
        return this.getVictoryTrackedEnemyCount() <= 0;
    }

    /** 当前场上敌人数量是否达到上限 */
    private hasReachedEnemyMaxCount() {
        return this.getFieldEnemyCount() + this._pendingEnemySpawnCount >= this._enemyMaxCount;
    }

    /** 获取当前场上敌人数量 */
    private getCurrentEnemyCount() {
        return this.getVictoryTrackedEnemyCount();
    }

    /** 获取当前场上全部敌人数量 */
    private getFieldEnemyCount() {
        const enemyList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        return enemyList.length;
    }


    /** 获取参与胜利判定的敌人数量 */
    private getVictoryTrackedEnemyCount() {
        const enemyList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        let enemyCount = 0;
        for (let i = 0; i < enemyList.length; i++) {
            const enemyRuntime = enemyList[i];
            const unitController = enemyRuntime.controller as { unitData?: { excludeFromVictoryCondition?: unknown } };
            if (unitController.unitData) {
                if (unitController.unitData.excludeFromVictoryCondition === true) {
                    continue;
                }
            }
            enemyCount += 1;
        }
        return enemyCount;
    }

    /** 查找可生成的世界坐标 */
    private findSpawnWorldPosition(enemyId: number) {
        /** 本次生成单位是否为 Boss */
        const isBoss = this._unitAllData[String(enemyId)].unitType === 'boss';
        return this.findOuterCircleWalkableWorldPosition(this.getOuterCircleRadius(isBoss));
    }

    /** 按玩家最后移动方向锁定本波全部集群的矩形出生区域 */
    private buildClusterWaveSpawnAreas(clusterCount: number) {
        /** 玩家节点 */
        const heroNode = app.combatData.heroData.node;
        /** 玩家最后一次有效移动方向 */
        const moveDirection = app.combatData.heroLastMoveDirection;
        /** 矩形内侧长边所在的屏幕外圆周半径 */
        const spawnRadius = this.getOuterCircleRadius();
        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this.heroWorldPosition);
        /** 玩家前进方向的单位向量 */
        const forwardDirection = moveDirection.clone().normalize();
        /** 第三个集群优先选择的垂直方向 */
        const firstSide = Math.random() < 0.5 ? 1 : -1;
        /** 本波锁定的全部出生区域 */
        const spawnAreas: ClusterWaveSpawnArea[] = [];
        for (let i = 0; i < clusterCount; i++) {
            /** 当前集群朝屏幕外的横向方向 */
            let directionX: number;
            /** 当前集群朝屏幕外的纵向方向 */
            let directionY: number;
            if (i === 0) {
                directionX = forwardDirection.x;
                directionY = forwardDirection.y;
            } else if (i === 1) {
                directionX = -forwardDirection.x;
                directionY = -forwardDirection.y;
            } else if (i === 2) {
                directionX = -forwardDirection.y * firstSide;
                directionY = forwardDirection.x * firstSide;
            } else if (i === 3) {
                directionX = forwardDirection.y * firstSide;
                directionY = -forwardDirection.x * firstSide;
            } else {
                /** 第五个起从完整圆周随机选择方向 */
                const angle = Math.random() * Math.PI * 2;
                directionX = Math.cos(angle);
                directionY = Math.sin(angle);
            }
            /** 当前集群朝屏幕外的单位方向 */
            const outwardDirection = new Vec3(directionX, directionY, 0);
            /** 矩形内侧长边的中点 */
            const innerEdgeCenter = new Vec3(
                this.heroWorldPosition.x + directionX * spawnRadius,
                this.heroWorldPosition.y + directionY * spawnRadius,
                this.heroWorldPosition.z,
            );
            spawnAreas.push({ innerEdgeCenter, outwardDirection, spawnedPositions: [] });
        }
        return spawnAreas;
    }

    /** 在集群冲锋波锁定的矩形区域内查找间隔足够的可行走坐标 */
    private findClusterWaveSpawnWorldPosition(spawnArea: ClusterWaveSpawnArea) {
        /** 同一波出生点的最小距离平方 */
        const minDistanceSq = CLUSTER_WAVE_MIN_SPAWN_DISTANCE * CLUSTER_WAVE_MIN_SPAWN_DISTANCE;
        /** 朝屏幕外的单位方向 */
        const outwardDirection = spawnArea.outwardDirection;
        for (let i = 0; i < this._spawnPositionTryCountPerFrame; i++) {
            /** 沿圆周切线方向的随机偏移 */
            const tangentOffset = (Math.random() - 0.5) * CLUSTER_WAVE_SPAWN_LENGTH;
            /** 朝屏幕外方向的随机偏移 */
            const outwardOffset = Math.random() * CLUSTER_WAVE_SPAWN_DEPTH;
            this.spawnWorldPosition.set(
                spawnArea.innerEdgeCenter.x - outwardDirection.y * tangentOffset + outwardDirection.x * outwardOffset,
                spawnArea.innerEdgeCenter.y + outwardDirection.x * tangentOffset + outwardDirection.y * outwardOffset,
                spawnArea.innerEdgeCenter.z,
            );
            /** 本次候选位置是否与同波已用出生点过近 */
            let overlapsSpawnPosition = false;
            for (let positionIndex = 0; positionIndex < spawnArea.spawnedPositions.length; positionIndex++) {
                if (Vec3.squaredDistance(this.spawnWorldPosition, spawnArea.spawnedPositions[positionIndex]) < minDistanceSq) {
                    overlapsSpawnPosition = true;
                    break;
                }
            }
            if (overlapsSpawnPosition) {
                continue;
            }
            if (!app.combatData.playerCollisionSystem.isWorldPositionWalkable(
                this.spawnWorldPosition,
                ENEMY_OBSTACLE_COLLISION_RADIUS,
            )) {
                continue;
            }
            /** 记录已占用的出生点，供同波后续怪物检查间距 */
            const spawnPosition = this.spawnWorldPosition.clone();
            spawnArea.spawnedPositions.push(spawnPosition);
            return spawnPosition;
        }
        return null;
    }

    /** 获取出生圆周半径，Boss 使用可视长边长度加额外距离 */
    public getOuterCircleRadius(isBoss: boolean = false) {
        /** 相机可视长边的一半 */
        const halfLongSide = this.getCameraVisibleHalfLongSide();
        if (isBoss) {
            return halfLongSide * 2 + this._bossSpawnOutsidePadding;
        }
        return halfLongSide + this.spawnOutsidePadding;
    }

    /** 获取当前相机可视长边的一半，供出生与回收统一使用 */
    private getCameraVisibleHalfLongSide() {
        /** 当前可见区域像素尺寸 */
        const visibleSize = view.getVisibleSize();
        /** 相机世界坐标半高 */
        const halfCameraHeight = this._mainCamera.orthoHeight;
        /** 相机世界坐标半宽 */
        const halfCameraWidth = halfCameraHeight * visibleSize.width / visibleSize.height;
        return Math.max(halfCameraWidth, halfCameraHeight);
    }

    /** 在指定出生圆周上查找可行走世界坐标，默认使用普通怪距离 */
    public findOuterCircleWalkableWorldPosition(spawnRadius: number = this.getOuterCircleRadius()) {
        const heroNode = app.combatData.heroData.node;

        app.combatData.unitRegistrySystem.getUnitWorldPositionByNode(heroNode, this.heroWorldPosition);

        for (let i = 0; i < this._spawnPositionTryCountPerFrame; i++) {
            const angle = Math.random() * Math.PI * 2;
            const spawnX = this.heroWorldPosition.x + Math.cos(angle) * spawnRadius;
            const spawnY = this.heroWorldPosition.y + Math.sin(angle) * spawnRadius;
            this.spawnWorldPosition.set(spawnX, spawnY, this.heroWorldPosition.z);

            if (!app.combatData.playerCollisionSystem.isWorldPositionWalkable(
                this.spawnWorldPosition,
                ENEMY_OBSTACLE_COLLISION_RADIUS,
            )) {
                continue;
            }
            return this.spawnWorldPosition.clone();
        }

        return null;
    }

    /** 生成单个怪物 */
    private async spawnEnemy(
        enemyId: number,
        spawnWorldPosition: Vec3,
        baseMultiplier: number,
        hatred: boolean,
        sourceData?: Partial<UnitInitData>,
    ) {
        return this.spawnEnemyByInitData(enemyId, spawnWorldPosition, baseMultiplier, { hatred, ...sourceData });
    }

    /** 教程在玩家500范围内寻找可行走且尽量朝上的位置 */
    public findNovicePosition(radius: number, index: number) {
        /** 玩家当前位置 */
        const center = app.combatData.heroData.node.worldPosition;
        for (let attempt = 0; attempt < 32; attempt++) {
            /** 按固定扇形分布，障碍时旋转选点 */
            const angle = Math.PI / 2 + (index - 2.5) * 0.18 + attempt * Math.PI / 16;
            /** 本次可行走位置候选 */
            const position = new Vec3(center.x + Math.cos(angle) * radius, center.y + Math.sin(angle) * radius, center.z);
            if (app.combatData.playerCollisionSystem.isWorldPositionWalkable(position, 25)) return position;
        }
        throw new Error('[EnemySpawnSystems] 教程怪物在玩家附近找不到可行走位置');
    }

    /** 单只教学目标保持静止，敌群使用正常AI；均不参与普通波次及随机掉落 */
    public async spawnNoviceEnemy(position: Vec3, enableAi = false) {
        await this.ensureEnemyPoolLoaded(101);
        return this.spawnEnemyByInitData(101, position, 1, {
            health: 1, attack: 0, armor: 0, speed: enableAi ? Number(this._unitAllData['101'].speed) : 0,
            dropPoolId: 0, experienceDropMultiplier: 0,
            spawnScaling: BASE_ENEMY_SPAWN_SCALING, brainTypeOverride: enableAi ? 'enemy' : 'neutral', useHeroFallback: enableAi,
            excludeFromVictoryCondition: true,
        });
    }

    /** 按覆盖初始化参数生成单个怪物 */
    private async spawnEnemyByInitData(
        enemyId: number,
        spawnWorldPosition: Vec3,
        baseMultiplier: number,
        overrideData: Partial<UnitInitData>,
    ) {
        const enemyObject = await this.getEnemyObject(enemyId, spawnWorldPosition, baseMultiplier, overrideData);
        app.combatData.sorting2DSystem.markSiblingOrderDirty(enemyObject);
        return enemyObject;
    }

    /** 傀儡任务按固定属性生成士兵，不参与波次和随机掉落 */
    public async spawnQuestSkeleton(position: Vec3, data: Partial<UnitInitData>, isCurrent: () => boolean) {
        await this.waitUntilReady();
        await this.ensureEnemyPoolLoaded(901);
        if (!isCurrent()) return null;
        /** 本次请求所属注册表，换局后取消异步生成 */
        const registry = app.combatData.unitRegistrySystem;
        /** 按玩家属性快照初始化的骷髅兵 */
        const node = await this.spawnEnemyByInitData(901, position, 1, {
            excludeFromVictoryCondition: true, dropPoolId: 0, experienceDropMultiplier: 0,
            useHeroFallback: false, canBeExecuted: false, spawnScaling: BASE_ENEMY_SPAWN_SCALING, ...data,
        });
        if (!isCurrent()) {
            if (registry !== app.combatData.unitRegistrySystem) node.destroy();
            else (registry.getUnitByNode(node).controller as UnitController).recycle();
            return null;
        }
        return registry.getUnitByNode(node);
    }

    /** 复用 Boss 出生点及对象池生成精英，不进入 Boss 波次和胜利结算 */
    public async spawnQuestElite(enemyId: number, instanceId: number, isCurrent: () => boolean, saved?: BattleEnemySaveState) {
        await this.waitUntilReady();
        if (!isCurrent() || this._isEnemyTargetRangeActive) {
            return;
        }
        await this.ensureEnemyPoolLoaded(enemyId);
        if (!isCurrent() || this._isEnemyTargetRangeActive) {
            return;
        }
        /** 精英任务目标配置 */
        const unitData = this._unitAllData[String(enemyId)];
        if (unitData.unitType !== 'elites') {
            throw new Error(`[EnemySpawnSystems] 生态怪物组包含非精英单位: enemyId=${enemyId}`);
        }
        /** 按 Boss 相同规则计算的可行走出生点 */
        const spawnPosition = saved === undefined ? this.findSpawnWorldPosition(enemyId)
            : new Vec3(saved.position.x, saved.position.y, saved.position.z);
        if (spawnPosition === null) {
            throw new Error(`[EnemySpawnSystems] 精英任务出生点不可用: enemyId=${enemyId}`);
        }
        /** 当前地图的全局怪物倍率 */
        const mapRow = app.dataConfig.getTable<Record<string, { globalMultiplier: number }>>('mapData')[String(app.combatData.mapId)];
        /** 本次异步生成绑定的单位注册系统，防止切局后误操作新单位 */
        const registry = app.combatData.unitRegistrySystem;
        /** 绑定任务实例标记的精英节点 */
        const enemyNode = await this.spawnEnemyByInitData(enemyId, spawnPosition, saved === undefined
            ? app.combatData.battleMode === BattleMode.ENDLESS ? this.currentStageRuntime.waveList[0].baseMultiplier : mapRow.globalMultiplier
            : saved.baseMultiplier, {
            ...(saved === undefined ? {} : { spawnScaling: saved.spawnScaling === undefined ? BASE_ENEMY_SPAWN_SCALING : saved.spawnScaling }),
            battleQuestInstanceId: instanceId, skipBossDeathSettlement: true, hatred: true, canBeExecuted: false,
        });
        if (saved !== undefined) {
            /** 恢复后的任务精英控制器 */
            const controller = registry.getUnitByNode(enemyNode).controller as UnitController;
            controller.unitStats.currentHp = saved.hp;
        }
        // 资源加载和对象池取用跨帧，任务可能已超时或界面已销毁。
        if (!isCurrent() || this._isEnemyTargetRangeActive) {
            if (registry !== app.combatData.unitRegistrySystem) {
                enemyNode.destroy();
                return;
            }
            /** 异步返回时仍属于本任务的目标运行时 */
            const runtime = registry.getUnitByNode(enemyNode);
            if (runtime !== null && (runtime.controller as UnitController).unitData.battleQuestInstanceId === instanceId) {
                (runtime.controller as UnitController).recycle();
            }
            return;
        }
        await app.combatData.commonBattleHUD.showTargetIndicator({
            targetNode: enemyNode,
            iconPath: ELITE_INDICATOR_ICON_PATH,
            isCurrent: () => {
                /** 加载返回后仍对应本任务的单位运行时 */
                const runtime = registry.getUnitByNode(enemyNode);
                return registry === app.combatData.unitRegistrySystem && runtime !== null
                    && (runtime.controller as UnitController).unitData.battleQuestInstanceId === instanceId
                    && !(runtime.controller as UnitController).unitStats.isDead;
            },
        });
    }

    /** 按实际初始化时已进入的主表波次读取半场倍率，出生后保留独立属性快照。 */
    public getSpawnScaling(unitType: string, normalWaveKind?: 'normal' | 'cluster', enemyId?: number): Readonly<EnemySpawnScaling> {
        if (app.combatData.battleMode === BattleMode.ENDLESS) {
            if (unitType === 'boss') return this._endlessSpawnScaling.boss;
            if (unitType === 'elites') return this._endlessSpawnScaling.elites;
            if (unitType === 'enemy' && normalWaveKind === 'cluster' && (enemyId === 101 || enemyId === 108)) {
                return this._endlessSpawnScaling.wolf;
            }
            if (unitType === 'enemy' && app.combatData.endlessRewardMapId >= 4) {
                if (normalWaveKind === 'normal') return this._endlessSpawnScaling.normal;
                if (normalWaveKind === 'cluster') return this._endlessSpawnScaling.cluster;
            }
            return this._endlessSpawnScaling.enemy;
        }
        /** 根据实际出生时已进入的波次选择预先合成的属性快照。 */
        const firstHalf = this.isFirstHalf;
        // 首领出生统一自带完整下半场强化，不受当前波次影响。
        if (unitType === 'boss') return this.currentStageRuntime.secondHalfBossScaling;
        if (unitType === 'elites') return firstHalf ? this.currentStageRuntime.firstHalfEliteScaling : this.currentStageRuntime.secondHalfEliteScaling;
        /** 配表集群中的101狼与108飞龙共用强化倍率；特殊事件不携带配表来源。 */
        if (!firstHalf && unitType === 'enemy' && normalWaveKind === 'cluster' && (enemyId === 101 || enemyId === 108)) {
            return this.currentStageRuntime.secondHalfClusterWolfScaling;
        }
        if (!firstHalf && unitType === 'enemy' && this.currentStageRuntime.mapId >= 4) {
            if (normalWaveKind === 'normal') return this.currentStageRuntime.secondHalfNormalScaling;
            if (normalWaveKind === 'cluster') return this.currentStageRuntime.secondHalfClusterScaling;
        }
        return firstHalf ? this.currentStageRuntime.firstHalfScaling : this.currentStageRuntime.secondHalfScaling;
    }

    /** 取出怪物对象，出生倍率由单位实际初始化时锁定。 */
    private async getEnemyObject(
        enemyId: number,
        spawnWorldPosition: Vec3,
        baseMultiplier: number,
        overrideData?: Partial<UnitInitData>,
    ) {
        const unitData = this._unitAllData[String(enemyId)];
        if (unitData === undefined) {
            throw new Error(`[EnemySpawnSystems] 未找到怪物配置，enemyId: ${enemyId}`);
        }
        const spawnEnemyData: UnitInitData = {
            ...unitData,
            battleEnemyId: enemyId,
            baseMultiplier: baseMultiplier,
            runtimeCampId: 2,
            useHeroFallback: true,
            ...overrideData,
        };
        if (enemyId === 301) {
            /** 无尽等级取考核来源波数，普通模式沿用地图配置。 */
            const map = app.dataConfig.getTable<Record<string, { bossLevel: number }>>('mapData')[String(app.combatData.mapId)];
            spawnEnemyData.bossLevel = app.combatData.battleMode === BattleMode.ENDLESS
                ? endlessModeRules.getBossLevel(spawnEnemyData.battleSpawnWave === undefined
                    ? app.combatData.currentBattleWave : spawnEnemyData.battleSpawnWave) : map.bossLevel;
            spawnEnemyData.isFirstMapBoss = app.combatData.battleMode === BattleMode.NORMAL && app.combatData.mapId === 1;
        }
        /** 普通刷怪、召唤及读档都落在可通行车道。 */
        const roads = app.combatData.playerCollisionSystem.cityRoads;
        const radius = Number(spawnEnemyData.size);
        if (roads && !roads.isWalkable(spawnWorldPosition.x, spawnWorldPosition.y, radius)) {
            spawnWorldPosition = spawnWorldPosition.clone();
            roads.snapToWalkable(spawnWorldPosition.x, spawnWorldPosition.y, radius, spawnWorldPosition);
        }
        this._pendingEnemySpawnCount += 1;
        try {
            /** 对象池初始化期间保留本次人口名额，失败也必须释放。 */
            const enemyNode = await app.objectPoolManager.spawnAndInit(
                String(unitData.key), spawnEnemyData, app.combatData.worldRoot.entityRoot, spawnWorldPosition,
            );
            enemyNode.active = true;
            enemyNode.setWorldPosition(spawnWorldPosition);
            // 夜晚首领实际入场即播放笑声，不依赖仇恨激活或血条显示。
            if (spawnEnemyData.unitType === 'boss'
                && app.dataConfig.getTable('mapData')[String(app.combatData.mapId)].daytime === false) {
                app.audioMgr.playBossLaughClip();
            }
            if (spawnEnemyData.unitType === 'boss' && spawnEnemyData.skipBossDeathSettlement !== true
                && spawnEnemyData.excludeFromVictoryCondition !== true) {
                app.combatData.commonBattleHUD.activateNightBossQuest();
            }
            return enemyNode;
        } finally {
            this._pendingEnemySpawnCount -= 1;
        }
    }

    /** 召唤与常规刷新共用人口上限，定点召唤使用读条开始时的位置。 */
    public async spawnSummonedUnits(owner: UnitController, unitIds: number[], counts: number[], spawnRadius: number, center?: Vec3) {
        /** 当前战斗登记表及施法者生命标识 */
        const registry = app.combatData.unitRegistrySystem;
        const ownerRuntime = registry.getUnitByNode(owner.node);
        /** 召唤普通怪使用本关普通强度，避免继承精英生命倍率。 */
        const map = app.dataConfig.getTable<Record<string, { globalMultiplier: number; normalWaveMultiplier: number }>>('mapData')[app.combatData.mapId];
        /** 本次召唤总数与统一散布序号 */
        const total = counts.reduce((sum, count) => sum + count, 0);
        let index = 0;
        for (let targetIndex = 0; targetIndex < unitIds.length; targetIndex++) {
            /** 本组召唤目标，由技能表指定 */
            const unitId = unitIds[targetIndex];
            await this.ensureEnemyPoolLoaded(unitId);
            for (let count = 0; count < counts[targetIndex]; count++, index++) {
                if (registry !== app.combatData.unitRegistrySystem || registry.getUnit(ownerRuntime.unitId) !== ownerRuntime || owner.unitStats.isDead) return;
                if (this.hasReachedEnemyMaxCount()) return;
                /** 沿施法者周围均匀散布，继续由普通怪导航处理地面。 */
                const position = center === undefined ? owner.node.worldPosition.clone() : center.clone();
                /** 第一只从左侧开始，原两只狼仍分别位于左右两侧 */
                const angle = Math.PI + index * Math.PI * 2 / total;
                position.x += Math.cos(angle) * spawnRadius;
                position.y += Math.sin(angle) * spawnRadius;
                await SummonEffect.play(position, async () => {
                    // 动画期间施法者可能死亡或被对象池复用，旧召唤不再生效。
                    if (registry !== app.combatData.unitRegistrySystem || registry.getUnit(ownerRuntime.unitId) !== ownerRuntime || owner.unitStats.isDead) return;
                    if (this.hasReachedEnemyMaxCount()) return;
                    /** 在动画事件帧复用原生成入口，保持阵营、关卡和半场成长。 */
                    const node = await this.spawnEnemyByInitData(unitId, position, map.globalMultiplier * map.normalWaveMultiplier, {
                        summonerUnitId: ownerRuntime.unitId, excludeFromVictoryCondition: true, dropPoolId: 0,
                    });
                    if (registry !== app.combatData.unitRegistrySystem) {
                        node.destroy();
                        return;
                    }
                    if (registry.getUnit(ownerRuntime.unitId) !== ownerRuntime || owner.unitStats.isDead) {
                        (registry.getUnitByNode(node).controller as UnitController).recycle();
                    }
                });
            }
        }
    }

    /** 等待下一帧 */
    private waitNextFrame() {
        return new Promise<void>((resolve) => {
            this.scheduleOnce(() => {
                resolve();
            }, 0);
        });
    }

    /** 等待游戏恢复 */
    private async waitUntilGameResumed() {
        while (this._isPaused || !app.commonModel.gameStatus) {
            await this.waitNextFrame();
        }
    }

    /** 判断清前怪波次是否已满足触发条件 */
    private hasClearedPreviousEnemyForWave() {
        if (this.nextClearPrevWaveIndex < 0) {
            return true;
        }

        for (let i = 0; i < this.activeWaveStateList.length; i++) {
            const activeWaveState = this.activeWaveStateList[i];
            if (activeWaveState.waveRuntime.clearPrevEnemy) {
                continue;
            }
            if (!this.isWaveFinished(activeWaveState)) {
                return false;
            }
        }

        return this.getVictoryTrackedEnemyCount() <= 0;
    }

    /** 显示 Boss 波次表现，独立考核不阻塞普通波推进。 */
    private async tryBlockByBossWave(waveRuntime: SpawnWaveRuntime, enemyNode: Node) {
        if (app.combatData.isEnemyRetreating) return;
        if (!waveRuntime.bossWave) {
            return;
        }
        if (this.currentStageRuntime.advanceByRemaining) this._sequenceBossWave = waveRuntime;
        if (app.combatData.battleMode === BattleMode.NORMAL && app.combatData.mapId > 1
            && this._bossSupportElapsed < 0 && this.currentStageRuntime.clusterInterval === undefined && !this.currentStageRuntime.advanceByRemaining) {
            this._bossSupportElapsed = 0;
            this._bossSupportSourceWave = waveRuntime;
        }
        if (this._isBossWaveBlocked) {
            return;
        }

        app.combatData.isBossWaveReached = true;
        if (waveRuntime.hatred) {
            app.combatData.commonBattleHUD.showEnemyWaveWarning(true);
        }
        await app.combatData.commonBattleHUD.showBossWaveIndicator(enemyNode);
        // 指示器加载期间可能已进入胜利退散，不再接续首领战斗表现。
        if (app.combatData.isEnemyRetreating) return;
        if (waveRuntime.hatred) {
            await app.combatData.commonBattleHUD.startBossBattle(enemyNode);
        }
    }

    /** 更新 Boss 波次阻塞状态 */
    private updateBossWaveBlockState() {
        if (!this._isBossWaveBlocked) {
            return;
        }
        if (this._blockingBossNode === null) {
            throw new Error('[EnemySpawnSystems] Boss 波次阻塞缺少 Boss 节点');
        }

        const bossRuntime = app.combatData.unitRegistrySystem.getUnitByNode(this._blockingBossNode);
        if (bossRuntime !== null) {
            return;
        }
        if (this._isBossDeathSettlementActive) {
            return;
        }

        this._isBossWaveBlocked = false;
        this._blockingBossNode = null;
        if (this._isBossDeathSettlementReady) {
            return;
        }
    }

    /** GM 追加生成 Boss，不改变当前刷怪进度或阻塞后续波次 */
    public async spawnBossByGm() {
        if (!this.isReady) {
            throw new Error('[EnemySpawnSystems] 刷怪系统尚未就绪，无法通过 GM 生成 Boss');
        }

        /** 当前关卡配置的 Boss 波次 */
        let bossWaveRuntime = this.findNextBossWaveRuntime();
        if (bossWaveRuntime === null) {
            bossWaveRuntime = this.createDefaultBossWaveRuntime();
            await this.ensureEnemyPoolLoaded(GM_DEFAULT_BOSS_ID);
        }

        for (let i = 0; i < bossWaveRuntime.enemySpawnList.length; i++) {
            /** 当前 Boss 波次怪物配置 */
            const enemySpawnRuntime = bossWaveRuntime.enemySpawnList[i];
            for (let j = 0; j < enemySpawnRuntime.count; j++) {
                /** 本次 GM 追加 Boss 的出生坐标 */
                const spawnPosition = this.findSpawnWorldPosition(enemySpawnRuntime.enemyId);
                if (spawnPosition === null) {
                    throw new Error('[EnemySpawnSystems] GM 生成 Boss 失败：未找到可行走的出生点');
                }

                /** 不触发波次死亡结算的 GM Boss 节点 */
                const enemyNode = await this.spawnEnemyByInitData(
                    enemySpawnRuntime.enemyId,
                    spawnPosition,
                    bossWaveRuntime.baseMultiplier,
                    { skipBossDeathSettlement: true, hatred: bossWaveRuntime.hatred },
                );
                if (bossWaveRuntime.hatred) {
                    app.combatData.commonBattleHUD.showEnemyWaveWarning(true);
                }
                await app.combatData.commonBattleHUD.showBossWaveIndicator(enemyNode);
                if (bossWaveRuntime.hatred) {
                    await app.combatData.commonBattleHUD.startBossBattle(enemyNode);
                }
            }
        }
        return true;
    }

    /** GM 进入 Boss 靶场 */
    public async enterBossTargetRangeByGm() {
        if (!this.isReady) {
            return false;
        }

        this.clearAllCurrentEnemiesByGm();
        this.activeWaveStateList.length = 0;
        this.nextClearPrevWaveIndex = -1;
        this.nextWaveIndex = this.currentStageRuntime.waveList.length;
        this.isFinished = true;
        this._hasTriggeredVictory = true;
        this._isBossWaveBlocked = false;
        this._blockingBossNode = null;
        this._isEnemyTargetRangeActive = false;
        app.combatData.isTargetRangeActive = true;
        app.combatData.commonBattleHUD.showTargetRangeDpsPanel();

        /** 靶场 Boss 世界坐标 */
        const targetRangeBossWorldPosition = new Vec3();
        /** 靶场 Boss 节点 */
        const bossNode = await this.spawnEnemyByInitData(
            GM_DEFAULT_BOSS_ID,
            targetRangeBossWorldPosition,
            1,
            {
                brainTypeOverride: 'neutral',
                gmLockHp: true,
                excludeFromVictoryCondition: true,
                canBeExecuted: false,
                useHeroFallback: false,
            },
        );
        await app.combatData.commonBattleHUD.startBossBattle(bossNode);
        await app.combatData.commonBattleHUD.startTargetRangeDpsTracking();
        return true;
    }

    /** GM 重开怪物逐波测试，保留玩家并暂停关卡刷怪 */
    public async spawnTargetRangeEnemyByGm() {
        if (!this.isReady) {
            throw new Error('[EnemySpawnSystems] 刷怪系统尚未就绪，无法开始怪物逐波测试');
        }
        /** 本次按钮操作标识，连续点击时只保留最后一次 */
        const version = ++this._gmEnemySequenceVersion;
        this._isEnemyTargetRangeActive = true;
        app.combatData.isTargetRangeActive = true;
        this.resetBossDeathSettlementState();
        this._isBossWaveBlocked = false;
        this._blockingBossNode = null;
        if (this._targetRangeEnemySpawnTask !== null) {
            await this._targetRangeEnemySpawnTask;
        }
        // 关卡刷怪可能正在跨帧取池，等待其退出后再清场。
        while (this.isProcessingSpawn) {
            await this.waitNextFrame();
        }
        if (!this.isValid || version !== this._gmEnemySequenceVersion) {
            return false;
        }
        this.activeWaveStateList.length = 0;
        this.nextClearPrevWaveIndex = -1;
        this.nextWaveIndex = this.currentStageRuntime.waveList.length;
        this.isFinished = true;
        this._hasTriggeredVictory = true;
        this._targetRangeEnemyIdList = Object.keys(this._unitAllData).map(Number).filter(id => {
            /** 普通怪、精英和首领均按配置编号测试 */
            const type = this._unitAllData[String(id)].unitType;
            return id >= 101 && (type === 'enemy' || type === 'elites' || type === 'boss');
        }).sort((left, right) => left - right);
        if (this._targetRangeEnemyIdList.length === 0) {
            throw new Error('[EnemySpawnSystems] 未找到101及以上的怪物配置');
        }
        this._gmEnemyWaveIndex = 0;
        this._gmEnemySpawnedCount = 0;
        this._gmEnemyAliveNodes.clear();
        /** 清场使用快照，回收会同步修改单位注册表 */
        const units = app.combatData.unitRegistrySystem.getAllUnits();
        for (const runtime of units) {
            if (runtime.unitType === BattleUnitType.HERO) {
                continue;
            }
            app.combatData.battleEffectSystem.clearEffectsByUnitNode(runtime.node);
            if (runtime.unitType === BattleUnitType.BUILDING) {
                (runtime.controller as BuildingController).destroyBuilding();
            } else {
                if ((runtime.controller as UnitController).unitType === 'boss') {
                    app.combatData.commonBattleHUD.removeBossHp((runtime.controller as UnitController).unitStats);
                }
                (runtime.controller as UnitController).recycle();
            }
        }
        app.combatData.enemyAiScheduler.setAiPaused(false);
        return true;
    }

    /** 死亡事件只移除本波目标，下次刷怪调度再生成下一波 */
    private onGmSequenceEnemyDead(node: Node) {
        this._gmEnemyAliveNodes.delete(node);
    }

    /** 每波按常规外围选点生成两只，未找到可行走位置时留待下次调度 */
    private async processGmEnemySequence() {
        /** 异步生成绑定当前测试和单位注册表，防止重开或切局后残留 */
        const version = this._gmEnemySequenceVersion;
        const registry = app.combatData.unitRegistrySystem;
        if (this._gmEnemySpawnedCount === 2) {
            this._gmEnemyWaveIndex += 1;
            this._gmEnemySpawnedCount = 0;
        }
        if (this._gmEnemyWaveIndex >= this._targetRangeEnemyIdList.length) {
            return;
        }
        /** 本波怪物编号 */
        const enemyId = this._targetRangeEnemyIdList[this._gmEnemyWaveIndex];
        /** 常规关卡怪物强度，继续由生成入口应用半场倍率 */
        const baseMultiplier = app.dataConfig.getTable<Record<string, { globalMultiplier: number }>>('mapData')[String(app.combatData.mapId)].globalMultiplier;
        await this.ensureEnemyPoolLoaded(enemyId);
        while (this._gmEnemySpawnedCount < 2) {
            await this.waitUntilGameResumed();
            if (!this.isValid || !this._isEnemyTargetRangeActive || version !== this._gmEnemySequenceVersion
                || registry !== app.combatData.unitRegistrySystem) {
                return;
            }
            /** 复用普通刷怪的角色外围、障碍检测及首领选点规则 */
            const position = this.findSpawnWorldPosition(enemyId);
            if (position === null) {
                return;
            }
            /** 保留正常生命和行为，仅隔离主线胜利及首领死亡结算 */
            const node = await this.spawnEnemyByInitData(enemyId, position, baseMultiplier, {
                skipBossDeathSettlement: true, excludeFromVictoryCondition: true, hatred: true,
            });
            if (!this.isValid || !this._isEnemyTargetRangeActive || version !== this._gmEnemySequenceVersion
                || registry !== app.combatData.unitRegistrySystem) {
                if (registry === app.combatData.unitRegistrySystem) {
                    /** 跨帧返回的单位可能已经死亡并退出注册表 */
                    const runtime = registry.getUnitByNode(node);
                    if (runtime !== null) {
                        (runtime.controller as UnitController).recycle();
                    }
                } else {
                    node.destroy();
                }
                return;
            }
            this._gmEnemySpawnedCount += 1;
            /** 跨帧取池期间目标可能已经死亡，只登记仍然存活的单位 */
            const runtime = registry.getUnitByNode(node);
            if (runtime !== null && !(runtime.controller as UnitController).unitStats.isDead) {
                this._gmEnemyAliveNodes.add(node);
            }
        }
    }

    /** GM 只回收场上小怪并暂停关卡波次，保留首领、精英及其他单位 */
    public clearNormalEnemiesAndPauseWavesByGm() {
        this._isWaveSpawnPausedByGm = true;
        /** 回收会修改注册表，使用敌人列表快照遍历 */
        const enemies = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        for (const enemy of enemies) {
            /** 当前敌人控制器 */
            const controller = enemy.controller as UnitController;
            if (controller.unitType === 'enemy') {
                app.combatData.battleEffectSystem.clearEffectsByUnitNode(enemy.node);
                controller.recycle();
            }
        }
    }

    /** GM 清理场上全部敌人 */
    private clearAllCurrentEnemiesByGm() {
        /** 当前场上敌人列表 */
        const enemyRuntimeList = app.combatData.unitRegistrySystem.getUnitsByType(BattleUnitType.ENEMY);
        for (let i = 0; i < enemyRuntimeList.length; i++) {
            const enemyStats = enemyRuntimeList[i].stats as { currentHp: number };
            enemyStats.currentHp = 0;
        }
    }

    /** 确保指定怪物对象池已注册 */
    private async ensureEnemyPoolLoaded(enemyId: number) {
        /** 目标怪物配置 */
        const unitData = this._unitAllData[String(enemyId)];
        if (unitData === undefined) {
            throw new Error(`[EnemySpawnSystems] 未找到怪物配置，enemyId: ${enemyId}`);
        }
        /** 目标怪物对象池键 */
        const poolKey = String(unitData.key);
        if (app.objectPoolManager.hasConfig(poolKey)) {
            return;
        }
        await app.objectPoolManager.registerConfigByPath(
            poolKey,
            String(unitData.prefab),
            0,
            1,
            String(unitData.bundle),
            'UnitController',
        );
    }

    /** 创建无 Boss 配置关卡使用的默认 Boss 波次 */
    private createDefaultBossWaveRuntime() {
        return {
            wave: 0,
            startTime: this.elapsedBattleTime,
            duration: 0,
            baseMultiplier: 1,
            enemySpawnList: [{
                enemyId: GM_DEFAULT_BOSS_ID,
                count: 1,
                spawnInterval: 0,
            }],
            totalCount: 1,
            bossWave: true,
            hatred: true,
            clearPrevEnemy: false,
            isClusterWave: false,
            clusterCount: 0,
        };
    }

    /** 查找下一个 Boss 波次 */
    private findNextBossWaveRuntime() {
        for (let i = 0; i < this.currentStageRuntime.waveList.length; i++) {
            const waveRuntime = this.currentStageRuntime.waveList[i];
            if (!waveRuntime.bossWave) {
                continue;
            }
            if (waveRuntime.startTime < this.elapsedBattleTime) {
                continue;
            }
            return waveRuntime;
        }

        for (let i = 0; i < this.currentStageRuntime.waveList.length; i++) {
            const waveRuntime = this.currentStageRuntime.waveList[i];
            if (!waveRuntime.bossWave) {
                continue;
            }
            return waveRuntime;
        }
        return null;
    }
}
