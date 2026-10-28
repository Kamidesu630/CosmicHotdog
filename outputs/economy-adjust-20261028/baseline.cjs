'use strict';
/** 在独立测试进程中只读使用修改前配置，判断失败是否由本次调整引起。 */
const fs = require('node:fs');
const path = require('node:path');
/** 原读取方法及项目根目录。 */
const read = fs.readFileSync;
const root = path.resolve(__dirname, '../..');
/** 仅替换本次改动的运行配置读取，其他文件沿用正式实现。 */
fs.readFileSync = function (file, ...args) {
    const relative = path.relative(root, String(file)).replace(/\\/g, '/');
    if (['mapData', 'consumableData', 'gameRules'].some(name => relative === `assets/res/gameConfig/${name}.json`)) {
        return read.call(fs, path.join(__dirname, 'backup', relative), ...args);
    }
    return read.call(fs, file, ...args);
};
