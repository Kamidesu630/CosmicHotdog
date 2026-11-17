import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
import fs from 'node:fs/promises';
/** 需要同步到策划源表的新增配置 */
const payload = JSON.parse(await fs.readFile('outputs/weapon-system-v2-20261117/new-rows.json','utf8'));
for (const [file,sheetName,rows] of [['物品表.xlsx','equipmentData',payload.equipment],['商店表.xlsx','shopGoodsPoolData',payload.shop]]) {
    /** 原始工作簿及修改前备份 */
    const path = `配置表_程序/${file}`;
    await fs.copyFile(path,`outputs/weapon-system-v2-20261117/before-${file}`);
    /** 保留现有结构与格式的工作簿 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path));
    /** 本次要追加的配置工作表 */
    const sheet = workbook.worksheets.getItem(sheetName);
    /** 现有矩形数据和字段名 */
    const existing = sheet.getUsedRange().values;
    /** 第一行字段映射 */
    const headers = existing[0];
    /** 现有数据结尾 */
    const start = existing.length;
    /** 沿用同类行格式 */
    const template = sheetName === 'equipmentData' ? existing.findIndex(row=>String(row[0])==='30011') : start-1;
    for(let index=0;index<rows.length;index++) sheet.getRangeByIndexes(start+index,0,1,headers.length)
        .copyFrom(sheet.getRangeByIndexes(template,0,1,headers.length),'all');
    /** 数组沿用现有导表器的逗号分隔格式 */
    const matrix = rows.map(row=>headers.map(key=> {
        /** 当前字段的配置值 */
        const value = row[key];
        return Array.isArray(value) ? value.join(',') : value === undefined ? null : value;
    }));
    sheet.getRangeByIndexes(start,0,rows.length,headers.length).values=matrix;
    workbook.recalculate();
    /** 新增行局部预览 */
    const preview=await workbook.render({sheetName,range:`A${start+1}:G${start+Math.min(15,rows.length)}`,format:'png',scale:1});
    await fs.writeFile(`outputs/weapon-system-v2-20261117/${sheetName}-after.png`,new Uint8Array(await preview.arrayBuffer()));
    /** 修改后保存 */
    const output=await SpreadsheetFile.exportXlsx(workbook);
    await output.save(path);
    console.log(JSON.stringify({file,sheetName,start:start+1,added:rows.length}));
}
