/** 原配置源表使用技能提供的工作簿读写接口。 */
import fs from 'node:fs/promises';
/** 项目目录定位。 */
import path from 'node:path';
/** 导入、检查与导出接口。 */
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 项目根目录和此次输出目录。 */
const root = process.cwd(), output = path.join(root, 'outputs/power-balance-implementation-20261106');
/** 已备份的原始工作簿，重跑不叠加列。 */
const source = process.argv.includes('--drop-revision') ? path.join(root, '配置表_程序/地图关卡表2.xlsx')
    : path.join(output, 'backup/配置表_程序/地图关卡表2.xlsx');
/** 待同步的两张配置表。 */
const patch = JSON.parse(await fs.readFile(path.join(output,
    process.argv.includes('--drop-revision') ? 'drop-revision.json' : 'configuration-patch.json'), 'utf8'));
/** 原工作簿对象，其他两个工作表保持原样。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
if (process.argv.includes('--inspect')) {
    console.log((await workbook.inspect({ kind: 'table', range: 'mapData!X1:AF6', include: 'values,formulas', tableMaxRows: 6, tableMaxCols: 9, maxChars: 1800 })).ndjson);
    /** 修改前查看现有尾部列的格式。 */
    const before = await workbook.render({ sheetName: 'mapData', range: 'X1:AF6', scale: 1.3, format: 'png' });
    await fs.writeFile(path.join(output, 'source-map-before.png'), new Uint8Array(await before.arrayBuffer()));
    console.log('源表只读检查完成。');
} else {
    for (const [name, updates, additions] of [
        ['mapData', patch.mapUpdates, [{ key: 'recommendedPower', description: '局外养成推荐战力', type: 'number' }]],
        ['globalDropData', patch.dropUpdates, [
            { key: 'eliteAccessoryChance', description: '精英装备饰品合计概率（百分比）', type: 'number' },
            { key: 'bossAccessoryChance', description: '首领装备饰品合计概率（百分比）', type: 'number' },
            { key: 'eliteEquipmentChance', description: '精英死亡直接掉落一件装备概率（百分比）', type: 'number' },
            { key: 'bossEquipmentChance', description: '首领死亡直接掉落一件装备概率（百分比）', type: 'number' },
            { key: 'eliteRewardWeights', description: '精英宝箱奖励权重（按奖励编号顺序）', type: 'number[]' },
            { key: 'bossRewardWeights', description: '首领宝箱奖励权重（按奖励编号顺序）', type: 'number[]' },
        ]],
    ]) {
        /** 当前工作表和现有字段头。 */
        const sheet = workbook.worksheets.getItem(name), used = sheet.getUsedRange().values;
        /** 字段列表以第一行的实际字段为准，不按空格式列扩展。 */
        const headers = [...used[0]];
        while (headers[headers.length - 1] === null || headers[headers.length - 1] === '') headers.pop();
        // 本轮将旧数量区间列改为单件掉落概率，保留原有位置与样式。
        for (const [oldKey, newKey] of [['eliteEquipmentCount', 'eliteEquipmentChance'], ['bossEquipmentCount', 'bossEquipmentChance']]) {
            /** 旧字段的实际列号。 */
            const column = headers.indexOf(oldKey);
            if (column >= 0) headers[column] = newKey;
        }
        /** 原末列的样式模板。 */
        const lastColumn = headers.length - 1;
        for (const field of additions) {
            /** 新字段所在列。 */
            const column = headers.includes(field.key) ? headers.indexOf(field.key) : headers.length;
            if (column === headers.length) {
                sheet.getRangeByIndexes(0, column, used.length, 1).copyFrom(sheet.getRangeByIndexes(0, lastColumn, used.length, 1), 'all');
                headers.push(field.key);
            }
            sheet.getRangeByIndexes(0, column, 3, 1).values = [[field.key], [field.description], [field.type]];
            sheet.getRangeByIndexes(0, column, used.length, 1).format.columnWidth = 29;
        }
        /** 新概率边界需要的独立奖励组，复用末行格式后追加完整配置。 */
        const existingIds = new Set(used.slice(3).map(row => String(row[0])));
        for (const [id, values] of Object.entries(updates)) {
            if (existingIds.has(id) || id === '0') continue;
            /** 当前新增配置的行号。 */
            const index = used.length;
            sheet.getRangeByIndexes(index, 0, 1, headers.length).copyFrom(sheet.getRangeByIndexes(index - 1, 0, 1, headers.length), 'all');
            sheet.getRangeByIndexes(index, 0, 1, headers.length).values = [headers.map(key => {
                /** 编号来自配置键，数组沿用程序源表的逗号分隔格式。 */
                const value = key === 'id' ? Number(id) : values[key];
                return Array.isArray(value) ? value.join(',') : value;
            })];
            used.push([Number(id)]);
        }
        for (let index = 3; index < used.length; index++) {
            /** 当前数据行对应的配置编号。 */
            const id = String(used[index][0]), values = updates[id];
            if (values === undefined) continue;
            for (const [key, value] of Object.entries(values)) {
                /** 只同步当前源表已有或本次新增的字段。 */
                const column = headers.indexOf(key);
                if (column < 0) throw new Error(`源表缺少待同步字段：${name}.${key}`);
                sheet.getRangeByIndexes(index, column, 1, 1).values = [[Array.isArray(value) ? value.join(',') : value]];
            }
        }
    }
    workbook.recalculate();
    console.log((await workbook.inspect({ kind: 'table', range: 'mapData!AG1:AG7', include: 'values,formulas', tableMaxRows: 7, tableMaxCols: 1, maxChars: 900 })).ndjson);
    /** 修改后只渲染受影响的配置区域。 */
    const after = await workbook.render({ sheetName: 'mapData', range: process.argv.includes('--power-curve') ? 'AE1:AG25' : 'X1:AG6', scale: 1.3, format: 'png' });
    await fs.writeFile(path.join(output, 'source-map-after.png'), new Uint8Array(await after.arrayBuffer()));
    /** 新增掉落字段的视觉检查。 */
    const drops = await workbook.render({ sheetName: 'globalDropData', range: process.argv.includes('--monster-drop') ? 'I1:L11' : 'A1:F15', scale: 1.2, format: 'png' });
    await fs.writeFile(path.join(output, 'source-drops-after.png'), new Uint8Array(await drops.arrayBuffer()));
    /** 先写入输出目录，经导出校验后再同步回源表。 */
    const result = await SpreadsheetFile.exportXlsx(workbook);
    await result.save(path.join(output, '地图关卡表2.xlsx'));
    console.log('源表更新已导出，等待字段与格式校验。');
}
