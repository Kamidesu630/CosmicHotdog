import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 核对已保留原生格式的最终工作簿，覆盖爆炸半径与升级说明。 */
const directory = 'outputs/rocket-update-20261104';
for (const [file, name, range] of [['1001_咒灵力.xlsx', 'rocketStorm', 'M1:T9'], ['词条系统.xlsx', 'optionData', 'F67:I67']]) {
    /** 渲染安装文件的同内容交付副本。 */
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(`${directory}/${file}`));
    const preview = await workbook.render({ sheetName: name, range, scale: 1.5, format: 'png' });
    await fs.writeFile(`${directory}/${name}-final.png`, new Uint8Array(await preview.arrayBuffer()));
}
