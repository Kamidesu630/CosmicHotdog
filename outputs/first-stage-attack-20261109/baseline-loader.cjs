'use strict';
/** 仅将地图配置读取重定向到本轮改动前的备份，确认既有测试结果 */
const fs = require('node:fs');
const path = require('node:path');
const read = fs.readFileSync;
const root = path.resolve('.');
fs.readFileSync = function (filename, ...args) {
    /** 外部输入保持原始读取方式，仅匹配两个配置文件 */
    if (typeof filename === 'string') {
        const relative = path.relative(root, path.resolve(filename)).replaceAll('\\', '/');
        if (relative === 'assets/res/gameConfig/mapData.json' || relative === '配置表_程序/gameConfig/mapData.json') {
            return read.call(this, path.join(root, 'outputs/first-stage-attack-20261109/backup', relative), ...args);
        }
    }
    return read.call(this, filename, ...args);
};
