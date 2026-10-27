'use strict';
/** 只读重定向测试输入，用同步前的运行配置和加载脚本复核既有失败。 */
const fs = require('node:fs');
const path = require('node:path');
/** 测试基线和原始文件读取函数，不回滚任何工作区文件。 */
const state = JSON.parse(fs.readFileSync(path.join(__dirname, 'runtime-sync-current.json'), 'utf8'));
const root = path.resolve(__dirname, '../..');
const runtime = path.join(root, 'assets/res/gameConfig') + path.sep;
const script = path.join(root, 'assets/script/cfg/dataConfig.ts');
const read = fs.readFileSync;
fs.readFileSync = function (filename, ...options) {
    if (typeof filename === 'string') {
        /** 当前读取路径，仅替换本轮实际同步的输入。 */
        const absolute = path.resolve(filename);
        if (absolute.startsWith(runtime)) return read.call(fs, path.join(state.backup, 'gameConfig', path.relative(runtime, absolute)), ...options);
        if (absolute === script) return read.call(fs, path.join(state.backup, 'dataConfig.ts'), ...options);
    }
    return read.call(fs, filename, ...options);
};
