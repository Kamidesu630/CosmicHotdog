/** 文件、路径与严格断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 本轮目录、地图源表与两个JSON目录。 */
const out = __dirname, book = '地图关卡表2.xlsx';
const roots = ['配置表_程序/gameConfig', 'assets/res/gameConfig'];
fs.mkdirSync(path.join(out, 'backup/books'), { recursive: true });
fs.copyFileSync(path.join('配置表_程序', book), path.join(out, 'backup/books', book));
for (const [index, root] of roots.entries()) fs.copyFileSync(path.join(root, 'mapData.json'), path.join(out, 'backup', index === 0 ? 'source-mapData.json' : 'runtime-mapData.json'));
for (const file of ['scripts/monsterEcology.test.cjs', 'scripts/bossSkillUpgrade.test.cjs']) fs.copyFileSync(file, path.join(out, 'backup', path.basename(file)));
/** 当前地图与仅包含等级变化的计划。 */
const maps = JSON.parse(fs.readFileSync(path.join(roots[0], 'mapData.json'), 'utf8'));
const changes = [];
for (let id = 1; id <= 200; id++) {
    /** 每两关共享一个Boss等级。 */
    const level = Math.floor((id - 1) / 2) + 1;
    assert(Number.isSafeInteger(maps[id].bossLevel));
    if (maps[id].bossLevel !== level) changes.push({ table: 'mapData', book, id: String(id), field: 'bossLevel', before: maps[id].bossLevel, after: level });
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ tables: { mapData: book }, changes }, null, 2), 'utf8');
/** 复用现有表格作者和原生部件保留流程。 */
const author = fs.readFileSync('outputs/elite-pressure-20261104/author.mjs', 'utf8').replaceAll('Z20:AB27', 'T3:U12').replaceAll('AA22:AA25', 'U4:U10');
fs.writeFileSync(path.join(out, 'author.mjs'), author, 'utf8');
fs.writeFileSync(path.join(out, 'preserve.py'), fs.readFileSync('outputs/elite-pressure-20261104/preserve.py', 'utf8').replaceAll('66', String(changes.length)).replace('5本工作簿', '1本工作簿'), 'utf8');
fs.symlinkSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', path.join(out, 'node_modules'), 'junction');
console.log(`需要同步${changes.length}个Boss等级单元格。`);
