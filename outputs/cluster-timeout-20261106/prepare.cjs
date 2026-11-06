'use strict';
/** 文件、路径、断言与上轮源表映射。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 本轮输出及仅含本次修改的计划。 */
const out = __dirname, previous = require('../wave-sequence-20261106/plan.json');
const plan = { targets: {}, books: {}, fields: previous.fields };
for (const [file, names] of Object.entries(previous.books)) {
    if (names[0] === 'mapData') continue;
    for (const name of names) {
        /** 当前源数据与对应关卡。 */
        const before = JSON.parse(fs.readFileSync(`配置表_程序/gameConfig/${name}.json`, 'utf8'));
        const after = structuredClone(before), id = Number(name.replace('spawnWaveData', ''));
        /** 全关卡第二波集群只提高组数，保留每组怪物数量。 */
        const second = Object.values(after).filter(row => row.isClusterWave)[1];
        second.clusterWave = Math.max(2, second.clusterWave);
        for (const row of Object.values(after)) {
            if (row.isClusterWave) {
                row.advanceRemainingRatio = 0.5;
                row.advanceTimeout = 30;
            }
            if (row.bossWave) {
                row.bossSupportClusterWave = id <= 50 ? 2 : id <= 100 ? 3 : 4;
                row.bossSupportRemainingRatio = 0.5;
                row.bossSupportTimeout = 30;
            }
        }
        if (JSON.stringify(before) === JSON.stringify(after)) continue;
        plan.targets[name] = after;
        if (!plan.books[file]) plan.books[file] = [];
        plan.books[file].push(name);
        for (const [root, label] of [['配置表_程序/gameConfig', 'source'], ['assets/res/gameConfig', 'runtime']]) {
            /** 修改前配置快照。 */
            const backup = path.join(out, 'backup', label, `${name}.json`);
            fs.mkdirSync(path.dirname(backup), { recursive: true });
            assert(!fs.existsSync(backup));
            fs.copyFileSync(path.join(root, `${name}.json`), backup);
            assert.deepEqual(JSON.parse(fs.readFileSync(backup, 'utf8')), before);
        }
    }
    if (plan.books[file]) {
        /** 原生工作簿快照。 */
        const backup = path.join(out, 'backup/books', file);
        fs.mkdirSync(path.dirname(backup), { recursive: true });
        assert(!fs.existsSync(backup));
        fs.copyFileSync(path.join('配置表_程序', file), backup);
    }
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify(plan, null, 2), 'utf8');
for (const file of ['author.mjs', 'preserve.py']) fs.copyFileSync(path.join(out, '../wave-sequence-20261106', file), path.join(out, file));
console.log(`${Object.keys(plan.books).length}本源表、${Object.keys(plan.targets).length}张配置需要修改。`);
