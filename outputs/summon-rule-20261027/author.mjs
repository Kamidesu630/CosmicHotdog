import fs from 'node:fs/promises';
import {FileBlob,SpreadsheetFile} from '@oai/artifact-tool';
/** 本轮表格编辑与原生部件保留目录。 */
const output=process.cwd()+'/outputs/summon-rule-20261027';
const book=await SpreadsheetFile.importXlsx(await FileBlob.load(output+'/backup/物品表.xlsx'));
const changes=[];
/** 仅改召唤参数及说明，不改原有样式和表结构。 */
function write(sheet,address,value){book.worksheets.getItem(sheet).getRange(address).values=[[value]];changes.push({file:'物品表.xlsx',sheet,address,value});}
write('equipmentSetData','E20','30,1,901');
write('equipmentSetData','H20','2件：开局立即召唤1名骷髅兵，无持续时间限制，死亡后冷却30秒再召唤,4件：死亡后的召唤冷却缩短为20秒,5件：召唤名额增加1名，每名骷髅兵独立计算死亡冷却');
write('套装配置说明','B10','阴司系统赠送五件套按2/4/5件生效：开局立即召唤1名，无持续时间限制；死亡后冷却30秒补召，4件缩短为20秒，5件增加1个名额，各自独立冷却。');
book.recalculate();
await fs.mkdir(output+'/artifact',{recursive:true});
const preview=await book.render({sheetName:'equipmentSetData',range:'A20:H20',scale:1});
await fs.writeFile(output+'/after.png',new Uint8Array(await preview.arrayBuffer()));
await (await SpreadsheetFile.exportXlsx(book)).save(output+'/artifact/物品表.xlsx');
await fs.writeFile(output+'/changes.json',JSON.stringify(changes,null,2),'utf8');
