/** 文件、路径与严格断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 本轮目录、源表及当前地图。 */
const out = __dirname, book = '地图关卡表2.xlsx';
assert(!fs.existsSync(path.join(out, 'backup')), '本轮备份已存在。');
fs.mkdirSync(path.join(out, 'backup/books'), { recursive: true });
fs.copyFileSync(path.join('配置表_程序', book), path.join(out, 'backup/books', book));
for (const [root, name] of [['配置表_程序/gameConfig', 'source-mapData.json'], ['assets/res/gameConfig', 'runtime-mapData.json']]) fs.copyFileSync(path.join(root, 'mapData.json'), path.join(out, 'backup', name));
for (const file of ['audit.cjs', 'result.json', '关卡数值模型验算.md']) fs.copyFileSync(path.join('outputs/level-audit-20261104', file), path.join(out, 'backup', file));
fs.copyFileSync('配置表_程序/地图关卡表.md', path.join(out, 'backup', '地图关卡表.md'));
/** 本轮仅修改总倍率的精确计划。 */
const maps = JSON.parse(fs.readFileSync(path.join(out, 'backup/source-mapData.json'), 'utf8'));
const runtime = JSON.parse(fs.readFileSync(path.join(out, 'backup/runtime-mapData.json'), 'utf8'));
const changes = [];
for (let id = 2; id <= 200; id++) {
    /** 第2关1.2，此后每关增加0.1，整数除法输入避免累计误差。 */
    const value = (id + 10) / 10;
    assert.equal(maps[id].globalMultiplier, runtime[id].globalMultiplier);
    if (maps[id].globalMultiplier !== value) changes.push({ table: 'mapData', book, id: String(id), field: 'globalMultiplier', before: maps[id].globalMultiplier, after: value });
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ tables: { mapData: book }, changes }, null, 2), 'utf8');
fs.writeFileSync(path.join(out, 'author.mjs'), fs.readFileSync('outputs/stage-global-plus20-20261105/author.mjs', 'utf8').replace('Z199:AB203', 'L199:L203'), 'utf8');
fs.writeFileSync(path.join(out, 'preserve.py'), fs.readFileSync('outputs/elite-pressure-20261104/preserve.py', 'utf8').replaceAll('66', String(changes.length)).replace('5本工作簿', '1本工作簿'), 'utf8');
fs.writeFileSync(path.join(out, 'finish.cjs'), fs.readFileSync('outputs/boss-level-every2-20261105/finish.cjs', 'utf8').replaceAll('bossLevel', 'globalMultiplier').replaceAll('Boss等级', '关卡总倍率'), 'utf8');
fs.symlinkSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', path.join(out, 'node_modules'), 'junction');
console.log(`修改${changes.length}个总倍率单元格，第1关和第2关保持1.2。`);
