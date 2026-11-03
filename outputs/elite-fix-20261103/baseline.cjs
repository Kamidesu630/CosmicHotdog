'use strict';
/** 只在测试进程中读取修改前源码，不覆盖工作区文件。 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const originalRead = fs.readFileSync;
const paths = [
    'assets/res/gameConfig/unitData.json', 'assets/res/gameConfig/enemySkillData.json',
    'assets/res/gameConfig/radialBarrage.json', 'assets/res/gameConfig/scatterBarrage.json',
    'assets/res/gameConfig/waveBarrage.json', 'assets/script/game/battle/ui/summonEffect.ts',
    'assets/script/game/entity/unit/eliteBrain.ts',
];
const originals = new Map(paths.map(file => [path.resolve(file).toLowerCase(), execFileSync('git', ['show', 'HEAD:' + file])]));
fs.readFileSync = function(file, options) {
    const data = typeof file === 'string' ? originals.get(path.resolve(file).toLowerCase()) : undefined;
    if (data === undefined) return originalRead.call(this, file, options);
    const encoding = typeof options === 'string' ? options : options && options.encoding;
    return encoding ? data.toString(encoding) : Buffer.from(data);
};
