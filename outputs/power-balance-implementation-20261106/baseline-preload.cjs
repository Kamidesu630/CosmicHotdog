/** 使用落地前备份读取源码和配置，独立验证已有回归问题，不修改工作区。 */
const fs = require('node:fs');
/** 规范化项目路径。 */
const path = require('node:path');
/** 项目根目录。 */
const root = path.resolve(__dirname, '../..');
/** 原始文件读取方法。 */
const read = fs.readFileSync;
/** 需要重定向的正式文件。 */
const files = new Set(JSON.parse(read(path.join(__dirname, 'backup-manifest.json'), 'utf8')).map(file => path.resolve(root, file)));
fs.readFileSync = function (file, ...args) {
    /** 仅将备份清单内的文件切换到改动前内容。 */
    const resolved = typeof file === 'string' ? path.resolve(file) : file;
    return read.call(this, files.has(resolved) ? path.join(__dirname, 'backup', path.relative(root, resolved)) : file, ...args);
};
