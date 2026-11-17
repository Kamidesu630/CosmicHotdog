const fs=require('node:fs');
const cp=require('node:child_process');
/** 原版本评分方法，按方法边界恢复，保留浮点强化和武器系统 */
const original=cp.execFileSync('git',['show','HEAD:assets/script/model/equipmentData.ts'],{encoding:'utf8'});
const file='assets/script/model/equipmentData.ts';
let source=fs.readFileSync(file,'utf8').replace(/^\uFEFF/,'');
const start=original.indexOf('    public getCombat(heroId: number) {');
const end=original.indexOf('    /** 查询单件装备战力及属性贡献明细 */',start);
const currentStart=source.indexOf('    public getCombat(heroId: number) {');
const currentEnd=source.indexOf('    /** 查询单件装备战力及属性贡献明细 */',currentStart);
if([start,end,currentStart,currentEnd].some(index=>index<0))throw new Error('装备合计评分方法边界缺失');
source=source.slice(0,currentStart)+original.slice(start,end)+source.slice(currentEnd);
const powerStart=original.indexOf('    private calculateInstancePower(');
const powerEnd=original.indexOf('    /** 校验角色编号 */',powerStart);
const currentPowerStart=source.indexOf('    private calculateInstancePower(');
const currentPowerEnd=source.indexOf('    /** 校验角色编号 */',currentPowerStart);
if([powerStart,powerEnd,currentPowerStart,currentPowerEnd].some(index=>index<0))throw new Error('单件评分方法边界缺失');
source=source.slice(0,currentPowerStart)+original.slice(powerStart,powerEnd)+source.slice(currentPowerEnd);
source=source.replace(/\/\*\* 强化属性增量评分倍率[^\n]*\*\/\r?\nconst ENHANCE_ATTRIBUTE_POWER_RATE = 8\.57218;\r?\n/,'');
fs.writeFileSync(file,source,'utf8');
/** 角色评分文件仅有本轮评分调整，恢复原内容 */
fs.writeFileSync('assets/script/game/entity/hero/heroDataSystem.ts',cp.execFileSync('git',['show','HEAD:assets/script/game/entity/hero/heroDataSystem.ts']));
