import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import {FileBlob,SpreadsheetFile} from '@oai/artifact-tool';
/** 本次备份、导出及交付目录。 */
const output=path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?=[A-Za-z]:)/,''));
/** 只移除普通阴司五件及蓝紫橙武器。 */
const removed=new Set([614,35001,646,678,694,...[30021,30031,30041].flatMap(first=>Array.from({length:5},(_,index)=>first+index))]);
/** 保存每项明确变更，供原生部件保留与独立核对。 */
const changes=[];
await fs.mkdir(output+'/artifact',{recursive:true});
for(const file of ['物品表.xlsx','商店表.xlsx']) {
    /** 每份工作簿均从本轮备份读取。 */
    const book=await SpreadsheetFile.importXlsx(await FileBlob.load(output+'/backup/'+file));
    /** 按单元格记录变更，不调整原行号和样式。 */
    function write(name,address,value) {
        book.worksheets.getItem(name).getRange(address).values=[[value]];
        changes.push({file,sheet:name,address,value});
    }
    /** 清空已移除记录的内容，保留原有行样式和其他记录位置。 */
    function removeRows(name,predicate) {
        const sheet=book.worksheets.getItem(name);
        const rows=sheet.getUsedRange().values;
        for(let index=3;index<rows.length;index++) if(predicate(rows[index])) {
            for(let col=0;col<rows[index].length;col++) if(rows[index][col]!==null&&rows[index][col]!==undefined) {
                write(name,String.fromCharCode(65+col)+(index+1),null);
            }
        }
    }
    if(file==='物品表.xlsx') {
        /** 从普通版读取图标，逐部位交给专属赠品，保留赠品其他字段。 */
        const rows=book.worksheets.getItem('equipmentData').getUsedRange().values;
        for(const [oldId,newId] of [[614,40001],[35001,40002],[646,40003],[678,40004],[694,40005]]) {
            const oldRow=rows.find(row=>row[0]===oldId);
            const index=rows.findIndex(row=>row[0]===newId);
            assert.ok(oldRow&&index>=3,'装备映射必须完整');
            write('equipmentData','D'+(index+1),oldRow[3]);
        }
        removeRows('equipmentData',row=>removed.has(row[0]));
        removeRows('equipmentSetData',row=>row[1]==='underworldSet');
        write('套装配置说明','B2','普通防具保留15个主题共75件；武器仅保留灰色、绿色共10把；另有5件系统赠送专属紫装。');
        write('套装配置说明','B3','普通套装按各自setKey独立计数；阴司仅保留underworldGrowth五件系统赠送版，普通版已移除。');
        write('套装配置说明','B10','阴司仅保留系统赠送五件套，按2/4/5件生效；每30秒1名/20秒1名/20秒2名，寿命20秒。');
        write('武器配置说明','B2','5类武器×灰色、绿色2品质=10把，武器独立，不属于套装。');
        write('武器配置说明','B4','当前保留灰30001～30005、绿30011～30015；蓝30021～30025、紫30031～30035、橙30041～30045暂时移除，编号预留。');
        write('武器配置说明','B6','蓝、紫、橙品质武器暂时移除，对应商店随机池条目同步清理；其他部位的品质成长配置保留。');
    } else {
        removeRows('shopGoodsPoolData',row=>removed.has(row[2]));
    }
    book.recalculate();
    for(const [name,range] of file==='物品表.xlsx'?[['equipmentData','A115:M119'],['equipmentSetData','A16:H20'],['武器配置说明','A1:B6']]:[['shopGoodsPoolData','A134:G148']]) {
        const preview=await book.render({sheetName:name,range,scale:1});
        await fs.writeFile(output+'/after-'+name+'.png',new Uint8Array(await preview.arrayBuffer()));
    }
    await (await SpreadsheetFile.exportXlsx(book)).save(output+'/artifact/'+file);
}
await fs.writeFile(output+'/changes.json',JSON.stringify(changes,null,2),'utf8');
console.log('工具已完成目标编辑，单元格变更数：'+changes.length);
