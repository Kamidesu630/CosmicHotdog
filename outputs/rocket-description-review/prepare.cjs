/** 以用户最新两份源表为准，将范围升级后移并调整四级伤害。 */
const fs = require('node:fs');
const path = require('node:path');
/** 本轮工作目录及最小单元格修改计划。 */
const directory = 'outputs/rocket-description-review';
const tasks = [
    { source: '配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx', sheet: 'rocketStorm', table: 'rocketStorm', changes: [
        { id: 10012, fields: { explosionRadiusByLevel: 25 } },
        { id: 10014, fields: { damage: 45 } },
        { id: 10015, fields: { damage: 45 } },
    ] },
    { source: '配置表_程序/词条系统.xlsx', sheet: 'optionData', table: 'optionData', changes: [
        { id: 81, fields: { desc: '飞弹爆炸范围提升100%' } },
        { id: 82, fields: { desc: '爆炸伤害提升50%，射击间隔缩短50%' } },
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
console.log('最新源表已备份，本轮只修改三个技能单元格和两条描述');
