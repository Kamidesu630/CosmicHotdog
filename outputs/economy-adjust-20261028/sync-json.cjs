'use strict';
/** 文件、路径、断言和项目正式导表器。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 本轮输出、工程路径和三张源表。 */
const output = __dirname;
const root = path.resolve(output, '../..');
const files = ['地图关卡表2.xlsx', '物品表.xlsx', '游戏基础参数.xlsx'];
const generated = path.join(output, 'generated-json');
fs.mkdirSync(generated, { recursive: true });
global.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs')).methods['convert-files']({
    files: files.map(file => path.join(root, '配置表_程序', file)), outputPath: generated, generateTypes: false,
});
/** 正式导表结果只能包含已授权字段差异。 */
for (const name of ['mapData', 'consumableData', 'gameRules']) {
    const exported = JSON.parse(fs.readFileSync(path.join(generated, `${name}.json`), 'utf8'));
    for (const directory of ['配置表_程序/gameConfig', 'assets/res/gameConfig']) {
        const file = path.join(root, directory, `${name}.json`);
        /** 重试时继续使用本次操作前的备份，避免覆盖原始状态。 */
        const backup = path.join(output, 'backup', directory, `${name}.json`);
        const original = fs.readFileSync(fs.existsSync(backup) ? backup : file, 'utf8');
        const expected = JSON.parse(original);
        let updated;
        if (name === 'mapData') {
            assert.equal(Object.keys(expected).length, 200);
            for (const row of Object.values(expected)) { assert.equal(row.physical, 12); row.physical = 15; }
            updated = original.replace(/("physical": )12\b/g, '$115');
        } else if (name === 'consumableData') {
            assert.equal(expected[20005].price, 1500);
            assert.equal(expected[20012].price, 800);
            expected[20005].price = 3000;
            expected[20012].price = 4000;
            updated = original.replace(/("20005": \{[\s\S]*?"price": )1500\b/, '$13000')
                .replace(/("20012": \{[\s\S]*?"price": )800\b/, '$14000');
        } else {
            assert.equal(expected[1].defaultGold, 200);
            expected[1].defaultGold = 0;
            updated = original.replace(/("defaultGold": )200\b/, '$10');
        }
        assert.deepEqual(JSON.parse(updated), expected);
        assert.deepEqual(exported, expected, `源表导出与目标配置不一致：${file}`);
        fs.mkdirSync(path.join(output, 'backup', directory), { recursive: true });
        assert.ok([original, updated].includes(fs.readFileSync(file, 'utf8')), `操作期间配置被其他程序修改：${file}`);
        if (!fs.existsSync(backup)) fs.copyFileSync(file, backup);
        fs.writeFileSync(file, updated, 'utf8');
        console.log(`已同步并验证：${directory}/${name}.json`);
    }
}
