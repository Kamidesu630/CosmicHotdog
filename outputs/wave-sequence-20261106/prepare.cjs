'use strict';
/** 文件、路径、断言与只读工作簿索引。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 本轮目录、源地图、单位和目标表。 */
const out = __dirname, targets = {}, books = {}, stats = [];
const maps = JSON.parse(fs.readFileSync('配置表_程序/gameConfig/mapData.json', 'utf8'));
const units = JSON.parse(fs.readFileSync('assets/res/gameConfig/unitData.json', 'utf8'));
assert(!fs.existsSync(path.join(out, 'backup')), '已有本轮备份，禁止重建基线。');
fs.mkdirSync(path.join(out, 'backup/books'), { recursive: true });
/** 同步前分别保存源配置和运行配置。 */
function backup(name) {
    for (const [root, label] of [['配置表_程序/gameConfig', 'source'], ['assets/res/gameConfig', 'runtime']]) {
        fs.mkdirSync(path.join(out, 'backup', label), { recursive: true });
        fs.copyFileSync(path.join(root, `${name}.json`), path.join(out, 'backup', label, `${name}.json`));
    }
}
backup('mapData');
targets.mapData = structuredClone(maps);
for (let id = 1; id <= 200; id++) {
    /** 本关群怪轮次、群数上限与原始精英名额。 */
    const waveCount = 8 + Math.floor((id - 1) * 10 / 199);
    const maxGroups = Math.min(9, 6 + Math.ceil(Math.max(0, id - 10) / 20));
    const peakGroups = Math.min(maxGroups, 4 + Math.floor((id - 1) / 35));
    const name = maps[id].spawnWave, before = JSON.parse(fs.readFileSync(`配置表_程序/gameConfig/${name}.json`, 'utf8'));
    backup(name);
    const elites = Object.values(before).flatMap(row => row.enemyId.flatMap((enemyId, index) => units[enemyId].unitType === 'elites' ? Array(row.count[index]).fill(enemyId) : []));
    /** 依表编号推进，startTime继续保存30秒规划参考值。 */
    const rows = {}, formation = [];
    let key = 1;
    const add = row => { rows[key++] = row; };
    /** 公共波次字段只描述本波，不包含下一波的状态。 */
    const base = { duration: 0, isClusterWave: false, clusterWave: 0, bossWave: false, hatred: true,
        clearPrevEnemy: false, baseMultiplier: 1, advanceTimeout: 0, advanceRemainingRatio: 0 };
    /** Boss支援独立填写最终数量，不复用末轮或再次减半。 */
    const boss = { ...base, startTime: id % 5 === 0 ? 0 : 60 + waveCount * 30, enemyId: [301], count: [1], bossWave: true,
        hatred: id % 5 !== 0, bossSupportEcologyId: maps[id].monsterEcologyId,
        bossSupportCount: 15 + Math.floor((id - 1) / 40), bossSupportClusterWave: 1 + Math.floor((id - 1) / 80),
        bossSupportTimeout: 45, bossSupportRemainingRatio: 0.25 };
    if (id % 5 === 0) add(boss);
    add({ ...base, startTime: 0, enemyId: [110], count: [Math.round(90 + 90 * (id - 1) / 199)], duration: 60, advanceTimeout: 60 });
    let previousTotal = 0, previousPerGroup = 15;
    for (let index = 0; index < waveCount; index++) {
        /** 精英附加在中后段，不作为额外的30秒主群怪轮次。 */
        const firstEliteIndex = Math.max(2, Math.floor(waveCount / 2));
        for (let elite = 0; elite < elites.length; elite++) {
            const eliteIndex = Math.min(waveCount - 1, firstEliteIndex + Math.floor(elite * (waveCount - firstEliteIndex) / Math.max(1, elites.length)));
            if (index === eliteIndex) add({ ...base, startTime: 60 + index * 30, enemyId: [elites[elite]], count: [1] });
        }
        /** 交替提数量与增群，增群时每群数量回落；长关穿插回落轮。 */
        let groups = Math.min(peakGroups, 1 + Math.floor(index / 2) * (id >= 100 ? 2 : 1));
        const recovery = index >= 10 && index % 3 === 1;
        if (recovery) groups = Math.max(1, peakGroups - 2);
        const limit = Math.min(30, Math.floor(140 / groups));
        let perGroup = index === 0 ? 15 + Math.floor((id - 1) * 10 / 199)
            : recovery ? Math.ceil(previousTotal * 0.85 / groups)
                : index % 2 === 0 ? Math.ceil((previousTotal + 1) / groups) : previousPerGroup + 6;
        perGroup = Math.min(limit, Math.max(15, perGroup));
        assert(groups <= maxGroups && perGroup >= 15 && perGroup <= 30 && groups * perGroup <= 140);
        add({ ...base, startTime: 60 + index * 30, enemyId: [110], count: [perGroup], isClusterWave: true,
            clusterWave: groups, advanceTimeout: 45, advanceRemainingRatio: 0.25 });
        formation.push({ groups, perGroup, total: groups * perGroup });
        previousTotal = groups * perGroup; previousPerGroup = perGroup;
    }
    if (id % 5 !== 0) add(boss);
    targets[name] = rows;
    targets.mapData[id].waveProgressMode = 'remaining';
    targets.mapData[id].stageDuration = 60 + waveCount * 30;
    stats.push({ id, waveCount, baseline: 60 + waveCount * 30, maxGroups, formation,
        bossWave: id % 5 === 0 ? 1 : key - 1, bossSupport: { groups: boss.bossSupportClusterWave, perGroup: boss.bossSupportCount } });
}
/** 所有新增列显式填写类型及中文说明。 */
const fields = {
    waveProgressMode: ['波次推进方式', 'string'], advanceTimeout: ['等待下一波上限秒', 'number'],
    advanceRemainingRatio: ['剩余低于该比例推进', 'number'], bossSupportEcologyId: ['首领支援生态池', 'number'],
    bossSupportCount: ['首领支援每群只数', 'number'], bossSupportClusterWave: ['首领支援群数', 'number'],
    bossSupportTimeout: ['首领支援等待上限秒', 'number'], bossSupportRemainingRatio: ['首领支援剩余比例', 'number'],
};
/** 定位本轮201张源表所在的21本工作簿。 */
for (const file of ['地图关卡表2.xlsx', ...fs.readdirSync('配置表_程序/地图波次').filter(name => name.endsWith('.xlsx') && name !== '无尽.xlsx').map(name => `地图波次/${name}`)]) {
    const book = XLSX.readFile(path.join('配置表_程序', file), { bookSheets: true });
    const names = book.SheetNames.filter(name => Object.hasOwn(targets, name));
    if (names.length === 0) continue;
    books[file] = names;
    fs.mkdirSync(path.dirname(path.join(out, 'backup/books', file)), { recursive: true });
    fs.copyFileSync(path.join('配置表_程序', file), path.join(out, 'backup/books', file));
}
for (const file of ['关卡波次调整需求.md', '关卡波次调整.md']) fs.copyFileSync(path.join('待处理事项', file), path.join(out, 'backup', file));
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ targets, books, stats, fields }, null, 2), 'utf8');
fs.symlinkSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', path.join(out, 'node_modules'), 'junction');
console.log('21本源表、201张配置已备份；200关按8—18轮群怪规划为300—600秒。');
