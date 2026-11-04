import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { FileBlob, SpreadsheetFile, Workbook } from '@oai/artifact-tool';

/** 工程根目录 */
const root = process.cwd();
/** 本次配置输出目录 */
const output = path.join(root, 'outputs/boss-death-transference-20261104');
/** 索引源表路径 */
const indexPath = '配置表_程序/技能系统/怪物技能/!怪物技能索引表.xlsx';
/** 单位源表路径 */
const unitPath = '配置表_程序/怪物表.xlsx';
/** 传送技能公共参数 */
const row = { skillId: 110, level: 1, name: '死亡传送', reaction: 1.5, cooldown: 15, searchRange: 0, triggerDistance: 1000, guaranteedDistance: 2000 };

/** 同步源表并保留检查副本 */
async function save(workbook, relative, previewName, sheetName, range) {
    const file = await SpreadsheetFile.exportXlsx(workbook);
    await file.save(path.join(output, path.basename(relative)));
    await fs.copyFile(path.join(output, path.basename(relative)), path.join(root, relative));
    console.log(JSON.stringify({ file: relative, values: workbook.worksheets.getItem(sheetName).getRange(range).values }));
    const preview = await workbook.render({ sheetName, range, scale: 1, format: 'png' });
    await fs.writeFile(path.join(output, previewName + '.png'), new Uint8Array(await preview.arrayBuffer()));
}

/** 追加技能索引，不改动原索引行 */
const index = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(root, indexPath)));
index.worksheets.getItem('enemySkillData').getRange('A28:E28').values = [[110, 'deathTransference', 'deathTransference', 'RANGED', 'ACTIVE']];
await save(index, indexPath, 'index-preview', 'enemySkillData', 'A25:E28');

/** 创建独立参数分表，沿用工程三行表头约定 */
const skill = Workbook.create();
const sheet = skill.worksheets.add('deathTransference');
sheet.getRange('A1:J4').values = [
    ['id', 'skillId', 'level', 'name', 'reaction', 'cooldown', 'searchRange', 'triggeredAnimationDuration', 'triggerDistance', 'guaranteedDistance'],
    ['编号', '技能编号', '技能等级', '名称', '前摇秒数', '冷却秒数', '索敌范围', '后摇秒数', '开始判定距离', '必定触发距离'],
    ['number', 'number', 'number', 'string', 'number', 'number', 'number', 'number', 'number', 'number'],
    [1, 110, 1, '死亡传送', 1.5, 15, 0, 1.5, 1000, 2000],
];
sheet.getRange('A1:J4').format.autofitColumns();
await save(skill, '配置表_程序/技能系统/怪物技能/110_死亡传送.xlsx', 'skill-preview', 'deathTransference', 'A1:J4');

/** 源单位表增加基础技能，运行时成长列表同样保留该技能 */
const unit = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(root, unitPath)));
/** 单位数据表 */
const units = unit.worksheets.getItem('unitData');
/** 单位编号列 */
const ids = units.getRange('A4:A40').values;
/** 首领源表行号 */
const bossRow = ids.findIndex(values => Number(values[0]) === 301) + 4;
if (bossRow < 4) throw new Error('单位源表缺少301首领');
units.getRange(`S${bossRow}`).values = [['101,108,110']];
await save(unit, unitPath, 'unit-preview', 'unitData', `R${bossRow}:U${bossRow}`);

/** 同步运行时与导表目录的配置 */
for (const dir of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    const indexFile = path.join(root, dir, 'enemySkillData.json');
    const data = JSON.parse(await fs.readFile(indexFile, 'utf8'));
    data[110] = { skillType: 'deathTransference', table: 'deathTransference', damageType: 'RANGED', activationType: 'ACTIVE' };
    await fs.writeFile(indexFile, JSON.stringify(data, null, 2) + '\n', 'utf8');
    const unitsFile = path.join(root, dir, 'unitData.json');
    const unitData = JSON.parse(await fs.readFile(unitsFile, 'utf8'));
    unitData[301].useSkill = [101, 108, 110];
    await fs.writeFile(unitsFile, JSON.stringify(unitData, null, 2) + '\n', 'utf8');
    await fs.writeFile(path.join(root, dir, 'deathTransference.json'), JSON.stringify({ 1: { ...row, triggeredAnimationDuration: 1.5 } }, null, 2) + '\n', 'utf8');
}

/** 新资源导入元数据 */
for (const [relative, importer, ver, files] of [
    ['assets/res/gameConfig/deathTransference.json', 'json', '2.0.1', ['.json']],
    ['assets/script/game/battle/systems/battleSkillSystem/bossSkill/deathTransference.ts', 'typescript', '4.0.24', []],
]) {
    await fs.writeFile(path.join(root, relative + '.meta'), JSON.stringify({ ver, importer, imported: true, uuid: randomUUID(), files, subMetas: {}, userData: {} }, null, 2) + '\n', 'utf8');
}
