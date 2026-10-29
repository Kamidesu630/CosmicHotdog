'use strict';
/** 当前关卡源表与运行配置的正式导出核对。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
globalThis.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
const converter = require('../../extensions/excel-to-json-plugin/dist/main.cjs');
const destination = path.resolve('outputs/balance-audit2/duration-export');
fs.mkdirSync(destination, { recursive: true });
converter.methods['convert-files']({ files: [path.resolve('配置表_程序/地图关卡表2.xlsx')], outputPath: destination, generateTypes: false });
const exported = JSON.parse(fs.readFileSync(path.join(destination, 'mapData.json'), 'utf8'));
for (const file of ['assets/res/gameConfig/mapData.json', '配置表_程序/gameConfig/mapData.json']) {
    assert.deepEqual(exported, JSON.parse(fs.readFileSync(file, 'utf8')));
}
assert.equal(Object.keys(exported).length, 200);
assert.ok(Object.values(exported).every(row => !Object.hasOwn(row, 'durationLimitSeconds')));
/** 单元格变更清单去除已撤销的旧时长列，原清单留在历史目录。 */
const changesPath = 'outputs/balance-audit2/cell-changes.json';
fs.copyFileSync(changesPath, 'outputs/balance-audit2/history-600/cell-changes.json');
const changes = JSON.parse(fs.readFileSync(changesPath, 'utf8')).filter(row => row.field !== 'durationLimitSeconds');
fs.writeFileSync(changesPath, JSON.stringify(changes, null, 2) + '\n', 'utf8');
console.log('200关源表正式导出与两份JSON完全一致，无时长覆盖字段。');
/** 使用最新波次时序重新计算两角色、三档命中率和三种成长状态。 */
const audit = require('../../scripts/balanceAudit2.cjs');
require('../../scripts/activeSkillBalanceModel.cjs').createActiveSkillModel().then(model => {
    const stage = audit.stageRows(200);
    const base = audit.referenceAccount(200);
    const zero = { ...audit.referenceAccount(1), items: [{ itemId: 30001, enhanceLevel: 1 }] };
    const orange = audit.referenceAccount(200, 5);
    const rows = [];
    for (const [name, account] of [['零养成', zero], ['正常散件', base], ['橙色防具补强', orange]]) {
        for (const hit of [.5, .7, .85]) for (const heroId of [1, 2]) {
            const result = audit.combat(model, account, stage, audit.BUILDS[0], hit, heroId);
            rows.push({ name, hit, heroId, attack: result.attack, hp: result.hp, lateMargin: result.lateMargin, bossSeconds: result.bossSeconds });
        }
    }
    fs.writeFileSync('outputs/balance-audit2/sensitivity.json', JSON.stringify(rows, null, 2) + '\n', 'utf8');
    console.table(rows);
}).catch(error => { console.error(error); process.exitCode = 1; });
