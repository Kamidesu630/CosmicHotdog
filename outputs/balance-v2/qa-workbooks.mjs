import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 从最终保留原生部件后的源表读取，不使用导出前内存副本。 */
const cases = [['游戏基础参数.xlsx', 'gameRules', 'A1:I4'], ['地图关卡表2.xlsx', 'mapData', 'F1:G8']];
for (const [file, sheetName, range] of cases) {
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load('../../配置表_程序/' + file));
    const preview = await workbook.render({ sheetName, range, scale: 1.3 });
    await fs.writeFile('final-' + sheetName + '.png', new Uint8Array(await preview.arrayBuffer()));
}
