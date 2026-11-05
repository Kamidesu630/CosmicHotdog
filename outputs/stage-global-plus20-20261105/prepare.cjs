/** 文件、路径和严格断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 本轮目录、源表、三类曲线字段及已确认的原始基线。 */
const out = __dirname, book = '地图关卡表2.xlsx';
const fields = ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier'];
const baseline = JSON.parse(fs.readFileSync('outputs/curve-growth-20pct-20261105/backup/runtime-mapData.json', 'utf8'));
assert(!fs.existsSync(path.join(out, 'backup')), '已有备份，禁止重复乘1.2。');
fs.mkdirSync(path.join(out, 'backup/books'), { recursive: true });
fs.copyFileSync(path.join('配置表_程序', book), path.join(out, 'backup/books', book));
for (const [root, name] of [['配置表_程序/gameConfig', 'source-mapData.json'], ['assets/res/gameConfig', 'runtime-mapData.json']]) fs.copyFileSync(path.join(root, 'mapData.json'), path.join(out, 'backup', name));
for (const file of ['audit.cjs', 'result.json', '关卡数值模型验算.md']) fs.copyFileSync(path.join('outputs/level-audit-20261104', file), path.join(out, 'backup', file));
fs.copyFileSync('配置表_程序/地图关卡表.md', path.join(out, 'backup', '地图关卡表.md'));
/** 当前源、运行配置以及精确单元格变更计划。 */
const maps = JSON.parse(fs.readFileSync(path.join(out, 'backup/source-mapData.json'), 'utf8'));
const runtime = JSON.parse(fs.readFileSync(path.join(out, 'backup/runtime-mapData.json'), 'utf8'));
const changes = [];
for (let id = 1; id <= 200; id++) {
    assert.equal(maps[id].globalMultiplier, baseline[id].globalMultiplier);
    assert.equal(runtime[id].globalMultiplier, maps[id].globalMultiplier);
    changes.push({ book, table: 'mapData', id: String(id), field: 'globalMultiplier', before: maps[id].globalMultiplier, after: Number((maps[id].globalMultiplier * 1.2).toFixed(6)) });
    for (const field of fields) {
        assert.deepEqual(maps[id][field], runtime[id][field]);
        if (JSON.stringify(maps[id][field]) !== JSON.stringify(baseline[id][field])) changes.push({ book, table: 'mapData', id: String(id), field, before: maps[id][field], after: baseline[id][field] });
    }
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ tables: { mapData: book }, changes }, null, 2), 'utf8');
fs.writeFileSync(path.join(out, 'preserve.py'), fs.readFileSync('outputs/elite-pressure-20261104/preserve.py', 'utf8').replaceAll('66', String(changes.length)).replace('5本工作簿', '1本工作簿'), 'utf8');
fs.symlinkSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', path.join(out, 'node_modules'), 'junction');
console.log(`本轮${changes.length}个单元格：200个关卡总倍率乘1.2，并恢复误改的属性曲线。`);
