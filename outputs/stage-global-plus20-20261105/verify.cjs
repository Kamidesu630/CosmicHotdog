/** 文件、路径、断言与正式关卡加载器。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { stage, table } = require('../../scripts/balanceV2.cjs');
/** 误改前完整基线和当前地图配置。 */
const out = __dirname, maps = table('mapData');
const baseline = JSON.parse(fs.readFileSync('outputs/curve-growth-20pct-20261105/backup/runtime-mapData.json', 'utf8'));
/** 实际解析的波次总数。 */
let waveCount = 0;
for (let id = 1; id <= 200; id++) {
    /** 运行关卡和原始波次表。 */
    const run = stage(id), map = maps[id], waveRows = table(map.spawnWave);
    assert.equal(map.globalMultiplier / baseline[id].globalMultiplier, 1.2);
    assert.equal(map.bossLevel, Math.ceil(id / 2));
    for (const field of ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier']) assert.deepEqual(map[field], baseline[id][field]);
    for (const wave of run.waveList) {
        /** 按原始波次和旧总倍率计算的修改前基础倍率。 */
        const ordinary = wave.enemySpawnList.every(entry => table('unitData')[entry.enemyId].unitType === 'enemy');
        const beforeMultiplier = baseline[id].globalMultiplier * waveRows[wave.wave].baseMultiplier
            * (ordinary && map.normalWaveMultiplier !== undefined ? map.normalWaveMultiplier : 1);
        assert(Math.abs(wave.baseMultiplier / beforeMultiplier - 1.2) < 1e-12, `${id}/${wave.wave}未精确强化20%`);
        waveCount++;
    }
}
/** 第2关各类别同单位、同波次、同半场的有效属性倍率。 */
const comparisons = ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier'].map(field => ({
    field, before: baseline[2][field].slice(0, 3).map(value => value * baseline[2].globalMultiplier),
    after: maps[2][field].slice(0, 3).map(value => value * maps[2].globalMultiplier),
}));
fs.writeFileSync(path.join(out, '核对结果.json'), JSON.stringify({ stages: 200, waveCount, comparisons }, null, 2), 'utf8');
for (const file of ['配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json', '配置表_程序/地图关卡表.md', 'outputs/level-audit-20261104/audit.cjs', 'outputs/level-audit-20261104/关卡数值模型验算.md']) assert(!fs.readFileSync(file, 'utf8').includes('\uFFFD'), file);
console.log(`200关、${waveCount}个正式解析波次总倍率均为旧基线1.2倍；Boss两关一级及UTF-8复检通过。`);
