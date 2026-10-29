'use strict';
/** 正式导表器、暂存计划和断言依赖。 */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const XLSX=require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
const out=__dirname,root=path.resolve(out,'../..'),plan=JSON.parse(fs.readFileSync(path.join(out,'plan.json'),'utf8'));
const source=fs.readFileSync(path.join(root,'extensions/excel-to-json-plugin/src/main.ts'),'utf8');
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const convert=new Function('require','exports','console',compiled+'\nreturn processExcelData;')(name=>name==='xlsx'?XLSX:require(name),{},{log(){},error:console.error});
/** 所有正式导出通过后才允许调用独立同步步骤。 */
fs.mkdirSync(path.join(out,'exported'),{recursive:true});
let count=0;
for(const[file,names]of plan.workbooks){const book=XLSX.readFile(path.join(out,'authored',file));for(const name of names){const sheet=book.Sheets[name],actual=convert(XLSX.utils.sheet_to_json(sheet,{raw:false}),sheet.A1.v);assert.deepEqual(actual,plan.tables[name],file+':'+name);fs.writeFileSync(path.join(out,'exported',name+'.json'),JSON.stringify(actual,null,2)+'\n','utf8');count++;}}
console.log('正式导表与计划逐项一致：'+count+'张表。');
