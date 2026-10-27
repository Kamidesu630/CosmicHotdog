'use strict';
/** 读取本轮验证产物，输出人工复核需要的少量摘要。 */
const fs = require('node:fs');
const path = require('node:path');
const data = JSON.parse(fs.readFileSync(path.join(__dirname,'validation.json'),'utf8'));
console.table(data.combat.filter(row=>row.scenario==='正常散件').map(row=>({id:row.id,hp:row.hp,late:row.latePressure.toFixed(2),peak:row.peakPressure.toFixed(2),boss:row.bosses.map(boss=>boss.ttk.toFixed(0)).join('/'),elite:Math.max(0,...row.eliteSeconds.map(entry=>entry.ttk)).toFixed(0)})));
for(const row of data.economy) console.table(row.after.milestones.map((after,index)=>({games:row.games,sign:row.sign,id:after.id,gearBefore:row.before.milestones[index].allPartsAtTargetQuality,gearAfter:after.allPartsAtTargetQuality,materials:after.meanMaterials,star:after.meanStar,talent:after.meanTalent})));
console.log('boxes before/after',data.baseline.reduce((sum,row)=>sum+row.enemyBoxes,0),data.stages.reduce((sum,row)=>sum+row.enemyBoxes,0));
console.log('spawn counts',data.stages.filter(row=>[11,20,50,100,151,199,200].includes(row.id)).map(row=>[row.id,row.waves,row.ordinary,row.expectedLevel]));
console.log('发育与双Boss叠压',data.combat.filter(row=>row.scenario==='正常散件').map(row=>({id:row.id,maturity:row.maturityUpperBound,
    window:row.bosses.map(boss=>({spawn:boss.at,ttk:Math.round(boss.ttk),afterMaturity:row.maturityUpperBound===null?null:Math.round(row.bosses[0].available+row.bosses[0].at-Math.max(boss.at,row.maturityUpperBound))})),
    overlapHpRatio:row.twoBossSingleHitOverlap===null?null:row.twoBossSingleHitOverlap/row.hp})));
