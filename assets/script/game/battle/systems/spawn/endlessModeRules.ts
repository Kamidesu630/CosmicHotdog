import type { SpawnEnemyRuntime, SpawnWaveRuntime } from './enemySpawnData';
import type { MonsterEcologyRow } from './monsterEcology';
import { applyCombatPowerCorrection, buildCombatPowerCorrection, readEnemySpawnScaling, EnemySpawnScaling } from './enemyStageBalance';

/** 无尽对标的主线数值及奖励配置。 */
export interface EndlessReferenceMap {
    /** 主线推荐战力。 */
    recommendedPower: number;
    /** 主线基础怪物系数。 */
    globalMultiplier: number;
    /** 普通怪五项倍率。 */
    normalAttributeMultiplier: number[];
    /** 精英五项倍率。 */
    eliteAttributeMultiplier: number[];
    /** 首领五项倍率。 */
    bossAttributeMultiplier: number[];
    /** 下半场普通怪五项倍率。 */
    secondHalfMultiplier?: number[];
    /** 下半场精英独立倍率，旧表未配置时沿用普通怪倍率。 */
    secondHalfEliteMultiplier?: number[];
    /** 下半场集群狼和飞龙独立倍率。 */
    secondHalfClusterWolfMultiplier?: number[];
    /** 下半场散怪生命与经验覆盖，空数组表示不覆盖。 */
    secondHalfNormalHealthExpMultiplier?: number[];
    /** 下半场集群生命与经验覆盖，空数组表示不覆盖。 */
    secondHalfClusterHealthExpMultiplier?: number[];
    /** 下半场首领独立倍率。 */
    secondHalfBossMultiplier?: number[];
    /** 主线精英生态。 */
    monsterEcologyId: number;
}

/** 仅在开波、读档和结算时计算，不增加逐帧工作。 */
export class EndlessModeRules {
    /** 以二〇二六年十一月十三日为夜晚基准，之后按本地自然日交替。 */
    private readonly _dailyNightAnchor = Date.UTC(2026, 10, 13);
    /** 每阶段五波，十波一次首领。 */
    private readonly _stageWaves = 5;
    /** 战力不足五千点时达到额外属性增幅上限。 */
    private readonly _maxPowerDeficit = 5000;
    /** 战力不足时怪物生命最高放大至一百倍，攻击沿用半幅增量。 */
    private readonly _maxHealthMultiplier = 100;
    /** 独立考核每隔一百五十有效战斗秒至少推进一次。 */
    private readonly _assessmentInterval = 150;
    /** 开局散怪自然刷新秒数。 */
    private readonly _waveInterval = 45;
    /** 集群自然刷新上限，开局散怪仍保留四十五秒。 */
    private readonly _clusterInterval = 30;
    /** 每阶段五波的初始集群数量。 */
    private readonly _clusterCounts = [1, 2, 2, 3, 3];
    /** 每阶段五波每群的怪物数量。 */
    private readonly _monsterCounts = [10, 10, 15, 15, 20];
    /** 每提升一个五波难度阶段，集群基数增加一群。 */
    private readonly _clusterGrowthPerStage = 1;
    /** 每提升一个五波难度阶段，每群基数增加一只。 */
    private readonly _monsterGrowthPerStage = 1;
    /** 怪物依次单种、相邻混搭登场，全部登场后排除蜘蛛混搭。 */
    private readonly _monsterOrder = [110, 101, 108, 105, 152, 104, 106, 107, 103];
    /** 战力锚点延展至四百二十波八万，之后继续沿末段斜率增长。 */
    private readonly _powerAnchors = [[5, 200], [30, 10000], [60, 20000], [120, 30000], [180, 40000],
        [240, 50000], [300, 60000], [360, 70000], [420, 80000]];

    /** 新局使用每日地图，按本地年月日换算天数，避免夏令时影响交替。 */
    public getDailyMapId(date: number) {
        /** 入场申请所属的本地日期。 */
        const localDate = new Date(date);
        if (!Number.isSafeInteger(date) || !Number.isFinite(localDate.getTime())) throw new Error('[EndlessModeRules] 每日地图日期非法');
        /** 仅比较自然日，夜晚使用第一关地图，白天使用第二关地图。 */
        const days = (Date.UTC(localDate.getFullYear(), localDate.getMonth(), localDate.getDate()) - this._dailyNightAnchor) / 86400000;
        return days % 2 === 0 ? 1 : 2;
    }

    /** 只在开波合成半场及战力差额倍率，首波散怪使用上半场，出生时直接复用快照。 */
    public buildSpawnScalings(wave: number, map: EndlessReferenceMap, heroPower: number) {
        /** 当前五波目标战力的修正，不随局内临时属性变化。 */
        const correction = buildCombatPowerCorrection(this.getPower(wave), heroPower, this._maxPowerDeficit, this._maxHealthMultiplier);
        /** 每完成十波，新出生怪物的掉落经验增加半倍。 */
        const experienceMultiplier = 1 + Math.floor((wave - 1) / 10) * 0.5;
        /** 主线普通怪的基础属性。 */
        const normal = readEnemySpawnScaling(map.normalAttributeMultiplier);
        /** 独立半场倍率相乘，生命与攻击再应用一次战力差额修正。 */
        const combine = (base: Readonly<EnemySpawnScaling>, values: number[]) => {
            /** 当前类型的下半场五项倍率。 */
            const half = readEnemySpawnScaling(values);
            return applyCombatPowerCorrection({ health: base.health * half.health, attack: base.attack * half.attack,
                armor: base.armor * half.armor, speed: base.speed * half.speed,
                experience: base.experience * half.experience * experienceMultiplier }, correction);
        };
        /** 开局首波散怪使用上半场基础属性，后续普通怪使用下半场，均保留战力差额修正。 */
        const enemy = wave === 1 ? applyCombatPowerCorrection(normal, correction) : combine(normal, map.secondHalfMultiplier);
        /** 主线覆盖值相对普通怪基础计算，不再次叠乘通用半场倍率。 */
        const overrideNormal = (values: number[]) => {
            if (values === undefined) return enemy;
            if (!Array.isArray(values) || (values.length !== 0 && (values.length !== 2
                || values.some(value => !Number.isFinite(value) || value <= 0)))) {
                throw new Error('[EndlessModeRules] 下半场生命经验覆盖必须包含两个正数');
            }
            if (values.length === 0) return enemy;
            return Object.freeze({ ...enemy, health: normal.health * values[0] * correction.health,
                experience: normal.experience * values[1] * experienceMultiplier });
        };
        /** 集群与狼群使用主线相同的独立覆盖规则。 */
        const cluster = overrideNormal(map.secondHalfClusterHealthExpMultiplier);
        return { enemy, normal: overrideNormal(map.secondHalfNormalHealthExpMultiplier), cluster,
            wolf: map.secondHalfClusterWolfMultiplier === undefined ? cluster : combine(normal, map.secondHalfClusterWolfMultiplier),
            elites: combine(readEnemySpawnScaling(map.eliteAttributeMultiplier), map.secondHalfEliteMultiplier === undefined
                ? map.secondHalfMultiplier : map.secondHalfEliteMultiplier),
            boss: combine(readEnemySpawnScaling(map.bossAttributeMultiplier), map.secondHalfBossMultiplier) };
    }

    /** 波次在外部存档边界必须为正整数。 */
    public validateWave(wave: number) {
        if (!Number.isSafeInteger(wave) || wave < 1) throw new Error(`[EndlessModeRules] 无尽波次非法: ${wave}`);
    }

    /** 五波内锁定难度，锚点波次与设计战力一致。 */
    public getPower(wave: number) {
        this.validateWave(wave);
        /** 当前阶段末波。 */
        const stageWave = Math.ceil(wave / this._stageWaves) * this._stageWaves;
        /** 当前使用的插值区间。 */
        let index = 0;
        while (index < this._powerAnchors.length - 2 && stageWave > this._powerAnchors[index + 1][0]) index++;
        /** 相邻战力锚点。 */
        const left = this._powerAnchors[index], right = this._powerAnchors[index + 1];
        return Math.round(left[1] + (right[1] - left[1]) * (stageWave - left[0]) / (right[0] - left[0]));
    }

    /** 奖励取不超过目标战力的最高主线档位，超出主线后沿用最高奖励档。 */
    public getMapId(wave: number, maps: Record<string, EndlessReferenceMap>) {
        /** 本阶段目标战力。 */
        const power = this.getPower(wave);
        /** 初始主线档位。 */
        let mapId = 1;
        for (const key of Object.keys(maps)) {
            /** 当前候选关卡编号。 */
            const id = Number(key);
            if (id > 0 && maps[key].recommendedPower <= power
                && maps[key].recommendedPower > maps[String(mapId)].recommendedPower) mapId = id;
        }
        return mapId;
    }

    /** 从主线关卡生态的首次出现顺序建立精英序列。 */
    public getEliteOrder(maps: Record<string, EndlessReferenceMap>, ecology: Record<string, MonsterEcologyRow>) {
        /** 去重后保持主线顺序的精英编号。 */
        const ids: number[] = [];
        for (const key of Object.keys(maps).sort((left, right) => Number(left) - Number(right))) {
            if (Number(key) > 0) {
                for (const id of ecology[String(maps[key].monsterEcologyId)].eliteIds) {
                    if (!ids.includes(id)) ids.push(id);
                }
            }
        }
        if (ids.length === 0) throw new Error('[EndlessModeRules] 主线精英序列为空');
        return ids;
    }

    /** 普通波数和累计战斗时间共用考核进度，先达条件即触发。 */
    public getAssessmentWave(wave: number, elapsedSeconds: number) {
        return Math.max(Math.floor(wave / this._stageWaves), Math.floor(elapsedSeconds / this._assessmentInterval)) * this._stageWaves;
    }

    /** 首领等级独立于地图编号。 */
    public getBossLevel(wave: number) {
        return 1 + Math.max(0, Math.floor(wave / 10) - 1) * 3;
    }

    /** 旧版精英序列只用于完成正在进行的考核，后续新波使用随机规则。 */
    public getLegacyEliteIds(wave: number, pool: number[]) {
        if (wave % 5 !== 0 || wave % 10 === 0) return [];
        /** 原小考核次数、精英数量及轮换起点。 */
        const assessment = Math.floor(wave / 10), count = 1 + Math.floor(assessment / pool.length), start = assessment % pool.length;
        return Array.from({ length: count }, (_, index) => pool[(start + index) % pool.length]);
    }

    /** 第五波解锁第一种，此后每五波按主线顺序解锁一种，池满后保持全部开放。 */
    public getUnlockedElitePool(wave: number, pool: number[]) {
        return pool.slice(0, Math.floor(wave / this._stageWaves));
    }

    /** 只从本波已解锁池独立抽取，已抽名单随存档恢复且允许重复。 */
    public getEliteIds(wave: number, pool: number[], seed: number) {
        if (wave % 5 !== 0) return [];
        /** 本次达到解锁条件的精英种类。 */
        const unlocked = this.getUnlockedElitePool(wave, pool);
        /** 十波增加一只，最多五只。 */
        const count = Math.min(5, 1 + Math.floor((wave - 1) / 10));
        /** 本局抽样状态不依赖其他技能或任务的随机调用次数。 */
        let state = (seed ^ Math.imul(wave, 0x9e3779b9)) >>> 0;
        return Array.from({ length: count }, () => {
            state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
            return unlocked[Math.floor(state / 4294967296 * unlocked.length)];
        });
    }

    /** 按波次直接生成当前模板，不累计历史波次。 */
    public buildWave(wave: number, maps: Record<string, EndlessReferenceMap>, eliteOrder: number[],
        options: { legacyPopulation?: boolean; eliteIds?: number[]; seed?: number } = {}): SpawnWaveRuntime {
        this.validateWave(wave);
        /** 旧人口仅用于存档迁移。 */
        const useLegacyPopulation = options.legacyPopulation === true;
        /** 当前难度阶段与阶段内位置。 */
        const stage = Math.floor((wave - 1) / this._stageWaves), phase = (wave - 1) % this._stageWaves;
        /** 全物种完成单种登场的阶段数。 */
        const introductionStages = this._monsterOrder.length * 2 - 1;
        /** 旧人口仅用于验证和迁移既有续局，当前规则从前期开始逐阶段累加。 */
        const extraGroups = useLegacyPopulation
            ? stage < introductionStages ? 0 : 1 + Math.floor((stage - introductionStages) / this._stageWaves)
            : stage * this._clusterGrowthPerStage;
        /** 首阶段先扣除开局散怪，其余阶段从第一群开始。 */
        const clusterPhase = stage === 0 ? Math.max(0, wave - 2) : phase;
        /** 本波实际集群数，首波使用散怪。 */
        const groups = wave === 1 ? 0 : this._clusterCounts[clusterPhase] + extraGroups;
        /** 阶段内的数量节奏叠加阶段成长，切换物种时不重置累计数量。 */
        const monstersPerGroup = this._monsterCounts[clusterPhase] + (useLegacyPopulation ? 0 : stage * this._monsterGrowthPerStage);
        /** 当前波参与的物种。 */
        const species = stage < introductionStages
            ? stage % 2 === 0 ? [this._monsterOrder[stage / 2]]
                : [this._monsterOrder[Math.floor(stage / 2)], this._monsterOrder[Math.floor(stage / 2) + 1]]
            : this._monsterOrder.slice(1);
        /** 生成条目，集群索引保持各种怪物属于同一组。 */
        const entries: SpawnEnemyRuntime[] = [];
        if (wave === 1) {
            // 沿用主线从每两秒一只线性增密的散怪曲线，只保留蜘蛛。
            entries.push({ enemyId: 110, count: 45, spawnInterval: 0,
                spawnRateStart: 0.5, spawnRateAcceleration: 1 / 45 });
        } else {
            for (let group = 0; group < groups; group++) {
                for (let index = 0; index < species.length; index++) {
                    entries.push({ enemyId: species[index], count: Math.floor(monstersPerGroup / species.length)
                        + (index < monstersPerGroup % species.length ? 1 : 0), spawnInterval: 0, clusterIndex: group });
                }
            }
        }
        /** 新波抽取精英，续局复用已经保存的名单。 */
        const eliteIds = options.eliteIds === undefined ? this.getEliteIds(wave, eliteOrder, options.seed === undefined ? 0 : options.seed) : options.eliteIds;
        /** 原考核名单是唯一允许与新数量不同的兼容情况。 */
        const legacyIds = this.getLegacyEliteIds(wave, eliteOrder);
        if (!Array.isArray(eliteIds) || eliteIds.some(id => !eliteOrder.includes(id))
            || (eliteIds.length !== (wave % 5 === 0 ? Math.min(5, 1 + Math.floor((wave - 1) / 10)) : 0)
                && (eliteIds.length !== legacyIds.length || eliteIds.some((id, index) => id !== legacyIds[index])))) {
            throw new Error('[EndlessModeRules] 无尽精英名单非法');
        }
        for (const enemyId of eliteIds) entries.push({ enemyId, count: 1, spawnInterval: 0 });
        if (wave % 10 === 0) entries.push({ enemyId: 301, count: 1, spawnInterval: 0 });
        /** 本阶段对标主线配置。 */
        const map = maps[String(this.getMapId(wave, maps))];
        return {
            wave, startTime: wave === 1 ? 0 : this._waveInterval + (wave - 2) * this._clusterInterval,
            duration: wave === 1 ? this._waveInterval : 0,
            advanceTimeout: wave === 1 ? this._waveInterval : this._clusterInterval,
            advanceRemainingRatio: wave === 1 ? 0.5 : 0.35,
            baseMultiplier: map.globalMultiplier * Math.max(1, this.getPower(wave) / map.recommendedPower),
            enemySpawnList: entries, totalCount: entries.reduce((sum, entry) => sum + entry.count, 0),
            bossWave: wave % 10 === 0, hatred: true, clearPrevEnemy: false, isClusterWave: groups > 0, clusterCount: groups,
        };
    }
}

/** 无状态规则实例，各系统共享数值口径。 */
export const endlessModeRules = new EndlessModeRules();
