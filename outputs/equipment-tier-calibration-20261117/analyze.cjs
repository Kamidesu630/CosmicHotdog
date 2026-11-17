'use strict';
/** 正式属性和评分入口，只做方案测算，不改游戏配置 */
const h=require('../../scripts/combatPowerTestHelpers.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {EquipmentData}=h.loadSource('assets/script/model/equipmentData.ts');
/** 当前等级上限与满级端点 */
const growth=h.readConfig('equipmentGrowthData');
const rows=h.readConfig('equipmentData');
const equipment=new EquipmentData(()=>rows,()=>{},g=>growth[g],h.calculatePower);
/** 下一品质比前一品质满级高5% */
const margin=1.05;
/** 所有正式装备的测算结果 */
const results=[];
for(const [id,row] of Object.entries(rows)){
    /** 该品质原满级真实属性与评分，作为不可上调的端点 */
    const maxLevel=growth[row.grade].maxLevel;
    const endAttrs=equipment.getItemAttributes({itemId:Number(id),enhanceLevel:maxLevel});
    const endPower=equipment.getItemPower({itemId:Number(id),enhanceLevel:maxLevel}).totalPower;
    const oldStart=equipment.getItemAttributes({itemId:Number(id),enhanceLevel:1});
    /** 前品质同基础值的满级属性预算 */
    const previous=row.grade===1?null:growth[row.grade-1];
    const previousAttrs=previous===null?null:endAttrs.map((attribute,index)=>({key:attribute.key,
        value:row.effectValue[index]*previous.attributeRate*Math.pow(1+previous.enhanceRate,previous.maxLevel-1)}));
    /** 当前方案初始属性和初始战力 */
    const startAttrs=previousAttrs===null?oldStart:previousAttrs.map(attribute=>({...attribute,value:attribute.value*margin}));
    const previousPower=previousAttrs===null?null:(h.calculatePower(Object.fromEntries(previousAttrs.map(a=>[a.key,a.value]))).totalPower+(previous.maxLevel-1)*10)*10;
    const startPower=previousPower===null?equipment.getItemPower({itemId:Number(id),enhanceLevel:1}).totalPower:Math.ceil(previousPower*margin/10)*10;
    assert.ok(startPower<endPower,`品质起点超出满级端点: ${id}`);
    /** 每个属性重算恒定复利率，使末级严格落回原值 */
    const rates=endAttrs.map((attribute,index)=>Math.pow(attribute.value/startAttrs[index].value,1/(maxLevel-1))-1);
    let lastPower=-1;
    for(let level=1;level<=maxLevel;level++){
        /** 当前等级的属性和相对强化进度 */
        const attrs=startAttrs.map((attribute,index)=>({...attribute,value:attribute.value*Math.pow(1+rates[index],level-1)}));
        const start=h.calculatePower(Object.fromEntries(startAttrs.map(a=>[a.key,a.value]))).attributePower;
        const end=h.calculatePower(Object.fromEntries(endAttrs.map(a=>[a.key,a.value]))).attributePower;
        const current=h.calculatePower(Object.fromEntries(attrs.map(a=>[a.key,a.value]))).attributePower;
        const progress=(current-start)/(end-start);
        const power=level===maxLevel?endPower:Math.round((startPower+(endPower-startPower)*progress)/10)*10;
        assert.ok(power>=lastPower&&power<=endPower,`战力曲线越界: ${id} ${level}`);
        lastPower=power;
        if(level===maxLevel)attrs.forEach((a,index)=>assert.ok(Math.abs(a.value-endAttrs[index].value)<1e-7));
    }
    if(previousAttrs!==null)startAttrs.forEach((a,index)=>assert.ok(a.value>previousAttrs[index].value));
    results.push({id:Number(id),name:row.name,type:row.itemType,grade:row.grade,startAttrs,endAttrs,previousPower,startPower,endPower,stepPercent:rates[0]*100});
}
fs.writeFileSync('outputs/equipment-tier-calibration-20261117/proposal.json',JSON.stringify(results,null,2),'utf8');
for(const type of ['weapon','necklace'])console.log(type,results.filter(r=>r.type===type).filter((r,i,a)=>a.findIndex(v=>v.grade===r.grade)===i).map(r=>({grade:r.grade,start:r.startPower,max:r.endPower,first:r.startAttrs[0].value,last:r.endAttrs[0].value,step:r.stepPercent})));
console.log('全部正式装备端点、品质初始衔接和逐级评分范围校验通过：'+results.length+'件。');
