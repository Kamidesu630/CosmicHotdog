'use strict';
/** 汇总模拟分布，检查购买力、现金、材料和实际装备。 */
const results=require('./results.json');
for(const scenario of [...results.results,...results.baseline]){
    console.log(scenario.profile,scenario.samples);
    console.table(scenario.points.filter(row=>[1,20,40,80,150,200].includes(row.stage)).map(row=>({stage:row.stage,day:row.day.p50,power:row.powerCurrent.mean.toFixed(2),p10:row.powerCurrent.p10.toFixed(2),balance:Math.round(row.balance.mean),gear:row.allPartsAtTarget,seen:row.seenAllParts,enh:row.meanEnhance.mean.toFixed(1),mat:row.materials.p50,matSpent:row.materialsSpent.p50,star:row.star.p50,talent:row.talent.p50})));
}
