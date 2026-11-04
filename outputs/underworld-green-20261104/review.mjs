import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 核对最终保留原生结构后的五个成长数组。 */
const directory = 'outputs/underworld-green-20261104';
const location = JSON.parse(await fs.readFile(`${directory}/growth-range.json`, 'utf8'));
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/物品表.xlsx`));
const preview = await workbook.render({ sheetName: 'equipmentData', range: location.range, scale: 1.5, format: 'png' });
await fs.writeFile(`${directory}/final-growth.png`, new Uint8Array(await preview.arrayBuffer()));
