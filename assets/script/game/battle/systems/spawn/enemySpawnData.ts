import app from '../../../../app';
import { buildClusterWaveEntries, buildEcologyCounts, MonsterEcologyRow } from './monsterEcology';
import { BattleMode } from '../../../../model/combatData';
import { BATTLE_CLEAR_EXTEND_SECOND, EnemySpawnScaling, readEnemySpawnScaling } from './enemyStageBalance';
import { endlessModeRules, EndlessReferenceMap } from './endlessModeRules';

/** 无尽模式波次配置表名称 */
export const ENDLESS_SPAWN_WAVE_TABLE_NAME = 'endlessData';

/** 地图配置 */
interface MapRow {
    /** 当前关卡推荐的局外养成战力。 */
    recommendedPower: number;
    /** remaining按配置顺序及本波剩余量推进，缺失保留旧模式。 */
    waveProgressMode?: string;
    /** 旧模式节奏时长；顺序模式仅保留规划参考值。 */
    stageDuration?: number;
    /** 普通怪独立属性倍率，顺序为生命、攻击、护甲、移速、经验 */
    normalAttributeMultiplier?: number[];
    /** 精英独立属性倍率 */
    eliteAttributeMultiplier?: number[];
    /** 首领独立属性倍率 */
    bossAttributeMultiplier?: number[];
    /** 普通常规波的属性倍率；精英和Boss独立波次保持原倍率。 */
    normalWaveMultiplier?: number;
    /** 十阶段普通怪数量倍率，空数组或旧表缺失时沿用原波次预算。 */
    phaseCountMultipliers?: number[];
    /** 独立的普通怪生态编号，缺失表示沿用旧表。 */
    monsterEcologyId?: number;
    /** 地图名称 */
    name: string;
    /** 刷怪与掉落波次配置表名称 */
    spawnWave: string;
    /** 场上敌人最大数量 */
    enemyMaxCount: number;
    /** 关卡全局怪物系数，未配置时默认为 1 */
    globalMultiplier?: number;
    /** 下半场新怪的生命、攻击、护甲、移速、经验倍率 */
    secondHalfMultiplier?: number[];
    /** 下半场精英独立五项倍率，旧表未配置时沿用普通半场倍率。 */
    secondHalfEliteMultiplier?: number[];
    /** 下半场配表集群狼与飞龙共用五项倍率，不叠乘普通怪半场倍率。 */
    secondHalfClusterWolfMultiplier?: number[];
    /** 下半场常规普通怪的生命、经验覆盖倍率；缺失或空数组表示不启用覆盖。 */
    secondHalfNormalHealthExpMultiplier?: number[];
    /** 下半场集群普通怪的生命、经验覆盖倍率；相对上半场基础，不叠乘常规波。 */
    secondHalfClusterHealthExpMultiplier?: number[];
    /** 下半场新生 Boss 的独立倍率 */
    secondHalfBossMultiplier?: number[];
}

/** 波次配置 */
interface SpawnWaveRow {
    /** 本波等待上限，开局散怪60秒，群怪30秒，附加精英为0。 */
    advanceTimeout?: number;
    /** 剩余低于该比例可提前推进；0表示只等超时。 */
    advanceRemainingRatio?: number;
    /** 首领阶段群怪独立生态池。 */
    bossSupportEcologyId?: number;
    /** 首领支援每群怪物数。 */
    bossSupportCount?: number;
    /** 首领支援群数。 */
    bossSupportClusterWave?: number;
    /** 首领支援每轮等待上限。 */
    bossSupportTimeout?: number;
    /** 首领支援每轮剩余推进比例。 */
    bossSupportRemainingRatio?: number;
    /** 开局后开始刷新的绝对时间 */
    startTime?: number;
    /** 本波怪物编号列表 */
    enemyId: number[];
    /** 对应怪物数量列表；集群波中为每个集群各自的数量 */
    count: number[];
    /** 本波怪物共享持续时间 */
    duration: number;
    /** 本波怪物共享基础倍率 */
    baseMultiplier: number;
    /** 是否为 Boss 波次 */
    bossWave?: boolean;
    /** Boss 是否出生即激活仇恨；未配置时沿用主动追击 */
    hatred?: boolean;
    /** 是否需要清空前置敌人后才触发 */
    clearPrevEnemy?: boolean;
    /** 是否为集群冲锋波 */
    isClusterWave?: boolean;
    /** 本波集群数量，未配置时沿用单集群设置 */
    clusterWave?: number;
}

/** 单种怪物的波次运行时数据 */
export interface SpawnEnemyRuntime {
    /** 按组抽选条目固定使用的出生区域，旧波次不设置。 */
    clusterIndex?: number;
    /** 远程或召唤伴随单位，不能作为主要集群物种。 */
    isClusterCompanion?: boolean;
    /** 怪物编号 */
    enemyId: number;
    /** 本波该怪物总数量 */
    count: number;
    /** 单只怪物生成间隔 */
    spawnInterval: number;
    /** 曲线散怪起始每秒生成数量，未设置时沿用固定间隔。 */
    spawnRateStart?: number;
    /** 曲线散怪每秒增加的生成密度。 */
    spawnRateAcceleration?: number;
    /** 散怪达到切换时间后使用的怪物编号。 */
    subsequentEnemyId?: number;
    /** 散怪种类切换的相对开波秒数。 */
    enemySwitchTime?: number;
}

/** 单波运行时数据 */
export interface SpawnWaveRuntime {
    /** 剩余量模式下本波等待上限。 */
    advanceTimeout?: number;
    /** 允许提前推进的剩余比例。 */
    advanceRemainingRatio?: number;
    /** 仅供Boss阶段重复生成的独立群怪模板。 */
    bossSupportWave?: SpawnWaveRuntime;
    /** 本关集群顺序下标，支援模板使用主表末轮概率。 */
    clusterRound?: number;
    /** 本关主表集群轮数，用于关内概率递增。 */
    clusterTotal?: number;
    /** 波次编号 */
    wave: number;
    /** 开局后开始刷新的绝对时间 */
    startTime: number;
    /** 本波怪物共享持续时间 */
    duration: number;
    /** 本波怪物共享基础倍率 */
    baseMultiplier: number;
    /** 当前波次的全部怪物配置 */
    enemySpawnList: SpawnEnemyRuntime[];
    /** 当前波次怪物总量 */
    totalCount: number;
    /** 是否为 Boss 波次 */
    bossWave: boolean;
    /** Boss 是否出生即激活仇恨 */
    hatred: boolean;
    /** 是否需要清空前置敌人后才触发 */
    clearPrevEnemy: boolean;
    /** 是否为集群冲锋波 */
    isClusterWave: boolean;
    /** 本波集群数量 */
    clusterCount: number;
}

/** 对象池预热统计 */
export interface SpawnWarmupSummary {
    /** 本关涉及的怪物编号列表 */
    enemyIdList: number[];
    /** 每种怪物的建议预热上限 */
    maxCountByEnemyId: Map<number, number>;
    /** 单波最高刷怪数 */
    maxWaveCount: number;
    /** 全关总刷怪数 */
    totalSpawnCount: number;
}

/** 关卡运行时数据 */
export interface SpawnStageRuntime {
    /** 本局推荐战力，供开局锁定战力差修正。 */
    recommendedPower: number;
    /** 使用顺序与剩余量推进，不再按绝对秒数触发。 */
    advanceByRemaining?: boolean;
    /** 新群怪计划的首轮时刻，旧波次不配置。 */
    clusterStartTime?: number;
    /** 群怪计划及超时续刷间隔，旧波次不配置。 */
    clusterInterval?: number;
    /** 第一关最后一只配表精英的来源，支线精英不参与通关 */
    finalEliteTarget?: { wave: number; entryIndex: number };
    /** 上半场普通怪出生倍率 */
    firstHalfScaling: Readonly<EnemySpawnScaling>;
    /** 上半场精英出生倍率 */
    firstHalfEliteScaling: Readonly<EnemySpawnScaling>;
    /** 上半场首领出生倍率 */
    firstHalfBossScaling: Readonly<EnemySpawnScaling>;
    /** 下半场精英出生倍率 */
    secondHalfEliteScaling: Readonly<EnemySpawnScaling>;
    /** 新模式按60秒加群怪轮数乘30秒折算，旧模式保留原计划时长。 */
    plannedDuration: number;
    /** 下半场普通怪默认出生倍率，召唤与事件追加单位继续使用。 */
    secondHalfScaling: Readonly<EnemySpawnScaling>;
    /** 下半场配表常规波普通怪出生倍率 */
    secondHalfNormalScaling: Readonly<EnemySpawnScaling>;
    /** 下半场配表集群波普通怪出生倍率 */
    secondHalfClusterScaling: Readonly<EnemySpawnScaling>;
    /** 下半场配表集群狼与飞龙共用出生倍率 */
    secondHalfClusterWolfScaling: Readonly<EnemySpawnScaling>;
    /** 下半场 Boss 出生倍率 */
    secondHalfBossScaling: Readonly<EnemySpawnScaling>;
    /** 地图编号 */
    mapId: number;
    /** 关卡名称 */
    name: string;
    /** 场上敌人最大数量 */
    enemyMaxCount: number;
    /** 波次列表 */
    waveList: SpawnWaveRuntime[];
    /** 波次索引 */
    waveMap: Map<number, SpawnWaveRuntime>;
    /** 本关对象池预热统计 */
    warmupSummary: SpawnWarmupSummary;
}

export class EnemySpawnData {
    /** 新无尽精英按主线首次出现顺序缓存。 */
    private _endlessEliteOrder: number[] = [];
    /** 本局精英抽样种子，新开实例随机，已抽波次用保存名单恢复。 */
    private _endlessEliteSeed = 0;
    /** 当前地图编号 */
    private _mapId: number = 1;

    /** 当前构建使用的战斗模式 */
    private _battleMode: BattleMode = BattleMode.NORMAL;

    /** 当前关卡运行时数据 */
    private _currentStageRuntime: SpawnStageRuntime = null;

    constructor() {
    }

    public initUI(data?: unknown, battleMode: BattleMode = app.combatData.battleMode) {
        this._mapId = Number(data);
        this._battleMode = battleMode;
        this.addListener();
    }

    public addListener() {
        if (this._battleMode === BattleMode.ENDLESS) {
            this.buildEndlessRuntime(app.dataConfig.getTable<Record<string, MapRow>>('mapData'));
            return;
        }
        this.buildSpawnRuntime();
    }

    /** 无尽只缓存当前波，预热所有后续可登场物种的少量对象。 */
    private buildEndlessRuntime(mapTable: Record<string, MapRow>) {
        this._endlessEliteSeed = Math.floor(Math.random() * 4294967296);
        this._endlessEliteOrder = endlessModeRules.getEliteOrder(mapTable as Record<string, EndlessReferenceMap>,
            app.dataConfig.getTable<Record<string, MonsterEcologyRow>>('monsterEcologyData'));
        /** 单位静态配置，只在初始化时枚举。 */
        const units = app.dataConfig.getTable<Record<string, { unitType: string }>>('unitData');
        /** 排除事件专用骷髅的常规物种。 */
        const enemyIds = Object.keys(units).map(Number).filter(id => id < 900
            && (units[String(id)].unitType === 'enemy' || this._endlessEliteOrder.includes(id) || id === 301));
        /** 按种类限制首批预热，后续继续由现有对象池扩容。 */
        const warmup = new Map(enemyIds.map(id => [id, units[String(id)].unitType === 'enemy' ? 10 : 1]));
        /** 第一波散怪模板。 */
        const first = endlessModeRules.buildWave(1, mapTable as Record<string, EndlessReferenceMap>, this._endlessEliteOrder);
        /** 无尽每次出生使用对标档位，不使用主线半场倍率。 */
        const scaling = readEnemySpawnScaling([1, 1, 1, 1, 1]);
        this._currentStageRuntime = {
            mapId: this._mapId, name: '无尽模式', recommendedPower: endlessModeRules.getPower(1),
            plannedDuration: 480, enemyMaxCount: mapTable[String(this._mapId)].enemyMaxCount,
            firstHalfScaling: scaling, firstHalfEliteScaling: scaling, firstHalfBossScaling: scaling,
            secondHalfScaling: scaling, secondHalfNormalScaling: scaling, secondHalfClusterScaling: scaling,
            secondHalfClusterWolfScaling: scaling, secondHalfEliteScaling: scaling, secondHalfBossScaling: scaling,
            waveList: [first], waveMap: new Map([[1, first]]),
            warmupSummary: { enemyIdList: enemyIds, maxCountByEnemyId: warmup, maxWaveCount: first.totalCount, totalSpawnCount: first.totalCount },
        };
    }

    /** 仅为v3迁移构建当前一波的旧人口模板，不缓存历史波次。 */
    public buildLegacyEndlessWave(wave: number, version = 1) {
        return endlessModeRules.buildWave(wave,
            app.dataConfig.getTable<Record<string, EndlessReferenceMap>>('mapData'), this._endlessEliteOrder,
            { legacyPopulation: version === 1, eliteIds: endlessModeRules.getLegacyEliteIds(wave, this._endlessEliteOrder) });
    }

    /** 独立考核只保留精英和首领，不改动当前普通波缓存。 */
    public buildEndlessAssessment(wave: number, eliteIds?: number[]) {
        /** 考核所属波次的完整模板。 */
        const runtime = endlessModeRules.buildWave(wave,
            app.dataConfig.getTable<Record<string, EndlessReferenceMap>>('mapData'), this._endlessEliteOrder,
            { eliteIds, seed: this._endlessEliteSeed });
        /** 考核单位不占用普通集群出生区域。 */
        const entries = runtime.enemySpawnList.filter(entry => app.dataConfig.getTable('unitData')[String(entry.enemyId)].unitType !== 'enemy');
        return { ...runtime, enemySpawnList: entries, totalCount: entries.length, isClusterWave: false, clusterCount: 0 };
    }

    /** 开波或验证续局时直接定位，释放历史配置，不逐波补建。 */
    public prepareEndlessWave(wave: number, eliteIds?: number[], seed = this._endlessEliteSeed) {
        /** 当前无尽运行时。 */
        const stage = this._currentStageRuntime;
        if (!stage.waveMap.has(wave) || eliteIds !== undefined) {
            /** 指定波次直接构建的模板。 */
            const runtime = endlessModeRules.buildWave(wave,
                app.dataConfig.getTable<Record<string, EndlessReferenceMap>>('mapData'), this._endlessEliteOrder, { eliteIds, seed });
            stage.waveList = [runtime];
            stage.waveMap.clear();
            stage.waveMap.set(wave, runtime);
        }
        return stage.waveMap.get(wave);
    }

    /** 整理刷怪配置并构建当前关卡缓存 */
    private buildSpawnRuntime() {
        const mapTable = app.dataConfig.getTable<Record<string, MapRow>>('mapData');
        /** 当前地图配置键 */
        const mapKey = String(this._mapId);
        /** 当前地图配置 */
        const mapRow = mapTable[mapKey];
        if (!mapRow) {
            throw new Error(`[EnemySpawnData] 地图配置不存在: mapId=${this._mapId}`);
        }
        if (this._battleMode === BattleMode.NORMAL && (!Number.isSafeInteger(mapRow.recommendedPower) || mapRow.recommendedPower < 0)) {
            throw new Error(`[EnemySpawnData] 关卡推荐战力非法: mapId=${this._mapId}`);
        }
        /** 当前地图统一波次配置表名称 */
        const spawnWaveTableName = this._battleMode === BattleMode.ENDLESS
            ? ENDLESS_SPAWN_WAVE_TABLE_NAME
            : String(mapRow.spawnWave);
        /** 当前地图统一波次配置表 */
        const spawnWaveTable = app.dataConfig.getTable<Record<string, SpawnWaveRow>>(spawnWaveTableName);
        /** 当前关卡全局怪物系数 */
        const globalMultiplier = this._battleMode === BattleMode.ENDLESS
            ? 1
            : this.parseOptionalPositiveNumber(mapRow.globalMultiplier, 'mapData', mapKey, 'globalMultiplier', 1);
        /** 各类单位独立约束攻击与护甲，不再用攻击上限压低生命。 */
        const normalScaling = readEnemySpawnScaling(mapRow.normalAttributeMultiplier);
        const eliteScaling = readEnemySpawnScaling(mapRow.eliteAttributeMultiplier);
        const bossScaling = readEnemySpawnScaling(mapRow.bossAttributeMultiplier);
        /** 新模式只在普通关卡显式启用。 */
        const advanceByRemaining = this._battleMode === BattleMode.NORMAL && mapRow.waveProgressMode === 'remaining';
        if (mapRow.waveProgressMode !== undefined && mapRow.waveProgressMode !== 'remaining') throw new Error('[EnemySpawnData] 波次推进模式非法');
        /** 新波次明确保存原定时长，不随45秒网格的末次时间漂移。 */
        const configuredDuration = this._battleMode === BattleMode.NORMAL && mapRow.stageDuration !== undefined
            ? this.parseRequiredPositiveNumber(mapRow.stageDuration, 'mapData', mapKey, 'stageDuration') : undefined;
        /** 加载阶段一次合成，单位出生和读档继续复用既有倍率快照。 */
        const combine = (base: Readonly<EnemySpawnScaling>, half: Readonly<EnemySpawnScaling>) => Object.freeze({
            health: base.health * half.health, attack: base.attack * half.attack,
            armor: base.armor * half.armor, speed: base.speed * half.speed, experience: base.experience * half.experience,
        });
        /** 保留既有半场倍率，新字段仅覆盖生命和经验。 */
        const secondHalfScaling = combine(normalScaling, readEnemySpawnScaling(mapRow.secondHalfMultiplier));
        /** 首领出生生命统一使用下半场倍率，其余属性仍按出生半场选择。 */
        const secondHalfBossScaling = combine(bossScaling, readEnemySpawnScaling(mapRow.secondHalfBossMultiplier));
        /** 可选调参开关明确兼容当前远端表；配置后必须完整提供两个正数。 */
        const overrideNormalScaling = (values: number[], field: string) => {
            if (values === undefined) return secondHalfScaling;
            if (!Array.isArray(values) || (values.length !== 0 && (values.length !== 2
                || values.some(value => !Number.isFinite(value) || value <= 0)))) {
                throw new Error(`[EnemySpawnData] 普通波次生命经验倍率非法: mapId=${this._mapId}, field=${field}`);
            }
            if (values.length === 0) return secondHalfScaling;
            return Object.freeze({ ...secondHalfScaling,
                health: normalScaling.health * values[0], experience: normalScaling.experience * values[1] });
        };
        /** 独立缓存集群与狼群快照，旧表继续沿用既有集群规则。 */
        const secondHalfClusterScaling = overrideNormalScaling(mapRow.secondHalfClusterHealthExpMultiplier, 'secondHalfClusterHealthExpMultiplier');
        /** 当前地图怪物波次运行时数据 */
        const stageRuntime: SpawnStageRuntime = {
            recommendedPower: this._battleMode === BattleMode.NORMAL ? mapRow.recommendedPower : 0,
            advanceByRemaining,
            clusterStartTime: configuredDuration === undefined || advanceByRemaining ? undefined : Math.ceil(configuredDuration * 0.3),
            clusterInterval: configuredDuration === undefined || advanceByRemaining ? undefined : 45,
            plannedDuration: 0,
            firstHalfScaling: normalScaling,
            firstHalfEliteScaling: eliteScaling,
            firstHalfBossScaling: Object.freeze({ ...bossScaling, health: secondHalfBossScaling.health }),
            secondHalfScaling,
            secondHalfNormalScaling: overrideNormalScaling(mapRow.secondHalfNormalHealthExpMultiplier, 'secondHalfNormalHealthExpMultiplier'),
            secondHalfClusterScaling,
            secondHalfClusterWolfScaling: mapRow.secondHalfClusterWolfMultiplier === undefined
                ? secondHalfClusterScaling : combine(normalScaling, readEnemySpawnScaling(mapRow.secondHalfClusterWolfMultiplier)),
            secondHalfEliteScaling: combine(eliteScaling, readEnemySpawnScaling(mapRow.secondHalfEliteMultiplier === undefined
                ? mapRow.secondHalfMultiplier : mapRow.secondHalfEliteMultiplier)),
            secondHalfBossScaling,
            mapId: this._mapId,
            name: String(mapRow.name),
            enemyMaxCount: this.parseRequiredPositiveNumber(mapRow.enemyMaxCount, 'mapData', mapKey, 'enemyMaxCount'),
            waveList: [],
            waveMap: new Map(),
            warmupSummary: {
                enemyIdList: [],
                maxCountByEnemyId: new Map(),
                maxWaveCount: 0,
                totalSpawnCount: 0,
            },
        };

        const waveKeyList = Object.keys(spawnWaveTable);
        waveKeyList.sort((left, right) => Number(left) - Number(right));
        for (let i = 0; i < waveKeyList.length; i++) {
            const waveKey = waveKeyList[i];
            const waveRow = spawnWaveTable[waveKey];
            const waveRuntime: SpawnWaveRuntime = this.buildWaveRuntime(waveKey, waveRow, globalMultiplier);
            if (this._battleMode === BattleMode.NORMAL && mapRow.normalWaveMultiplier !== undefined) {
                /** 精英/Boss与杂兵使用已分开的波次，不混改大型目标数值。 */
                const units = app.dataConfig.getTable<Record<string, { unitType: string }>>('unitData');
                if (!Number.isFinite(mapRow.normalWaveMultiplier) || mapRow.normalWaveMultiplier <= 0) throw new Error('[EnemySpawnData] 普通波次倍率非法');
                if (waveRuntime.enemySpawnList.every(entry => units[entry.enemyId].unitType === 'enemy')) waveRuntime.baseMultiplier *= mapRow.normalWaveMultiplier;
            }
            if (this._battleMode === BattleMode.NORMAL && !advanceByRemaining && mapRow.phaseCountMultipliers !== undefined && mapRow.phaseCountMultipliers.length > 0) {
                this.applyPhaseBudget(waveRuntime, mapRow.phaseCountMultipliers, spawnWaveTable, configuredDuration);
            }
            if (this._battleMode === BattleMode.NORMAL && mapRow.monsterEcologyId !== undefined) {
                this.applyMonsterEcology(waveRuntime, mapRow.monsterEcologyId);
            }
            if (advanceByRemaining && this._mapId >= 1 && this._mapId <= 200 && waveRuntime.startTime === 0 && waveRuntime.duration > 0
                && !waveRuntime.isClusterWave && !waveRuntime.bossWave) {
                /** 原配置平均密度作为曲线终点，开场总密度从每两秒一只线性增长。 */
                const configuredCount = waveRuntime.totalCount;
                for (const entry of waveRuntime.enemySpawnList) {
                    /** 多怪物条目按原预算占比分摊起始密度。 */
                    const startRate = 0.5 * entry.count / configuredCount;
                    /** 原均匀密度作为一分钟曲线终点。 */
                    const endRate = entry.count / waveRuntime.duration;
                    entry.spawnRateStart = startRate;
                    entry.spawnRateAcceleration = (endRate - startRate) / waveRuntime.duration;
                    entry.count = Math.round((startRate * waveRuntime.duration + entry.count) / 2);
                    if (this._mapId >= 11) {
                        entry.subsequentEnemyId = 152;
                        entry.enemySwitchTime = 15;
                    }
                }
                waveRuntime.totalCount = waveRuntime.enemySpawnList.reduce((sum, entry) => sum + entry.count, 0);
            }
            if (advanceByRemaining) {
                if (waveRuntime.advanceTimeout === undefined || waveRuntime.advanceRemainingRatio === undefined) throw new Error('[EnemySpawnData] 顺序波次缺少推进参数');
                if (waveRuntime.bossWave) {
                    /** 复用原解析器构建独立支援，不读取最后一波或额外减半。 */
                    const supportCount = this.parseRequiredPositiveNumber(waveRow.bossSupportCount, 'spawnWave', waveKey, 'bossSupportCount');
                    const supportGroups = this.parseRequiredPositiveNumber(waveRow.bossSupportClusterWave, 'spawnWave', waveKey, 'bossSupportClusterWave');
                    const supportEcology = this.parseRequiredPositiveNumber(waveRow.bossSupportEcologyId, 'spawnWave', waveKey, 'bossSupportEcologyId');
                    if (!Number.isInteger(supportCount) || !Number.isInteger(supportGroups) || !Number.isInteger(supportEcology)) throw new Error('[EnemySpawnData] Boss支援数量和生态编号必须为整数');
                    const support = this.buildWaveRuntime(waveKey, { ...waveRow, startTime: Math.max(60, waveRuntime.startTime),
                        enemyId: [110], count: [supportCount], clusterWave: supportGroups, duration: 0,
                        bossWave: false, isClusterWave: true, clearPrevEnemy: false,
                        advanceTimeout: waveRow.bossSupportTimeout, advanceRemainingRatio: waveRow.bossSupportRemainingRatio }, globalMultiplier);
                    support.wave = -waveRuntime.wave;
                    if (mapRow.normalWaveMultiplier !== undefined) support.baseMultiplier *= mapRow.normalWaveMultiplier;
                    this.applyMonsterEcology(support, supportEcology);
                    if (support.advanceTimeout === undefined || support.advanceTimeout <= 0 || support.advanceRemainingRatio === undefined) throw new Error('[EnemySpawnData] Boss支援缺少推进参数');
                    waveRuntime.bossSupportWave = support;
                }
                /** 同时检查原始群怪与独立Boss支援的实际数量。 */
                const groups = waveRuntime.bossSupportWave === undefined ? [waveRuntime] : [waveRuntime, waveRuntime.bossSupportWave];
                const maxGroups = Math.min(9, 6 + Math.ceil(Math.max(0, this._mapId - 10) / 20));
                for (const group of groups) if (group.isClusterWave) {
                    const perGroup = group.totalCount / group.clusterCount;
                    if (group.clusterCount > maxGroups || perGroup < 15 || perGroup > 30 || group.totalCount > 140) throw new Error('[EnemySpawnData] 群怪数量超出约束');
                }
            }
            if (stageRuntime.waveMap.has(waveRuntime.wave)) {
                throw new Error(`[EnemySpawnData] 波次编号重复: table=${spawnWaveTableName}, wave=${waveRuntime.wave}`);
            }

            stageRuntime.waveMap.set(waveRuntime.wave, waveRuntime);
            stageRuntime.waveList.push(waveRuntime);
        }

        // 第二关起必须存在胜利目标；旧表未配置首领时，在最后常规波补入默认首领。
        if (this._battleMode === BattleMode.NORMAL && this._mapId > 1
            && !stageRuntime.waveList.some(wave => wave.bossWave)) {
            /** 补充首领沿用关卡基础倍率，不叠加普通怪倍率 */
            const bossWave: SpawnWaveRuntime = {
                wave: Math.max(...stageRuntime.waveList.map(wave => wave.wave)) + 1,
                startTime: Math.max(...stageRuntime.waveList.map(wave => wave.startTime)),
                duration: 0, baseMultiplier: globalMultiplier,
                enemySpawnList: [{ enemyId: 301, count: 1, spawnInterval: 0 }],
                totalCount: 1, bossWave: true, hatred: true,
                clearPrevEnemy: false, isClusterWave: false, clusterCount: 0,
            };
            stageRuntime.waveList.push(bossWave);
            stageRuntime.waveMap.set(bossWave.wave, bossWave);
        }

        if (this._battleMode === BattleMode.ENDLESS || advanceByRemaining) {
            stageRuntime.waveList.sort(this.sortEndlessWaveRuntime);
        } else {
            stageRuntime.waveList.sort(this.sortWaveRuntime);
        }
        if (advanceByRemaining) {
            /** 每关第一次群怪只允许一群，后续上限另按关卡段验证。 */
            const firstCluster = stageRuntime.waveList.find(wave => wave.isClusterWave);
            if (firstCluster === undefined || firstCluster.clusterCount !== 1) throw new Error('[EnemySpawnData] 首次群怪必须配置一群');
        }
        if (this._battleMode === BattleMode.NORMAL && this._mapId === 1 && !advanceByRemaining) {
            /** 第一关精英来源配置 */
            const units = app.dataConfig.getTable<Record<string, { unitType: string }>>('unitData');
            for (const wave of stageRuntime.waveList) {
                /** 当前波次内的精英条目下标 */
                for (let i = 0; i < wave.enemySpawnList.length; i++) {
                    if (wave.enemySpawnList[i].count > 0 && units[String(wave.enemySpawnList[i].enemyId)].unitType === 'elites') {
                        stageRuntime.finalEliteTarget = { wave: wave.wave, entryIndex: i };
                    }
                }
            }
            if (stageRuntime.finalEliteTarget === undefined) throw new Error('[EnemySpawnData] 第一关未配置通关精英');
        }
        if (this._battleMode === BattleMode.NORMAL && advanceByRemaining && mapRow.monsterEcologyId !== undefined) {
            /** 关内集群按组独立抽选，数量、分组和推进预算不变。 */
            const clusters = stageRuntime.waveList.filter(wave => wave.isClusterWave && !wave.bossWave);
            for (let round = 0; round < clusters.length; round++) {
                /** 持久化本轮的概率阶段，Boss替换预算后仍使用本轮难度。 */
                const wave = clusters[round];
                wave.clusterRound = round;
                wave.clusterTotal = clusters.length;
                wave.enemySpawnList = buildClusterWaveEntries(this._mapId, round, clusters.length, wave.totalCount,
                    wave.clusterCount, Math.imul(this._mapId, 65537) + round);
            }
            for (const boss of stageRuntime.waveList.filter(wave => wave.bossSupportWave !== undefined)) {
                /** 支援模板只提供预算和末轮概率，激活时按实际轮次确定种子。 */
                boss.bossSupportWave.clusterRound = clusters.length - 1;
                boss.bossSupportWave.clusterTotal = clusters.length;
            }
        }
        this.buildStageWarmupSummary(stageRuntime);
        /** 常规波结束判定与计时面板使用相同规则，不随加时改变半场边界。 */
        const normalWaves = stageRuntime.waveList.filter(wave => !wave.bossWave);
        if (normalWaves.length === 0) throw new Error('[EnemySpawnData] 关卡缺少常规波次');
        stageRuntime.plannedDuration = advanceByRemaining ? 60 + stageRuntime.waveList.filter(wave => wave.isClusterWave).length * 30
            : configuredDuration === undefined ? Math.max(...normalWaves.map(wave => wave.startTime)) + BATTLE_CLEAR_EXTEND_SECOND : configuredDuration;
        this._currentStageRuntime = stageRuntime;
    }

    /** 只在加载阶段按十阶段预算调整普通怪，不增加逐帧调度开销。 */
    private applyPhaseBudget(wave: SpawnWaveRuntime, multipliers: number[], rows: Record<string, SpawnWaveRow>, plannedDuration?: number) {
        if (multipliers.length !== 10 || multipliers.some(value => !Number.isFinite(value) || value <= 0)) {
            throw new Error(`[EnemySpawnData] 十阶段数量倍率非法: mapId=${this._mapId}`);
        }
        /** 波次模板的实际预定总时长，不依赖玩家实时属性。 */
        const duration = plannedDuration === undefined
            ? Math.max(...Object.values(rows).filter(row => row.bossWave !== true).map(row => row.startTime)) + BATTLE_CLEAR_EXTEND_SECOND : plannedDuration;
        /** 当前波次所属的十段节奏索引。 */
        const phase = Math.min(9, Math.floor(wave.startTime / duration * 10));
        /** 单位类型配置，用于仅调整普通怪预算。 */
        const units = app.dataConfig.getTable<Record<string, { unitType: string }>>('unitData');
        for (const entry of wave.enemySpawnList) {
            if (units[entry.enemyId].unitType === 'enemy') {
                entry.count = Math.max(1, Math.round(entry.count * multipliers[phase]));
                entry.spawnInterval = wave.duration > 0 ? wave.duration / entry.count : 0;
            }
        }
        wave.totalCount = wave.enemySpawnList.reduce((sum, entry) => sum + entry.count, 0);
    }

    /** 构建单波运行时数据 */
    private buildWaveRuntime(waveKey: string, waveRow: SpawnWaveRow, globalMultiplier: number) {
        const wave = Number(waveKey);
        if (!Number.isFinite(wave) || wave <= 0) {
            throw new Error(`[EnemySpawnData] 波次编号非法: wave=${waveKey}`);
        }

        /** 是否为 Boss 波次 */
        const bossWave = waveRow.bossWave === true;
        if (waveRow.hatred !== undefined && typeof waveRow.hatred !== 'boolean') {
            throw new Error(`[EnemySpawnData] Boss 仇恨配置必须为布尔值: row=${waveKey}, hatred=${waveRow.hatred}`);
        }
        /** 波次运行时起始时间 */
        const startTime = Number(waveRow.startTime);
        if (!Number.isFinite(startTime) || startTime < 0) {
            throw new Error(`[EnemySpawnData] 波次开始时间非法: row=${waveKey}, startTime=${waveRow.startTime}`);
        }

        const enemyIdList = this.parseRequiredIntegerArray(waveRow.enemyId, 'spawnWave', waveKey, 'enemyId', true);
        const countList = this.parseRequiredIntegerArray(waveRow.count, 'spawnWave', waveKey, 'count', true);
        const duration = this.parseRequiredNumber(waveRow.duration, 'spawnWave', waveKey, 'duration', false);
        /** 旧表不配置则仍使用时间调度；新表的0用于附加精英直接放行。 */
        const advanceTimeout = waveRow.advanceTimeout === undefined ? undefined : this.parseRequiredNumber(waveRow.advanceTimeout, 'spawnWave', waveKey, 'advanceTimeout', false);
        let advanceRemainingRatio = waveRow.advanceRemainingRatio === undefined ? undefined : this.parseRequiredNumber(waveRow.advanceRemainingRatio, 'spawnWave', waveKey, 'advanceRemainingRatio', false);
        if ((advanceTimeout !== undefined && advanceTimeout < 0) || (advanceRemainingRatio !== undefined && (advanceRemainingRatio < 0 || advanceRemainingRatio >= 1))) throw new Error('[EnemySpawnData] 波次推进参数非法');
        /** 波次系数占关卡全局系数的比例 */
        const waveMultiplier = this.parseRequiredNumber(waveRow.baseMultiplier, 'spawnWave', waveKey, 'baseMultiplier', true);
        /** 最终怪物系数 */
        const baseMultiplier = globalMultiplier * waveMultiplier;
        this.assertSameArrayLength(waveKey, 'enemyId', enemyIdList.length, 'count', countList.length);

        /** 配置的集群数量 */
        const configuredClusterCount = waveRow.clusterWave;
        if (configuredClusterCount !== undefined
            && (!Number.isInteger(configuredClusterCount) || configuredClusterCount < 0)) {
            throw new Error(`[EnemySpawnData] 集群数量非法: row=${waveKey}, clusterWave=${configuredClusterCount}`);
        }
        /** 旧配置仅标记集群时保持单集群行为 */
        const clusterCount = configuredClusterCount > 0 ? configuredClusterCount : waveRow.isClusterWave === true ? 1 : 0;
        // 多组集群降低提前推进阈值，避免大波尚未充分清理就连续堆怪。
        if (this._battleMode === BattleMode.NORMAL && advanceTimeout > 0 && clusterCount > 0) {
            advanceRemainingRatio = clusterCount >= 5 ? 0.35
                : clusterCount === 4 ? 0.4 : clusterCount === 3 ? 0.45 : 0.5;
        }

        const enemySpawnList: SpawnEnemyRuntime[] = [];
        let totalCount = 0;
        for (let i = 0; i < enemyIdList.length; i++) {
            const enemyId = enemyIdList[i];
            /** 当前怪物在全部集群中的生成总量 */
            const count = countList[i] * Math.max(1, clusterCount);
            if (!Number.isSafeInteger(count)) {
                throw new Error(`[EnemySpawnData] 集群怪物总量非法: row=${waveKey}, enemyId=${enemyId}, count=${count}`);
            }
            const spawnInterval = count > 0 && duration > 0 ? duration / count : 0;
            enemySpawnList.push({
                enemyId: enemyId,
                count: count,
                spawnInterval: spawnInterval,
            });
            totalCount += count;
        }

        return {
            advanceTimeout, advanceRemainingRatio,
            wave: wave,
            startTime: startTime,
            duration: duration,
            baseMultiplier: baseMultiplier,
            enemySpawnList: enemySpawnList,
            totalCount: totalCount,
            bossWave: bossWave,
            hatred: waveRow.hatred !== false,
            clearPrevEnemy: waveRow.clearPrevEnemy === true,
            isClusterWave: clusterCount > 0,
            clusterCount: clusterCount,
        };
    }

    /** 生态抽样发生在加载阶段，生成阶段继续使用原波次和总预算。 */
    private applyMonsterEcology(wave: SpawnWaveRuntime, ecologyId: number) {
        /** 单位分类只来自怪物表，不复用支线精英池。 */
        const units = app.dataConfig.getTable<Record<string, { unitType: string; canCluster: boolean }>>('unitData');
        /** 本关普通生态配置 */
        const ecology = app.dataConfig.getTable<Record<string, MonsterEcologyRow>>('monsterEcologyData')[String(ecologyId)];
        /** 波次内独立随机状态，重试与读档保留同一精英构成。 */
        let eliteSeed = (Math.imul(this._mapId, 65537) + wave.wave) >>> 0;
        for (const entry of wave.enemySpawnList) {
            if (units[String(entry.enemyId)].unitType === 'elites') {
                if (ecology.eliteIds.length === 0) throw new Error('[EnemySpawnData] 精英随机池为空');
                eliteSeed = Math.imul(eliteSeed ^ (eliteSeed >>> 16), 0x45d9f3b) >>> 0;
                eliteSeed = (Math.imul(eliteSeed, 1664525) + 1013904223) >>> 0;
                entry.enemyId = ecology.eliteIds[Math.floor(eliteSeed / 4294967296 * ecology.eliteIds.length)];
            }
        }
        /** 保留精英与首领，普通名额汇总后在同一波次内分配。 */
        const fixedEntries = wave.enemySpawnList.filter(entry => units[String(entry.enemyId)].unitType !== 'enemy');
        /** 本波普通怪总预算 */
        const count = wave.enemySpawnList.reduce((total, entry) => total + (units[String(entry.enemyId)].unitType === 'enemy' ? entry.count : 0), 0);
        if (count === 0) return;
        /** 显式飞龙集群占用既有集群预算，其余波次按生态抽样。 */
        const fixedDragonCluster = wave.isClusterWave && wave.enemySpawnList.length === 1 && wave.enemySpawnList[0].enemyId === 108;
        /** 开局两次蜘蛛集群沿用新手节奏。 */
        const counts = wave.startTime < 50
            ? new Map([[110, count]])
            : fixedDragonCluster ? new Map([[108, count]])
                : buildEcologyCounts(ecology, count, wave.isClusterWave, Math.imul(this._mapId, 65537) + wave.wave);
        wave.enemySpawnList = [];
        for (const [enemyId, amount] of counts) {
            if (units[String(enemyId)].unitType !== 'enemy' || (wave.isClusterWave && !units[String(enemyId)].canCluster)) {
                throw new Error('[EnemySpawnData] 普通生态包含错误单位类型或禁用集群怪: ' + enemyId);
            }
            wave.enemySpawnList.push({ enemyId, count: amount, spawnInterval: wave.duration > 0 ? wave.duration / amount : 0 });
        }
        // 精英和首领保持本波归属；当前首领使用独立波次，其来源索引不变。
        if (fixedEntries.length > 0) {
            if (wave.bossWave) wave.enemySpawnList = [...fixedEntries, ...wave.enemySpawnList];
            else wave.enemySpawnList.push(...fixedEntries);
        }
    }

    /** 构建单关预热统计 */
    private buildStageWarmupSummary(stageRuntime: SpawnStageRuntime) {
        const warmupSummary = stageRuntime.warmupSummary;
        const enemyIdSet: Set<number> = new Set();
        const maxCountByEnemyId: Map<number, number> = new Map();

        /** Boss支援不进入主波次顺序，但必须预热它实际使用的物种。 */
        const waves = stageRuntime.waveList.flatMap(wave => wave.bossSupportWave === undefined ? [wave] : [wave, wave.bossSupportWave]);
        for (let i = 0; i < waves.length; i++) {
            const waveRuntime = waves[i];
            warmupSummary.totalSpawnCount += waveRuntime.totalCount;
            if (waveRuntime.totalCount > warmupSummary.maxWaveCount) {
                warmupSummary.maxWaveCount = waveRuntime.totalCount;
            }

            for (let j = 0; j < waveRuntime.enemySpawnList.length; j++) {
                const enemySpawnRuntime = waveRuntime.enemySpawnList[j];
                /** 分时散怪的两种单位都提前加载，不重复增加波次预算。 */
                const enemyIds = waveRuntime.clusterRound !== undefined ? [110, 101,
                    ...(stageRuntime.mapId >= 6 ? [108] : []), ...(stageRuntime.mapId >= 11 ? [152] : []),
                    ...(stageRuntime.mapId >= 15 ? [104] : []), ...(stageRuntime.mapId >= 17 ? [106] : []),
                    ...(stageRuntime.mapId >= 20 ? [105] : []), ...(stageRuntime.mapId >= 35 ? [103] : [])]
                    : enemySpawnRuntime.subsequentEnemyId === undefined ? [enemySpawnRuntime.enemyId]
                    : [enemySpawnRuntime.enemyId, enemySpawnRuntime.subsequentEnemyId];
                for (const enemyId of enemyIds) {
                    enemyIdSet.add(enemyId);
                    /** 本物种的预热数量上限。 */
                    const oldMaxCount = maxCountByEnemyId.get(enemyId);
                    /** 按整波预算预热候选物种，覆盖Boss重新抽选和同种多组。 */
                    const warmupCount = waveRuntime.clusterRound === undefined ? enemySpawnRuntime.count : waveRuntime.totalCount;
                    if (oldMaxCount === undefined || warmupCount > oldMaxCount) {
                        maxCountByEnemyId.set(enemyId, warmupCount);
                    }
                }
            }
        }

        warmupSummary.enemyIdList = Array.from(enemyIdSet.values()).sort(this.sortNumber);
        warmupSummary.maxCountByEnemyId = maxCountByEnemyId;
    }

    /** 波次按配置时间排列 */
    private sortWaveRuntime(left: SpawnWaveRuntime, right: SpawnWaveRuntime) {
        if (left.startTime !== right.startTime) {
            return left.startTime - right.startTime;
        }
        return left.wave - right.wave;
    }

    /** 无尽模式严格按波次编号推进 */
    private sortEndlessWaveRuntime(left: SpawnWaveRuntime, right: SpawnWaveRuntime) {
        return left.wave - right.wave;
    }

    /** 数字升序 */
    private sortNumber(left: number, right: number) {
        return left - right;
    }

    /** 解析必填整数数组 */
    private parseRequiredIntegerArray(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
        mustBePositive: boolean,
    ) {
        if (!Array.isArray(rawValue)) {
            throw new Error(`[EnemySpawnData] 配置字段不是数组: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        const numberList: number[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            const currentValue = Number(rawValue[i]);
            if (!Number.isFinite(currentValue)) {
                throw new Error(`[EnemySpawnData] 配置数组存在非法数字: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
            }
            if (mustBePositive && currentValue <= 0) {
                throw new Error(`[EnemySpawnData] 配置数组项必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${currentValue}`);
            }
            numberList.push(currentValue | 0);
        }
        return numberList;
    }

    /** 解析必填数字配置 */
    private parseRequiredNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
        mustBePositive: boolean,
    ) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EnemySpawnData] 配置字段不是有效数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        if (mustBePositive && numberValue <= 0) {
            throw new Error(`[EnemySpawnData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${numberValue}`);
        }
        return numberValue;
    }

    /** 解析可选正数配置，字段缺失时使用默认值 */
    private parseOptionalPositiveNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
        defaultValue: number,
    ) {
        if (rawValue === undefined) {
            return defaultValue;
        }
        return this.parseRequiredNumber(rawValue, tableName, rowKey, fieldName, true);
    }

    /** 校验两个配置数组长度一致 */
    private assertSameArrayLength(
        rowKey: string,
        leftFieldName: string,
        leftLength: number,
        rightFieldName: string,
        rightLength: number,
    ) {
        if (leftLength === rightLength) {
            return;
        }
        throw new Error(`[EnemySpawnData] 配置数组长度不一致: row=${rowKey}, ${leftFieldName}.length=${leftLength}, ${rightFieldName}.length=${rightLength}`);
    }

    /** 解析必填正整数配置 */
    private parseRequiredPositiveNumber(
        rawValue: unknown,
        tableName: string,
        rowKey: string,
        fieldName: string,
    ) {
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue) || numberValue <= 0) {
            throw new Error(`[EnemySpawnData] 配置字段必须大于0: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
        }
        return numberValue | 0;
    }

    /** 获取当前关卡运行时数据 */
    public getCurrentStageRuntime() {
        return this._currentStageRuntime;
    }

    /** 获取当前关卡会出现的怪物编号列表 */
    public getCurrentStageEnemyIdList() {
        return this.getCurrentStageRuntime().warmupSummary.enemyIdList;
    }

    /** 获取当前关卡单波最高刷怪数量 */
    public getCurrentStageMaxWaveCount() {
        return this.getCurrentStageRuntime().warmupSummary.maxWaveCount;
    }

    /** 获取当前关卡总刷怪数量 */
    public getCurrentStageTotalSpawnCount() {
        return this.getCurrentStageRuntime().warmupSummary.totalSpawnCount;
    }

    /** 获取当前关卡每种怪物的建议预热上限 */
    public getCurrentStageWarmupCountByEnemyId() {
        return this.getCurrentStageRuntime().warmupSummary.maxCountByEnemyId;
    }
}
