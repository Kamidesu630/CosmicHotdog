import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {FileBlob,SpreadsheetFile} from '@oai/artifact-tool';
/** 本轮计划、工作目录与补充字段中文说明。 */
const out=path.dirname(fileURLToPath(import.meta.url));
const plan=JSON.parse(await fs.readFile(path.join(out,'plan.json'),'utf8'));
const labels={controlDifficultyMultiplier:'控制抗性独立成长倍率',normalAttributeMultiplier:'普通怪生命攻击护甲移速经验倍率',eliteAttributeMultiplier:'精英生命攻击护甲移速经验倍率',bossAttributeMultiplier:'首领生命攻击护甲移速经验倍率',barrageAngle:'齐射扇形总角度',projectileAngle:'弹幕扇形总角度',projectileRange:'独立弹丸射程',bulletId:'弹丸资源编号',anchorTarget:'锁定目标施法位置',randomSummonMin:'随机召唤最少数量',randomSummonMax:'随机召唤最多数量'};
/** 零开始列号转Excel列名，数组沿用项目逗号分隔源表格式。 */
const col=index=>{let result='';for(let n=index+1;n>0;n=Math.floor((n-1)/26))result=String.fromCharCode(65+(n-1)%26)+result;return result;};
const cell=value=>value===undefined?null:Array.isArray(value)?value.join(','):value;
await fs.mkdir(path.join(out,'previews'),{recursive:true});
/** 每本保留原有工作表，只修改计划登记的数据表。 */
for(const [relative,names]of plan.workbooks){
if(process.env.BALANCE_ONLY_BOOK!==undefined&&relative!==process.env.BALANCE_ONLY_BOOK)continue;
const book=await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out,'backup-workbooks',relative)));
for(const name of names){
/** 根据原表字段与编号定位，不覆盖其他表和现有公式。 */
const sheet=book.worksheets.getItem(name),used=sheet.getUsedRange(),values=used.values,headers=values[0].slice();
const data=plan.tables[name],ids=new Map();
for(let r=3;r<values.length;r++)if(values[r][0]!==null&&values[r][0]!==undefined&&String(values[r][0])!=='')ids.set(String(values[r][0]),r);
/** 修改前后使用相同范围，逐张波次核查布局。 */
const previewRange=name==='mapData'?'R1:AB8':name==='unitData'?'A1:H8':'A1:K8';
const before=await book.render({sheetName:name,range:previewRange,scale:.65});
await fs.writeFile(path.join(out,'previews',name+'-before.png'),new Uint8Array(await before.arrayBuffer()));
/** 新参数列扩展相邻表头样式，保留已有字段顺序。 */
for(const row of Object.values(data))for(const key of Object.keys(row))if(!headers.includes(key)){
const index=headers.length;headers.push(key);
sheet.getRange(`${col(index)}1:${col(index)}${values.length}`).copyFrom(sheet.getRange(`${col(index-1)}1:${col(index-1)}${values.length}`),'all');
const example=Object.values(data).find(item=>item[key]!==undefined)[key];
sheet.getRange(`${col(index)}1:${col(index)}3`).values=[[key],[labels[key]], [Array.isArray(example)?'number[]':typeof example==='number'?'number':typeof example==='boolean'?'boolean':'string']];
}
/** 追加亚种放在原数据末尾，保持既有单位所在行及引用。 */
let nextRow=Math.max(3,...ids.values())+1;
for(const[id,row]of Object.entries(data)){
const r=ids.has(id)?ids.get(id):nextRow++;
if(!ids.has(id))sheet.getRange(`A${r+1}:${col(headers.length-1)}${r+1}`).copyFrom(sheet.getRange(`A4:${col(headers.length-1)}4`),'all');
for(let c=0;c<headers.length;c++){
const key=headers[c];if(key===null||key===undefined||key==='')continue;
const range=sheet.getRange(`${col(c)}${r+1}`),formula=range.formulas[0][0];
if(typeof formula==='string'&&formula.startsWith('='))continue;
range.values=[[key==='id'?Number(id):cell(row[key])]];
}
}
console.log('已整理 '+relative+' / '+name);
}
book.recalculate();
for(const name of names){const range=name==='mapData'?'R1:AB8':name==='unitData'?'A1:H8':'A1:K8';const after=await book.render({sheetName:name,range,scale:.65});await fs.writeFile(path.join(out,'previews',name+'-after.png'),new Uint8Array(await after.arrayBuffer()));}
const target=path.join(out,'authored',relative);await fs.mkdir(path.dirname(target),{recursive:true});await(await SpreadsheetFile.exportXlsx(book)).save(target);
console.log('完成工作簿 '+relative);
}
