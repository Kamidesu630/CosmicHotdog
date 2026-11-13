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
    /** 每阶段五波，十波一次首领。 */
    private readonly _stageWaves = 5;
    /** 常规波自然刷新秒数。 */
    private readonly _waveInterval = 45;
    /** 每阶段五波的初始集群数量。 */
    private readonly _clusterCounts = [1, 2, 2, 3, 3];
    /** 每阶段五波每群的怪物数量。 */
    private readonly _monsterCounts = [10, 10, 15, 15, 20];
    /** 每提升一个五波难度阶段，集群基数增加一群。 */
    private readonly _clusterGrowthPerStage = 1;
    /** 每提升一个五波难度阶段，每群基数增加一只。 */
    private readonly _monsterGrowthPerStage = 1;
    /** 怪物依次单种、相邻混搭登场，全部登场后排除蜘蛛混搭。 */
    private readonly _monsterOrder = [110, 101, 108, 152, 105, 104, 106, 107, 103];
    /** v3战力锚点前移至原波数的六成，一百八十波后沿末段斜率增长。 */
    private readonly _powerAnchors = [[5, 200], [30, 10000], [60, 20000], [120, 30000], [180, 40000]];

    /** 只在开波合成半场及战力差额倍率，首波散怪使用上半场，出生时直接复用快照。 */
    public buildSpawnScalings(wave: number, map: EndlessReferenceMap, heroPower: number) {
        /** 当前五波目标战力的修正，不随局内临时属性变化。 */
        const correction = buildCombatPowerCorrection(this.getPower(wave), heroPower);
        /** 主线普通怪的基础属性。 */
        const normal = readEnemySpawnScaling(map.normalAttributeMultiplier);
        /** 独立半场倍率相乘，生命与攻击再应用一次战力差额修正。 */
        const combine = (base: Readonly<EnemySpawnScaling>, values: number[]) => {
            /** 当前类型的下半场五项倍率。 */
            const half = readEnemySpawnScaling(values);
            return applyCombatPowerCorrection({ health: base.health * half.health, attack: base.attack * half.attack,
                armor: base.armor * half.armor, speed: base.speed * half.speed, experience: base.experience * half.experience }, correction);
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
                experience: normal.experience * values[1] });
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

    /** 首领等级独立于地图编号。 */
    public getBossLevel(wave: number) {
        return 1 + Math.max(0, Math.floor(wave / 10) - 1) * 3;
    }

    /** 按波次直接生成当前模板，不累计历史波次。 */
    public buildWave(wave: number, maps: Record<string, EndlessReferenceMap>, eliteOrder: number[], useLegacyPopulation = false): SpawnWaveRuntime {
        this.validateWave(wave);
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
        // 大考核替换当次精英，小考核依次登场，遍历后累加组合数量。
        if (wave % 10 === 0) {
            entries.push({ enemyId: 301, count: 1, spawnInterval: 0 });
        } else if (wave % this._stageWaves === 0) {
            /** 已经历的小考核序号，不将首领考核计入精英轮换。 */
            const assessment = Math.floor(wave / 10);
            /** 本次出现的精英总数与组合起点。 */
            const count = 1 + Math.floor(assessment / eliteOrder.length), start = assessment % eliteOrder.length;
            for (let index = 0; index < count; index++) {
                entries.push({ enemyId: eliteOrder[(start + index) % eliteOrder.length], count: 1, spawnInterval: 0 });
            }
        }
        /** 本阶段对标主线配置。 */
        const map = maps[String(this.getMapId(wave, maps))];
        return {
            wave, startTime: (wave - 1) * this._waveInterval, duration: wave === 1 ? this._waveInterval : 0,
            advanceTimeout: this._waveInterval,
            advanceRemainingRatio: groups >= 6 ? 0.15 : groups === 5 ? 0.2 : groups === 4 ? 0.25 : groups === 3 ? 0.35 : 0.5,
            baseMultiplier: map.globalMultiplier * Math.max(1, this.getPower(wave) / map.recommendedPower),
            enemySpawnList: entries, totalCount: entries.reduce((sum, entry) => sum + entry.count, 0),
            bossWave: wave % 10 === 0, hatred: true, clearPrevEnemy: false, isClusterWave: groups > 0, clusterCount: groups,
        };
    }
}

/** 无状态规则实例，各系统共享数值口径。 */
export const endlessModeRules = new EndlessModeRules();
