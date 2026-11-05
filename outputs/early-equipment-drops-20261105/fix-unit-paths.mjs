import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 源怪物工作簿与本轮验证目录 */
const root = process.cwd();
const output = path.join(root, 'outputs/early-equipment-drops-20261105');
const source = path.join(root, '配置表_程序/怪物表.xlsx');
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
console.log((await workbook.inspect({ kind: 'sheet', include: 'id,name', maxChars: 1600 })).ndjson);
console.log((await workbook.inspect({ kind: 'region', sheetId: 'unitData', range: 'A1:G7', maxChars: 2500, tableMaxRows: 7, tableMaxCols: 7 })).ndjson);

if (process.argv.includes('--edit')) {
    /** 全表原始值，用于检查仅修改资源引用 */
    const snapshots = Array.from({ length: 2 }, (_, index) => workbook.worksheets.getItemAt(index).getUsedRange().values);
    /** 两份单位配置分别保留原有非资源字段 */
    const filenames = ['assets/res/gameConfig/unitData.json', '配置表_程序/gameConfig/unitData.json'];
    const tables = await Promise.all(filenames.map(async filename => JSON.parse(await fs.readFile(path.join(root, filename), 'utf8'))));
    /** 已迁移的预制体相对路径 */
    const migrated = new Set(['enemy_1/prefab/enemy', 'enemy_3/prefab/enemy', 'enemy_4/prefab/enemy']);
    const sheet = workbook.worksheets.getItem('unitData');
    const values = sheet.getUsedRange().values;
    const fields = values[0];
    const idColumn = fields.indexOf('id');
    const bundleColumn = fields.indexOf('bundle');
    const prefabColumn = fields.indexOf('prefab');
    assert.ok(idColumn >= 0 && bundleColumn >= 0 && prefabColumn >= 0);
    assert.equal(bundleColumn, 4);
    assert.equal(prefabColumn, 5);
    /** 需同步的单位编号 */
    const affected = [];
    for (let index = 3; index < values.length; index++) {
        const row = values[index];
        const id = String(row[idColumn]);
        const config = tables[0][id];
        if (config === undefined) continue;
        const relative = config.bundle === 'tutorial' ? config.prefab.slice('enemy/'.length) : config.prefab;
        if (!migrated.has(relative)) continue;
        const prefab = `enemy/${relative}`;
        await fs.access(path.join(root, 'assets/res/battle/tutorial', prefab + '.prefab'));
        row[bundleColumn] = 'tutorial';
        row[prefabColumn] = prefab;
        sheet.getRange(`E${index + 1}`).values = [['tutorial']];
        sheet.getRange(`F${index + 1}`).values = [[prefab]];
        for (const table of tables) {
            table[id].bundle = 'tutorial';
            table[id].prefab = prefab;
        }
        affected.push(id);
    }
    assert.deepEqual(affected.sort(), ['101', '110', '201', '211', '212', '213', '214', '215']);
    /** 渲染受影响的资源列，检查格式和内容 */
    const preview = await workbook.render({ sheetName: 'unitData', range: 'A12:G23', scale: 1, format: 'png' });
    await fs.writeFile(path.join(output, 'unit-paths.png'), new Uint8Array(await preview.arrayBuffer()));
    /** 其他工作表保持内容不变 */
    for (let index = 0; index < snapshots.length; index++) {
        const current = workbook.worksheets.getItemAt(index);
        if (current.name !== 'unitData') assert.deepEqual(current.getUsedRange().values, snapshots[index]);
    }
    const destination = path.join(output, '怪物表.xlsx');
    await (await SpreadsheetFile.exportXlsx(workbook)).save(destination);
    const reopened = await SpreadsheetFile.importXlsx(await FileBlob.load(destination));
    assert.deepEqual(reopened.worksheets.getItem('unitData').getUsedRange().values, sheet.getUsedRange().values);
    await fs.copyFile(destination, source);
    for (let index = 0; index < filenames.length; index++) await fs.writeFile(path.join(root, filenames[index]), JSON.stringify(tables[index], null, 2) + '\n', 'utf8');
    console.log(`资源引用已同步：${affected.join(',')}`);
}
