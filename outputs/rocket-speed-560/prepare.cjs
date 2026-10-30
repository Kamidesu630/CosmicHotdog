/** 仅修改火箭飞行速度，保留源表内其他全部参数。 */
const fs = require('node:fs');
/** 当前工作目录与技能源表。 */
const directory = 'outputs/rocket-speed-560';
const source = '配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx';
const tasks = [{ source, table: 'rocketStorm', sheet: 'rocketStorm',
    changes: [2, 10011, 10012, 10013, 10014, 10015].map(id => ({ id, fields: { projectileFlySpeed: 560 } })) }];
fs.mkdirSync(`${directory}/before`, { recursive: true });
fs.copyFileSync(source, `${directory}/before/1001_咒灵力.xlsx`);
for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    fs.mkdirSync(`${directory}/before/${root}`, { recursive: true });
    fs.copyFileSync(`${root}/rocketStorm.json`, `${directory}/before/${root}/rocketStorm.json`);
}
fs.writeFileSync(`${directory}/plan.json`, JSON.stringify(tasks, null, 2), 'utf8');
