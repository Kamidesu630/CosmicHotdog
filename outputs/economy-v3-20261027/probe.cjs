'use strict';
/** 查看典型账号实际装备、强化与费用，避免只看购买力指标。 */
const {candidate}=require('./config.cjs');
const {environment,account,profiles}=require('./model.cjs');
const env=environment(candidate());
for(let index=0;index<3;index++){
    const result=account(env,profiles.active,index);
    for(const row of result.snapshots.filter(row=>[20,40,80,100,150,200].includes(row.stage)))console.log(index,row.stage,JSON.stringify({grades:row.grades,enhances:row.enhances,spent:row.ledger.spent,income:row.ledger.income,balance:row.balance,budget:row.purchaseBudget,purchases:row.purchases}));
}
