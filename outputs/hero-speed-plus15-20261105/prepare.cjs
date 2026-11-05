/** 文件读写、路径和严格断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 本轮目录和角色源工作簿。 */
const out = __dirname, book = '角色表.xlsx';
assert(!fs.existsSync(path.join(out, 'backup')), '本轮备份已存在，禁止重复增加移速。');
fs.mkdirSync(path.join(out, 'backup/books'), { recursive: true });
fs.copyFileSync(path.join('配置表_程序', book), path.join(out, 'backup/books', book));
for (const [root, backup] of [['配置表_程序/gameConfig', 'source-mapData.json'], ['assets/res/gameConfig', 'runtime-mapData.json']]) fs.copyFileSync(path.join(root, 'heroData.json'), path.join(out, 'backup', backup));
/** 当前源配置、运行配置及精确修改清单。 */
const source = JSON.parse(fs.readFileSync('配置表_程序/gameConfig/heroData.json', 'utf8'));
const runtime = JSON.parse(fs.readFileSync('assets/res/gameConfig/heroData.json', 'utf8'));
const changes = Object.entries(source).map(([id, hero]) => {
    assert.equal(hero.speed, runtime[id].speed);
    return { book, table: 'heroData', id, field: 'speed', before: hero.speed, after: Number((hero.speed * 1.15).toFixed(4)) };
});
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ tables: { heroData: book }, changes }, null, 2), 'utf8');
/** 沿用现有作者、原生保留与正式导表校验流程。 */
fs.writeFileSync(path.join(out, 'author.mjs'), fs.readFileSync('outputs/elite-pressure-20261104/author.mjs', 'utf8'), 'utf8');
fs.writeFileSync(path.join(out, 'preserve.py'), fs.readFileSync('outputs/elite-pressure-20261104/preserve.py', 'utf8').replaceAll('66', String(changes.length)).replace('5本工作簿', '1本工作簿'), 'utf8');
const finish = fs.readFileSync('outputs/boss-level-every2-20261105/finish.cjs', 'utf8')
    .replaceAll('mapData', 'heroData').replaceAll('bossLevel', 'speed').replaceAll('地图关卡表2.xlsx', book)
    .replaceAll('source-heroData.json', 'source-mapData.json').replaceAll('runtime-heroData.json', 'runtime-mapData.json')
    .replaceAll('Boss等级', '角色初始移速').replaceAll('地图工作表', '角色工作表')
    .replace('for (let id = 1; id <= 200; id++)', 'for (const id of Object.keys(exported))');
fs.writeFileSync(path.join(out, 'finish.cjs'), finish, 'utf8');
fs.symlinkSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules', path.join(out, 'node_modules'), 'junction');
console.log(JSON.stringify(changes, null, 2));
