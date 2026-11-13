'use strict';
/** 文件操作、路径定位与一致性断言 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 项目根目录、修改清单及隔离导出目录 */
const root = path.resolve(__dirname, '../..');
const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'manifest.json'), 'utf8'));
const generated = path.join(__dirname, 'generated');
fs.mkdirSync(generated, { recursive: true });
/** 正式导表器所需编辑器接口 */
global.Editor = { Dialog: {
    info(title, message) { console.log(title, message); },
    warn(title, message) { throw new Error(`${title}: ${message}`); },
    error(title, message) { throw new Error(`${title}: ${message}`); },
} };
/** 正式导表器 */
const plugin = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
plugin.methods['convert-files']({ files: manifest.map(book => path.join(__dirname, book.key + '.xlsx')),
    outputPath: generated, generateTypes: false });
/** 已验证且等待同步的正式配置表 */
const prepared = [];
/** 当前修改工作簿 */
for (const book of manifest) {
    /** 修改前的运行配置及正式导表结果 */
    const before = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', book.sheetName + '.json'), 'utf8').replace(/^\uFEFF/, ''));
    const exported = JSON.parse(fs.readFileSync(path.join(generated, book.sheetName + '.json'), 'utf8').replace(/^\uFEFF/, ''));
    const after = structuredClone(before);
    if (!fs.existsSync(path.join(__dirname, book.key + '-before.json'))) {
        fs.writeFileSync(path.join(__dirname, book.key + '-before.json'), JSON.stringify(before, null, 2) + '\n', 'utf8');
    }
    /** 仅同步本次编辑字段，保留配置中与本次修改无关的现有数据 */
    for (const cell of book.cells) {
        /** 正式导出的字段数值 */
        const value = exported[cell.id][cell.field];
        assert.deepEqual(value, cell.field === 'desc' ? cell.value : [cell.value]);
        after[cell.id][cell.field] = value;
    }
    assert.deepEqual(Object.keys(after), Object.keys(before));
    prepared.push({ book, after });
}
/** 同步已全部校验的源表与两份正式配置 */
for (const { book, after } of prepared) {
    if (!process.argv.includes('--json-only')) {
        assert.deepEqual(fs.readFileSync(path.join(root, book.relative)), fs.readFileSync(path.join(__dirname, book.key + '-before.xlsx')),
            `源表在准备期间发生变化，需要合并后再同步: ${book.relative}`);
        fs.copyFileSync(path.join(__dirname, book.key + '.xlsx'), path.join(root, book.relative));
    }
    /** 当前正式配置目录 */
    for (const directory of ['配置表_程序/gameConfig', 'assets/res/gameConfig']) {
        /** 当前目标文件 */
        const target = path.join(root, directory, book.sheetName + '.json');
        fs.writeFileSync(target, JSON.stringify(after, null, 2) + '\n', 'utf8');
        assert.deepEqual(JSON.parse(fs.readFileSync(target, 'utf8')), after);
    }
}
console.log(process.argv.includes('--json-only') ? '对应两份JSON已同步，源表待解除占用后同步。' : '引雷符两份源表及对应两份JSON已同步。');
