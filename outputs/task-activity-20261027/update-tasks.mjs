import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 当前任务源表及保持原布局的工作簿。 */
const source = fileURLToPath(new URL('../../配置表_程序/任务表.xlsx', import.meta.url));
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
if (!process.argv.includes('--edit')) {
    console.log((await workbook.inspect({ kind: 'workbook,sheet,table', maxChars: 2400, tableMaxRows: 3, tableMaxCols: 8 })).ndjson);
    /** 编辑前保留任务表及活跃奖励的视觉基线。 */
    for (const [name, range] of [['taskData', 'L1:P10'], ['taskActivityRewardData', 'A1:F13']]) {
        const preview = await workbook.render({ sheetName: name, range, scale: 1.2 });
        await fs.writeFile(new URL(`before-${name}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
    }
    process.exit(0);
}
await fs.copyFile(source, fileURLToPath(new URL('任务表-before.xlsx', import.meta.url)));
/** 现有任务字段与数据行索引。 */
const sheet = workbook.worksheets.getItem('taskData');
const matrix = sheet.getRange('A1:Q100').values;
const headers = matrix[0].slice(0, 16);
const rows = new Map(matrix.map((row, index) => [row[0], index + 1]).filter(([id]) => typeof id === 'number'));
/** 源表追加可选前置任务字段，现有字段不移动。 */
sheet.getRange('Q1:Q3').copyFrom(sheet.getRange('B1:B3'), 'all');
sheet.getRange('Q1:Q3').values = [['preTaskId'], ['前置任务奖励已领取后解锁；0或空为无前置'], ['number']];
sheet.getRange('Q1:Q50').format.columnWidth = 28;
for (const row of rows.values()) {
    sheet.getRange(`Q${row}`).copyFrom(sheet.getRange(`B${row}`), 'all');
    sheet.getRange(`Q${row}`).values = [[0]];
}
sheet.getRange(`O${rows.get(101)}`).values = [[10]];
/** 新增任务沿用原有事件、图标与周期累计规则。 */
const additions = [
    [106, 105, '击杀任意怪物{value}只', 'icon_common_task_15', 'killEnemy', 500, 20, 0, 6],
    [107, 105, '击杀任意怪物{value}只', 'icon_common_task_15', 'killEnemy', 2000, 30, 106, 7],
    [108, 105, '通关关卡{value}次', 'icon_common_task_1', 'clearStage', 1, 20, 0, 8],
    [109, 105, '通关关卡{value}次', 'icon_common_task_1', 'clearStage', 3, 30, 108, 9],
    [207, 206, '击杀任意怪物{value}只', 'icon_common_task_15', 'killEnemy', 10000, 30, 202, 7],
    [208, 206, '通关关卡{value}次', 'icon_common_task_1', 'clearStage', 5, 20, 0, 8],
    [209, 206, '通关关卡{value}次', 'icon_common_task_1', 'clearStage', 10, 30, 208, 9],
    [210, 206, '本周累计登录{value}个自然日', 'icon_common_task_10', 'dailyLogin', 3, 20, 0, 10],
];
/** 新增任务行统一追加，保留现有配置行ID。 */
let last = Math.max(...rows.values());
for (const [id, template, desc, icon, eventKey, value, activityPoint, preTaskId, sortOrder] of additions) {
    if (rows.has(id)) throw new Error(`新增任务ID已存在: ${id}`);
    const rowNumber = ++last;
    const values = matrix[rows.get(template) - 1].slice(0, 16);
    const changes = { id, taskId: id, desc, icon, eventKey, target: 'all', value, activityPoint, sortOrder };
    for (const [key, value] of Object.entries(changes)) values[headers.indexOf(key)] = value;
    sheet.getRange(`A${rowNumber}:Q${rowNumber}`).copyFrom(sheet.getRange(`A${rows.get(template)}:Q${rows.get(template)}`), 'all');
    sheet.getRange(`A${rowNumber}:Q${rowNumber}`).values = [[...values, preTaskId]];
}
/** 只调整门槛，不改奖励物品及数量。 */
const rewards = workbook.worksheets.getItem('taskActivityRewardData');
rewards.getRange('D4:D13').values = [20, 50, 80, 100, 120, 20, 50, 80, 100, 120].map(value => [value]);
/** 本次规则紧邻现有说明，保持原表风格。 */
const notes = workbook.worksheets.getItem('任务配置说明');
notes.getRange('A15:B18').copyFrom(notes.getRange('A2:B5'), 'all');
notes.getRange('A15:B18').values = [
    ['活跃度调整', '每日与每周五档门槛均为20、50、80、100、120；奖励ID及数量不变，超过120仍可累计。'],
    ['进阶前置', 'preTaskId为任务编号；0或空表示无前置。前置奖励已领取后显示，进度从本周期开始累计。'],
    ['本周登录', '沿用本地自然日边界，同日去重；一周内3个不同自然日即可，不要求连续；周一重置日期记录。'],
    ['活跃度总量', '每日9项共190点，每周10项共220点；登录每日10点；成长成就及原任务ID保持不变。'],
];
notes.getRange('B6').values = [['每日9项共190点，每周10项共220点；两者五档门槛均为20/50/80/100/120。']];
notes.getRange('B7').values = [['每日与每周均可通过非广告任务达到120点；保留现有激励广告任务。']];
notes.getRange('B10').values = [['进阶任务从本周期开始累计，前置奖励领取后显示并继承进度；周常2000与5000击杀仍并行累计。']];
notes.getRange('B14').values = [['沿用TimeMgr本地自然日边界，每日零点、每周一零点重置；积分、领取及周登录日期一起保存。']];
workbook.recalculate();
console.log((await workbook.inspect({ kind: 'table', range: 'taskData!L40:Q47', include: 'values', tableMaxRows: 8, tableMaxCols: 6, maxChars: 1800 })).ndjson);
console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!|#NULL!', options: { useRegex: true, maxResults: 20 } })).ndjson);
for (const [name, range] of [['taskData', 'L40:Q47'], ['taskActivityRewardData', 'A1:F13']]) {
    const preview = await workbook.render({ sheetName: name, range, scale: 1.2 });
    await fs.writeFile(new URL(`after-${name}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
await (await SpreadsheetFile.exportXlsx(workbook)).save(source);
console.log('任务源表已更新：新增8条任务，保留原任务和活跃档位奖励。');
