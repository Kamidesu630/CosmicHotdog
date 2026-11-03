'use strict';
/** 只读配置与正式关卡加载器，比较生命和经验倍率，不修改业务文件。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { stage } = require('../../scripts/balanceV2.cjs');
/** 配置缓存与当前天赋模型的固定构筑输出，经验只按70%击杀且拾取估算。 */
const cache = new Map();
const table = name => {
    if (!cache.has(name)) cache.set(name, JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, '')));
    return cache.get(name);
};
const baseline = JSON.parse(fs.readFileSync('outputs/half-health-150-20261103/before.json', 'utf8'));
/** 下半场相对上半场的生命和经验倍数；第1至3关保持原状。 */
const scenarios = [
    { name: '当前', health: 1.25, clusterHealth: 1.25, exp: 1.15, clusterExp: 1.15 },
    { name: '全部生命2倍', health: 2, clusterHealth: 2, exp: 1.15, clusterExp: 1.15 },
    { name: '常规1.5集群2', health: 1.5, clusterHealth: 2, exp: 1.15, clusterExp: 1.15 },
    { name: '常规1.5集群2经验1.3', health: 1.5, clusterHealth: 2, exp: 1.3, clusterExp: 1.3 },
    { name: '常规1.5集群2经验1.5', health: 1.5, clusterHealth: 2, exp: 1.5, clusterExp: 1.5 },
    { name: '常规1.5集群2经验2', health: 1.5, clusterHealth: 2, exp: 2, clusterExp: 2 },
    { name: '常规1.5集群2仅集群经验1.5', health: 1.5, clusterHealth: 2, exp: 1.15, clusterExp: 1.5 },
    { name: '常规1.5集群2仅集群经验2', health: 1.5, clusterHealth: 2, exp: 1.15, clusterExp: 2 },
];
/** 各关各方案的负荷与经验预算，不把经验奖励当作必然能够击杀的证据。 */
const results = [];
for (let id = 1; id <= 200; id++) {
    /** 通过正式生态与集群预算整理后的波次。 */
    const runtime = stage(id);
    for (const scenario of scenarios) {
        /** 分十段的等效生命负荷及按出生时刻记录的经验事件。 */
        const phases = Array.from({ length: 10 }, () => ({ ehp: 0, clusterEhp: 0, count: 0, clusterCount: 0 }));
        const events = [];
        for (const wave of runtime.waveList) for (const spawn of wave.enemySpawnList) {
            /** 当前怪物配置，普通怪波次用于清怪和稳定经验预算。 */
            const unit = table('unitData')[spawn.enemyId];
            if (unit.unitType === 'enemy') for (let index = 0; index < spawn.count; index++) {
                /** 本只怪物的计划出生时间、半场与属性倍率。 */
                const at = wave.startTime + (wave.duration > 0 ? index * wave.duration / spawn.count : 0);
                const late = at >= runtime.plannedDuration / 2;
                const scaling = late ? runtime.secondHalfScaling : runtime.firstHalfScaling;
                const health = id >= 4 && late ? runtime.firstHalfScaling.health * (wave.isClusterWave ? scenario.clusterHealth : scenario.health) : scaling.health;
                const experience = id >= 4 && late ? runtime.firstHalfScaling.experience * (wave.isClusterWave ? scenario.clusterExp : scenario.exp) : scaling.experience;
                const ehp = unit.health * wave.baseMultiplier * health * (1 + unit.armor * wave.baseMultiplier * scaling.armor / 1000);
                const phase = phases[Math.min(9, Math.floor(at / runtime.plannedDuration * 10))];
                phase.ehp += ehp;
                phase.count++;
                if (wave.isClusterWave) { phase.clusterEhp += ehp; phase.clusterCount++; }
                /** 正式掉落池提供的期望经验，逐只沿用现有取整粒度。 */
                const pool = table('dropPoolItemData')[unit.dropPoolId];
                let gained = 0;
                for (let itemIndex = 0; itemIndex < pool.itemId.length; itemIndex++) {
                    const item = table('dropItemData')[pool.itemId[itemIndex]];
                    if (item !== undefined && item.itemType === 'exp') gained += Math.floor(item.effectValue[0] * unit.experienceDropMultiplier * experience)
                        * pool.count[itemIndex] * pool.weight[itemIndex] / 100 * 0.7;
                }
                events.push({ at, gained });
            }
        }
        events.sort((left, right) => left.at - right.at);
        /** 经验所支持的最终等级与34级强构筑最早成型时刻。 */
        let level = 1;
        let remaining = 0;
        let fullBuildAt = null;
        for (const event of events) {
            remaining += event.gained;
            while (Object.hasOwn(table('expData'), level) && remaining >= table('expData')[level].needExp) {
                remaining -= table('expData')[level].needExp;
                level++;
                if (level === 34) fullBuildAt = event.at;
            }
        }
        /** 后半场平均负荷和最高十段负荷，集群的瞬时峰值仍需场景验证。 */
        const latePhases = phases.slice(5);
        const totalEhp = latePhases.reduce((sum, phase) => sum + phase.ehp, 0);
        const clusterEhp = latePhases.reduce((sum, phase) => sum + phase.clusterEhp, 0);
        const peak = Math.max(...latePhases.map(phase => phase.ehp / (runtime.plannedDuration / 10)));
        results.push({ id, scenario: scenario.name, level70: level, fullBuildAt70: fullBuildAt,
            lateEhp: totalEhp, clusterEhp, peakEhpPerSecond: peak, phases });
    }
}
/** 对照原模型的清怪分母，不把额外等级自动视为额外输出。 */
const samples = [];
for (const id of [4, 5, 10, 20, 50, 100, 150, 200]) for (const scenario of scenarios) {
    const current = results.find(row => row.id === id && row.scenario === '当前');
    const candidate = results.find(row => row.id === id && row.scenario === scenario.name);
    samples.push({ stage: id, scenario: scenario.name, level70: candidate.level70, fullBuildAt70: candidate.fullBuildAt70,
        meanLoadRatio: candidate.lateEhp / current.lateEhp, peakLoadRatio: candidate.peakEhpPerSecond / current.peakEhpPerSecond,
        currentClusterEhpShare: current.clusterEhp / current.lateEhp });
}
for (const row of baseline.rows.filter(row => row.stage === 200 && row.build === '预算内火弓五武器'
    && ['仅天赋100', '天赋100与六件最高品质'].includes(row.profile))) {
    /** 固定构筑对照，额外经验对具体选卡收益另行说明。 */
    const ratio = samples.find(sample => sample.stage === 200 && sample.scenario === '常规1.5集群2').peakLoadRatio;
    console.log('200关固定构筑压力', row.heroId, row.profile, row.normalPressure70Targets2_5, row.normalPressure70Targets2_5 * ratio);
}
assert.equal(results.length, 1600);
assert.ok(results.every(row => Number.isFinite(row.peakEhpPerSecond)));
fs.writeFileSync(__dirname + '/comparison.json', JSON.stringify({ scenarios, samples, results }, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(samples.filter(row => [4, 20, 100, 200].includes(row.stage)), null, 2));
