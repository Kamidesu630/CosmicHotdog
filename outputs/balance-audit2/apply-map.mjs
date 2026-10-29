import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 当前源表和原生部件备份，不从历史版本重建。 */
const root = path.resolve('../..');
const destination = path.join(root, '配置表_程序/地图关卡表2.xlsx');
const source = path.resolve('backup/地图关卡表2.xlsx');
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
const sheet = workbook.worksheets.getItem('mapData');
/** 原始格式先渲染，窄改不重排布局。 */
const before = await workbook.render({ sheetName: 'mapData', range: 'A1:H9', scale: 1 });
await fs.writeFile('map-before.png', new Uint8Array(await before.arrayBuffer()));
console.log((await workbook.inspect({ kind: 'table', range: 'mapData!A1:AF5', tableMaxRows: 5, tableMaxCols: 32, maxChars: 4500 })).ndjson);
if (process.argv.includes('--inspect')) process.exit(0);
/** 校准建议必须来自正式模型的上一轮输出。 */
const proposal = JSON.parse(await fs.readFile('proposal.json', 'utf8'));
const matrix = sheet.getRange('A1:AZ210').values;
const headers = matrix[0].filter(value => value !== null && value !== '');
const rows = new Map();
for (let index = 3; index < matrix.length; index++) if (Number(matrix[index][0]) > 0) rows.set(Number(matrix[index][0]), index + 1);
/** 新字段为最小关卡静态配置，不暴露Inspector。 */
const descriptions = {
    bossWaveMultiplier: '首领独立波属性倍率',
    eliteWaveMultiplier: '精英独立波属性倍率',
};
const column = index => { let value = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) value = String.fromCharCode(65 + (n - 1) % 26) + value; return value; };
const changes = [];
for (const { id, values } of proposal.edits) {
    if (!rows.has(id)) throw new Error(`关卡源表行缺失：${id}`);
    for (const [field, raw] of Object.entries(values)) {
        if (!headers.includes(field)) {
            if (!Object.hasOwn(descriptions, field)) throw new Error(`未定义新字段说明：${field}`);
            headers.push(field);
            const address = column(headers.length - 1);
            sheet.getRange(`${address}1:${address}3`).values = [[field], [descriptions[field]], ['number']];
        }
        const address = `${column(headers.indexOf(field))}${rows.get(id)}`;
        const value = Array.isArray(raw) ? raw.join(',') : raw;
        const previous = sheet.getRange(address).values[0][0];
        if (previous === value) continue;
        sheet.getRange(address).values = [[value]];
        changes.push({ file: '地图关卡表2.xlsx', sheet: 'mapData', address, id, field, before: previous, after: value });
    }
}
workbook.recalculate();
console.log((await workbook.inspect({ kind: 'table', range: 'mapData!W1:AF9', tableMaxRows: 9, tableMaxCols: 10, maxChars: 3500 })).ndjson);
const preview = await workbook.render({ sheetName: 'mapData', range: 'W1:AF9', scale: 1 });
await fs.writeFile('map-after.png', new Uint8Array(await preview.arrayBuffer()));
await (await SpreadsheetFile.exportXlsx(workbook)).save(destination);
await fs.writeFile('cell-changes.json', JSON.stringify(changes, null, 2) + '\n', 'utf8');
/** 将Artifact完成的值合入原ZIP，保留无关部件、样式、公式和工作表。 */
const preservation = (await fs.readFile('../balance-v2/preserve-workbooks.py', 'utf8'))
    .replaceAll('outputs/balance-v2/backup/配置表_程序', 'outputs/balance-audit2/backup');
await fs.writeFile('preserve-map.py', preservation, 'utf8');
execFileSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe', ['preserve-map.py'], { stdio: 'inherit' });
/** 使用工程正式导表器，生成中间文件后只同步本次改动的运行表。 */
const require = createRequire(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
globalThis.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
const converter = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
await fs.mkdir('generated-json', { recursive: true });
converter.methods['convert-files']({ files: [destination], outputPath: path.resolve('generated-json'), generateTypes: false });
for (const target of ['配置表_程序/gameConfig/mapData.json', 'assets/res/gameConfig/mapData.json']) await fs.copyFile('generated-json/mapData.json', path.join(root, target));
/** 保存后的源表再导入核对实际倍率，避免只验证内存对象。 */
const saved = await SpreadsheetFile.importXlsx(await FileBlob.load(destination));
const savedSheet = saved.worksheets.getItem('mapData');
for (const change of changes) if (savedSheet.getRange(change.address).values[0][0] !== change.after) throw new Error(`源表保存不一致：${change.address}`);
const savedImage = await saved.render({ sheetName: 'mapData', range: 'W1:AF9', scale: 1 });
await fs.writeFile('map-saved.png', new Uint8Array(await savedImage.arrayBuffer()));
console.log(`已同步关卡源表与两份JSON，共${changes.length}处数值改动。`);
