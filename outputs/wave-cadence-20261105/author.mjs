import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮目录、模式与完整修改计划。 */
const out = path.dirname(fileURLToPath(import.meta.url)), mode = process.argv[2];
assert(['inspect', 'edit'].includes(mode));
const plan = JSON.parse(await fs.readFile(path.join(out, 'plan.json'), 'utf8'));
/** 本轮真实导出的单元格值及新增列宽。 */
const cells = [], columns = [];
/** 零开始列号转换为Excel列名。 */
function columnName(index) {
    /** 当前列名。 */
    let name = '';
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name;
    return name;
}
/** 数组保留项目源表的逗号分隔协议。 */
const cellValue = value => Array.isArray(value) ? value.join(',') : value;
await fs.mkdir(path.join(out, 'previews'), { recursive: true });
for (const [file, names] of Object.entries(plan.books)) {
    /** 本轮只从不可变源副本导入。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(out, 'backup/books', file)));
    for (const name of names) {
        /** 当前表、原始值、字段名称及目标对象。 */
        const sheet = book.worksheets.getItem(name), values = sheet.getUsedRange().values;
        const headers = values[0], target = plan.targets[name];
        /** 仅记录实际发生变化的单元格。 */
        const write = (row, column, value) => {
            /** 目标地址和原值。 */
            const address = `${columnName(column)}${row + 1}`;
            const before = row < values.length && column < values[row].length ? values[row][column] : null;
            if ((before === null || before === undefined || before === '') && value === null) return;
            if (before === value) return;
            if (mode === 'edit') {
                sheet.getRange(address).values = [[value]];
                cells.push({ book: file, sheet: name, address, value });
            }
        };
        if (name.startsWith('spawnWaveData')) {
            /** 固定目标保留编号；普通波使用原普通编号，尾部多余行清空内容。 */
            const keys = Object.keys(target).sort((left, right) => Number(left) - Number(right));
            for (let row = 3; row < Math.max(values.length, keys.length + 3); row++) {
                /** 同名事件字段遵循正式导表器的下划线编号。 */
                const duplicate = new Map();
                for (let column = 0; column < headers.length; column++) {
                    const field = headers[column], count = duplicate.get(field) === undefined ? 0 : duplicate.get(field);
                    duplicate.set(field, count + 1);
                    const key = count === 0 ? field : `${field}_${count}`;
                    const id = keys[row - 3];
                    const value = id === undefined ? null : column === 0 ? Number(id) : target[id][key] === undefined ? null : cellValue(target[id][key]);
                    write(row, column, value);
                }
            }
        } else {
            /** 其他表只修改需求相关字段。 */
            const fields = name === 'mapData' ? ['stageDuration'] : name === 'unitData' ? ['canCluster'] : ['clusterIds', 'clusterWeights'];
            for (const field of fields) {
                /** 新增计划时长列，其他字段沿用原位置。 */
                const column = headers.includes(field) ? headers.indexOf(field) : headers.length;
                if (!headers.includes(field)) {
                    write(0, column, field); write(1, column, '关卡计划总时长秒'); write(2, column, 'number');
                    if (mode === 'edit') {
                        sheet.getRange(`${columnName(column)}1:${columnName(column)}203`).format.columnWidth = 22;
                        columns.push({ book: file, sheet: name, column: column + 1, width: 22 });
                    }
                }
                for (let row = 3; row < values.length; row++) {
                    if (values[row][0] === null || values[row][0] === undefined || values[row][0] === '') continue;
                    /** 当前行对应的真实配置编号。 */
                    const id = String(values[row][0]);
                    assert(Object.hasOwn(target, id), `${file}/${name}/${id}`);
                    write(row, column, target[id][field] === undefined ? null : cellValue(target[id][field]));
                }
            }
        }
    }
    if (mode === 'edit') book.recalculate();
    /** 每本工作簿检查同一受影响视图，表结构和样式保持原貌。 */
    const first = names[0];
    const range = first === 'mapData' ? 'AD1:AE9' : first === 'unitData' ? 'X1:AC10' : first === 'monsterEcologyData' ? 'F1:I9' : 'A1:J13';
    const preview = await book.render({ sheetName: first, range, scale: 1, format: 'png' });
    await fs.writeFile(path.join(out, 'previews', `${first}-${mode}.png`), new Uint8Array(await preview.arrayBuffer()));
    if (mode === 'edit') {
        /** 表格工具完整导出，仅从该输出取本轮改动单元格。 */
        const destination = path.join(out, 'authored', file);
        await fs.mkdir(path.dirname(destination), { recursive: true });
        await (await SpreadsheetFile.exportXlsx(book)).save(destination);
    }
    console.log(`${mode}: ${file}，${names.length}张目标表`);
}
if (mode === 'edit') await fs.writeFile(path.join(out, 'cells.json'), JSON.stringify({ cells, columns }, null, 2), 'utf8');
