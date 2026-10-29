'use strict';
/** 受占用源表关闭后执行最后同步，先检查并发修改再覆盖。 */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),ts=require('typescript');
const XLSX=require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
const out=__dirname,root=path.resolve(out,'../..'),plan=JSON.parse(fs.readFileSync(path.join(out,'plan.json'),'utf8'));
const pending=JSON.parse(fs.readFileSync(path.join(out,'pending-workbooks.json'),'utf8'));
/** 防止覆盖用户在处理占用期间新保存的改动。 */
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for(const file of pending){
const target=path.join(root,'配置表_程序',file),backup=path.join(out,'backup-workbooks',file),authored=path.join(out,'authored',file);
if(hash(target)!==hash(backup)&&hash(target)!==hash(authored))throw new Error('源表有后续修改，需要先合并：'+file);
fs.copyFileSync(authored,target);
}
/** 完成后重新验证真实源表，而不是只验证暂存副本。 */
const source=fs.readFileSync(path.join(root,'extensions/excel-to-json-plugin/src/main.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const convert=new Function('require','exports','console',compiled+'\nreturn processExcelData;')(name=>name==='xlsx'?XLSX:require(name),{},{log(){},error:console.error});
let count=0;
for(const[file,names]of plan.workbooks){const book=XLSX.readFile(path.join(root,'配置表_程序',file));for(const name of names){const sheet=book.Sheets[name],actual=convert(XLSX.utils.sheet_to_json(sheet,{raw:false}),sheet.A1.v);assert.deepEqual(actual,plan.tables[name],file+':'+name);for(const directory of ['assets/res/gameConfig','配置表_程序/gameConfig'])assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,directory,name+'.json'),'utf8')),actual);count++;}}
fs.writeFileSync(path.join(out,'pending-workbooks.json'),'[]\n','utf8');
console.log(count+'张表的真实Excel、源JSON和运行JSON全部一致。');
