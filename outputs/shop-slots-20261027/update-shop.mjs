import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';

/** 商店配置源表路径。 */
const source = fileURLToPath(new URL('../../配置表_程序/商店表.xlsx', import.meta.url));
/** 保留现有样式和说明的商店工作簿。 */
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(source));
if (process.argv.includes('--edit')) {
    /** 修改前的源表备份。 */
    await fs.copyFile(source, fileURLToPath(new URL('商店表-before.xlsx', import.meta.url)));
    /** 当前正式装备表，只复制可随机投放的装备商品。 */
    const equipment = JSON.parse(await fs.readFile(new URL('../../assets/res/gameConfig/equipmentData.json', import.meta.url), 'utf8'));
    /** 槽位及商品表，字段顺序沿用原表。 */
    const slotSheet = workbook.worksheets.getItem('dailyShopSlotData');
    const goodsSheet = workbook.worksheets.getItem('shopGoodsPoolData');
    const matrix = goodsSheet.getRange('A1:G500').values;
    /** 保留现有商品编号，新增装备专池使用新编号。 */
    let goodsId = Math.max(...matrix.slice(3).filter(row => typeof row[0] === 'number').map(row => row[0]));
    let lastRow = matrix.findLastIndex(row => typeof row[0] === 'number') + 1;
    /** 新增装备专池行。 */
    const equipmentRows = matrix.slice(3).filter(row => row[1] === 100 && row[5] === 1 && equipment[row[2]] !== undefined)
        .map(row => [++goodsId, 300, ...row.slice(2)]);
    slotSheet.getRange('B4:B7').values = [[300], [300], [300], [300]];
    /** 恢复单件角色碎片，沿用原碎片权重40及允许重复规则。 */
    for (const itemId of [20001, 20002]) {
        const index = matrix.findIndex(row => row[1] === 100 && row[2] === itemId && row[3] === 1);
        if (index < 3) throw new Error(`缺少单件碎片商品: ${itemId}`);
        goodsSheet.getRange(`F${index + 1}`).values = [[1]];
    }
    goodsSheet.getRange(`A${lastRow + 1}:G${lastRow + equipmentRows.length}`).values = equipmentRows;
    /** 新增行延续原数据行样式。 */
    for (let row = lastRow + 1; row <= lastRow + equipmentRows.length; row++) {
        goodsSheet.getRange(`A${row}:G${row}`).copyFrom(goodsSheet.getRange(`A${lastRow}:G${lastRow}`), 'all');
        goodsSheet.getRange(`A${row}:G${row}`).values = [equipmentRows[row - lastRow - 1]];
    }
    /** 源表说明同步真实分类。 */
    const notes = workbook.worksheets.getItem('配置说明');
    for (const [address, value] of Object.entries({
        B4: '12槽：1～4装备池300；5～8全物品池100（含碎片）；9～12消耗品池200（不含碎片）。',
        B5: '装备池复制普通装备权重；全物品池保留装备20、道具80，角色碎片各40；消耗品池不含装备和碎片。',
        B11: '池300只出普通装备；池100含普通装备、角色碎片和消耗品；池200只出消耗品。',
        B12: '固定4个装备槽；全物品槽有机会抽到碎片，不保证每轮出现碎片。第5关灰装仍为系统赠品。',
    })) notes.getRange(address).values = [[value]];
    workbook.recalculate();
    console.log((await workbook.inspect({ kind: 'table', range: 'dailyShopSlotData!A1:D15', include: 'values', tableMaxRows: 15, tableMaxCols: 4 })).ndjson);
    console.log((await workbook.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!|#NULL!', options: { useRegex: true, maxResults: 20 } })).ndjson);
    /** 仅渲染修改区域和新增装备行。 */
    for (const [name, range] of [['dailyShopSlotData', 'A1:D15'], ['shopGoodsPoolData', `A${lastRow}:G${lastRow + 7}`], ['配置说明', 'A3:B12']]) {
        const preview = await workbook.render({ sheetName: name, range, scale: 1.2 });
        await fs.writeFile(new URL(`after-${name}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
    }
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(source);
    /** 保留源表原生导出属性，再调用项目正式导表器同步JSON。 */
    execFileSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe',
        ['-X', 'utf8', fileURLToPath(new URL('preserve-shop.py', import.meta.url))], { stdio: 'inherit' });
    execFileSync(process.execPath, [fileURLToPath(new URL('export-shop.cjs', import.meta.url))], { stdio: 'inherit' });
    console.log(`已同步12槽配置，新增装备专池${equipmentRows.length}条。`);
    process.exit(0);
}
console.log((await workbook.inspect({ kind: 'workbook,sheet,table', maxChars: 4500, tableMaxRows: 4, tableMaxCols: 8 })).ndjson);
/** 当前槽位及池字段，用于核对导表结构。 */
for (const name of ['dailyShopSlotData', 'shopGoodsPoolData', '配置说明']) {
    console.log((await workbook.inspect({ kind: 'table', range: `${name}!A1:H16`, include: 'values,formulas', maxChars: 4500, tableMaxRows: 16, tableMaxCols: 8 })).ndjson);
}
/** 修改前保留可视基线。 */
for (const name of ['dailyShopSlotData', 'shopGoodsPoolData']) {
    /** 当前工作表预览。 */
    const preview = await workbook.render({ sheetName: name, range: name === 'dailyShopSlotData' ? 'A1:D15' : 'A1:H10', scale: 1.5 });
    await fs.writeFile(new URL(`before-${name}.png`, import.meta.url), new Uint8Array(await preview.arrayBuffer()));
}
