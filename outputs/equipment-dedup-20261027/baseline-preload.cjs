'use strict';
/** 仅在对照运行中使用编辑前配置，确认既有失败是否独立于本次配置变更。 */
const fs=require('node:fs');
const path=require('node:path');
const helpers=require(path.resolve('scripts/combatPowerTestHelpers.cjs'));
const readCurrent=helpers.readConfig;
helpers.readConfig=name=>{
    if(['equipmentData','equipmentSetData','shopGoodsPoolData'].includes(name)) return JSON.parse(fs.readFileSync(path.join(__dirname,'backup',name+'.runtime.json'),'utf8'));
    return readCurrent(name);
};
