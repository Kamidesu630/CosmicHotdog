import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
import fs from 'node:fs/promises';
import JSZip from 'jszip';
import assert from 'node:assert/strict';
/** 保留原配置工作簿全部原生结构，只同步五处道具说明。 */
const sourcePath = '配置表_程序/物品表.xlsx';
const outputDir = 'outputs/equipment-v3-20261105';
const originalBytes = await fs.readFile(sourcePath);
const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(sourcePath));
const sheet = workbook.worksheets.getItem('consumableData');
const originals = sheet.getRange('A1:V15').values;
/** 变更前保留源表和原说明区域预览。 */
await fs.writeFile(`${outputDir}/物品表.before.xlsx`, originalBytes);
const before = await workbook.render({sheetName:'consumableData', range:'B8:D14', scale:1, format:'png'});
await fs.writeFile(`${outputDir}/items-before.png`, new Uint8Array(await before.arrayBuffer()));
/** 修改单元格与运行时编号一一对应。 */
const cells = [['D9', 20006], ['D11', 20008], ['D12', 20009], ['D13', 20010], ['D14', 20011]];
const replacements = [];
for (const [address, itemId] of cells) {
    const previous = sheet.getRange(address).values[0][0];
    const value = previous.replace('下一局游戏', '本局游戏').replace('下局游戏', '本局游戏');
    assert.notEqual(previous, value);
    sheet.getRange(address).values = [[value]];
    replacements.push({address, itemId, previous, value});
}
workbook.recalculate();
console.log((await workbook.inspect({kind:'region',sheetId:'consumableData',range:'B9:D14',maxChars:2200})).ndjson);
console.log((await workbook.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?',options:{useRegex:true,maxResults:20},maxChars:1500})).ndjson);
const after = await workbook.render({sheetName:'consumableData', range:'B8:D14', scale:1, format:'png'});
await fs.writeFile(`${outputDir}/items-after.png`, new Uint8Array(await after.arrayBuffer()));
const artifactOutput = await SpreadsheetFile.exportXlsx(workbook);
await artifactOutput.save(`${outputDir}/物品表.artifact.xlsx`);
/** 将工具生成并核对的五个文本值写回原ZIP，其他XML、样式及原生功能字节保持一致。 */
const zip = await JSZip.loadAsync(originalBytes);
const changedParts = [];
let changeCount = 0;
for (const entry of Object.values(zip.files)) {
    if (entry.dir || !entry.name.endsWith('.xml')) continue;
    let xml = await entry.async('string');
    const previousXml = xml;
    xml = xml.replace(/下一局游戏|下局游戏/g, () => {
        changeCount++;
        return '本局游戏';
    });
    if (xml !== previousXml) { zip.file(entry.name, xml); changedParts.push(entry.name); }
}
assert.equal(changeCount, 5);
const finalPath = `${outputDir}/物品表.xlsx`;
await fs.writeFile(finalPath, await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE'}));
/** 再导入最终文件验证每个目标文本及所有非目标表格值。 */
const verified = await SpreadsheetFile.importXlsx(await FileBlob.load(finalPath));
const verifiedSheet = verified.worksheets.getItem('consumableData');
const expected = originals.map(row => [...row]);
for (const change of replacements) expected[Number(change.address.slice(1)) - 1][3] = change.value;
assert.deepEqual(verifiedSheet.getRange('A1:V15').values, expected);
const originalZip = await JSZip.loadAsync(originalBytes);
const finalZip = await JSZip.loadAsync(await fs.readFile(finalPath));
for (const name of Object.keys(originalZip.files)) {
    if (originalZip.files[name].dir || changedParts.includes(name)) continue;
    assert.deepEqual(await finalZip.file(name).async('nodebuffer'), await originalZip.file(name).async('nodebuffer'));
}
/** JSON配置源与运行时保持相同文案，数值、编号与字段全部不变。 */
for (const file of ['配置表_程序/gameConfig/consumableData.json', 'assets/res/gameConfig/consumableData.json']) {
    let text = await fs.readFile(file, 'utf8');
    for (const change of replacements) {
        assert.ok(text.includes(change.previous), 'JSON源说明不匹配：' + file);
        text = text.replaceAll(change.previous, change.value);
    }
    await fs.writeFile(file, text, 'utf8');
}
await fs.copyFile(finalPath, sourcePath);
await fs.writeFile(`${outputDir}/items-changes.json`, JSON.stringify({changedParts,replacements},null,2), 'utf8');
console.log(JSON.stringify({changedParts,changedCells:replacements.length,sourcePath}));
