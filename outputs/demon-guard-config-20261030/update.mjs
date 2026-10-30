import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目源表与本次工作目录 */
const source = '配置表_程序/物品表.xlsx';
const output = 'outputs/demon-guard-config-20261030';
/** 导入现有工作簿，保留全部工作表 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
/** 目标套装表 */
const sheet = workbook.worksheets.getItem('equipmentSetData');
/** 修改前预览 */
const before = await workbook.render({ sheetName: sheet.name, range: 'G17:H19', scale: 1.5, format: 'png' });
await fs.writeFile(`${output}/before.png`, new Uint8Array(await before.arrayBuffer()));
/** 配置说明页的局部预览 */
const notes = await workbook.render({ sheetName: '套装配置说明', range: 'A11:B11', scale: 1.5, format: 'png' });
await fs.writeFile(`${output}/notes.png`, new Uint8Array(await notes.arrayBuffer()));
if (process.argv.includes('--preview')) process.exit(0);
/** 与实际战斗一致的套装描述 */
const description = '2件：受到敌人攻击有5%概率释放冲击波，对沿途敌人造成30%攻击力伤害并轻度击退,4件：触发概率提升至10%,5件：每次触发额外释放2道冲击波,';
sheet.getRange('H18').values = [[description]];
workbook.worksheets.getItem('套装配置说明').getRange('B11').values = [['冲击波命中附带轻度击退：沿前进方向击退30，持续0.12秒；五件套额外释放2道冲击波。']];
workbook.recalculate();
/** 修改后预览与导出结果 */
const after = await workbook.render({ sheetName: sheet.name, range: 'G17:H19', scale: 1.5, format: 'png' });
await fs.writeFile(`${output}/after.png`, new Uint8Array(await after.arrayBuffer()));
await (await SpreadsheetFile.exportXlsx(workbook)).save(`${output}/物品表.xlsx`);
console.log(JSON.stringify({ description, output }));
