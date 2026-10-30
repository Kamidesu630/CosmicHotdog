/** 保留咒灵力现有描述，仅将数值替换为项目已有的动态占位符。 */
const fs = require('node:fs');
/** 工作目录、源表及五级描述。 */
const directory = 'outputs/rocket-dynamic-description';
const source = '配置表_程序/词条系统.xlsx';
const descriptions = [
    '连续发射{projectileCount*waveCountByLevel}发咒力飞弹，全部发射完毕后进入冷却',
    '飞弹数量提升{projectileCount*waveCountByLevel:changePercent}%',
    '飞弹爆炸范围提升{explosionRadiusByLevel:changePercent}%',
    '爆炸伤害提升{damageByLevel:changePercent}%，射击间隔缩短{waveInterval:reducePercent}%',
    '飞弹数量额外提升{projectileCount*waveCountByLevel:changePercent}%，爆炸范围提升{explosionRadiusByLevel:changePercent}%',
];
const tasks = [{ source, table: 'optionData', sheet: 'optionData',
    changes: descriptions.map((desc, index) => ({ id: 79 + index, fields: { desc } })) }];
fs.mkdirSync(`${directory}/before`, { recursive: true });
fs.copyFileSync(source, `${directory}/before/词条系统.xlsx`);
for (const root of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    fs.mkdirSync(`${directory}/before/${root}`, { recursive: true });
    fs.copyFileSync(`${root}/optionData.json`, `${directory}/before/${root}/optionData.json`);
}
fs.writeFileSync(`${directory}/plan.json`, JSON.stringify(tasks, null, 2), 'utf8');
