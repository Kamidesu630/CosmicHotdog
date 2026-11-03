import fs from 'node:fs/promises';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 本次精英池调整的工作目录 */
const outputDir = 'outputs/elite-pool-20261103';
/** 当前关卡精英生态及亚种解锁配置 */
const ecology = JSON.parse(await fs.readFile('assets/res/gameConfig/monsterEcologyData.json', 'utf8'));
/** 当前运行时地图配置，仅用于定位关联的精英生态 */
const maps = JSON.parse(await fs.readFile('assets/res/gameConfig/mapData.json', 'utf8'));
/** 当前怪物种类与显示名称 */
const units = JSON.parse(await fs.readFile('assets/res/gameConfig/unitData.json', 'utf8'));
/** 地图关卡源表 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load('配置表_程序/地图关卡表2.xlsx'));
/** 地图配置工作表 */
const sheet = workbook.worksheets.getItem('mapData');
/** 原表数据及字段位置 */
const values = sheet.getUsedRange().values;
/** 支线精英池所在列 */
const columnIndex = values[0].indexOf('ecologyMonsterIds');
if (columnIndex < 0) throw new Error('地图表缺少支线精英池字段');
/** 零开始列号转换为工作表列名 */
function columnName(index) {
    /** 当前列名 */
    let name = '';
    /** 按二十六进制拆分的列号 */
    for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) name = String.fromCharCode(65 + (value - 1) % 26) + name;
    return name;
}
/** 精英池列名 */
const column = columnName(columnIndex);
console.log(JSON.stringify({ column, samples: values.filter(row => [1,10,11,29,30,200].includes(row[0])).map(row=>[row[0],row[columnIndex]]) }));
/** 原表中的字段与关卡边界预览 */
const before = await workbook.render({ sheetName: sheet.name, range: `${column}12:${column}19`, scale: 1.2, format: 'png' });
await fs.writeFile(`${outputDir}/before.png`, new Uint8Array(await before.arrayBuffer()));
if (process.argv.includes('--edit')) {
    /** 本次唯一授权修改的单元格与新值 */
    const changes = [];
    /** 按原表关卡编号修改精英池，保持其他列不变 */
    for (let index = 3; index < values.length; index++) {
        /** 当前关卡编号 */
        const id = values[index][0];
        if (!Number.isInteger(id)) continue;
        /** 表格中按逗号分隔的精英编号 */
        const oldIds = String(values[index][columnIndex]).split(',').map(Number);
        /** 暂时移除触手怪后的精英池 */
        const ids = oldIds.filter(id => id !== 202);
        if (id >= 11 && id <= 29 && !ids.includes(203)) ids.push(203);
        if (id > 0) {
            /** 当前关卡已解锁的精英亚种，基础种保持原有配置 */
            const variants = ecology[String(maps[String(id)].monsterEcologyId)].eliteIds.filter(enemyId => enemyId !== 201 && enemyId !== 202 && enemyId !== 203);
            for (const enemyId of variants) {
                if (units[String(enemyId)].unitType !== 'elites') throw new Error(`亚种编号不是精英: enemyId=${enemyId}`);
                if (!ids.includes(enemyId)) ids.push(enemyId);
            }
        }
        if (ids.length === 0) throw new Error(`关卡精英池为空: mapId=${id}`);
        if (ids.join(',') !== oldIds.join(',')) {
            /** 当前修改单元格地址 */
            const address = `${column}${index + 1}`;
            sheet.getRange(address).values = [[ids.join(',')]];
            changes.push({ address, mapId: id, value: ids.join(',') });
        }
    }
    workbook.recalculate();
    /** 修改后的关卡边界预览 */
    const after = await workbook.render({ sheetName: sheet.name, range: `${column}12:${column}19`, scale: 1.2, format: 'png' });
    await fs.writeFile(`${outputDir}/after.png`, new Uint8Array(await after.arrayBuffer()));
    await fs.writeFile(`${outputDir}/changes.json`, JSON.stringify(changes, null, 2), 'utf8');
    /** 表格工具导出的正式改动 */
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(`${outputDir}/地图关卡表2.xlsx`);
    console.log(`修改精英池单元格数量: ${changes.length}`);
}
if (process.argv.includes('--layout')) {
    sheet.getRange('I1:I204').format.columnWidth = 60;
    workbook.recalculate();
    /** 精英池扩展后的可读布局 */
    const after = await workbook.render({ sheetName: sheet.name, range: 'I12:I19', scale: 1.2, format: 'png' });
    await fs.writeFile(`${outputDir}/after.png`, new Uint8Array(await after.arrayBuffer()));
    /** 保留工具调整的列宽供原生格式合并核对 */
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(`${outputDir}/地图关卡表2.xlsx`);
}
