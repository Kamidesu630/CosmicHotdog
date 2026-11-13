'use strict';
/** 文件读取与路径定位 */
const fs = require('node:fs');
const path = require('node:path');
/** 当前项目目录和原始文件读取入口 */
const root = path.resolve(__dirname, '../..');
const originalRead = fs.readFileSync;
/** 修改前四份工作簿与JSON的进程内替换映射 */
const originals = new Map();
const manifest = JSON.parse(originalRead(path.join(__dirname, 'manifest.json'), 'utf8'));
/** 当前工作簿的修改前数据 */
for (const book of manifest) {
    originals.set(path.join(root, book.relative), originalRead(path.join(__dirname, book.key + '-before.xlsx')));
    /** 修改前对应的正式JSON */
    const json = originalRead(path.join(__dirname, book.key + '-before.json'));
    originals.set(path.join(root, 'assets/res/gameConfig', book.sheetName + '.json'), json);
    originals.set(path.join(root, '配置表_程序/gameConfig', book.sheetName + '.json'), json);
}
/** 只在本进程恢复原数据以复现基线，不修改任何工作区文件 */
fs.readFileSync = function(filename, options) {
    /** 当前文件的修改前快照 */
    const value = originals.get(path.resolve(String(filename)));
    if (value !== undefined) return typeof options === 'string' ? value.toString(options) : value;
    return originalRead.apply(this, arguments);
};
console.log = () => {};
require('../../scripts/entryDescription.test.cjs');
