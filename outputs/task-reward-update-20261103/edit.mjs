import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 本次奖励调整的输出目录 */
const output = 'outputs/task-reward-update-20261103';
/** 当前任务配置源工作簿 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load('配置表_程序/任务表.xlsx'));
/** 每日及每周活跃奖励工作表 */
const sheet = workbook.worksheets.getItem('taskActivityRewardData');
/** 已确认的五档勾玉奖励 */
const rewards = { daily: [80, 100, 120, 140, 160], weekly: [300, 450, 600, 750, 900] };
/** 修改前后的独立执行模式 */
const mode = process.argv[2];
if (mode === 'edit') {
    for (let row = 4; row <= 13; row++) {
        /** 当前奖励行的原始配置 */
        const values = sheet.getRange('A' + row + ':F' + row).values[0];
        /** 当前行奖励编号与对应数量 */
        const ids = String(values[4]).split(',').map(Number);
        const counts = String(values[5]).split(',').map(Number);
        /** 保留非勾玉物品及其数量 */
        const other = ids.map((id, index) => ({ id, count: counts[index] })).filter(item => item.id !== 501);
        sheet.getRange('E' + row + ':F' + row).values = [[
            [501, ...other.map(item => item.id)].join(','),
            [rewards[values[1]][Number(values[2]) - 1], ...other.map(item => item.count)].join(','),
        ]];
    }
    workbook.recalculate();
    /** 生成供单元格同步验证的工作簿 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(output + '/edited.xlsx');
}
console.log(JSON.stringify(sheet.getRange('A4:F13').values));
/** 奖励区域的视觉核验图 */
const preview = await workbook.render({ sheetName: 'taskActivityRewardData', range: 'B3:F13', scale: 1.3, format: 'png' });
await fs.writeFile(output + '/' + mode + '.png', new Uint8Array(await preview.arrayBuffer()));
