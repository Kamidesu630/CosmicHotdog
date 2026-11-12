/** 正式纯计算与真实概率分布回归。 */
const test = require('node:test'), assert = require('node:assert/strict');
const { load } = require('./phase0TestHelpers.cjs');
const { getClusterWeights, buildClusterWaveEntries } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');

test('全部关卡各轮高级合计不超过五成，狼和飞龙保留概率且远程不进入主要池', () => {
    for (let mapId = 1; mapId <= 200; mapId++) for (let round = 0; round < 18; round++) {
        /** 实际主要物种概率，而非单次抽样结果。 */
        const weights = getClusterWeights(mapId, round, 18);
        assert(Math.abs(weights.reduce((sum, entry) => sum + entry.weight, 0) - 1) < 1e-10);
        assert(weights.every(entry => entry.weight >= 0 && ![104, 106].includes(entry.enemyId)));
        if (round === 0) { assert.deepEqual(weights, [{ enemyId: mapId >= 20 ? 152 : 110, weight: 1 }]); continue; }
        assert(weights.find(entry => entry.enemyId === 101).weight > 0);
        assert(weights.filter(entry => ![110, 101].includes(entry.enemyId)).reduce((sum, entry) => sum + entry.weight, 0) <= 0.5000000001);
        if (mapId >= 6) assert(weights.find(entry => entry.enemyId === 108).weight > 0);
        if (mapId < 11) assert(!weights.some(entry => entry.enemyId === 152));
        if (mapId < 20) assert(!weights.some(entry => entry.enemyId === 105));
        if (mapId < 35) assert(!weights.some(entry => entry.enemyId === 103));
    }
});

test('每组单独抽种及伴随，大样本符合概率且存在同波部分组携带老巫婆', () => {
    for (const [mapId, expectedWitch, expectedCopper] of [[14, 0, 0], [15, 0.1, 0], [17, 0.148, 0.1], [40, 0.7, 0.3], [50, 0.7, 0.3], [51, 0.7, 0.3], [200, 0.7, 0.3]]) {
        /** 按多个真实波次种子抽样，不替换正式随机函数。 */
        let witches = 0, coppers = 0, advanced = 0, mixedWitchWaves = 0, mixedMainWaves = 0;
        for (let seed = 0; seed < 5000; seed++) {
            /** 每波四组，每组二十五个原有名额。 */
            const entries = buildClusterWaveEntries(mapId, 7, 8, 100, 4, seed);
            assert.equal(entries.reduce((sum, entry) => sum + entry.count, 0), 100);
            const main = entries.filter(entry => !entry.isClusterCompanion);
            assert.equal(main.length, 4);
            advanced += main.filter(entry => ![110, 101].includes(entry.enemyId)).length;
            const witchGroups = entries.filter(entry => entry.enemyId === 104);
            witches += witchGroups.length;
            coppers += entries.filter(entry => entry.enemyId === 106).length;
            if (witchGroups.length > 0 && witchGroups.length < 4) mixedWitchWaves++;
            if (new Set(main.map(entry => entry.enemyId)).size > 1) mixedMainWaves++;
            for (let group = 0; group < 4; group++) {
                const members = entries.filter(entry => entry.clusterIndex === group);
                assert.equal(members.reduce((sum, entry) => sum + entry.count, 0), 25);
                assert(members.filter(entry => entry.isClusterCompanion).reduce((sum, entry) => sum + entry.count, 0) <= 5);
            }
            assert(witchGroups.every(entry => entry.count >= 1 && entry.count <= (mapId <= 50 ? 1 : 2)));
            assert(entries.filter(entry => entry.enemyId === 106).every(entry => entry.count >= 1 && entry.count <= (mapId <= 50 ? 2 : 4)));
            if (seed < 3) assert.deepEqual(entries, buildClusterWaveEntries(mapId, 7, 8, 100, 4, seed));
        }
        assert(Math.abs(witches / 20000 - expectedWitch) < 0.025);
        assert(Math.abs(coppers / 20000 - expectedCopper) < 0.025);
        assert(Math.abs(advanced / 20000 - getClusterWeights(mapId, 7, 8).filter(entry => ![110, 101].includes(entry.enemyId)).reduce((sum, entry) => sum + entry.weight, 0)) < 0.025);
        assert(mixedMainWaves > 1000);
        if (expectedWitch > 0) assert(mixedWitchWaves > 1000);
    }
});

test('首轮没有伴随，未解锁物种不生成，四十关后伴随概率封顶', () => {
    for (const mapId of [1, 6, 15, 17, 19, 20, 21, 35, 40, 200]) {
        const first = buildClusterWaveEntries(mapId, 0, 8, 60, 4, 42);
        assert(first.every(entry => entry.enemyId === (mapId >= 20 ? 152 : 110) && !entry.isClusterCompanion));
    }
    for (let seed = 0; seed < 100; seed++) {
        assert.deepEqual(buildClusterWaveEntries(51, 7, 8, 80, 4, seed), buildClusterWaveEntries(200, 7, 8, 80, 4, seed));
        const entries = buildClusterWaveEntries(14, 7, 8, 80, 4, seed);
        assert(!entries.some(entry => [103, 104, 105, 106].includes(entry.enemyId)));
    }
});
