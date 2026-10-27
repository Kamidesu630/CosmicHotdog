import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 项目根目录。 */
const root = new URL('../../', import.meta.url);
for (const [file, sheet, label] of [['地图关卡表2.xlsx', 'mapData', 'map'], ['地图波次/1.xlsx', 'spawnWaveData9', 'wave'], ['怪物生态表.xlsx', 'monsterEcologyData', 'ecology']]) {
    /** 当前源工作簿，仅检查不保存。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL(`配置表_程序/${file}`, root))));
    console.log(file, (await book.inspect({ kind: 'sheet', include: 'id,name', maxChars: 3000 })).ndjson);
    console.log(JSON.stringify(book.worksheets.getItem(sheet).getRange('A1:AF6').values));
    /** 现有源表的版式预览。 */
    const preview = await book.render({ sheetName: sheet, range: label === 'map' ? 'J1:Q8' : 'A1:G8', scale: 1.2 });
    await fs.writeFile(new URL(`before-${label}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
