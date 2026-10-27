import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 最终保存的工作簿重新打开核验，不保存也不重新导表。 */
const output = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(output,'../..');
for(const [relative,name,range] of [['地图关卡表2.xlsx','mapData','A190:F203'],['地图波次/关卡191-200.xlsx','spawnWaveData199','A1:K8']]){
    /** 已交付源表及其真实单元格。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(root,'配置表_程序',relative)));
    const sheet = book.worksheets.getItem(name);
    if(name==='mapData'){
        const values = sheet.getRange('A1:X203').values;
        const formulas = sheet.getRange('P4:P203').formulas;
        for(let index=0;index<200;index++){
            assert.equal(values[index+3][0],index+1);
            assert.equal(values[index+3][1],1);
            assert.equal(values[index+3][23],index+1);
            assert.ok(formulas[index][0].includes(`B${index+4}`));
            assert.ok(formulas[index][0].includes(`X${index+4}`));
        }
        assert.equal(values[4][12],false);
    }
    /** 原编号公式和新增表无公式错误，中文预览重新渲染保存。 */
    console.log(relative,(await book.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!',options:{useRegex:true,maxResults:10},maxChars:1000})).ndjson);
    const preview = await book.render({sheetName:name,range,scale:1});
    await fs.writeFile(path.join(output,name==='mapData'?'final-map.png':'final-wave199.png'),new Uint8Array(await preview.arrayBuffer()));
}
/** 最终源JSON与已经通过数值检查的隔离导出完全一致。 */
const plan = JSON.parse(await fs.readFile(path.join(output,'plan.json'),'utf8'));
for(const name of Object.keys(plan.tables))assert.equal(await fs.readFile(path.join(root,'配置表_程序/gameConfig',name+'.json'),'utf8'),await fs.readFile(path.join(output,'generated-json',name+'.json'),'utf8'));
console.log('最终工作簿、200行编号公式、192份JSON一致性核验通过。');
