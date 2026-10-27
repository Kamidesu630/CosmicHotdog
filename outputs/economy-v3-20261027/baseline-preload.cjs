'use strict';
/** 隔离读取操作前配置，区分旧测试问题和本次经济改动造成的断言差异。 */
const fs=require('node:fs');
const path=require('node:path');
const helpers=require('../../scripts/phase0TestHelpers.cjs');
helpers.readConfig=name=>JSON.parse(fs.readFileSync(path.join(__dirname,'backup/runtime',name+'.json'),'utf8'));
require('../../scripts/combatPowerTestHelpers.cjs').readConfig=helpers.readConfig;
