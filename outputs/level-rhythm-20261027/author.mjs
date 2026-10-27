import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { FileBlob, SpreadsheetFile, Workbook } from '@oai/artifact-tool';
/** 工程、独立输出以及本轮计算后的配置计划。 */
const output = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(output, '../..');
const plan = JSON.parse(await fs.readFile(path.join(output, 'plan.json'), 'utf8'));
const authored = [];
/** 零开始列号转换为Excel列名。 */
const col = index => { let result = ''; for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) result = String.fromCharCode(65 + (value - 1) % 26) + result; return result; };
/** 数组按项目源表惯例写英文逗号，数值和布尔保持原类型。 */
const cell = value => Array.isArray(value) ? value.join(',') : value;
for (const [relative, name, fields] of [
    ['地图关卡表2.xlsx', 'mapData', ['spawnWave','phaseCountMultipliers','normalWaveMultiplier','secondHalfMultiplier','ecologyMonsterIds','eliteStartTime','rewardNum']],
    ['怪物生态表.xlsx', 'monsterEcologyData', ['clusterIds','clusterWeights']],
]) {
    /** 用户当前工作簿的完整副本，只改与关卡直接相关的字段。 */
    const destination = path.join(root, '配置表_程序', relative);
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(output, 'backup', relative)));
    const sheet = book.worksheets.getItem(name);
    const values = sheet.getUsedRange().values;
    const headers = values[0];
    for (let row = 3; row < values.length; row++) {
        /** 原有唯一关卡编号，不改编号公式和其他字段。 */
        const id = values[row][0];
        if (!Number.isSafeInteger(id)) continue;
        if (id >= 11) for (const key of fields) sheet.getRange(`${col(headers.indexOf(key))}${row + 1}`).values = [[cell(plan.tables[name][id][key])]];
        if (name === 'mapData' && id === 2) {
            sheet.getRange(`${col(headers.indexOf('daytime'))}${row + 1}`).values = [[false]];
            sheet.getRange(`${col(headers.indexOf('bundle'))}${row + 1}`).values = [['map_1']];
        }
    }
    if (name === 'mapData') {
        /** 保留说明表结构，在原有位置更新关卡配置含义。 */
        const notes = book.worksheets.getItem('配置说明');
        notes.getRange('B10').values = [['黑夜存活至日出；151关起部分黑夜关分时投放两只Boss，单局总数不超过2；白天单Boss击杀获胜。']];
        notes.getRange('A16:B18').values = [
            ['关卡独立波次','11～200关分别读取同编号spawnWaveData；源表在地图波次/关卡11-20.xlsx等章节文件。'],
            ['时长与考核','前10关不变；后续逐步延长，180关起最长900秒；末波常规刷新时间+30秒决定时长。'],
            ['普通怪预算','十阶段数量倍率统一为1，数量直接填写独立波次；普通怪属性倍率由散件成长与有效血量负荷反推。'],
        ];
        notes.getRange('A16:B18').format.font = { name: 'Microsoft YaHei', size: 11 };
    }
    book.recalculate();
    /** 修改后的表头与部分数据用于中文、布局及数值检查。 */
    const preview = await book.render({ sheetName: name, range: name === 'mapData' ? 'R1:X8' : 'A1:H8', scale: 1 });
    await fs.writeFile(path.join(output, `after-${name}.png`), new Uint8Array(await preview.arrayBuffer()));
    await (await SpreadsheetFile.exportXlsx(book)).save(destination);
    authored.push(relative);
}
/** 新章节波次严格沿用1.xlsx的字段、三行表头和布尔类型。 */
const header = [
    ['id','startTime','enemyId','count','duration','isClusterWave','clusterWave','bossWave','hatred','clearPrevEnemy','baseMultiplier'],
    ['波次数','游戏启动多久生成','敌人池组id','本组数量','持续时间','是否为集群','集群数量','boss轮','boss仇恨','清理该波之前怪物触发','基础系数'],
    ['number','number','number[]','number[]','number','boolean','number','boolean','boolean','boolean','number'],
];
for (let chapter = 2; chapter <= 20; chapter++) {
    /** 每章10张独立波次表，保持修改和导出范围可控。 */
    const book = Workbook.create();
    const relative = `地图波次/关卡${chapter * 10 - 9}-${chapter * 10}.xlsx`;
    for (let id = chapter * 10 - 9; id <= chapter * 10; id++) {
        /** 当前关卡的所有实际波次行。 */
        const name = `spawnWaveData${id}`;
        const sheet = book.worksheets.add(name);
        const rows = Object.entries(plan.tables[name]).map(([key, row]) => [Number(key), ...header[0].slice(1).map(field => cell(row[field]))]);
        sheet.getRange(`A1:K${rows.length + 3}`).values = [...header, ...rows];
        sheet.showGridLines = false;
        sheet.getRange(`A1:K${rows.length + 3}`).format.font = { name: 'Microsoft YaHei', size: 11 };
        sheet.getRange(`A1:K${rows.length + 3}`).format.verticalAlignment = 'center';
        sheet.getRange(`A1:K${rows.length + 3}`).format.rowHeight = 24;
        sheet.getRange('A1:K3').format.rowHeight = 38;
        sheet.getRange('A1:K3').format.horizontalAlignment = 'center';
        sheet.getRange('A1:K3').format.wrapText = true;
        sheet.getRange(`A1:K${rows.length + 3}`).format.columnWidth = 18;
        sheet.getRange(`J1:J${rows.length + 3}`).format.columnWidth = 24;
        sheet.getRange('A1:K1').format.fill = '#264D70';
        sheet.getRange('A1:K1').format.font = { name: 'Microsoft YaHei', size: 11, bold: true, color: '#FFFFFF' };
        sheet.getRange('A2:K2').format.fill = '#E2F0FC';
        sheet.getRange('A3:K3').format.fill = '#EAF3DD';
        sheet.getRange(`A4:B${rows.length + 3}`).setNumberFormat('0');
        sheet.getRange(`E4:E${rows.length + 3}`).setNumberFormat('0');
        sheet.getRange(`G4:G${rows.length + 3}`).setNumberFormat('0');
        sheet.getRange(`K4:K${rows.length + 3}`).setNumberFormat('0.00');
        sheet.getRange(`C4:D${rows.length + 3}`).format.horizontalAlignment = 'center';
        sheet.freezePanes.freezeRows(3);
        sheet.freezePanes.freezeColumns(2);
    }
    book.recalculate();
    if ([2,10,16,20].includes(chapter)) {
        /** 章节抽样检查首部及终局波次，不只确认导出成功。 */
        const id = chapter === 16 ? 151 : chapter * 10;
        const name = `spawnWaveData${id}`;
        const end = Object.keys(plan.tables[name]).length + 3;
        for (const [label, range] of [['head','A1:K9'],['tail',`A${end - 7}:K${end}`]]) {
            const preview = await book.render({ sheetName: name, range, scale: 1 });
            await fs.writeFile(path.join(output, `after-${name}-${label}.png`), new Uint8Array(await preview.arrayBuffer()));
        }
    }
    await (await SpreadsheetFile.exportXlsx(book)).save(path.join(root, '配置表_程序', relative));
    authored.push(relative);
    console.log(`已生成章节源表 ${relative}`);
}
await fs.writeFile(path.join(output, 'authored-workbooks.json'), JSON.stringify(authored, null, 2), 'utf8');
/** 原工作簿只合入指定工作表的单元格值，保留公式缓存、样式及所有原生部件。 */
execFileSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe', [path.join(output, 'preserve.py')], { cwd: root, stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
/** 正式导表器只写独立校验目录，完全没有assets目标路径。 */
const generated = path.join(output, 'generated-json');
await fs.mkdir(generated, { recursive: true });
await fs.cp(path.join(output, 'backup/gameConfig'), generated, { recursive: true });
const require = createRequire(import.meta.url);
globalThis.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
const converter = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
converter.methods['convert-files']({ files: authored.map(file => path.join(root, '配置表_程序', file)), outputPath: generated, generateTypes: false });
console.log('已导出待验证JSON；尚未覆盖配置表_程序/gameConfig。');
