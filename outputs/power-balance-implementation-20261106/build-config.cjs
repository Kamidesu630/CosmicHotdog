'use strict';
/** 原始配置和待应用变更文件。 */
const fs = require('node:fs');
/** 项目路径定位。 */
const path = require('node:path');
/** 数值边界验证。 */
const assert = require('node:assert/strict');
/** 项目根目录。 */
const root = path.resolve(__dirname, '../..');
/** 原配置按备份读取，保证重跑不会再次叠乘。 */
const originals = new Map();
/** 原文件只解析一次，避免二百关重复读盘。 */
const original = name => {
    if (!originals.has(name)) originals.set(name, JSON.parse(fs.readFileSync(path.join(__dirname, 'backup/assets/res/gameConfig', name + '.json'), 'utf8').replace(/^\uFEFF/, '')));
    return originals.get(name);
};
/** 最终经济计划及此前已经校准过的怪物耐久模板。 */
const economy = JSON.parse(fs.readFileSync(path.join(root, 'outputs/power-balance-preview-20261106/economicRecommendations.json'), 'utf8')).rows;
/** 已通过一级符箓至少两枚检查的怪物参考。 */
const template = JSON.parse(fs.readFileSync(path.join(root, 'outputs/power-balance-preview-20261106/estimate.json'), 'utf8')).results;
/** 地图逐字段补丁，不覆盖其他并行修改。 */
const mapUpdates = {};
/** 奖励池逐字段补丁。 */
const dropUpdates = {};
/** 供审查的基础怪物锚点。 */
const enemies = [];
/** 蜘蛛生命单调下限。 */
let lastSpiderHp = 0;
for (const row of economy) {
    /** 当前关卡的经济角色与历史耐久参考。 */
    const stage = row.stage, prior = template[stage - 1], reference = prior.players[1];
    /** 暴击期望仅用于离线估算输出强度，单枚硬门槛另算普通伤害。 */
    const offenseRatio = row.attack / reference.attack
        * (1 + row.critRate / 100 * row.critDamage / 100) / (1 + reference.critRate / 100 * reference.critDamage / 100);
    /** 该关一级符箓的普通命中，绿武增伤仅计算一次。 */
    const runeHit = row.attack * 0.85 * (stage > 10 ? 1.2 : 1) + row.monsterDamageBonus;
    /** 蜘蛛耐久兼顾旧耐久模板和新的经济属性，第一关精确两枚普通符箓。 */
    const normalHp = Math.max(lastSpiderHp, Math.floor(2 * runeHit), Math.floor(prior.normal.hp * offenseRatio));
    lastSpiderHp = normalHp;
    /** 当前关卡进度与代表护甲。 */
    const progress = (stage - 1) / 199, eliteArmor = Math.round(100 + progress * 200), bossArmor = Math.round(200 + progress * 500);
    /** 分类别有效命中容错，不把固定天赋减伤算成百分比。 */
    const rawAttack = (hits, boss) => Math.round(row.health / hits * (1 + row.armor / 1000)
        + (boss ? row.bossDamageReduction : row.monsterDamageReduction));
    /** 基础攻击和代表大型敌人生命。 */
    const normalAttack = rawAttack(12 - progress * 4, false), eliteAttack = rawAttack(6 - progress * 2, false), bossAttack = rawAttack(4 - progress, true);
    /** 精英与首领沿用已讨论的耐久目标，换入真实经济下的进攻属性。 */
    const eliteHp = Math.max(normalHp + 1, Math.round(prior.elite.hp * offenseRatio));
    /** 首领的基础生命。 */
    const bossHp = Math.max(eliteHp + 1, Math.round(prior.boss.hp * offenseRatio));
    /** 保留关卡全局倍率并显式抵消，避免指数数组再次叠加。 */
    const global = original('mapData')[stage].globalMultiplier;
    /** 普通、精英和首领独立基础倍率。 */
    const normal = [normalHp / 550 / global, normalAttack / 140 / global, (1 + progress * 0.5) / global, 1, 1];
    /** 鬼卷轴作为精英参考，其他物种保留自身基础比例。 */
    const elite = [eliteHp / 10000 / global, eliteAttack / 380 / global, eliteArmor / 100 / global, 1, 1];
    /** 鬼新娘作为首领参考。 */
    const boss = [bossHp / 180000 / global, bossAttack / 650 / global, bossArmor / 200 / global, 1, 1];
    mapUpdates[stage] = { recommendedPower: stage <= 10 ? row.recommendedPower : stage * 400,
        normalAttributeMultiplier: normal.map(value => Number(value.toPrecision(6))),
        eliteAttributeMultiplier: elite.map(value => Number(value.toPrecision(6))),
        bossAttributeMultiplier: boss.map(value => Number(value.toPrecision(6))),
        secondHalfMultiplier: [1.5, 1.5, 1, 1, 1.15], secondHalfEliteMultiplier: [1.5, 1.5, 1, 1, 1.15],
        secondHalfBossMultiplier: [1.5, 1.5, 1, 1, 1.15], secondHalfClusterWolfMultiplier: [1.5, 1.5, 1, 1, 1.15] };
    /** 旧表的生命经验覆盖如已存在，必须一并对齐新的半场规则。 */
    if (original('mapData')[stage].secondHalfNormalHealthExpMultiplier !== undefined) mapUpdates[stage].secondHalfNormalHealthExpMultiplier = [1.5, 1.15];
    if (original('mapData')[stage].secondHalfClusterHealthExpMultiplier !== undefined) mapUpdates[stage].secondHalfClusterHealthExpMultiplier = [1.5, 1.15];
    assert.ok(normalHp > runeHit, `一级符箓单枚秒杀蜘蛛：${stage}`);
    for (const values of [normal, elite, boss]) assert.ok(values.every(value => Number.isFinite(value) && value > 0));
    enemies.push({ stage, recommendedPower: row.recommendedPower, runeHit, normalHp, normalAttack, eliteHp, eliteAttack, bossHp, bossAttack });
}
/** 教程显式零推荐战力，运行时不参与战力差修正。 */
if (original('mapData')[0] !== undefined) mapUpdates[0] = { recommendedPower: 0 };
/** 最新逐关品质曲线，20、40、70关只开启新品级的小概率抽取。 */
const qualityWeights = require('./quality-weights.json');
for (const id of qualityWeights.map((values, index) => String(index + 1))) {
    mapUpdates[id].dropGroupId = Number(id);
    dropUpdates[id] = {
    ...original('globalDropData')[original('mapData')[id].dropGroupId],
    eliteAccessoryChance: 2, bossAccessoryChance: 3, eliteEquipmentChance: Number(id) < 5 ? 30 : 20, bossEquipmentChance: Number(id) === 1 ? 100 : Number(id) < 5 ? 50 : 30,
    eliteRewardWeights: [30, 30, 5, 30, 5], bossRewardWeights: [40, 0, 10, 40, 10],
    equipmentQualityWeights: qualityWeights[Number(id) - 1],
    };
}
assert.equal(mapUpdates[100].recommendedPower, 40000);
assert.equal(mapUpdates[200].recommendedPower, 80000);
assert.deepEqual(economy.slice(0, 4).map(row => row.recommendedPower), [200, 700, 800, 1200]);
/** 源表与运行配置共用同一份补丁。 */
fs.writeFileSync(path.join(__dirname, 'configuration-patch.json'), JSON.stringify({ mapUpdates, dropUpdates, enemies }, null, 2) + '\n', 'utf8');
if (process.argv.includes('--apply-json')) {
    for (const directory of ['assets/res/gameConfig', '配置表_程序/gameConfig']) for (const [name, updates] of [['mapData', mapUpdates], ['globalDropData', dropUpdates]]) {
        /** 各自保留原来与本需求无关的字段。 */
        const filename = path.join(root, directory, name + '.json');
        /** 当前文件的实际内容。 */
        const data = JSON.parse(fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, ''));
        for (const [id, values] of Object.entries(updates)) {
            if (data[id] === undefined) { assert.equal(id, '0'); continue; }
            Object.assign(data[id], values);
        }
        fs.writeFileSync(filename, JSON.stringify(data, null, 2) + '\n', 'utf8');
    }
}
console.log(`已生成${economy.length}关补丁；第一关蜘蛛生命${enemies[0].normalHp}；100关40000，200关80000。`);
