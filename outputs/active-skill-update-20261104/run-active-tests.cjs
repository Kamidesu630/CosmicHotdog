'use strict';
/** 只在离线测试进程兼容当前合法UTF-8 BOM，不改项目配置或测试库。 */
const fs = require('node:fs');
const readConfig = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, ''));
require('../../scripts/combatPowerTestHelpers.cjs').readConfig = readConfig;
require('../../scripts/phase0TestHelpers.cjs').readConfig = readConfig;
require('../../scripts/activeSkillBalance.test.cjs');
