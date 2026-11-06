'use strict';
/** 文件读写与配置断言。 */
const fs = require('node:fs'), assert = require('node:assert/strict');
/** 复用当前正式关卡解析器，读取运行目录配置。 */
const { stage, table } = require('../../scripts/balanceV2.cjs');
/** 报告输出目录。 */
const out = __dirname;
/** 当前地图、单位、源目录地图及上次曲线调整结果。 */
const maps = table('mapData'), units = table('unitData');
/** 当前远端游戏规则表对应的四个动态移动倍率。 */
const movementRules = table('gameRules')[1];
const source = JSON.parse(fs.readFileSync('配置表_程序/gameConfig/mapData.json', 'utf8'));
const previous = JSON.parse(fs.readFileSync('outputs/enemy-curve-20261031/mapData.json', 'utf8'));
/** 类型对应中文及独立属性字段。 */
const kinds = [['enemy', '普通怪', 'normalAttributeMultiplier'], ['elites', '精英', 'eliteAttributeMultiplier'], ['boss', 'Boss', 'bossAttributeMultiplier']];
/** 相邻关百分比；前值为零时保留不可比较状态。 */
const change = (now, before) => before === 0 ? null : (now / before - 1) * 100;
/** 逐关核验结果，以及源配置与历史配置的差异。 */
const rows = [], sourceDifferences = [], historyDifferences = [];
for (let id = 1; id <= 200; id++) {
    /** 正式解析结果及本关分类型预算。 */
    const runtime = stage(id), map = maps[id];
    const groups = Object.fromEntries(kinds.map(([type]) => [type, { count: 0, health: 0, ehp: 0, attack: 0, maxHealth: 0, maxEhp: 0 }]));
    /** 每十分之一局的普通怪等效生命预算。 */
    const phases = Array(10).fill(0);
    /** 本关大型目标明细。 */
    const targets = [];
    /** 只按配置的30秒参考时点估算，不把动态清怪速度当作已知输入。 */
    const firstBossTime = Math.min(...runtime.waveList.filter(wave => wave.bossWave).map(wave => wave.startTime));
    /** 开局Boss关的群怪按独立支援参数估算，首次仍为一群。 */
    const firstCluster = runtime.waveList.find(wave => wave.isClusterWave);
    const openingBoss = runtime.waveList.find(wave => wave.bossWave && wave.startTime === 0);
    const budgetWaves = runtime.waveList.map(wave => {
        if (!runtime.advanceByRemaining || openingBoss === undefined || !wave.isClusterWave) return wave;
        const support = openingBoss.bossSupportWave, count = wave.wave === firstCluster.wave ? 1 : support.clusterCount;
        return { ...support, wave: wave.wave, startTime: wave.startTime, clusterCount: count,
            enemySpawnList: support.enemySpawnList.map(entry => ({ ...entry, count: entry.count / support.clusterCount * count })) };
    });
    for (const wave of budgetWaves) for (const entry of wave.enemySpawnList) {
        /** 当前单位及其所属预算。 */
        const unit = units[entry.enemyId], group = groups[unit.unitType];
        /** 群怪激活于Boss出场后时，本波普通怪数量减半，奇数向上取整。 */
        const plannedCount = unit.unitType === 'enemy' && runtime.clusterInterval !== undefined
            && wave.isClusterWave && !wave.bossWave && wave.startTime >= firstBossTime ? Math.ceil(entry.count / 2) : entry.count;
        group.count += plannedCount;
        for (let index = 0; index < plannedCount; index++) {
            /** 按无满场阻塞、无延迟的计划时刻计算出生属性。 */
            const at = wave.startTime + index * entry.spawnInterval;
            const late = at >= runtime.plannedDuration / 2;
            /** 当前类型和半场合成倍率。 */
            const scaling = unit.unitType === 'boss' ? (late ? runtime.secondHalfBossScaling : runtime.firstHalfBossScaling)
                : unit.unitType === 'elites' ? (late ? runtime.secondHalfEliteScaling : runtime.firstHalfEliteScaling)
                    : !late ? runtime.firstHalfScaling
                        : wave.isClusterWave && (entry.enemyId === 101 || entry.enemyId === 108) ? runtime.secondHalfClusterWolfScaling
                            : id >= 4 ? (wave.isClusterWave ? runtime.secondHalfClusterScaling : runtime.secondHalfNormalScaling)
                                : runtime.secondHalfScaling;
            /** 出生生命、护甲、攻击及按当前护甲公式计算的等效生命。 */
            const health = unit.health * wave.baseMultiplier * scaling.health;
            const armor = unit.armor * wave.baseMultiplier * scaling.armor;
            const attack = unit.attack * wave.baseMultiplier * scaling.attack;
            const ehp = health * (1 + armor / 1000);
            assert(Number.isFinite(ehp) && health > 0 && armor >= 0);
            group.health += health; group.ehp += ehp; group.attack += attack;
            group.maxHealth = Math.max(group.maxHealth, health); group.maxEhp = Math.max(group.maxEhp, ehp);
            if (unit.unitType === 'enemy') phases[Math.min(9, Math.floor(at / runtime.plannedDuration * 10))] += ehp;
            else targets.push({ enemyId: entry.enemyId, name: unit.name, type: unit.unitType, at, health, armor, attack, ehp });
        }
    }
    /** 全关和后半场的普通怪清理预算，单位为等效生命每秒。 */
    const normalLoad = groups.enemy.ehp / runtime.plannedDuration;
    const latePeakLoad = Math.max(...phases.slice(5)) / (runtime.plannedDuration / 10);
    /** 当前关卡完整计算数据。 */
    const row = { id, daytime: map.daytime, seconds: runtime.plannedDuration, bossLevel: map.bossLevel, globalMultiplier: map.globalMultiplier,
        advanceByRemaining: runtime.advanceByRemaining,
        clusterStartTime: runtime.advanceByRemaining ? 60 : runtime.clusterStartTime, clusterInterval: runtime.advanceByRemaining ? 45 : runtime.clusterInterval,
        clusterWaves: runtime.waveList.filter(wave => wave.isClusterWave).length,
        bossSupport: runtime.waveList.find(wave => wave.bossWave).bossSupportWave === undefined ? null
            : { groups: runtime.waveList.find(wave => wave.bossWave).bossSupportWave.clusterCount,
                count: runtime.waveList.find(wave => wave.bossWave).bossSupportWave.totalCount },
        clusterGroups: Math.max(...runtime.waveList.filter(wave => wave.isClusterWave).map(wave => wave.clusterCount)),
        normal: map.normalAttributeMultiplier, elite: map.eliteAttributeMultiplier, boss: map.bossAttributeMultiplier,
        secondHalf: map.secondHalfMultiplier, secondHalfElite: map.secondHalfEliteMultiplier,
        secondHalfClusterWolf: map.secondHalfClusterWolfMultiplier, secondHalfBoss: map.secondHalfBossMultiplier,
        groups, normalLoad, latePeakLoad, phases, targets, delta: null };
    if (id > 1) {
        /** 上一关对应数据。 */
        const before = rows[id - 2];
        row.delta = { normal: row.normal.map((value, index) => change(value * (index < 3 ? row.globalMultiplier : 1), before.normal[index] * (index < 3 ? before.globalMultiplier : 1))),
            elite: row.elite.map((value, index) => change(value * (index < 3 ? row.globalMultiplier : 1), before.elite[index] * (index < 3 ? before.globalMultiplier : 1))),
            boss: row.boss.map((value, index) => change(value * (index < 3 ? row.globalMultiplier : 1), before.boss[index] * (index < 3 ? before.globalMultiplier : 1))),
            normalLoad: change(normalLoad, before.normalLoad), latePeakLoad: change(latePeakLoad, before.latePeakLoad),
            normalCount: change(groups.enemy.count, before.groups.enemy.count), seconds: change(row.seconds, before.seconds),
            maxBossHealth: change(groups.boss.maxHealth, before.groups.boss.maxHealth),
            maxEliteHealth: change(groups.elites.maxHealth, before.groups.elites.maxHealth),
            groupHealth: Object.fromEntries(kinds.map(([type]) => [type, change(groups[type].health, before.groups[type].health)])),
            groupEhp: Object.fromEntries(kinds.map(([type]) => [type, change(groups[type].ehp, before.groups[type].ehp)])) };
    }
    rows.push(row);
    for (const [, , field] of kinds) {
        if (JSON.stringify(map[field]) !== JSON.stringify(source[id][field])) sourceDifferences.push({ id, field });
        if (JSON.stringify(map[field]) !== JSON.stringify(previous[id][field])) historyDifferences.push({ id, field });
    }
}
/** 汇总指定区间的实际逐关增幅，不把区间累计增长当单关增长。 */
function ranges(from, to, type, index) {
    /** 区间内相邻关增幅。 */
    const values = rows.filter(row => row.id >= from && row.id <= to).map(row => row.delta[type][index]);
    return { min: Math.min(...values), max: Math.max(...values), mean: values.reduce((sum, value) => sum + value, 0) / values.length };
}
/** 按精英翻倍过渡终点拆分区间，展示真实的逐关生命与攻击增幅。 */
const segments = [[2, 10], [11, 20], [21, 40], [41, 50], [51, 100], [101, 150], [151, 200]].map(([from, to]) => ({ from, to,
    normalHp: ranges(from, to, 'normal', 0), normalAttack: ranges(from, to, 'normal', 1),
    eliteHp: ranges(from, to, 'elite', 0), eliteAttack: ranges(from, to, 'elite', 1),
    bossHp: ranges(from, to, 'boss', 0), bossAttack: ranges(from, to, 'boss', 1) }));
/** 预算涨跌最大的相邻关。 */
const loadChanges = rows.slice(1).toSorted((left, right) => right.delta.normalLoad - left.delta.normalLoad);
/** 本轮汇总结果。 */
const result = { date: '2026-11-06', sourceDifferences, historyDifferences, segments,
    movementMultipliers: { wolf: movementRules.wolfPlayerSpeedMultiplier, dragon: movementRules.dragonPlayerSpeedMultiplier,
        moonriseWolf: movementRules.moonriseWolfPlayerSpeedMultiplier, limit: movementRules.chasePlayerBaseSpeedLimitMultiplier },
    biggestLoadRises: loadChanges.slice(0, 10).map(row => ({ id: row.id, percent: row.delta.normalLoad })),
    biggestLoadFalls: loadChanges.slice(-10).reverse().map(row => ({ id: row.id, percent: row.delta.normalLoad })), rows };
assert.equal(rows.length, 200);
assert.equal(rows[199].targets.find(target => target.type === 'boss').health, units[301].health * maps[200].globalMultiplier * maps[200].bossAttributeMultiplier[0]);
for (const row of rows.slice(1)) for (const key of ['normal', 'elite', 'boss']) assert(row.delta[key][0] >= 0);
/** 中文报告的数值、百分比和范围显示。 */
const num = value => value.toFixed(2);
const pct = value => value === null ? '无前值' : `${value >= 0 ? '+' : ''}${num(value)}%`;
const span = value => `${num(value.min)}%～${num(value.max)}%`;
/** 完整逐关核验报告。 */
const lines = ['# 关卡数值模型验算', '', '更新日期：2026-11-06。范围：当前运行配置第1—200关；顺序波次按本波剩余低于25%或满45秒推进，表中时间仅为30秒一轮折算参考。第2关总倍率1.2，第3关1.3，此后每关加0.1，第200关21.0。', '',
    '## 当前生效曲线', '',
    '- 开局一波散怪持续60秒，之后8—18轮群怪：本波剩余名额严格低于25%或满45秒推进。基准时间为60＋群怪轮数×30秒，即5—10分钟；无强制总时限。',
    '- 每群15—30只，单次最多140只，首次一群；群数上限1—10关6群、11—30关7群、31—50关8群，51关起最多9群。Boss支援独立配置最终数量，不再读取末波或额外减半。',
    '- Boss等级现为每2关提升1级：第1—2关1级、第3—4关2级，直至第199—200关100级；技能按原等级节点提前解锁升级，达到技能最高节点后不再增加技能等级。',
    '- globalMultiplier：第1关保持1.2，第2关起为1＋关卡编号÷10。该总倍率作用于普通怪、精英和Boss的生命、攻击、护甲，并与原独立属性倍率、波次倍率、半场倍率相乘。先前错误的递增率复利修改已撤回；Boss每2关升级保留。',
    '- 所有非5倍数关（含第1关）以唯一Boss作为末波，清怪快则提前；5倍数关保留开局一只Boss。开局Boss关的群怪采用独立Boss支援参数，首次仍只一群。',
    '- 原独立曲线走势保留，当前相邻关生命、攻击、护甲增幅同时计入globalMultiplier变化：实际相邻倍率＝独立属性相邻倍率×本关总倍率÷上关总倍率。每关总倍率增加0.1，实际相邻关百分比随分母变化，不是固定增加10%。',
    '- 精英主动技能前后摇缩短20%，其中死亡冲锋201、213的前摇按最新要求调整为1秒，后摇仍为0.4秒；自身冷却减少2秒且不低于0，额外随机间隔恢复原版3—6秒，狙击无额外间隔，Boss间隔和玩家主动技能保持原值。',
    '- Boss死亡冲锋技能101的1—4级前摇由1.5秒缩短20%至1.2秒；连续冲锋后续段沿用原倍率同步缩短，精英冲锋保持现值。',
    '- 下半场普通怪及其他集群生命+35%、攻击+25%；精英生命+50%、攻击+30%；Boss生命+30%、攻击+20%；配表集群狼与飞龙生命和攻击均+50%。各自相对本关上半场，不重复叠乘。',
    `- 移动倍率已接入gameRules动态配置：狼追速${movementRules.wolfPlayerSpeedMultiplier}，飞龙追速${movementRules.dragonPlayerSpeedMultiplier}，月升狼追速${movementRules.moonriseWolfPlayerSpeedMultiplier}，常规追速上限为玩家基础移速的${movementRules.chasePlayerBaseSpeedLimitMultiplier}倍。常规出生速度=max(各自基础移速,min(玩家当前移速×对应追速倍率,玩家基础移速×上限倍率))；月升狼仅乘对应追速倍率。狼、飞龙、其他单位仅同组避让，飞龙不启用地面流场。`,
    '- 本轮Excel、源JSON和运行JSON的目标字段已通过正式导表核对同步；逐关验算读取本地运行JSON与正式波次解析逻辑。不进行玩家养成、装备补强或通关平衡核算。',
    '- 本轮源表与运行JSON同步，波次实施及验收记录位于outputs/wave-sequence-20261106。全量出生预算按30秒参考时点计算，不模拟玩家清怪速度；不累计Boss战无限续刷。', '',
    '## 计算口径', '',
    '- 单关提升百分比＝（本关数值÷上一关数值－1）×100%。第1关没有上一关。',
    '- 同种怪、同波次倍率、同半场下，总倍率与独立属性倍率合成后的涨幅等于对应实际属性涨幅。护甲的涨幅不等于减伤率涨幅。',
    '- 出生属性＝单位基础属性×正式波次合成倍率×类别及半场倍率；等效生命＝生命×（1＋护甲÷1000），不含额外减伤、护盾及技能机制。',
    '- 清怪负荷＝普通怪计划总等效生命÷计划时长；后半场峰值是后五个十分之一时间段的最大预算每秒。两者表示理论供给量，不是胜率或统一难度评分。',
    '- 波次使用当前EnemySpawnData正式解析结果，逐只按表中参考时刻计算。实际25%触发、45秒兜底、250人口阻塞、跨半场排队、随机事件、召唤、走位及玩家成长均可能改变实战结果。',
    '- 攻击列是属性涨幅，不能直接代表技能伤害涨幅。Boss关卡等级、技能解锁和升档需结合机制判断。狼的动态追速也不能只看配置速度倍率。', '',
    '## 版本核对', '',
    `当前运行地图与源目录地图的三类属性数组差异：${sourceDifferences.length}项。`,
    `当前运行地图与outputs/enemy-curve-20261031/mapData.json的三类属性数组差异：${historyDifferences.length}项。此项只核对属性数组，不能据此认定历史波次、生态、技能及完整难度未改变。`, '',
    '## 相邻关生命与攻击增幅', '',
    '以下包含配置倍率；尚未实际投放精英或Boss的前期关卡，其倍率不代表当关存在对应单位。', '',
    '| 本关范围 | 普通生命 | 普通攻击 | 精英生命 | 精英攻击 | Boss生命 | Boss攻击 |',
    '|---|---:|---:|---:|---:|---:|---:|'];
for (const segment of segments) lines.push(`| ${segment.from}—${segment.to} | ${span(segment.normalHp)} | ${span(segment.normalAttack)} | ${span(segment.eliteHp)} | ${span(segment.eliteAttack)} | ${span(segment.bossHp)} | ${span(segment.bossAttack)} |`);
lines.push('', '## 第1关至第200关累计属性成长', '',
    '| 类别 | 生命倍率 | 生命累计增长 | 攻击倍率 | 护甲倍率 |',
    '|---|---|---:|---|---|');
for (const [key, label] of [['normal', '普通怪'], ['elite', '精英'], ['boss', 'Boss']]) {
    /** 首末关的配置属性数组。 */
    const first = rows[0][key].map((value, index) => index < 3 ? value * rows[0].globalMultiplier : value);
    const last = rows[199][key].map((value, index) => index < 3 ? value * rows[199].globalMultiplier : value);
    lines.push(`| ${label} | ${first[0]}→${last[0]} | ${pct(change(last[0], first[0]))} | ${first[1]}→${last[1]} | ${first[2]}→${last[2]} |`);
}
lines.push('', '第1—200关三类单位的配置速度倍率始终为1，未随关卡递增；实际速度仍受追速、技能等机制影响。', '',
    '## 全部关卡逐关属性涨幅', '', '护甲列依次为普通怪／精英／Boss；本表比较上半场总倍率与独立属性倍率的合成结果。', '',
    '| 关卡 | 普通生命 | 普通攻击 | 精英生命 | 精英攻击 | Boss生命 | Boss攻击 | 护甲 |',
    '|---|---:|---:|---:|---:|---:|---:|---|');
for (const row of rows) lines.push(row.delta === null ? '| 1 | 基准 | 基准 | 基准 | 基准 | 基准 | 基准 | 基准 |'
    : `| ${row.id} | ${pct(row.delta.normal[0])} | ${pct(row.delta.normal[1])} | ${pct(row.delta.elite[0])} | ${pct(row.delta.elite[1])} | ${pct(row.delta.boss[0])} | ${pct(row.delta.boss[1])} | ${[row.delta.normal[2], row.delta.elite[2], row.delta.boss[2]].map(pct).join('／')} |`);
lines.push('', '## 全部关卡波次与实际出生预算', '',
    '精英与Boss生命列为本关计划出生目标的最大单只生命；因类型、数量、出生半场不同，其涨跌不一定等于属性倍率涨幅。白天与黑夜通关条件不同。', '',
    '| 关卡 | 日夜 | 秒 | 普通数 | 精英数 | Boss数 | 普通等效生命/秒 | 较前关 | 后半场峰值/秒 | 较前关 | 最大精英生命 | 最大Boss生命 |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const row of rows) lines.push(`| ${row.id} | ${row.daytime ? '白天' : '黑夜'} | ${row.seconds} | ${row.groups.enemy.count} | ${row.groups.elites.count} | ${row.groups.boss.count} | ${num(row.normalLoad)} | ${row.delta === null ? '基准' : pct(row.delta.normalLoad)} | ${num(row.latePeakLoad)} | ${row.delta === null ? '基准' : pct(row.delta.latePeakLoad)} | ${num(row.groups.elites.maxHealth)} | ${num(row.groups.boss.maxHealth)} |`);
lines.push('', '## 全部关卡出生生命与等效生命环比', '',
    '以下总量包含本关计划投放数量、怪物种类、波次倍率与出生半场的变化；最大单只生命比较本关与上关实际投放的最大目标，可能不是同一种怪。上一关没有对应单位时记为无前值。', '',
    '这些百分比是生命预算变化，不能把三类百分比相加作为难度增幅；精英冲撞前摇统一调整为1秒，不产生相邻关属性增长。', '',
    '| 关卡 | 普通总生命 | 普通总等效生命 | 精英总生命 | 精英总等效生命 | Boss总生命 | Boss总等效生命 | 最大精英生命 | 最大Boss生命 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const row of rows) lines.push(row.delta === null ? '| 1 | 基准 | 基准 | 基准 | 基准 | 基准 | 基准 | 基准 | 基准 |'
    : `| ${row.id} | ${pct(row.delta.groupHealth.enemy)} | ${pct(row.delta.groupEhp.enemy)} | ${pct(row.delta.groupHealth.elites)} | ${pct(row.delta.groupEhp.elites)} | ${pct(row.delta.groupHealth.boss)} | ${pct(row.delta.groupEhp.boss)} | ${pct(row.delta.maxEliteHealth)} | ${pct(row.delta.maxBossHealth)} |`);
lines.push('', '## 当前群怪节奏', '',
    '| 关卡 | 规划基准秒 | 散怪秒 | 群怪轮数 | 等待上限秒 | 常规最大群数 | Boss支援每轮 |', '|---:|---:|---:|---:|---:|---:|---|');
for (const row of rows) lines.push(`| ${row.id} | ${row.seconds} | 60 | ${row.clusterWaves} | ${row.clusterInterval} | ${row.clusterGroups} | ${row.bossSupport === null ? '无' : `${row.bossSupport.groups}群，共${row.bossSupport.count}只`} |`);
lines.push('', '## 当前精英技能时序', '',
    '以下为全部关卡共用的精英独立技能参数；前后摇单位为秒，额外随机间隔不包含在技能冷却中。', '',
    '| 技能编号 | 名称 | 前摇秒 | 后摇秒 | 技能冷却秒 |', '|---:|---|---:|---:|---:|');
for (const tableName of ['deathCharge', 'waveBarrage', 'scatterBarrage', 'summonUnits']) {
    for (const skill of Object.values(table(tableName))) if ([201, 211, 212, 213, 214, 215, 221, 222, 223, 306].includes(skill.skillId)) {
        lines.push(`| ${skill.skillId} | ${skill.name} | ${skill.reaction} | ${skill.triggeredAnimationDuration} | ${skill.cooldown} |`);
    }
}
lines.push('', '## 夜晚Boss配置参考时点', '',
    '本表秒数仅为表中的30秒规划参考；非5倍数关Boss实际在末波条件满足后触发，清怪快可提前，不能把参考秒数当作硬出场时刻。', '',
    '| 关卡 | 总时长秒 | Boss出场秒 | 距离天亮秒 |', '|---|---:|---|---|');
for (const row of rows.filter(value => !value.daytime)) {
    /** 本关配置的全部Boss目标。 */
    const bosses = row.targets.filter(target => target.type === 'boss');
    lines.push(`| ${row.id} | ${row.seconds} | ${bosses.length === 0 ? '无Boss' : bosses.map(target => target.at).join('／')} | ${bosses.length === 0 ? '—' : bosses.map(target => row.seconds - target.at).join('／')} |`);
}
lines.push('', '## 半场与结论边界', '',
    `当前第200关普通怪半场数组：${JSON.stringify(rows[199].secondHalf)}；精英：${JSON.stringify(rows[199].secondHalfElite)}；Boss：${JSON.stringify(rows[199].secondHalfBoss)}；配表集群狼与飞龙：${JSON.stringify(rows[199].secondHalfClusterWolf)}。数组顺序为生命、攻击、护甲、速度、经验。`,
    '普通波狼、飞龙与其他集群采用普通怪倍率；下半场配表狼及飞龙集群从第1关起共用独立生命与攻击倍率。月升、方尖碑及召唤沿用各自事件规则，不自动套用该集群强化。经验仍增加15%，护甲与移速不变。',
    '半场涨幅只对下半场新出生单位生效，不是全场存活怪物统一加血；开场Boss不应叠加下半场倍率。',
    `普通清怪预算上涨最大的关卡：${result.biggestLoadRises.slice(0, 5).map(row => `${row.id - 1}→${row.id}（${pct(row.percent)}）`).join('、')}。`,
    `普通清怪预算下降最大的关卡：${result.biggestLoadFalls.slice(0, 5).map(row => `${row.id - 1}→${row.id}（${pct(row.percent)}）`).join('、')}。`,
    '因此当前属性生命曲线单调增长，但整体难度不能认定为每关固定上涨，更不能用一个血量增长百分比代替实际难度。', '',
    '## 复算与来源', '',
    '- 执行：node outputs/level-audit-20261104/audit.cjs。',
    '- 运行表：assets/res/gameConfig/mapData.json、unitData.json、monsterEcologyData.json和spawnWaveData1—200.json。',
    '- 正式逻辑：assets/script/game/battle/systems/spawn/enemySpawnData.ts、enemySpawnSystems.ts；assets/script/game/entity/unit/unitController.ts、unitStats.ts；assets/script/game/entity/common/battleAttributeStats.ts。',
    '- 历史差距表：outputs/enemy-stage-gap-20261030/第1至200关敌人数值差距.xlsx；调整后版本位于outputs/enemy-curve-20261031/调整后差距表。',
    '- result.json保存未四舍五入的全部结果及大型目标出生明细。', '');
fs.writeFileSync(`${out}/result.json`, JSON.stringify(result, null, 2), 'utf8');
fs.writeFileSync(`${out}/关卡数值模型验算.md`, lines.join('\n'), 'utf8');
console.log(JSON.stringify({ sourceDifferences, historyDifferences, segments, biggestLoadRises: result.biggestLoadRises, biggestLoadFalls: result.biggestLoadFalls }, null, 2));
