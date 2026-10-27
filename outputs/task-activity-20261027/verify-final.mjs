import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 最终保留原生部件后的任务源表，只读核验。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL('../../配置表_程序/任务表.xlsx', import.meta.url))));
/** 本次新增前置字段、任务及活跃门槛预览。 */
for (const [name, range, label] of [['taskData', 'Q1:Q8', 'prerequisite'], ['taskData', 'L40:Q47', 'new-tasks'], ['taskActivityRewardData', 'A1:F13', 'activity']]) {
    const preview = await workbook.render({ sheetName: name, range, scale: 1.2 });
    await fs.writeFile(new URL(`final-${label}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
console.log('任务源表最终修改区域渲染完成。');
