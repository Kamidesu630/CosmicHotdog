'use strict';
/** 文件、路径、断言和只读Excel索引。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
const { stage, table } = require('../../scripts/balanceV2.cjs');
/** 本轮目录、完整目标表、工作簿映射及统计。 */
const out = __dirname, targets = {}, books = {}, stats = [];
assert(!fs.existsSync(path.join(out, 'backup')), '已有本轮备份，禁止重新取基线。');
fs.mkdirSync(path.join(out, 'backup/books'), { recursive: true });
/** 当前地图、单位、生态以及技能分类。 */
const maps = table('mapData'), units = table('unitData'), ecology = table('monsterEcologyData'), skills = table('enemySkillData');
/** 召唤型普通怪不进入群怪池。 */
const summoners = new Set(Object.entries(units).filter(([, unit]) => (unit.useSkill === undefined ? [] : unit.useSkill).some(id => skills[id].skillType === 'summoner')).map(([id]) => Number(id)));
/** 分别保存两份配置，所有无关差异留在各自目录。 */
function backupTable(name) {
    for (const [root, label] of [['配置表_程序/gameConfig', 'source'], ['assets/res/gameConfig', 'runtime']]) {
        fs.mkdirSync(path.join(out, 'backup', label), { recursive: true });
        fs.copyFileSync(path.join(root, `${name}.json`), path.join(out, 'backup', label, `${name}.json`));
    }
}
/** 源目录对象作为源Excel的目标。 */
for (const name of ['mapData', 'unitData', 'monsterEcologyData']) {
    backupTable(name);
    targets[name] = JSON.parse(fs.readFileSync(path.join(out, 'backup/source', `${name}.json`), 'utf8'));
}
for (const [id, unit] of Object.entries(targets.unitData)) if (unit.unitType === 'enemy') unit.canCluster = !summoners.has(Number(id));
for (const row of Object.values(targets.monsterEcologyData)) {
    /** 合并已解锁生态，保留原有群怪物种的相对权重。 */
    const weights = new Map();
    for (const [ids, values] of [[row.clusterIds, row.clusterWeights], [row.enemyIds, row.weights], [row.rareIds, row.rareWeights]]) {
        for (let index = 0; index < ids.length; index++) if (values[index] > 0 && units[ids[index]].unitType === 'enemy' && !summoners.has(ids[index]) && !weights.has(ids[index])) weights.set(ids[index], values[index]);
    }
    assert(weights.size > 0);
    row.clusterIds = [...weights.keys()];
    row.clusterWeights = [...weights.values()];
}
for (let id = 1; id <= 200; id++) {
    /** 当前正式关卡、原始波次、固定目标及可复用普通波编号。 */
    const run = stage(id), map = maps[id], name = map.spawnWave, rows = table(name);
    backupTable(name);
    assert.deepEqual(rows, JSON.parse(fs.readFileSync(path.join(out, 'backup/source', `${name}.json`), 'utf8')));
    const fixed = {}, ordinaryIds = [];
    for (const [key, row] of Object.entries(rows)) {
        if (row.enemyId.every(enemyId => units[enemyId].unitType === 'enemy')) {
            assert(row.eventPool === undefined || row.eventPool.length === 0, `${name}/${key}包含事件，需单独保留。`);
            ordinaryIds.push(Number(key));
        } else {
            assert(row.enemyId.every(enemyId => units[enemyId].unitType !== 'enemy'), `${name}/${key}混合固定目标。`);
            fixed[key] = structuredClone(row);
        }
    }
    ordinaryIds.sort((left, right) => left - right);
    /** 正式预算、切换时刻以及难度决定的每轮群组数。 */
    const budget = run.waveList.reduce((sum, wave) => sum + wave.enemySpawnList.reduce((count, entry) => count + (units[entry.enemyId].unitType === 'enemy' ? entry.count : 0), 0), 0);
    const cut = Math.ceil(run.plannedDuration * 0.3);
    const groups = 1 + Math.max(0, Math.floor((map.globalMultiplier - 1) / 3));
    const slots = [];
    for (let at = 0; at < cut; at += 30) slots.push({ at, length: Math.min(30, cut - at), cluster: false });
    for (let at = cut; at < run.plannedDuration; at += 45) slots.push({ at, length: Math.min(45, run.plannedDuration - at), cluster: true });
    /** 固定目标编号保留，新普通波优先复用旧普通波编号。 */
    const target = fixed;
    let nextId = Math.max(...Object.keys(rows).map(Number)) + 1;
    for (let index = 0; index < slots.length; index++) {
        /** 本轮均匀投放预算；除以已有阶段倍率，避免预算被重复放大。 */
        const slot = slots[index], countGroups = slot.cluster ? groups : 1;
        const phase = Math.min(9, Math.floor(slot.at / run.plannedDuration * 10));
        const phaseMultiplier = map.phaseCountMultipliers === undefined || map.phaseCountMultipliers.length === 0 ? 1 : map.phaseCountMultipliers[phase];
        const amount = Math.max(1, Math.round(budget * slot.length / run.plannedDuration / countGroups / phaseMultiplier));
        const waveId = index < ordinaryIds.length ? ordinaryIds[index] : nextId++;
        target[waveId] = { startTime: slot.at, enemyId: [110], count: [amount], duration: slot.cluster ? 0 : slot.length,
            isClusterWave: slot.cluster, clusterWave: slot.cluster ? groups : 0, bossWave: false,
            hatred: true, clearPrevEnemy: false, baseMultiplier: 1 };
    }
    targets[name] = target;
    targets.mapData[id].stageDuration = run.plannedDuration;
    stats.push({ id, duration: run.plannedDuration, cut, groups, oldBudget: budget, ordinaryWaves: slots.length,
        clusterTimes: slots.filter(slot => slot.cluster).map(slot => slot.at), fixedWaveIds: Object.keys(fixed).filter(key => rows[key] !== undefined && rows[key].enemyId.every(enemyId => units[enemyId].unitType !== 'enemy')).map(Number) });
}
/** 定位每张目标表的真实工作簿，不假定章节文件名称。 */
const files = ['地图关卡表2.xlsx', '怪物表.xlsx', '怪物生态表.xlsx', ...fs.readdirSync('配置表_程序/地图波次').filter(name => name.endsWith('.xlsx') && name !== '无尽.xlsx').map(name => `地图波次/${name}`)];
for (const file of files) {
    /** 只读工作簿索引。 */
    const workbook = XLSX.readFile(path.join('配置表_程序', file), { bookSheets: true });
    const names = workbook.SheetNames.filter(name => Object.hasOwn(targets, name));
    if (names.length === 0) continue;
    books[file] = names;
    fs.mkdirSync(path.dirname(path.join(out, 'backup/books', file)), { recursive: true });
    fs.copyFileSync(path.join('配置表_程序', file), path.join(out, 'backup/books', file));
}
assert.equal(Object.values(books).flat().length, 203);
for (const file of ['assets/script/game/battle/systems/spawn/enemySpawnData.ts', 'assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', 'assets/script/game/battle/ui/battleCommon/timerPanel.ts']) fs.copyFileSync(file, path.join(out, 'backup', path.basename(file)));
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ books, targets, stats, summoners: [...summoners] }, null, 2), 'utf8');
fs.symlinkSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', path.join(out, 'node_modules'), 'junction');
console.log(`${Object.keys(books).length}本工作簿、203张表已备份；准备前30%散怪、随后45秒群怪。`);
