import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
import fs from 'node:fs/promises';
/** 已确定的新增武器条目 */
const payload=JSON.parse(await fs.readFile('outputs/weapon-system-v2-20261117/new-rows.json','utf8'));
/** 商店源表与原有列结构 */
const workbook=await SpreadsheetFile.importXlsx(await FileBlob.load('配置表_程序/商店表.xlsx'));
const sheet=workbook.worksheets.getItem('shopGoodsPoolData');
const data=sheet.getUsedRange().values;
for(const row of payload.shop){
    /** 当前新增条目所在行 */
    const index=data.findIndex(value=>String(value[0])===String(row.id));
    if(index<0) throw new Error(`商店源表缺少条目:${row.id}`);
    sheet.getRangeByIndexes(index,4,1,1).values=[[row.weight]];
}
workbook.recalculate();
/** 更新后的商店源表 */
const output=await SpreadsheetFile.exportXlsx(workbook);
await output.save('配置表_程序/商店表.xlsx');
