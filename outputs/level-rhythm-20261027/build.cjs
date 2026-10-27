'use strict';
/** 文件、路径、断言及源表专用的正式计算模型。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { read, growth, tier, loader } = require('./model.cjs');
/** 本轮独立备份是唯一输入，重跑不叠乘。 */
const backup = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'backup/gameConfig', name + '.json'), 'utf8'));
const maps = backup('mapData');
const ecologies = backup('monsterEcologyData');
const units = read('unitData');
/** 前十关不变，200关保持唯一编号，后续每关有自己的波次表。 */
const tables = { mapData: maps, monsterEcologyData: ecologies };
/** 各章时长逐步延长，180关起封顶900秒。 */
const durations = [[10, 600], [30, 630], [50, 660], [80, 720], [100, 750], [130, 810], [160, 870], [180, 900], [200, 900]];
/** 成长锚点使用真实散件、强化、天赋与角色属性，过渡关线性插值而非实时追随账号。 */
const milestones = [10, 20, 30, 40, 50, 60, 80, 100, 120, 150, 170, 200];
const references = milestones.map(id => {
    /** 当前节点实际属性及70%命中成型构筑输出。 */
    const player = growth.player(tier(id), growth.builds[1]);
    return [id, { tier: tier(id), hp: player.state.get('maxHp'), armor: player.state.get('armor'),
        attack: player.state.get('attack'), ...growth.output(player, growth.builds[1], 0, false),
        bossSingle: growth.output(player, growth.builds[1], 0, true).single }];
});
/** 静态锚点插值。 */
function interpolate(points, id) {
    /** 左右相邻的设计节点。 */
    const right = points.findIndex(row => row[0] >= id);
    if (right === 0) return points[0][1];
    const [from, before] = points[right - 1];
    const [to, after] = points[right];
    return before + (after - before) * (id - from) / (to - from);
}
/** 节奏按章内职责选择；时间锚点是实际考核阶段，不使用取模噪声扰动。 */
const profiles = [
    { name: '引入与恢复', clusters: [.19, .42, .66, .86], elites: [.40, .72], pressure: [.56,.78,.62,.88,.67,.84,.98,.74,1.07,.95] },
    { name: '集群试压', clusters: [.16, .34, .58, .78, .90], elites: [.46, .73], pressure: [.56,.82,.68,.94,.72,.88,.80,1.04,.88,1.02] },
    { name: '精英考核', clusters: [.22, .48, .70, .89], elites: [.32, .61, .80], pressure: [.56,.73,.91,.65,.88,.76,.97,.70,1.02,.92] },
    { name: '错峰围攻', clusters: [.18, .40, .64, .85], elites: [.35, .58, .77], pressure: [.56,.84,.71,.96,.64,.89,1.04,.73,1.10,.98] },
    { name: '白天讨伐', clusters: [.17, .38, .61, .82], elites: [.30, .58], pressure: [.56,.77,.66,.91,.73,.65,.78,.90,.84,.96] },
    { name: '持续怪潮', clusters: [.23, .50, .74, .90], elites: [.37, .66], pressure: [.56,.70,.89,.75,.98,.82,1.06,.88,1.12,1.02] },
    { name: '双峰夹击', clusters: [.20, .28, .57, .67, .88], elites: [.43, .76], pressure: [.56,.78,.96,.71,.66,.98,1.06,.72,1.10,1.00] },
    { name: '多点考核', clusters: [.19, .45, .69, .91], elites: [.29, .52, .74], pressure: [.56,.81,.68,.95,.73,.91,.76,1.04,.85,1.08] },
    { name: '终局生存', clusters: [.18, .39, .65, .83, .92], elites: [.36, .62, .78], pressure: [.56,.77,.67,.90,.75,.93,.82,1.06,.99,1.15] },
    { name: '白天章末', clusters: [.20, .43, .68, .85], elites: [.34, .64, .79], pressure: [.56,.80,.70,.96,.72,.66,.80,.91,.87,1.02] },
];
/** 二分反推有效倍率，同时考虑生命和护甲，不能只按血量调Boss。 */
function multiplierForTtk(unit, dps, seconds, half) {
    /** 倍率求解区间。 */
    let low = 0;
    let high = 30;
    for (let step = 0; step < 40; step++) {
        /** 当前候选倍率及其护甲后有效生命。 */
        const middle = (low + high) / 2;
        const ehp = unit.health * middle * half[0] * (1 + unit.armor * middle * half[2] / 100);
        if (ehp / dps > seconds) high = middle;
        else low = middle;
    }
    return (low + high) / 2;
}
/** 与正式导表器的两位小数精度保持一致。 */
const round = value => Number(value.toFixed(2));
/** 波次公共字段，全部使用现有解析格式。 */
const wave = (startTime, count, duration, values = {}) => ({ startTime, enemyId: [110], count: [count], duration,
    isClusterWave: false, clusterWave: 0, bossWave: false, hatred: true, clearPrevEnemy: false, baseMultiplier: 1, ...values });
/** 设计、推导与后续模型验收需要的完整记录。 */
const design = [];
for (let id = 11; id <= 200; id++) {
    /** 当前章、章内职责、静态时长和玩家输出参照。 */
    const chapter = Math.ceil(id / 10);
    const role = (id - 1) % 10;
    const profile = profiles[role];
    const duration = Math.round(interpolate(durations, id) / 5) * 5;
    const reference = Object.fromEntries(['hp', 'armor', 'attack', 'single', 'crowd', 'bossSingle'].map(key => [key, interpolate(references.map(([at, row]) => [at, row[key]]), id)]));
    const map = maps[id];
    /** 不改变关卡ID、奖励池和装备投放解锁，仅替换战斗节奏相关字段。 */
    map.spawnWave = `spawnWaveData${id}`;
    map.phaseCountMultipliers = Array(10).fill(1);
    map.normalWaveMultiplier = 1;
    /** 下半场强化逐章递进，移速只小幅变化，留出走位空间。 */
    map.secondHalfMultiplier = [round(1.25 + (chapter - 2) * .004), round(1.15 + (chapter - 2) * .002), 1, round(1 + (chapter - 2) * .001), 1.15];
    /** 后期Boss开始时机变化；黑夜总数最多2，白天始终单只适配现有胜利判定。 */
    const bossCount = !map.daytime && id >= 151 ? 2 : 1;
    const bossTimes = map.daytime ? [Math.round(duration * (role === 9 ? .44 : .38) / 5) * 5]
        : bossCount === 2 ? [Math.round(duration * .67 / 5) * 5, Math.round(duration * .81 / 5) * 5]
        : [Math.round(duration * (role === 8 ? .78 : role === 5 ? .84 : .88) / 5) * 5];
    /** 精英总量由章节与考核职责确定，每组最多3只，增加组数而非集中堆积。 */
    const eliteCount = (id <= 20 ? 2 : id <= 50 ? 3 : id <= 80 ? 4 : id <= 120 ? 5 : id <= 170 ? 6 : 7)
        + ([2,7,8,9].includes(role) && id <= 120 ? 1 : 0);
    const eliteGroupCount = Math.min(profile.elites.length + (id > 80 ? 1 : 0), eliteCount);
    const eliteTimes = [...profile.elites];
    if (eliteGroupCount > eliteTimes.length) eliteTimes.splice(1, 0, (eliteTimes[0] + eliteTimes[1]) / 2);
    eliteTimes.length = eliteGroupCount;
    /** 考核附近减少普通怪与集群叠压，保留12秒以上预警恢复空间。 */
    const eliteSeconds = eliteTimes.map(at => Math.round(duration * at / 5) * 5);
    const avoidTimes = [...eliteSeconds, ...bossTimes];
    /** 持续怪潮分段间隔随章内职责改变，末波固定为30秒。 */
    const interval = [30,25,35,30,40,25,30,35,25,35][role] + (chapter >= 19 ? (chapter - 18) * 5 : 0);
    const rows = [];
    const phaseRate = interpolate([[10, 5.35], [50, 5.45], [100, 5.65], [150, 5.8], [200, 6]], id);
    /** 25%左右普通预算交给集群，其余全程连续生成。 */
    for (let at = 0; at < duration - 30; at += interval) {
        /** 当前片段时长、压力段及重大敌人附近的减压系数。 */
        const span = Math.min(interval, duration - 30 - at);
        const phase = Math.min(9, Math.floor(at / duration * 10));
        const relief = avoidTimes.some(time => at < time + 25 && at + span > time - 10) ? .75 : 1;
        rows.push(wave(at, Math.max(1, Math.round(span * phaseRate * .76 * profile.pressure[phase] * relief)), span,
            { baseMultiplier: round(.90 + phase * .018) }));
    }
    rows.push(wave(duration - 30, Math.round(30 * phaseRate * .76 * profile.pressure[9]), 30, { baseMultiplier: 1.06 }));
    /** 每组两次或三次集群，后期增加方向但限制单次总量，避免对象瞬时堆积。 */
    const clusters = [...profile.clusters];
    if (id > 80) clusters.splice(2, 0, .52);
    if (id > 140) clusters.splice(clusters.length - 1, 0, .76);
    /** 已分配的集群组时刻，防止避让后多组挤到同一个时间。 */
    const clusterStarts = [];
    for (let index = 0; index < clusters.length; index++) {
        /** 对向集群只在玩家已经发育后启用。 */
        const directions = id >= 61 && index >= 2 ? 2 : 1;
        const pulses = id >= 101 && [1,6,8].includes(role) && index === clusters.length - 1 ? 3 : 2;
        /** 在设计锚点附近寻找最近可用时刻，整组避开精英和Boss首轮技能。 */
        const desired = Math.round(duration * clusters[index] / 5) * 5;
        const offsets = [0, ...Array.from({ length: 30 }, (_, step) => [(step + 1) * 5, -(step + 1) * 5]).flat()];
        const at = offsets.map(offset => desired + offset).find(candidate => candidate >= 60 && candidate + (pulses - 1) * 7 <= duration - 35
            && avoidTimes.every(time => candidate + (pulses - 1) * 7 < time - 20 || candidate > time + 25)
            && clusterStarts.every(time => Math.abs(candidate - time) >= 30));
        assert.ok(at !== undefined, `无法安排集群缓冲区 ${id}/${index}`);
        clusterStarts.push(at);
        for (let pulse = 0; pulse < pulses; pulse++) rows.push(wave(at + pulse * 7,
            Math.round((23 + chapter * .45 + index * 1.2) / Math.sqrt(directions)), 0,
            { isClusterWave: true, clusterWave: directions, baseMultiplier: round(.96 + index * .025) }));
    }
    /** 精英分组轮换，类型仍通过现有生态表与波次编号对应。 */
    for (let group = 0; group < eliteGroupCount; group++) {
        /** 当前组数量，均匀分配并将余数留给后段考核。 */
        const amount = Math.floor(eliteCount / eliteGroupCount) + (group >= eliteGroupCount - eliteCount % eliteGroupCount ? 1 : 0);
        for (let index = 0; index < amount; index++) rows.push(wave(eliteSeconds[group] + index * 3, 1, 0, { enemyId: [201] }));
    }
    for (const at of bossTimes) rows.push(wave(at, 1, 0, { enemyId: [301], bossWave: true, hatred: true }));
    rows.sort((left, right) => left.startTime - right.startTime || Number(right.bossWave) - Number(left.bossWave));
    /** 保持青蛙20～29关仅零散出现，30关正式入池后才允许集群。 */
    if (id < 30) {
        /** 同时移除对应权重，避免留下空候选。 */
        const index = ecologies[id].clusterIds.indexOf(105);
        if (index >= 0) { ecologies[id].clusterIds.splice(index, 1); ecologies[id].clusterWeights.splice(index, 1); }
    }
    /** 基础常规池保持文档权重，独立渠道不新增总预算。 */
    map.ecologyMonsterIds = [...ecologies[id].eliteIds];
    map.eliteStartTime = eliteSeconds[0];
    /** 每只精英单体考核约9～14秒；双Boss按单只约95秒控制总占用。 */
    for (let index = 0; index < rows.length; index++) {
        /** 已排序波次的实际精英种类与半场倍率。 */
        const row = rows[index];
        const isElite = row.enemyId[0] === 201;
        if (!isElite && !row.bossWave) continue;
        const unitId = isElite ? ecologies[id].eliteIds[index % ecologies[id].eliteIds.length] : 301;
        const half = row.startTime >= duration / 2 ? (isElite ? map.secondHalfMultiplier : map.secondHalfBossMultiplier) : [1,1,1,1,1];
        const seconds = isElite ? 9 + chapter * .22 : bossCount === 2 ? 90 + chapter * .5 : map.daytime ? 160 + chapter * 1.1 : 110 + chapter;
        const target = multiplierForTtk(units[unitId], isElite ? reference.single : reference.bossSingle, seconds, half);
        /** 每只Boss接触伤害限制在基线生命的约14%，双只叠加仍需实战验证。 */
        const safe = row.bossWave ? reference.hp * .14 * (1 + reference.armor / 100) / (units[unitId].attack * half[1]) : target;
        row.baseMultiplier = round(Math.min(target, safe) / map.globalMultiplier);
        assert.ok(row.baseMultiplier > 0);
    }
    tables[map.spawnWave] = Object.fromEntries(rows.map((row, index) => [index + 1, row]));
    /** 正式加载器用于计算生态替换后的真实怪物预算。 */
    const Stage = loader(name => Object.hasOwn(tables, name) ? tables[name] : read(name));
    const current = Object.assign(new Stage(), { _mapId: id, _battleMode: 'normal' });
    current.buildSpawnRuntime();
    /** 以半场后普通怪有效血量/秒对齐玩家成长，含护甲及各波倍率。 */
    const ordinary = current._currentStageRuntime.waveList.flatMap(row => row.enemySpawnList.filter(entry => units[entry.enemyId].unitType === 'enemy')
        .map(entry => ({ row, entry })));
    const targetLoad = reference.crowd * interpolate([[10,.70],[50,.74],[100,.78],[150,.82],[200,.86]], id);
    /** 整局后半段平均清理负荷；普通怪倍率只求解一次，不读取当前玩家。 */
    const loadAt = multiplier => ordinary.reduce((sum, { row, entry }) => {
        /** 连续波跨越中场时按实际生成时刻分摊，而不是整波套用半场。 */
        const unit = units[entry.enemyId];
        let demand = 0;
        for (let number = 0; number < entry.count; number++) {
            const at = row.startTime + number * entry.spawnInterval;
            if (at >= duration / 2) {
                const factor = row.baseMultiplier * multiplier;
                demand += unit.health * factor * map.secondHalfMultiplier[0] * (1 + unit.armor * factor * map.secondHalfMultiplier[2] / 100);
            }
        }
        return sum + demand;
    }, 0) / (duration / 2);
    /** 倍率二分区间。 */
    let low = .001;
    let high = 5;
    for (let step = 0; step < 35; step++) { const middle = (low + high) / 2; if (loadAt(middle) > targetLoad) high = middle; else low = middle; }
    map.normalWaveMultiplier = round((low + high) / 2);
    /** 只抵消新增精英/Boss的固定勾玉增量；新增宝箱遵守固定掉落规则并单独报告。 */
    const chapterJade = Math.ceil(id / 10) * 5;
    const jadeDelta = (eliteCount - 2) * chapterJade + (bossCount - 1) * (chapterJade + 5);
    map.rewardNum = [backup('mapData')[id].rewardNum[0] - jadeDelta];
    assert.ok(map.rewardNum[0] > 0);
    design.push({ id, chapter, profile: profile.name, duration, eliteCount, eliteTimes: eliteSeconds, bossTimes, bossCount,
        clusters: clusters.length, pulses: rows.filter(row => row.isClusterWave).length, normalMultiplier: map.normalWaveMultiplier,
        globalMultiplier: map.globalMultiplier, reference, targetLoad, actualLoad: loadAt(map.normalWaveMultiplier), jadeDelta });
}
/** 修正源表第2关白天但没有Boss的既有不一致，保持现行演示版的黑夜规则。 */
maps[2].daytime = false;
maps[2].bundle = 'map_1';
/** 中间产物交给表格工具写入源工作簿，再由正式导表器导出；不覆盖运行目录。 */
fs.writeFileSync(path.join(__dirname, 'plan.json'), JSON.stringify({ tables, design, references }, null, 2) + '\n', 'utf8');
console.table(design.filter(row => [11,20,30,50,80,100,150,151,170,180,200].includes(row.id)).map(row => ({ id: row.id, seconds: row.duration,
    elites: row.eliteCount, bosses: row.bossCount, bossTimes: row.bossTimes.join('/'), clusterPulses: row.pulses,
    pressure: round(row.actualLoad / row.reference.crowd), clearJadeReduction: row.jadeDelta })));
