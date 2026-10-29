import fs from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本次操作基于当前源表，保留用户其余修改。 */
const destination = '../../配置表_程序/地图关卡表2.xlsx';
const backup = 'backup/map-before-duration-removal.xlsx';
await fs.copyFile(destination, backup);
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(backup));
const sheet = workbook.worksheets.getItem('mapData');
const index = sheet.getRange('A1:AZ1').values[0].indexOf('durationLimitSeconds');
if (index < 0) throw new Error('当前源表没有待移除的时长字段，请核对文件版本。');
/** 由真实表头定位字段，不删除相邻业务列。 */
let column = '';
for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) column = String.fromCharCode(65 + (value - 1) % 26) + column;
const before = await workbook.render({ sheetName: 'mapData', range: 'Y1:AA7', scale: 1 });
await fs.writeFile('duration-before.png', new Uint8Array(await before.arrayBuffer()));
sheet.getRange(`${column}1:${column}210`).clear({ applyTo: 'contents' });
workbook.recalculate();
const after = await workbook.render({ sheetName: 'mapData', range: 'Y1:AA7', scale: 1 });
await fs.writeFile('duration-after.png', new Uint8Array(await after.arrayBuffer()));
await (await SpreadsheetFile.exportXlsx(workbook)).save('map-duration-removed-authored.xlsx');
/** Artifact清理结果经核对后，以原生ZIP仅移除对应列单元格，避免重写无关部件。 */
execFileSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe', ['remove-duration-native.py', backup, destination, column], { stdio: 'inherit' });
const saved = await SpreadsheetFile.importXlsx(await FileBlob.load(destination));
if (saved.worksheets.getItem('mapData').getRange('A1:AZ1').values[0].includes('durationLimitSeconds')) throw new Error('源表时长字段未清除');
console.log('已移除时长字段，其他源表单元格和ZIP部件保持不变。');
