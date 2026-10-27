'use strict';
/** 通过项目导出器核对目标参数，保持其他配置完全一致后同步。 */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=process.cwd();
const output=__dirname;
const table=JSON.parse(fs.readFileSync(path.join(root,'配置表_程序/gameConfig/equipmentSetData.json'),'utf8'));
assert.deepEqual(table,JSON.parse(fs.readFileSync(path.join(root,'assets/res/gameConfig/equipmentSetData.json'),'utf8')));
fs.writeFileSync(path.join(output,'backup/equipmentSetData.json'),JSON.stringify(table,null,2),'utf8');
table[17].effectValue_1=[30,1,901];
table[17].effectDesc=['2件：开局立即召唤1名骷髅兵，无持续时间限制，死亡后冷却30秒再召唤','4件：死亡后的召唤冷却缩短为20秒','5件：召唤名额增加1名，每名骷髅兵独立计算死亡冷却'];
fs.mkdirSync(path.join(output,'generated-json'),{recursive:true});
global.Editor={Dialog:{info(){},error(title,message){throw new Error(title+': '+message);}}};
const converter=require(path.join(root,'extensions/excel-to-json-plugin/dist/main.cjs'));
converter.methods['convert-files']({files:[path.join(output,'deliverables/物品表.xlsx')],outputPath:path.join(output,'generated-json'),generateTypes:false});
for(const file of fs.readdirSync(path.join(output,'generated-json'))) {
    const generated=JSON.parse(fs.readFileSync(path.join(output,'generated-json',file),'utf8'));
    assert.deepEqual(generated,file==='equipmentSetData.json'?table:JSON.parse(fs.readFileSync(path.join(root,'配置表_程序/gameConfig',file),'utf8')),file+'非目标差异');
}
assert.ok(fs.readFileSync(path.join(root,'配置表_程序/物品表.xlsx')).equals(fs.readFileSync(path.join(output,'backup/物品表.xlsx'))));
fs.copyFileSync(path.join(output,'deliverables/物品表.xlsx'),path.join(root,'配置表_程序/物品表.xlsx'));
for(const directory of ['配置表_程序/gameConfig','assets/res/gameConfig']) fs.copyFileSync(path.join(output,'generated-json/equipmentSetData.json'),path.join(root,directory,'equipmentSetData.json'));
console.log('召唤配置与正式表已同步，其他工作表导出数据保持一致。');
