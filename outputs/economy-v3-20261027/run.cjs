'use strict';
/** 固定种子批量模拟及配置计划导出。 */
const fs=require('node:fs');
const path=require('node:path');
const {candidate,base}=require('./config.cjs');
const {simulate,profiles}=require('./model.cjs');
/** 较大样本用于主验收，其他情景单独报告，不混成一个平均值。 */
const config=candidate();
const report={seed:20261027,results:[],baseline:[],prices:config.prices,anchors:config.anchors};
for(const name of Object.keys(profiles)){
    const samples=name==='active'?1200:500;
    console.log(`开始${profiles[name].name}：${samples}个账号`);
    report.results.push(simulate(config,name,samples));
    fs.writeFileSync(path.join(__dirname,'results.json'),JSON.stringify(report,null,2)+'\n','utf8');
    console.log(`已完成${profiles[name].name}`);
}
for(const name of ['active','ads']){
    console.log(`旧配置对照：${profiles[name].name}`);
    report.baseline.push(simulate({get:base,legacyCat:true},name,300));
}
fs.writeFileSync(path.join(__dirname,'results.json'),JSON.stringify(report,null,2)+'\n','utf8');
fs.writeFileSync(path.join(__dirname,'plan.json'),JSON.stringify({tables:config.tables,prices:config.prices,anchors:config.anchors},null,2)+'\n','utf8');
console.table(report.results[0].points.map(row=>({stage:row.stage,pricePower:row.powerCurrent.mean.toFixed(2),nextPower:row.powerNext.mean.toFixed(2),balance:Math.round(row.balance.mean),income:Math.round(row.totalIncome.mean)})));
