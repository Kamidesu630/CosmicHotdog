'use strict';
/** 原项目导表器与文件路径 */
const fs=require('node:fs');
const path=require('node:path');
/** 仅导出到验证目录，不覆盖正式配置 */
const target=path.resolve('outputs/weapon-system-v2-20261117/exported');
fs.mkdirSync(target,{recursive:true});
global.Editor={Dialog:{info:()=>{},warn:(title,message)=>console.warn(title,message),error:(title,message)=>{throw new Error(title+':'+message)}}};
require('../../extensions/excel-to-json-plugin/dist/main.cjs').methods['convert-files']({
    files:[path.resolve('配置表_程序/物品表.xlsx'),path.resolve('配置表_程序/商店表.xlsx')],outputPath:target,generateTypes:false});
for(const name of ['equipmentData','shopGoodsPoolData']){
    /** Excel重新导出的实际配置 */
    const exported=JSON.parse(fs.readFileSync(path.join(target,name+'.json'),'utf8'));
    /** 当前运行时配置 */
    const runtime=JSON.parse(fs.readFileSync('assets/res/gameConfig/'+name+'.json','utf8'));
    require('node:assert/strict').deepEqual(exported,runtime);
    console.log(name+' Excel重新导出一致：'+Object.keys(exported).length+'条');
}
