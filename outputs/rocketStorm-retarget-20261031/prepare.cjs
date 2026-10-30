/** 保存用户当前源表和配置，仅规划本次行为说明的修改。 */
const fs = require('node:fs');
const path = require('node:path');
/** 本次工作目录与源表说明模板。 */
const directory = 'outputs/rocketStorm-retarget-20261031';
const description = '连续向当前目标发射咒力飞弹，目标死亡后切换目标，打完本轮全部波次后进入冷却。';
const tasks = [
    { source: '配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx', table: 'rocketStorm', sheet: 'rocketStorm',
        changes: [1, 2, 3, 4, 5].map(level => ({ id: 10010 + level, fields: { desc: description } })) },
    { source: '配置表_程序/词条系统.xlsx', table: 'optionData', sheet: 'optionData', changes: [
        { id: 79, fields: { desc: '连续发射{projectileCount*waveCountByLevel}发咒力飞弹，目标死亡后切换目标，全部发射完毕后进入冷却' } },
        { id: 80, fields: { desc: '咒力飞弹数量提升{projectileCount*waveCountByLevel:changePercent}%，波次间隔缩短{waveInterval:reducePercent}%，爆炸范围提升{explosionRadiusByLevel:changePercent}%' } },
        { id: 81, fields: { desc: '本轮全部发射完毕后的冷却缩短{cooldownByLevel:reducePercent}%' } },
        { id: 82, fields: { desc: '咒力飞弹爆炸伤害提升{damageByLevel:changePercent}%' } },
        { id: 83, fields: { desc: '额外增加{projectileCount*waveCountByLevel:delta}发飞弹，波次间隔缩短{waveInterval:reducePercent}%，爆炸范围提升{explosionRadiusByLevel:changePercent}%' } },
    ] },
];
fs.mkdirSync(`${directory}/before`, { recursive: true });
for (const task of tasks) {
    fs.copyFileSync(task.source, `${directory}/before/${path.basename(task.source)}`);
    for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
        const target = `${directory}/before/${root}`;
        fs.mkdirSync(target, { recursive: true });
        fs.copyFileSync(`${root}/${task.table}.json`, `${target}/${task.table}.json`);
    }
}
fs.writeFileSync(`${directory}/plan.json`, JSON.stringify(tasks, null, 2), 'utf8');
console.log('两份源表与当前配置已备份，本轮只修改描述');
