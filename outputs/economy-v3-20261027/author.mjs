import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮输出、项目目录及经过批量模拟的候选配置。 */
const output=path.dirname(fileURLToPath(import.meta.url));
const root=path.resolve(output,'../..');
const require=createRequire(import.meta.url);
const {candidate}=require('./config.cjs');
const plan=candidate();
/** 只修改经济相关字段，沿用全部原有表头、公式和工作表。 */
const files=[
    ['物品表.xlsx',{equipmentData:['price'],equipmentGrowthData:['costBase'],consumableData:['price']}],
    ['地图关卡表2.xlsx',{mapData:['rewardNum'],globalDropData:['rewardNum','consumableWeights']}],
    ['游戏基础参数.xlsx',{gameRules:['defaultGold','goldAdReward','sidebarGoldReward','salvageMultiplier','shopRefreshLimit']}],
    ['每日签到表.xlsx',{dailySignData:['rewardCounts']}],
    ['任务表.xlsx',{taskData:['goldReward'],taskActivityRewardData:['rewardCounts']}],
    ['商店表.xlsx',{shopGoodsPoolData:['weight']}],
];
/** 零开始列号转为Excel地址，数组沿用英文逗号分隔。 */
const column=index=>{let result='';for(let value=index+1;value>0;value=Math.floor((value-1)/26))result=String.fromCharCode(65+(value-1)%26)+result;return result;};
for(const [file,sheets] of files){
    const book=await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(output,'backup',file)));
    for(const [name,fields] of Object.entries(sheets)){
        const sheet=book.worksheets.getItem(name);
        const values=sheet.getUsedRange().values;
        const headers=values[0];
        for(const field of fields)if(!headers.includes(field))throw new Error(`${file}/${name}缺少字段${field}`);
        for(let index=3;index<values.length;index++){
            const id=values[index][0];
            if(!Number.isSafeInteger(id))continue;
            for(const field of fields){
                const value=plan.tables[name][id][field];
                if(value===undefined)continue;
                sheet.getRange(`${column(headers.indexOf(field))}${index+1}`).values=[[Array.isArray(value)?value.join(','):value]];
            }
        }
        /** 聚焦发生改动的列，检查中文表头和数值显示。 */
        const left=Math.max(0,headers.indexOf(fields[0])-2);
        const right=Math.min(headers.length-1,left+5);
        const image=await book.render({sheetName:name,range:`${column(left)}1:${column(right)}8`,scale:1});
        await fs.writeFile(path.join(output,`after-${name}.png`),new Uint8Array(await image.arrayBuffer()));
    }
    await (await SpreadsheetFile.exportXlsx(book)).save(path.join(root,'配置表_程序',file));
    console.log(`已写入源表：${file}`);
}
await fs.writeFile(path.join(output,'authored-workbooks.json'),JSON.stringify(files,null,2),'utf8');
/** 仅合入已改数值，保留原表公式缓存、样式、窗格及所有原生部件。 */
execFileSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',[path.join(output,'preserve.py')],{cwd:root,stdio:'inherit',env:{...process.env,PYTHONIOENCODING:'utf-8'}});
const generated=path.join(output,'generated-json');
await fs.mkdir(generated,{recursive:true});
globalThis.Editor={Dialog:{info(){},error(title,message){throw new Error(`${title}: ${message}`);}}};
const converter=require(path.join(root,'extensions/excel-to-json-plugin/dist/main.cjs'));
converter.methods['convert-files']({files:files.map(([file])=>path.join(root,'配置表_程序',file)),outputPath:generated,generateTypes:false});
console.log('源表已正式导出到独立目录，校验后再同步项目JSON。');
