/** 仅读取提交前的源码与配置，验证原有测试基线，不修改工作区 */
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
/** 项目根目录 */
const root = process.cwd();
/** 本次变更的正式源码与配置 */
const names = cp.execFileSync('git',['diff','--name-only','-z'],{encoding:'utf8'}).split('\0').filter(name=>/\.(ts|json)$/.test(name));
/** 提交前文件内容 */
const originals = new Map(names.map(name=>[path.resolve(name),cp.execFileSync('git',['show','HEAD:'+name])]));
/** 原始读取入口 */
const read = fs.readFileSync;
fs.readFileSync = function(file,options) {
    /** 此次读取对应的基线内容 */
    const value = typeof file === 'string' ? originals.get(path.resolve(root,file)) : undefined;
    if(value===undefined) return read.call(this,file,options);
    return typeof options==='string' || options && options.encoding ? value.toString(typeof options==='string'?options:options.encoding) : Buffer.from(value);
};
