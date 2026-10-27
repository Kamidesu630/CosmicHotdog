'use strict';
/** 用实际经济模拟产生的装备、天赋、星级和升级重建角色，对比既有关卡散件成长参照。 */
const fs=require('node:fs');
const path=require('node:path');
const {candidate}=require('./config.cjs');
const {environment,account,profiles,distribution}=require('./model.cjs');
const {growth,tier}=require('../level-rhythm-20261027/model.cjs');
const config=candidate();
const env=environment(config);
const build=growth.builds[1];
const rows=[];
/** 正式局外属性商店使用的效果类型，与CharacterAttributeState保持相同单位。 */
const operations={addAttackPct:['attack','ADD_PERCENT'],addArmorPct:['armor','ADD_PERCENT'],addMaxHpPct:['maxHp','ADD_PERCENT'],addCritRate:['critRate','FLAT'],addMoveSpeedPct:['moveSpeed','ADD_PERCENT'],addCooldownReducePct:['cooldownSpeed','ADD_PERCENT'],addSkillRangePct:['skillRange','ADD_PERCENT'],addExperiencePct:['expGain','ADD_PERCENT'],addGoldPct:['goldGain','ADD_PERCENT'],addHealthRegenPct:['hpRegen','ADD_PERCENT']};
operations.addDurationPct=['duration','ADD_PERCENT'];
operations.addPickupRadiusPct=['pickupRange','ADD_PERCENT'];
operations.addPickupRangePct=['pickupRange','ADD_PERCENT'];
operations.addProjectileCount=['projectileCount','FLAT'];
operations.addCritRatePct=['critRate','ADD_PERCENT'];
operations.addExpGainPct=['expGain','ADD_PERCENT'];
operations.addGoldGainPct=['goldGain','ADD_PERCENT'];
for(let trial=0;trial<120;trial++){
    const result=account(env,profiles.active,trial);
    for(const snap of result.snapshots){
        const reference=growth.player(tier(snap.stage),build);
        const actual=growth.player({...tier(snap.stage),star:snap.star,talent:snap.talent,upgrade:0},build);
        actual.state.setEquipment(snap.attributes);
        actual.state.begin('outGameUpgrade',2);
        for(const [id,level] of Object.entries(snap.upgradeLevels)){
            const shop=config.get('shopUpgradeData')[id];
            for(const effectId of shop.effectId){
                const effect=config.get('effectData')[effectId].effectKey;
                if(!Object.hasOwn(operations,effect))throw new Error(`成长模型缺少升级效果${effect}`);
                actual.state.add(...operations[effect],config.get(shop.upgradeTable)[level].value);
            }
        }
        actual.state.end();
        /** 两个账号使用同一构筑和同一伤害公式，只比较经济带来的局外成长差异。 */
        const actualDps=growth.output(actual,build,0,false).single;
        const referenceDps=growth.output(reference,build,0,false).single;
        const actualEhp=actual.state.get('maxHp')*(1+actual.state.get('armor')/100);
        const referenceEhp=reference.state.get('maxHp')*(1+reference.state.get('armor')/100);
        rows.push({stage:snap.stage,dpsRatio:actualDps/referenceDps,ehpRatio:actualEhp/referenceEhp,attack:actual.state.get('attack'),maxHp:actual.state.get('maxHp')});
    }
}
const report=[...new Set(rows.map(row=>row.stage))].map(stage=>({stage,...Object.fromEntries(['dpsRatio','ehpRatio','attack','maxHp'].map(key=>[key,distribution(rows.filter(row=>row.stage===stage).map(row=>row[key]))]))}));
fs.writeFileSync(path.join(__dirname,'growth-check.json'),JSON.stringify({samples:120,notes:'排除套装召唤；固定同一局内构筑；胜率仍是独立情景假设，不是实测',points:report},null,2)+'\n','utf8');
console.table(report.map(row=>({stage:row.stage,dpsP10:row.dpsRatio.p10.toFixed(2),dpsP50:row.dpsRatio.p50.toFixed(2),ehpP10:row.ehpRatio.p10.toFixed(2),ehpP50:row.ehpRatio.p50.toFixed(2)})));
