/** 文件、路径、断言与正式关卡解析入口。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { stage, table } = require('../../scripts/balanceV2.cjs');
/** 本轮目录与代表关卡。 */
const out = __dirname, samples = [];
for (const [root, backup] of [['配置表_程序/gameConfig', 'source-mapData.json'], ['assets/res/gameConfig', 'runtime-mapData.json']]) {
    /** 只替换总倍率后应该得到的完整对象。 */
    const before = JSON.parse(fs.readFileSync(path.join(out, 'backup', backup), 'utf8'));
    const expected = structuredClone(before);
    for (let id = 2; id <= 200; id++) expected[id].globalMultiplier = (id + 10) / 10;
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'mapData.json'), 'utf8')), expected);
}
for (let id = 1; id <= 200; id++) {
    /** 当前配置、正式运行关卡与原始波次。 */
    const map = table('mapData')[id], run = stage(id), source = table(map.spawnWave);
    assert.equal(map.globalMultiplier, id === 1 ? 1.2 : (id + 10) / 10);
    assert.equal(map.bossLevel, Math.ceil(id / 2));
    for (const wave of run.waveList) {
        /** 仅全普通怪波使用已有普通波额外倍率。 */
        const ordinary = wave.enemySpawnList.every(entry => table('unitData')[entry.enemyId].unitType === 'enemy');
        const expected = source[wave.wave].baseMultiplier * map.globalMultiplier * (ordinary && map.normalWaveMultiplier !== undefined ? map.normalWaveMultiplier : 1);
        assert(Math.abs(wave.baseMultiplier - expected) < 1e-10, `${id}/${wave.wave}倍率未生效`);
    }
    if ([1, 2, 3, 4, 10, 50, 100, 200].includes(id)) samples.push({ stage: id, globalMultiplier: map.globalMultiplier });
}
for (const file of ['配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json', '配置表_程序/地图关卡表.md', 'outputs/level-audit-20261104/audit.cjs', 'outputs/level-audit-20261104/关卡数值模型验算.md']) assert(!fs.readFileSync(file, 'utf8').includes('\uFFFD'), file);
console.log(JSON.stringify({ stages: 200, samples, scope: '只修改第3—200关globalMultiplier，Boss等级和独立曲线保留；UTF-8复检通过。' }, null, 2));
