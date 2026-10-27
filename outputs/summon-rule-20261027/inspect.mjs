import fs from 'node:fs/promises';
import {FileBlob,SpreadsheetFile} from '@oai/artifact-tool';
/** 本轮备份及只读预览路径。 */
const output=process.cwd()+'/outputs/summon-rule-20261027';
const book=await SpreadsheetFile.importXlsx(await FileBlob.load(output+'/backup/物品表.xlsx'));
console.log((await book.inspect({kind:'table',range:'equipmentSetData!A20:H20',maxChars:2000,tableMaxCols:8})).ndjson);
const preview=await book.render({sheetName:'equipmentSetData',range:'A20:H20',scale:1});
await fs.writeFile(output+'/before.png',new Uint8Array(await preview.arrayBuffer()));
