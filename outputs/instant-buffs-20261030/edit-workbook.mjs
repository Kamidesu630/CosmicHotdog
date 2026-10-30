import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 当前任务工作簿与导出目录。 */
const taskDir = new URL('./', import.meta.url);
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL('before.xlsx', taskDir))));
const sheet = workbook.worksheets.getItem('optionData');
/** 修改前检查末行布局，原配置所有行保留。 */
const before = await workbook.render({ sheetName: 'optionData', range: 'B113:N115', scale: 1.5, format: 'png' });
await fs.writeFile(new URL('before.png', taskDir), new Uint8Array(await before.arrayBuffer()));
if (process.argv.includes('--preview')) process.exit(0);
/** 六种临时增益复用已有属性效果编号，冷却使用速度百分比池。 */
const buffs = [
    ['坚甲', 'instantArmor', 'icon_common_armor', 10, 20, '防御力提升{value}点，持续60秒'],
    ['强攻', 'instantAttack', 'icon_common_attack', 6, 20, '攻击力提升{value}点，持续60秒'],
    ['疾行', 'instantMoveSpeed', 'icon_common_moveSpeed', 11, 20, '移动速度提升{value}点，持续60秒'],
    ['疾法', 'instantCooldownSpeed', 'icon_common_cooldownReduce', 34, 50, '技能冷却速度提升{value}%，持续60秒'],
    ['重创', 'instantCritDamage', 'icon_attr_crit_damage', 8, 50, '暴击伤害提升{value}个百分点，持续60秒'],
    ['会心', 'instantCritRate', 'icon_common_critRate', 7, 20, '暴击率提升{value}个百分点，持续60秒'],
];
/** 新列沿用既有阈值列的标题格式，新增行沿用一次性回血的行格式。 */
sheet.getRange('O1:O3').copyFrom(sheet.getRange('N1:N3'), 'all');
sheet.getRange('P1:P3').copyFrom(sheet.getRange('N1:N3'), 'all');
sheet.getRange('O1:P3').values = [['duration', 'requiresMaxLevel'], ['持续秒数(0为立即生效)', '需要任意词条满级'], ['number', 'boolean']];
sheet.getRange('O1:P121').format.columnWidth = 25;
sheet.getRange('O115:P115').values = [[0, false]];
for (let index = 0; index < buffs.length; index++) {
    /** 当前新行位置与完整词条配置。 */
    const rowNumber = 116 + index;
    const [name, key, icon, effectId, value, desc] = buffs[index];
    sheet.getRange(`A${rowNumber}:N${rowNumber}`).copyFrom(sheet.getRange('A115:N115'), 'all');
    sheet.getRange(`O${rowNumber}:P${rowNumber}`).copyFrom(sheet.getRange('O115:P115'), 'all');
    sheet.getRange(`A${rowNumber}:P${rowNumber}`).values = [[135 + index, 115 + index, name, 'instant', key, icon,
        null, desc + '；重复选择刷新持续时间', 10, effectId, value, null, true, 0, 60, true]];
}
workbook.recalculate();
console.log((await workbook.inspect({ kind: 'table', range: 'optionData!B115:P121', tableMaxRows: 7, tableMaxCols: 15, maxChars: 5000 })).ndjson);
/** 原表与新增表均直接读取原始范围，验证未改变已有配置。 */
const original = await SpreadsheetFile.importXlsx(await FileBlob.load(fileURLToPath(new URL('before.xlsx', taskDir))));
for (const [name, range] of [['optionData', 'A1:N115'], ['weaponAdvanceData', 'A1:J11']]) {
    if (JSON.stringify(original.worksheets.getItem(name).getRange(range).values)
        !== JSON.stringify(workbook.worksheets.getItem(name).getRange(range).values)) {
        throw new Error('原配置发生非预期变更: ' + name);
    }
}
/** 先导出副本并验证布局，再同步正式配置表。 */
await (await SpreadsheetFile.exportXlsx(workbook)).save(fileURLToPath(new URL('词条系统.xlsx', taskDir)));
const after = await workbook.render({ sheetName: 'optionData', range: 'B115:P121', scale: 1.5, format: 'png' });
await fs.writeFile(new URL('after.png', taskDir), new Uint8Array(await after.arrayBuffer()));
/** 两处JSON仅更新回血的新字段和追加六个配置，保持原有其他数据。 */
for (const target of ['配置表_程序/gameConfig/optionData.json', 'assets/res/gameConfig/optionData.json']) {
    const config = JSON.parse(await fs.readFile(target, 'utf8'));
    config['134'].duration = 0;
    config['134'].requiresMaxLevel = false;
    for (let index = 0; index < buffs.length; index++) {
        /** 对应的新配置行与原始效果说明。 */
        const [name, key, icon, effectId, value, desc] = buffs[index];
        config[135 + index] = { optionId: 115 + index, name, optionType: 'instant', entryKey: key, icon,
            desc: desc + '；重复选择刷新持续时间', weight: 10, effectId, value, defaultUnlocked: true,
            healthBelowPercent: 0, duration: 60, requiresMaxLevel: true };
    }
    await fs.writeFile(target, JSON.stringify(config, null, 2) + '\n', 'utf8');
}
