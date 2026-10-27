/** 仅为本轮新增的运行变量补充中文用途注释，不改业务表达式。 */
const fs = require('node:fs');
const cp = require('node:child_process');
const comments = { complete: '当前拾取生命周期的唯一完成回调。', finalGold: '先按单件计算收益，再合计本批勾玉。', key: '保留来源与倍率的奖励聚合键。', previous: '已有的同类奖励批次。', position: '存档记录的原始世界坐标。', item: '本批奖励对应的正式物品运行时。', data: '当前操作的初始化参数。', reward: '待处理节点尚未领取的奖励。', reserved: '对象池回收后保留的同类奖励。', phase: '当前波次所属的十段节奏索引。', units: '单位类型配置，用于仅调整普通怪预算。', finalExp: '逐件取整后合计的经验，保持原有收益语义。', shieldDamage: '最低有效伤害规则处理后的护盾吸收量。', readyAt: '暂停不推进的传送完成时刻。', teleport: '仓库中可供本局使用的传送符箓。', current: '背包中已有的同类传送符箓条目。', enhancementPower: '强化评价补偿，不进入实际战斗属性。', claimed: '旧存档已领取的签到天数。', equipmentIds: '本次兼容迁移应补发的专属装备编号。', count: '本次使用前的道具库存数量。' };
const additions = new Map();
let file = '', line = 0;
for (const entry of cp.execFileSync('git', ['diff', '--unified=0', '--', 'assets/script'], { encoding: 'utf8', stdio: ['ignore','pipe','ignore'] }).split('\n')) {
    if (entry.startsWith('+++ b/')) file = entry.slice(6);
    else if (entry.startsWith('@@')) line = Number(entry.match(/\+(\d+)/)[1]) - 1;
    else if (entry.startsWith('+')) {
        line++;
        const match = entry.match(/^\+(\s*)(?:const|let) (\w+)/);
        if (match) {
            const lines = fs.readFileSync(file, 'utf8').split('\n');
            if (!/[\u4e00-\u9fff].*(\*\/|。|；)/.test(lines[line - 2])) {
                if (!Object.hasOwn(comments, match[2])) throw new Error('缺少用途说明：' + match[2]);
                if (!additions.has(file)) additions.set(file, []);
                additions.get(file).push({ line: line - 1, comment: match[1] + '/** ' + comments[match[2]] + ' */' });
            }
        }
    } else if (!entry.startsWith('-') && !entry.startsWith('\\')) line++;
}
for (const [name, rows] of additions) {
    const lines = fs.readFileSync(name, 'utf8').split('\n');
    for (const row of rows.sort((a,b) => b.line-a.line)) lines.splice(row.line, 0, row.comment);
    fs.writeFileSync(name, lines.join('\n'), 'utf8');
}
console.log('补充变量用途说明：' + [...additions.values()].reduce((n, rows) => n + rows.length, 0));
