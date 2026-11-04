'use strict';
/** 文件、路径、摘要及断言依赖。 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
/** 正式关卡加载入口与本轮目录。 */
const { stage, table } = require('../../scripts/balanceV2.cjs');
const out = __dirname;
/** 本次波次变更、按工作簿分组及保护文件摘要。 */
const changes = [], books = {}, protectedHashes = {};
/** 文件摘要用于检测同步期间的其他编辑。 */
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
assert(!fs.existsSync(path.join(out, 'plan.json')), '本轮计划已存在，禁止覆盖备份');
for (let id = 1; id <= 200; id++) {
    /** 当前关卡及源目录、运行目录的波次文件。 */
    const map = table('mapData')[id], runtime = stage(id);
    const sourcePath = `配置表_程序/gameConfig/${map.spawnWave}.json`;
    const runtimePath = `assets/res/gameConfig/${map.spawnWave}.json`;
    protectedHashes[sourcePath] = hash(sourcePath); protectedHashes[runtimePath] = hash(runtimePath);
    if (id <= 149 && !map.daytime) {
        /** 本关实际存在的首领波次。 */
        const bossWaves = runtime.waveList.filter(wave => wave.bossWave);
        if (id <= 3) assert.equal(bossWaves.length, 0);
        else {
            assert.equal(bossWaves.length, 1);
            /** 按天亮前180秒统一设置，不改波次编号与其他字段。 */
            const wave = bossWaves[0], at = runtime.plannedDuration - 180;
            const start = Math.floor((id - 1) / 10) * 10 + 1;
            const book = id <= 10 ? '1.xlsx' : `关卡${start}-${start + 9}.xlsx`;
            const change = { id, table: map.spawnWave, book, wave: String(wave.wave), before: wave.startTime, after: at, seconds: runtime.plannedDuration, sourcePath, runtimePath };
            changes.push(change);
            if (!Object.hasOwn(books, book)) books[book] = [];
            books[book].push(change);
            for (const [folder, file] of [['source', sourcePath], ['runtime', runtimePath]]) {
                /** 本次修改前原始JSON。 */
                const before = JSON.parse(fs.readFileSync(file, 'utf8'));
                assert.equal(before[change.wave].startTime, change.before);
                fs.mkdirSync(path.join(out, 'backup', folder), { recursive: true });
                fs.copyFileSync(file, path.join(out, 'backup', folder, `${map.spawnWave}.json`));
            }
        }
    }
}
for (const book of Object.keys(books)) {
    /** 每本源工作簿单独备份并登记保护摘要。 */
    const file = `配置表_程序/地图波次/${book}`;
    protectedHashes[file] = hash(file);
    fs.mkdirSync(path.join(out, 'backup/books'), { recursive: true });
    fs.copyFileSync(file, path.join(out, 'backup/books', book));
}
assert.equal(changes.length, 117);
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ changes, books, protectedHashes }, null, 2) + '\n', 'utf8');
console.log(`已备份${Object.keys(books).length}本工作簿和117关的两份波次JSON；计划仅修改Boss出场秒数。`);
