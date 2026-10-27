import fs from 'node:fs/promises';
import {FileBlob,SpreadsheetFile} from '@oai/artifact-tool';
/** 正式配置目录与只读预览文件。 */
const root = process.cwd();
const output = root + '/outputs/equipment-dedup-20261027';
for (const [file, targets] of [['物品表.xlsx', [['equipmentData','A112:M119'],['equipmentSetData','A16:H20'],['套装配置说明','A1:H30'],['武器配置说明','A1:H30']]], ['商店表.xlsx',[['shopGoodsPoolData','A1:G6']]]]) {
    /** 导入当前正式表，记录完整值矩阵供独立核验。 */
    const book = await SpreadsheetFile.importXlsx(await FileBlob.load(root+'/配置表_程序/'+file));
    const tables = {};
    for(let index=0; index<book.worksheets.items.length; index++) {
        /** 当前工作表数据。 */
        const sheet = book.worksheets.getItemAt(index);
        tables[sheet.name] = sheet.getUsedRange().values;
    }
    await fs.writeFile(output+'/'+file+'.before.json',JSON.stringify(tables,null,2),'utf8');
    for(const [name,range] of targets) {
        console.log(file, name, (await book.inspect({kind:'table',range:name+'!'+range,include:'values,formulas',maxChars:5000,tableMaxRows:30,tableMaxCols:13})).ndjson);
        if(name==='equipmentData'||name==='shopGoodsPoolData') {
            /** 查看改动区域现有布局。 */
            const preview=await book.render({sheetName:name,range,scale:1});
            await fs.writeFile(output+'/before-'+name+'.png',new Uint8Array(await preview.arrayBuffer()));
        }
    }
}
