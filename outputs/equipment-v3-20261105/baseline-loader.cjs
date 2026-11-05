/** 仓库HEAD源码及既有测试的只读对照，原路径和测试依赖保持不变。 */
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const { execFileSync } = require('node:child_process');
/** 捕获本次修改涉及的已跟踪源码和测试。 */
const files = execFileSync('git', ['diff', '--name-only', '--', '*.ts', '*.cjs'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
const baseline = new Map(files.map(file => [path.resolve(file).toLowerCase(), execFileSync('git', ['show', 'HEAD:' + file])]));
const read = fs.readFileSync;
const compile = Module.prototype._compile;
fs.readFileSync = function(file, options) {
    /** TypeScript转译器仍读取原文件路径，对照时替换其内容。 */
    const value = typeof file === 'string' ? baseline.get(path.resolve(file).toLowerCase()) : undefined;
    return value === undefined ? read.apply(this, arguments) : typeof options === 'string' ? value.toString(options) : value;
};
Module.prototype._compile = function(content, filename, ...args) {
    /** 测试脚本本身也使用HEAD版本，避免新断言或新测试桩污染基线。 */
    const value = baseline.get(path.resolve(filename).toLowerCase());
    return compile.call(this, value === undefined ? content : value.toString('utf8'), filename, ...args);
};
