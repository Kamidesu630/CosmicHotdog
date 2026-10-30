import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本轮计划、工作目录与运行模式。 */
const directory = 'outputs/rocketStorm-retarget-20261031';
const tasks = JSON.parse(await fs.readFile(`${directory}/plan.json`, 'utf8'));
const editing = process.argv.includes('--edit');
const verifying = process.argv.includes('--verify');
for (const task of tasks) {
    /** 使用原始源表进行编辑，用本轮输出进行导出后核验。 */
    const name = path.basename(task.source);
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(verifying ? `${directory}/${name}` : `${directory}/before/${name}`));
    const sheet = book.worksheets.getItem(task.sheet);
    const values = sheet.getUsedRange().values;
    console.log(task.table, values.length, '行', values[0].length, '列');
    if (editing) {
        for (const change of task.changes) {
            /** 按源表第一列编号精确定位本次修改行。 */
            const row = values.findIndex(cells => Number(cells[0]) === change.id);
            if (row < 3) throw new Error(`源表缺少编号：${task.table} ${change.id}`);
            for (const [field, value] of Object.entries(change.fields)) {
                /** 字段位置沿用源表表头。 */
                const column = values[0].indexOf(field);
                if (column < 0) throw new Error(`源表缺少字段：${task.table} ${field}`);
                sheet.getCell(row, column).values = [[value]];
            }
        }
        if (task.table === 'rocketStorm') sheet.getRange('K1:K9').format.columnWidth = 95;
        if (task.table === 'optionData') {
            for (const change of task.changes) {
                const row = values.findIndex(cells => Number(cells[0]) === change.id);
                sheet.getRangeByIndexes(row, 0, 1, 1).format.rowHeight = 42;
            }
        }
        book.recalculate();
        await (await SpreadsheetFile.exportXlsx(book)).save(`${directory}/${name}`);
    } else {
        /** 数值表查看伤害与冷却；词条表只查看本次修改的两行。 */
        const firstChangeRow = values.findIndex(row => Number(row[0]) === task.changes[0].id) + 1;
        const range = task.table === 'optionData' ? `G${firstChangeRow}:I${firstChangeRow + 4}` : 'I1:L8';
        const preview = await book.render({ sheetName: task.sheet, range, scale: 1, format: 'png' });
        await fs.writeFile(`${directory}/${task.table}.${verifying ? 'after' : 'before'}.png`, new Uint8Array(await preview.arrayBuffer()));
        /** 持续伤害及衰减位于主伤害以外的列，单独检查改动区域。 */
        const extraFields = Object.keys(task.changes[0].fields).filter(field => field !== 'damage' && field !== 'desc');
        if (extraFields.length > 0) {
            /** 将字段列号转换为Excel列字母。 */
            function columnName(column) {
                let name = '';
                for (let value = column + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name;
                return name;
            }
            /** 本次附加数值的最小连续区域。 */
            const columns = extraFields.map(field => values[0].indexOf(field));
            const extraRange = `${columnName(Math.min(...columns))}1:${columnName(Math.max(...columns))}8`;
            const extra = await book.render({ sheetName: task.sheet, range: extraRange, scale: 1, format: 'png' });
            await fs.writeFile(`${directory}/${task.table}.extra.${verifying ? 'after' : 'before'}.png`, new Uint8Array(await extra.arrayBuffer()));
        }
    }
}

