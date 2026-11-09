'use strict';
/** 只读重定向到本轮改动前的文件，用于确认既有测试失败 */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const root = path.resolve('.');
const backup = path.resolve('outputs/boss-intro-20261109/backup');
const read = fs.readFileSync;
/** 当前文件在改动前备份中的位置 */
function original(filename) {
    if (typeof filename !== 'string') return filename;
    const relative = path.relative(root, filename);
    const candidate = path.join(backup, relative);
    if (relative.startsWith('配置表_程序') && relative.endsWith('.xlsx')) {
        const workbook = path.join(backup, path.basename(filename));
        if (fs.existsSync(workbook)) return workbook;
    }
    return !relative.startsWith('..') && !relative.startsWith('outputs') && fs.existsSync(candidate) ? candidate : filename;
}
fs.readFileSync = function (filename, ...args) { return read.call(this, original(filename), ...args); };
for (const extension of ['.js', '.cjs']) {
    /** 原加载器维持未改动模块的正常行为 */
    const loader = Module._extensions[extension] || Module._extensions['.js'];
    Module._extensions[extension] = function (module, filename) {
        const source = original(filename);
        if (source !== filename) return module._compile(read(source, 'utf8'), filename);
        return loader(module, filename);
    };
}
