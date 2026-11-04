'use strict';
/** 仅用于验证旧测试缺陷，在内存中读取本轮修改前的控制器源码。 */
const fs = require('node:fs'), path = require('node:path');
/** 原始文件读取函数、正式源码路径与不可变备份。 */
const read = fs.readFileSync;
const source = path.resolve('assets/script/game/entity/unit/unitController.ts');
const backup = path.resolve(__dirname, 'backup/assets/script/game/entity/unit/unitController.ts');
fs.readFileSync = function (file, ...args) {
    return read.call(fs, path.resolve(String(file)) === source ? backup : file, ...args);
};
