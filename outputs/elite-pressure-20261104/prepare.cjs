'use strict';
/** 文件、路径、摘要和数据断言。 */
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
/** 本轮目录、改动表清单及目标工作簿。 */
const out = __dirname, changes = [], hashes = {};
const tables = {
    mapData: '地图关卡表2.xlsx', deathCharge: '技能系统/怪物技能/101_死亡冲撞.xlsx',
    waveBarrage: '技能系统/怪物技能/105_波纹齐射.xlsx', scatterBarrage: '技能系统/怪物技能/109_散弹弹幕.xlsx',
    summonUnits: '技能系统/怪物技能/302_召唤.xlsx',
};
/** 精英独立技能编号，普通怪与Boss使用的其他行不改。 */
const skillIds = new Set([201, 211, 212, 213, 214, 215, 221, 222, 223, 306]);
/** 当前源目录配置与运行配置分别保留。 */
const source = {}, runtime = {};
assert(!fs.existsSync(path.join(out, 'plan.json')), '本轮计划已存在，禁止重复覆盖备份');
for (const [table, book] of Object.entries(tables)) {
    /** 本张表的源与运行文件。 */
    const sourcePath = `配置表_程序/gameConfig/${table}.json`, runtimePath = `assets/res/gameConfig/${table}.json`;
    source[table] = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
    runtime[table] = JSON.parse(fs.readFileSync(runtimePath, 'utf8'));
    for (const [relative, backup] of [[sourcePath, `source/${table}.json`], [runtimePath, `runtime/${table}.json`], [`配置表_程序/${book}`, `books/${book}`]]) {
        fs.mkdirSync(path.dirname(path.join(out, 'backup', backup)), { recursive: true });
        fs.copyFileSync(relative, path.join(out, 'backup', backup));
        hashes[relative] = crypto.createHash('sha256').update(fs.readFileSync(relative)).digest('hex');
    }
    if (table === 'mapData') {
        for (let id = 1; id < 40; id++) {
            /** 前20关翻倍，21—40关用指数过渡避免血量断崖。 */
            const multiplier = id <= 20 ? 2 : Math.pow(2, (40 - id) / 20);
            const before = source[table][id].eliteAttributeMultiplier;
            const after = before.slice();
            after[0] = Number((after[0] * multiplier).toFixed(4));
            changes.push({ table, book, id: String(id), field: 'eliteAttributeMultiplier', before, after });
        }
    } else {
        for (const [id, row] of Object.entries(source[table])) if (skillIds.has(row.skillId)) {
            for (const field of ['reaction', 'triggeredAnimationDuration', 'cooldown']) {
                /** 前后摇缩短20%，独立冷却减少2秒且允许原有零冷却。 */
                const before = row[field];
                assert(Number.isFinite(before) && before >= 0, `${table}/${id}/${field}`);
                const after = field === 'cooldown' ? Math.max(0, before - 2) : Number((before * 0.8).toFixed(4));
                if (after !== before) changes.push({ table, book, id, skillId: row.skillId, field, before, after });
            }
        }
    }
}
for (const change of changes) assert.deepEqual(runtime[change.table][change.id][change.field], change.before, `目标字段源与运行不一致：${change.table}/${change.id}/${change.field}`);
/** 同时保存将要修改的源码和相关旧测试。 */
for (const relative of ['assets/script/game/entity/unit/eliteBrain.ts', 'scripts/monsterBalanceImplementation.test.cjs', 'scripts/enemyBrainConvergence.test.cjs']) {
    fs.mkdirSync(path.dirname(path.join(out, 'backup', relative)), { recursive: true });
    fs.copyFileSync(relative, path.join(out, 'backup', relative));
}
fs.writeFileSync(path.join(out, 'plan.json'), JSON.stringify({ tables, changes, hashes }, null, 2) + '\n', 'utf8');
console.log(`已备份5本工作簿和两份配置；计划修改${changes.length}个单元格。`);
