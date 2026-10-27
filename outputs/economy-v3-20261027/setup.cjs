'use strict';
/** 文件、路径与摘要工具，完整保留调整前配置及业务代码。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
/** 本轮独立输出位置和工程根目录。 */
const output = __dirname;
const root = path.resolve(output,'../..');
const backup = path.join(output,'backup');
fs.mkdirSync(backup,{recursive:true});
for(const [from,to] of [['assets/res/gameConfig','runtime'],['配置表_程序/gameConfig','gameConfig']]){
    fs.mkdirSync(path.join(backup,to),{recursive:true});
    for(const name of fs.readdirSync(path.join(root,from)))if(!fs.existsSync(path.join(backup,to,name)))fs.copyFileSync(path.join(root,from,name),path.join(backup,to,name));
}
/** 可能涉及的全部源工作簿，不改动其中无关工作表。 */
const workbooks=['物品表.xlsx','地图关卡表2.xlsx','游戏基础参数.xlsx','每日签到表.xlsx','任务表.xlsx','天赋加点表.xlsx','属性加点表.xlsx','商店表.xlsx'];
for(const name of workbooks)if(!fs.existsSync(path.join(backup,name)))fs.copyFileSync(path.join(root,'配置表_程序',name),path.join(backup,name));
/** 记录全部业务脚本与波次文件，经济调整不得改变战斗参数。 */
const hashes={};
for(const directory of ['assets/script','assets/res/gameConfig'])for(const name of fs.readdirSync(path.join(root,directory),{recursive:true})){
    const relative=path.join(directory,name).replaceAll('\\','/');
    const file=path.join(root,relative);
    if(fs.statSync(file).isFile())hashes[relative]=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
fs.writeFileSync(path.join(output,'before-hashes.json'),JSON.stringify(hashes,null,2),'utf8');
console.log('经济配置、8份工作簿与运行文件摘要已备份。');
