'use strict';
/** 正式导表、预期差异比对及配置同步。 */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const root=process.cwd();
const output=__dirname;
const removed=new Set([614,35001,646,678,694,...[30021,30031,30041].flatMap(first=>Array.from({length:5},(_,index)=>first+index))]);
const names=['equipmentData','equipmentSetData','shopGoodsPoolData'];
const expected={};
fs.mkdirSync(path.join(output,'generated-json'),{recursive:true});
for(const name of names) {
    /** 原始JSON是严格变更比对依据，同时保存本轮备份。 */
    const source=fs.readFileSync(path.join(root,'配置表_程序/gameConfig',name+'.json'));
    fs.writeFileSync(path.join(output,'backup',name+'.json'),source);
    expected[name]=JSON.parse(source.toString('utf8'));
    const runtime=JSON.parse(fs.readFileSync(path.join(root,'assets/res/gameConfig',name+'.json'),'utf8'));
    fs.writeFileSync(path.join(output,'backup',name+'.runtime.json'),JSON.stringify(runtime,null,2),'utf8');
    const sourceComparison=structuredClone(expected[name]);
    if(name==='equipmentSetData') { delete runtime[14]; delete sourceComparison[14]; }
    assert.deepEqual(runtime,sourceComparison,name+'非目标配置不一致');
}
for(const [oldId,newId] of [[614,40001],[35001,40002],[646,40003],[678,40004],[694,40005]]) expected.equipmentData[newId].itemPath=expected.equipmentData[oldId].itemPath;
for(const id of removed) delete expected.equipmentData[id];
for(const [id,row] of Object.entries(expected.equipmentSetData)) if(row.setKey==='underworldSet') delete expected.equipmentSetData[id];
for(const [id,row] of Object.entries(expected.shopGoodsPoolData)) if(removed.has(row.itemId)) delete expected.shopGoodsPoolData[id];
/** 使用项目已有导出器，不重新实现配置协议。 */
global.Editor={Dialog:{info(){},error(title,message){throw new Error(title+': '+message);}}};
const converter=require(path.join(root,'extensions/excel-to-json-plugin/dist/main.cjs'));
converter.methods['convert-files']({files:['物品表.xlsx','商店表.xlsx'].map(file=>path.join(output,'deliverables',file)),outputPath:path.join(output,'generated-json'),generateTypes:false});
for(const name of names) {
    const generated=JSON.parse(fs.readFileSync(path.join(output,'generated-json',name+'.json'),'utf8'));
    assert.deepEqual(generated,expected[name],name+'存在非预期差异');
}
/** 其他工作表导出的内容也必须与现有正式JSON一致。 */
for(const file of fs.readdirSync(path.join(output,'generated-json'))) if(file.endsWith('.json')&&!names.includes(file.slice(0,-5))) {
    const original=path.join(root,'配置表_程序/gameConfig',file);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(output,'generated-json',file),'utf8')),JSON.parse(fs.readFileSync(original,'utf8')),file+'意外变化');
}
for(const file of ['物品表.xlsx','商店表.xlsx']) {
    assert.ok(fs.readFileSync(path.join(root,'配置表_程序',file)).equals(fs.readFileSync(path.join(output,'backup',file))),'源表在编辑期间变化');
}
for(const row of Object.values(expected.shopGoodsPoolData)) assert.ok(!removed.has(row.itemId),'商店残留被删除的装备');
assert.equal(Object.keys(expected.equipmentData).length,90);
assert.equal(Object.values(expected.equipmentData).filter(row=>row.itemType==='weapon').length,10);
for(const row of Object.values(expected.equipmentData)) {
    if(row.itemType==='weapon') assert.ok(row.grade===1||row.grade===2);
    else assert.equal(Object.values(expected.equipmentSetData).filter(set=>set.setKey===row.setKey).length,1);
}
for(const file of ['物品表.xlsx','商店表.xlsx']) fs.copyFileSync(path.join(output,'deliverables',file),path.join(root,'配置表_程序',file));
for(const name of names) for(const directory of ['配置表_程序/gameConfig','assets/res/gameConfig']) fs.copyFileSync(path.join(output,'generated-json',name+'.json'),path.join(root,directory,name+'.json'));
console.log('正式表及两处JSON已同步：装备90件，武器灰绿各5件；所有非目标数据核对一致。');

