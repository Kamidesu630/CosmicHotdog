'use strict';
/** 导出配置、备份和候选数据三方比对，全部通过后才覆盖项目配置。 */
const fs=require('node:fs');
const path=require('node:path');
const assert=require('node:assert/strict');
const {candidate}=require('./config.cjs');
const root=path.resolve(__dirname,'../..');
const plan=candidate();
const differences=[];
for(const [name,expected] of Object.entries(plan.tables)){
    const generated=JSON.parse(fs.readFileSync(path.join(__dirname,'generated-json',name+'.json'),'utf8'));
    assert.deepEqual(generated,expected,`${name}正式导表结果不一致`);
    const current=JSON.parse(fs.readFileSync(path.join(root,'assets/res/gameConfig',name+'.json'),'utf8'));
    const source=JSON.parse(fs.readFileSync(path.join(root,'配置表_程序/gameConfig',name+'.json'),'utf8'));
    const backup=JSON.parse(fs.readFileSync(path.join(__dirname,'backup/runtime',name+'.json'),'utf8'));
    assert.deepEqual(current,backup,`${name}运行配置期间被其他工作修改，不能覆盖`);
    assert.deepEqual(source,backup,`${name}源JSON与备份不同，不能覆盖`);
    for(const [id,row] of Object.entries(generated))for(const [field,value] of Object.entries(row))if(JSON.stringify(value)!==JSON.stringify(backup[id][field]))differences.push({table:name,id,field,before:backup[id][field],after:value});
}
for(const name of Object.keys(plan.tables))for(const directory of ['配置表_程序/gameConfig','assets/res/gameConfig'])fs.copyFileSync(path.join(__dirname,'generated-json',name+'.json'),path.join(root,directory,name+'.json'));
fs.writeFileSync(path.join(__dirname,'changes.json'),JSON.stringify(differences,null,2)+'\n','utf8');
console.log(`已同步${Object.keys(plan.tables).length}张经济配置，${differences.length}个字段；所有meta保持原样。`);
