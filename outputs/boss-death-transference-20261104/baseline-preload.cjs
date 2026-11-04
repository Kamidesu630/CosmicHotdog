'use strict';
/** 使用仓库原始内容运行旧回归，避免改写当前工作文件 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
/** 保留原始读取入口 */
const read = fs.readFileSync;
/** 本次发生改动的已跟踪文件 */
const files = execFileSync('git', ['diff', '--name-only', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
/** 仓库原始文件缓存 */
const originals = new Map(files.map(file => [path.resolve(file), execFileSync('git', ['show', 'HEAD:' + file])]));
fs.readFileSync = function (file, options) {
    /** 当前读取的绝对路径 */
    const absolute = typeof file === 'string' ? path.resolve(file) : '';
    if (!originals.has(absolute)) return read.apply(this, arguments);
    /** 调用方指定的字符编码 */
    const encoding = typeof options === 'string' ? options : options && options.encoding;
    return encoding ? originals.get(absolute).toString(encoding) : originals.get(absolute);
};
