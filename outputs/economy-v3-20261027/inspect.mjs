import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FileBlob,SpreadsheetFile } from '@oai/artifact-tool';
/** 只读检查源表结构和原始版式，保留原有任务阈值及编号公式。 */
const output=path.dirname(fileURLToPath(import.meta.url));
for(const file of ['物品表.xlsx','地图关卡表2.xlsx','游戏基础参数.xlsx','每日签到表.xlsx','任务表.xlsx','天赋加点表.xlsx','属性加点表.xlsx','商店表.xlsx']){
    const book=await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(output,'backup',file)));
    console.log(file,(await book.inspect({kind:'sheet',include:'id,name',maxChars:4000})).ndjson);
    const index=book.worksheets.getItemAt(0);
    console.log(file,JSON.stringify(index.getRange('A1:AD4').values));
    const image=await book.render({sheetName:index.name,range:'A1:G7',scale:1});
    await fs.writeFile(path.join(output,'before-'+file+'.png'),new Uint8Array(await image.arrayBuffer()));
}
