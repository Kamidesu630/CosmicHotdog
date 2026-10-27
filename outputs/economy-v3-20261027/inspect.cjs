'use strict';
/** 只读列出经济模型必须覆盖的配置字段与任务条件。 */
const fs = require('node:fs');
const path = require('node:path');
/** 工程根目录及当前真实配置。 */
const root = path.resolve(__dirname, '../..');
const read = name => JSON.parse(fs.readFileSync(path.join(root,'assets/res/gameConfig',name+'.json'),'utf8'));
console.log('tasks',JSON.stringify(Object.entries(read('taskData')).map(([id,row])=>({id,...row})),null,0));
console.log('star',JSON.stringify(read('heroStarGrowthData')));
console.log('hero',JSON.stringify(read('heroData')));
for(const name of ['gameRules','equipmentEnhanceMaterialData','equipmentGrowthData','taskActivityRewardData','dailySignData'])console.log(name,JSON.stringify(read(name)));
console.log('upgrade max',Object.fromEntries(['attackUpgrade','armorUpgrade','maxHpUpgrade','critRateUpgrade','cooldownReduceUpgrade','talentData'].map(name=>[name,Object.values(read(name)).at(-1)])));
