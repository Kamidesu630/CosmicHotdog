import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 当前输出、操作模式与完整目标。 */
const out = path.dirname(fileURLToPath(import.meta.url)), mode = process.argv[2];
assert(['inspect', 'edit'].includes(mode));
const plan = JSON.parse(await fs.readFile(path.join(out, 'plan.json'), 'utf8'));
const cells = [], columns = [];
/** 将零开始列号转换为列名。 */
function columnName(index) {
    /** 当前列名。 */
    let name = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name;
    return name;
}
/** 数组保持既有源表协议。 */
const cellValue = value => Array.isArray(value) ? value.join(',') : value;
await fs.mkdir(path.join(out, 'previews'), { recursive: true });
for (const [file, names] of Object.entries(plan.books)) {
    /** 从冻结的原表导入，仅修改目标数据和新增字段。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'backup/books', file)));
    for (const name of names) {
        const sheet = book.worksheets.getItem(name), values = sheet.getUsedRange().values, headers = [...values[0]];
        const target = plan.targets[name];
        /** 只记录真实变更，原生合并阶段会逐个复核工具导出的实际值。 */
        const write = (row, column, value) => {
            const before = row < values.length && column < values[row].length ? values[row][column] : null;
            if ((before === null || before === undefined || before === '') && value === null || before === value) return;
            if (mode === 'edit') {
                const address = `${columnName(column)}${row + 1}`;
                sheet.getRange(address).values = [[value]];
                cells.push({ book: file, sheet: name, address, value });
            }
        };
        /** 新增字段的类型和说明均由计划显式提供。 */
        const fields = name === 'mapData' ? ['stageDuration', 'waveProgressMode'] : Object.keys(plan.fields).filter(field => field !== 'waveProgressMode');
        for (const field of fields) if (!headers.includes(field)) {
            const column = headers.length;
            headers.push(field);
            write(0, column, field); write(1, column, plan.fields[field][0]); write(2, column, plan.fields[field][1]);
            if (mode === 'edit') {
                sheet.getRange(`${columnName(column)}1:${columnName(column)}${Math.max(203, values.length)}`).format.columnWidth = 32;
                columns.push({ book: file, sheet: name, column: column + 1, width: 32 });
            }
        }
        if (name === 'mapData') {
            for (let row = 3; row < values.length; row++) {
                if (values[row][0] === null || values[row][0] === undefined || values[row][0] === '') continue;
                const id = String(values[row][0]);
                for (const field of fields) write(row, headers.indexOf(field), target[id][field] === undefined ? null : target[id][field]);
            }
        } else {
            const keys = Object.keys(target).sort((left, right) => Number(left) - Number(right));
            for (let row = 3; row < Math.max(values.length, keys.length + 3); row++) {
                const duplicate = new Map();
                for (let column = 0; column < headers.length; column++) {
                    const field = headers[column], count = duplicate.has(field) ? duplicate.get(field) : 0;
                    duplicate.set(field, count + 1);
                    const key = count === 0 ? field : `${field}_${count}`, id = keys[row - 3];
                    write(row, column, id === undefined ? null : column === 0 ? Number(id) : target[id][key] === undefined ? null : cellValue(target[id][key]));
                }
            }
        }
    }
    if (mode === 'edit') book.recalculate();
    /** 每本工作簿检查主波次及新增配置。 */
    const first = names[0];
    for (const [label, range] of first === 'mapData' ? [['mode', 'AE1:AF9']] : [['waves', 'A1:J13'], ['advance', 'L1:R9']]) {
        const preview = await book.render({ sheetName: first, range, scale: 1, format: 'png' });
        await fs.writeFile(path.join(out, 'previews', `${first}-${label}-${mode}.png`), new Uint8Array(await preview.arrayBuffer()));
    }
    if (mode === 'edit') {
        const destination = path.join(out, 'authored', file);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await (await SpreadsheetFile.exportXlsx(book)).save(destination);
    }
    console.log(`${mode}: ${file}，${names.length}张表`);
}
if (mode === 'edit') await fs.writeFile(path.join(out, 'cells.json'), JSON.stringify({ cells, columns }, null, 2), 'utf8');
