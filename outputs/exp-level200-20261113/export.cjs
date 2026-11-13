'use strict';
/** 文件读取与正式文件同步 */
const fs = require('node:fs');
/** 路径解析 */
const path = require('node:path');
/** 配置一致性断言 */
const assert = require('node:assert/strict');
/** 项目根目录 */
const root = path.resolve(__dirname, '../..');
/** 本次隔离导出目录 */
const generated = path.join(__dirname, 'generated');
fs.mkdirSync(generated, { recursive: true });
/** 正式导表器所需编辑器接口 */
global.Editor = { Dialog: {
    info(title, message) { console.log(title, message); },
    warn(title, message) { throw new Error(`${title}: ${message}`); },
    error(title, message) { throw new Error(`${title}: ${message}`); },
} };
/** 既有正式导表插件 */
const plugin = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
plugin.methods['convert-files']({ files: [path.join(__dirname, '角色表.xlsx')], outputPath: generated, generateTypes: false });
/** 修改前正式配置及正式导出的新配置 */
const before = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig/expData.json'), 'utf8'));
const after = JSON.parse(fs.readFileSync(path.join(generated, 'expData.json'), 'utf8'));
assert.equal(Object.keys(after).length, 200);
/** 当前校验等级 */
for (let level = 1; level <= 200; level++) {
    /** 当前等级配置 */
    const row = after[level];
    assert.equal(row.level, level);
    assert.equal(row.expGroupId, 1);
    assert.equal(Number.isSafeInteger(row.needExp), true);
    assert.equal(row.needExp % 20, 0);
    if (level <= 100) assert.deepEqual(row, before[level]);
    if (level > 30) {
        assert.ok(row.needExp > after[level - 1].needExp);
        assert.ok(row.needExp / after[level - 1].needExp < 1.06);
    }
}
assert.equal(after[40].needExp, 3240);
assert.equal(after[60].needExp, 5840);
assert.equal(after[100].needExp, 12900);
assert.equal(after[101].needExp, 13120);
assert.equal(after[150].needExp, 25320);
assert.equal(after[200].needExp, 41880);
fs.copyFileSync(path.join(__dirname, '角色表.xlsx'), path.join(root, '配置表_程序/角色表.xlsx'));
/** 本次需要同步的两份经验配置 */
for (const relative of ['配置表_程序/gameConfig/expData.json', 'assets/res/gameConfig/expData.json']) {
    fs.copyFileSync(path.join(generated, 'expData.json'), path.join(root, relative));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8')), after);
}
console.log('校验通过：原1至100级不变，新增101至200级，源Excel与两份JSON同步。');
