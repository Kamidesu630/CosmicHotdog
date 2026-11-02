import fs from 'node:fs/promises';
import path from 'node:path';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 项目根目录与本次配置表输出目录 */
const root = process.cwd();
const outputDir = path.join(root, 'outputs/tutorial-resource-sync-20261102');
/** 仅同步资源迁移涉及的配置单元格 */
const changes = [
  { file: '角色表.xlsx', sheet: 'heroData', cells: {
    R4: 'tutorial', S4: 'player/hero_1/prefab/hero', T4: 'player/hero_1/img/img_common_middle',
    U4: 'player/hero_1/prefab/bigHero', V4: 'player/hero_1/img/img_common_head', W4: 'player/hero_1/prefab/heroPreview',
  } },
  { file: '怪物表.xlsx', sheet: 'unitData', cells: { E4: 'tutorial', F4: 'enemy/enemy_1/prefab/enemy' } },
];
for (const change of changes) {
  /** 原始配置表与独立导出副本 */
  const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(root, '配置表_程序', change.file)));
  const sheet = workbook.worksheets.getItem(change.sheet);
  for (const [cell, value] of Object.entries(change.cells)) sheet.getRange(cell).values = [[value]];
  workbook.recalculate();
  console.log((await workbook.inspect({ kind: 'region', sheetId: change.sheet, range: change.sheet === 'heroData' ? 'R4:W4' : 'E4:F4', maxChars: 1400 })).ndjson);
  const preview = await workbook.render({ sheetName: change.sheet, range: change.sheet === 'heroData' ? 'R1:W5' : 'D1:G6', scale: 1.5 });
  await fs.writeFile(path.join(outputDir, `${change.sheet}.png`), new Uint8Array(await preview.arrayBuffer()));
  const output = await SpreadsheetFile.exportXlsx(workbook);
  await output.save(path.join(outputDir, change.file));
}
