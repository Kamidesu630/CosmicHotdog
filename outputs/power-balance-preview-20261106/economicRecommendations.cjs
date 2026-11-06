'use strict';
/** 文件读取和推算报告输出。 */
const fs = require('node:fs');
/** 项目路径定位。 */
const path = require('node:path');
/** 账本和目标边界检查。 */
const assert = require('node:assert/strict');
/** 正式纯模块加载与评分。 */
const { loadSource, calculatePower } = require('../../scripts/combatPowerTestHelpers.cjs');
/** 正式装备成长与费用计算。 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 正式天赋价格与累计效果。 */
const { TalentData } = loadSource('assets/script/model/talentData.ts');
/** 正式角色属性快照。 */
const { buildHeroPowerSnapshot } = loadSource('assets/script/model/heroPowerSnapshot.ts');
/** 正式套装效果。 */
const { resolveEquipmentSets, getEquipmentSetAttributeEffects } = loadSource('assets/script/model/equipmentSetRuntime.ts');
/** 正式星级效果。 */
const { getHeroStarEffects } = loadSource('assets/script/cfg/heroStarGrowthData.ts');
/** 正式精英和首领固定勾玉规则。 */
const { getEnemyJadeReward } = loadSource('assets/script/model/balanceProgression.ts');
/** 项目目录。 */
const root = path.resolve(__dirname, '../..');
/** 原始配置与解析结果。 */
const sources = new Map(), tables = new Map();
/** 当前配置读取入口。 */
function table(name) {
    if (!tables.has(name)) {
        /** 读取时保留原文，最后验证没有写回配置。 */
        const source = fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8');
        sources.set(name, source);
        tables.set(name, JSON.parse(source.replace(/^\uFEFF/, '')));
    }
    return tables.get(name);
}
/** 上轮确认的装备到达与目标强化进度，只读取其装备计划，不沿用预设天赋等级。 */
const plans = JSON.parse(fs.readFileSync(path.join(__dirname, 'recommendations.json'), 'utf8')).rows;
/** 霍燃燃基础属性。 */
const hero = table('heroData')[2];
/** 正式快照的基础值。 */
const base = { attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health, moveSpeed: hero.speed,
    critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius };
/** 扣除裸装后计入养成评分。 */
const nakedPower = calculatePower(buildHeroPowerSnapshot(base,
    { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 }, []).powerAttributes).totalPower;
/** 仅在内存内变化的勾玉账本。 */
const ledger = { cash: table('gameRules')[1].defaultGold, income: table('gameRules')[1].defaultGold, equipmentSpent: 0, talentSpent: 0 };
/** 正式装备系统，回调不保存用户存档。 */
const equipment = new EquipmentData(() => table('equipmentData'), () => {}, grade => table('equipmentGrowthData')[grade], calculatePower);
/** 正式天赋系统，用完装备优先支出后的可用余额。 */
const talent = new TalentData(() => table('talentData'), price => { ledger.cash -= price; ledger.talentSpent += price; }, () => ledger.cash);
talent.restore(0);
equipment.addItem(30001);
equipment.equip(2, equipment.getWarehouseInstances()[0].uid);
/** 各部位当前养成候选实例，换品质必须从一级重新支付强化费用。 */
const targets = new Map();
/** 装备槽位顺序与正式装备类一致。 */
const slotTypes = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];
/** 本轮模拟的每日收入与支出。 */
const days = [];
/** 逐关实际成长参考。 */
const rows = [];
/** 周常周期记录。 */
let week = null;
/** 入账不包含未来收入，账本始终非负。 */
function receive(amount) { ledger.cash += amount; ledger.income += amount; }
/** 以当前真实装备、天赋和计划星级构建角色评分。 */
function snapshot(stage) {
    /** 升阶沿用上一版档位，碎片不折算为勾玉。 */
    const star = Math.floor(stage / 40);
    /** 当前评分属性来源。 */
    const effects = [...talent.effects, ...getHeroStarEffects(table('heroStarGrowthData'), hero.starGrowthGroupId, star)];
    /** 与正式预览一致的最终属性。 */
    const attributes = buildHeroPowerSnapshot(base, equipment.getHeroAttributes(2), [...effects,
        ...getEquipmentSetAttributeEffects(resolveEquipmentSets(equipment, 2, table('equipmentSetData')))]);
    /** 战力按最新规则排除套装，真实攻击和生命仍保留套装。 */
    const powerAttributes = buildHeroPowerSnapshot(base, equipment.getHeroAttributes(2), effects).powerAttributes;
    /** 已购买强化评价和升阶评价分。 */
    const progression = equipment.getSlotInstances(2).reduce((sum, item) => sum + (item === null ? 0 : (item.enhanceLevel - 1) * 10), 0) + star * 100;
    return { star, power: (Math.round(calculatePower(powerAttributes).attributePower + progression) - nakedPower) * 10,
        attack: attributes.attack, health: attributes.health, armor: attributes.powerAttributes.armor,
        critRate: attributes.powerAttributes.critRate, critDamage: attributes.powerAttributes.critDamage + hero.baseCritDamage,
        monsterDamageBonus: talent.totals.monsterDamageBonus, bossDamageBonus: talent.totals.bossDamageBonus,
        monsterDamageReduction: talent.totals.monsterDamageReduction, bossDamageReduction: talent.totals.bossDamageReduction };
}
/** 计划获得的装备不收购置费；来源仍为已确认的掉落基准，而非声称随机必得。 */
function updateTargets(stage) {
    /** 当前关卡的目标装备。 */
    const plan = plans[stage - 1];
    /** 武器与已解锁的五个非武器部位。 */
    const items = [{ type: 'weapon', grade: plan.weaponGrade, level: plan.weaponLevel }, ...plan.armor];
    for (const item of items) {
        /** 当前部位已经存在的养成候选。 */
        const previous = targets.get(item.type);
        if (previous !== undefined && previous.grade === item.grade) { previous.level = item.level; continue; }
        /** 标准套装在当前品质的真实装备配置。 */
        const entry = Object.entries(table('equipmentData')).find(([, row]) => row.itemType === item.type && row.grade === item.grade && row.growthRates === undefined);
        assert.ok(entry, `缺少标准装备：${item.type}/${item.grade}`);
        /** 初始白武沿用已存在的实例，其余新装备从一级创建。 */
        const current = equipment.getSlotInstances(2)[slotTypes.indexOf(item.type)];
        let uid;
        if (current !== null && current.itemId === Number(entry[0])) uid = current.uid;
        else uid = equipment.addItem(Number(entry[0]))[0].uid;
        targets.set(item.type, { ...item, uid, itemId: Number(entry[0]) });
    }
}
/** 优先强化装备；资金不足时保留未完成目标，不借用未来收入。 */
function upgradeEquipment(stage) {
    for (const target of targets.values()) {
        while (equipment.getInstance(target.uid).enhanceLevel < target.level) {
            /** 使用正式费用函数，保留当前取整规则。 */
            const cost = equipment.getEnhanceCost(target.uid);
            assert.ok(cost !== null);
            if (ledger.cash < cost) break;
            assert.equal(equipment.enhance(target.uid, ledger.cash, price => { ledger.cash -= price; ledger.equipmentSpent += price; }), 'SUCCESS');
        }
        /** 当前穿戴实例；未解锁空槽属于正常业务状态。 */
        const current = equipment.getSlotInstances(2)[slotTypes.indexOf(target.type)];
        if (current !== null && current.uid === target.uid) continue;
        /** 新品强化到足够强再替换，避免高品质一级装备导致角色评分下降。 */
        const before = snapshot(stage).power;
        equipment.equip(2, target.uid);
        if (current !== null && snapshot(stage).power < before) equipment.equip(2, current.uid);
    }
}
/** 主波次收入与保守任务计数；支线、重复首领支援和随机宝箱收益不混入固定收入。 */
function stageIncome(stage) {
    /** 当前地图和怪物基础配置。 */
    const map = table('mapData')[stage], units = table('unitData');
    /** 当前关卡的任务和掉落计数。 */
    let ordinary = 0, elites = 0, bosses = 0;
    for (const wave of Object.values(table(map.spawnWave))) for (let index = 0; index < wave.enemyId.length; index++) {
        /** 群数已包含的总预算。 */
        const count = wave.count[index] * Math.max(1, wave.clusterWave);
        /** 当前物种类别。 */
        const type = units[wave.enemyId[index]].unitType;
        if (type === 'enemy') ordinary += count;
        if (type === 'elites') elites += count;
        if (type === 'boss') bosses += count;
    }
    return { clear: map.rewardNum[map.reward.indexOf(501)], monster: elites * getEnemyJadeReward(stage, false) + bosses * getEnemyJadeReward(stage, true),
        kills: Math.floor(ordinary * 0.7) + elites + bosses, bosses, chests: elites + bosses };
}
/** 给定观测计数下，可完成的活跃任务点数。 */
function points(type, observed) {
    /** 按原配置任务顺序处理前置关系。 */
    const tasks = Object.values(table('taskData')).filter(row => row.taskType === type).sort((left, right) => left.sortOrder - right.sortOrder);
    /** 已完成任务和可领取活跃点。 */
    const finished = new Set();
    let total = 0;
    for (const task of tasks) {
        /** 本任务对应的明确观测值。 */
        const count = task.eventKey === 'dailyLogin' ? observed.login : task.eventKey === 'clearStage' ? observed.clears
            : task.eventKey === 'killEnemy' ? (task.target === 'enemy_boss' ? observed.bosses : observed.kills)
                : task.eventKey === 'openChest' ? observed.chests : task.eventKey === 'equipEnhance' ? observed.enhances : 0;
        if (count >= task.value && (task.preTaskId === 0 || finished.has(task.preTaskId))) { finished.add(task.taskId); total += task.activityPoint; }
    }
    return total;
}
/** 领取尚未领取的活跃档位；本次只将勾玉计入货币。 */
function activityGold(type, point, claimed) {
    /** 本次新增的活跃勾玉。 */
    let gold = 0;
    for (const row of Object.values(table('taskActivityRewardData')).filter(item => item.activityType === type)) {
        if (point < row.requiredPoint || claimed.has(row.tier)) continue;
        claimed.add(row.tier);
        /** 勾玉所在奖励下标。 */
        const index = row.rewardIds.indexOf(501);
        if (index >= 0) gold += row.rewardCounts[index];
    }
    return gold;
}
for (let day = 1; day <= 20; day++) {
    /** 本项目当前日期起算，使用周一自然周刷新周常。 */
    const date = new Date(Date.UTC(2026, 10, 6 + day - 1));
    /** 当前日期对应的周一序号。 */
    const weekKey = Math.floor(date.getTime() / 86400000) - (date.getUTCDay() + 6) % 7;
    if (week === null || week.key !== weekKey) week = { key: weekKey, login: 0, clears: 0, kills: 0, bosses: 0, chests: 0, enhances: 0, claimed: new Set() };
    week.login++;
    /** 本日账本期初数。 */
    const opening = { ...ledger };
    /** 当日可观测任务数。 */
    const observed = { login: 1, clears: 0, kills: 0, bosses: 0, chests: 0, enhances: 0 };
    /** 签到只领取累计七日的对应奖励，七日后不重复。 */
    const sign = day <= 7 ? table('dailySignData')[day] : null;
    /** 当日签到勾玉，其余签到物品不折现。 */
    const signGold = sign !== null && sign.rewardIds === 501 ? sign.rewardCounts : 0;
    receive(signGold);
    /** 本日固定通关与怪物收入。 */
    let clearGold = 0, monsterGold = 0;
    for (let stage = (day - 1) * 10 + 1; stage <= day * 10; stage++) {
        updateTargets(stage);
        upgradeEquipment(stage);
        /** 当前关卡首次通关的计划收入。 */
        const income = stageIncome(stage);
        receive(income.clear + income.monster);
        clearGold += income.clear; monsterGold += income.monster;
        observed.clears++; observed.kills += income.kills; observed.bosses += income.bosses; observed.chests += income.chests;
        upgradeEquipment(stage);
        /** 阶段结算后、日末天赋消费前的状态。 */
        const current = snapshot(stage);
        rows.push({ stage, day, ...current, talentLevel: talent.level, cumulativeIncome: ledger.income,
            cumulativeEquipmentSpent: ledger.equipmentSpent, cumulativeTalentSpent: ledger.talentSpent, cash: ledger.cash });
    }
    observed.enhances = ledger.equipmentSpent > opening.equipmentSpent ? 1 : 0;
    for (const key of ['clears', 'kills', 'bosses', 'chests', 'enhances']) week[key] += observed[key];
    /** 日常和周常只领取本次达到且尚未领取的档位。 */
    const dailyGold = activityGold('daily', points('daily', observed), new Set()), weeklyGold = activityGold('weekly', points('weekly', week), week.claimed);
    receive(dailyGold + weeklyGold);
    upgradeEquipment(day * 10);
    /** 装备支出优先结束后，按真实价格依次购买所有当前能负担的天赋。 */
    while (talent.level < talent.rows.length && ledger.cash >= talent.rows[talent.level].price) assert.equal(talent.evolve(talent.level + 1), 'success');
    /** 日末真实装备状态与未完成目标。 */
    const worn = equipment.getSlotInstances(2).filter(item => item !== null).map(item => ({ type: equipment.getRow(item.itemId).itemType,
        grade: equipment.getRow(item.itemId).grade, level: item.enhanceLevel }));
    /** 所有尚未完成的强化或换装目标。 */
    const unfinished = [...targets.values()].filter(item => equipment.getInstance(item.uid).enhanceLevel < item.level ||
        equipment.getSlotInstances(2)[slotTypes.indexOf(item.type)].uid !== item.uid).map(item => ({ type: item.type, grade: item.grade,
            targetLevel: item.level, actualLevel: equipment.getInstance(item.uid).enhanceLevel }));
    /** 更新本日最后一关的结算参考，包含日常、周常与剩余勾玉购买天赋的结果。 */
    Object.assign(rows[day * 10 - 1], snapshot(day * 10), { talentLevel: talent.level, cumulativeIncome: ledger.income,
        cumulativeEquipmentSpent: ledger.equipmentSpent, cumulativeTalentSpent: ledger.talentSpent, cash: ledger.cash });
    days.push({ day, date: date.toISOString().slice(0, 10), throughStage: day * 10, clearGold, monsterGold, signGold, dailyGold, weeklyGold,
        income: ledger.income - opening.income, equipmentSpent: ledger.equipmentSpent - opening.equipmentSpent,
        talentSpent: ledger.talentSpent - opening.talentSpent, cumulativeIncome: ledger.income,
        cumulativeEquipmentSpent: ledger.equipmentSpent, cumulativeTalentSpent: ledger.talentSpent, cash: ledger.cash,
        talentLevel: talent.level, ...snapshot(day * 10), worn, unfinished });
    assert.equal(ledger.cash, ledger.income - ledger.equipmentSpent - ledger.talentSpent);
    assert.ok(ledger.cash >= 0);
    if (talent.level < talent.rows.length) assert.ok(ledger.cash < talent.rows[talent.level].price);
}
/** 前一百关保留实际经济成长包络，未来装备补足固定目标节点。 */
for (const row of rows) row.growthEnvelope = row.stage === 1 ? row.power : Math.max(row.power, rows[row.stage - 2].growthEnvelope);
/** 三十关后对齐四万，后一百关按每关四百平滑增加至八万。 */
const anchor30 = rows[29].growthEnvelope, anchor100 = rows[99].growthEnvelope, anchor200 = rows[199].growthEnvelope;
assert.ok(anchor100 > anchor30 && anchor200 > anchor100);
for (const row of rows) {
    /** 目标分段比例，只增加未来装备空间，不修改当前角色实际评分。 */
    const target = row.stage <= 30 ? row.growthEnvelope : row.stage <= 100
        ? anchor30 + (40000 - anchor30) * (row.growthEnvelope - anchor30) / (anchor100 - anchor30)
        : 40000 + (row.stage - 100) * 400;
    row.recommendedPower = Math.round(target / 100) * 100;
    if (row.stage > 1) row.recommendedPower = Math.max(row.recommendedPower, rows[row.stage - 2].recommendedPower);
}
assert.deepEqual(rows.slice(0, 4).map(row => row.recommendedPower), [200, 700, 800, 1200]);
assert.equal(rows[99].recommendedPower, 40000);
assert.equal(rows[199].recommendedPower, 80000);
assert.equal(days[0].income, 6560);
assert.equal(days[0].equipmentSpent, 1868);
assert.equal(days[0].talentLevel, 13);
assert.equal(days[0].cash, 409);
/** 中文金额格式。 */
const number = value => Math.round(value).toLocaleString('zh-CN');
/** 日末装备简写。 */
const gradeNames = ['无', '白', '绿', '蓝', '紫', '橙'];
/** 装备中文部位。 */
const typeNames = { weapon: '武器', head: '头', clothing: '衣', legs: '鞋', necklace: '项链', amulet: '护符' };
/** 本轮可复算推算报告。 */
const lines = ['# 每日十关：装备优先、余额升天赋的200关推算', '',
    '按霍燃燃计算；第10天累计通关100关，第20天累计通关200关。第100关推荐40,000，第200关推荐80,000，后续新装备补足成长空间。101—200关推荐值每关增加400，不因当前装备成长停滞而停涨。只生成推算，不修改业务配置。', '',
    '## 经济口径', '',
    '- 从2026-11-06起连续推进，每天10个新关卡，不重复刷关、不看广告、不使用招财猫。周常按周一自然周刷新，签到为累计七天一次，不循环发放。',
    '- 收入包括当前正式通关奖励、全部主波次精英与Boss固定勾玉、签到勾玉、实际条件可领取的每日和每周活跃档位。普通怪按70%击杀估算活跃任务；主波次精英和Boss全杀全拾取。',
    '- 不计随机宝箱、探索、成就、分解、侧边栏和分享收入；签到赠装不改变山野系基准。此为可复算的基础金币预算，不是随机账号实测。',
    '- 沿用前四关200/700/800/1200；第7关项链、第10关护符；品质和目标强化档位沿用上轮计划。新装备从一级重新付款，旧装备已支付费用不退回。装备假设按计划获得，不收额外购置费。',
    '- 每关收入到账后优先强化当前目标装备；日末领取活跃奖励后再补装备，余额全部按顺序购买天赋。不预支未来收入，不以固定比例预留现金。',
    '- 第六级及以上强化材料视为充足，本表核算勾玉支出，不代表已核验材料和装备随机供给。升阶继续沿用40/80/120/160/200关的既定档位。未来新装备尚未定义的购置和强化费用不虚构入账。',
    '- 逐关经济状态为该关结算后状态，10的倍数含当日日常、周常领取和余额升天赋结果；接入实际入场门槛时不能预支本关结算收入。', '',
    '## 二十天经济与天赋', '',
    '| 天 | 累计关卡 | 当日收入 | 当日强化支出 | 当日天赋支出 | 天赋等级 | 剩余勾玉 | 实算战力 | 推荐目标 |',
    '|---:|---:|---:|---:|---:|---:|---:|---:|---:|'];
for (const day of days) lines.push(`| ${day.day} | ${day.throughStage} | ${number(day.income)} | ${number(day.equipmentSpent)} | ${number(day.talentSpent)} | ${day.talentLevel} | ${number(day.cash)} | ${number(day.power)} | ${number(rows[day.throughStage - 1].recommendedPower)} |`);
lines.push('', '## 每日装备状态', '', '| 天 | 实际穿戴 | 未完成目标 |', '|---:|---|---|');
for (const day of days) lines.push(`| ${day.day} | ${day.worn.map(item => `${typeNames[item.type]}${gradeNames[item.grade]}${item.level}`).join('、')} | ${day.unfinished.length === 0 ? '无' : day.unfinished.map(item => `${typeNames[item.type]}${gradeNames[item.grade]}目标${item.targetLevel}，已强化${item.actualLevel}`).join('；')} |`);
lines.push('', '## 完整200关推荐战力', '', '| 关 | 推荐战力 | 关 | 推荐战力 | 关 | 推荐战力 | 关 | 推荐战力 |', '|---:|---:|---:|---:|---:|---:|---:|---:|');
for (let index = 0; index < 50; index++) lines.push('| ' + [index, index + 50, index + 100, index + 150].flatMap(position => [rows[position].stage, number(rows[position].recommendedPower)]).join(' | ') + ' |');
lines.push('', '## 逐关经济明细', '', '| 关 | 天 | 累计收入 | 累计强化支出 | 累计天赋支出 | 天赋等级 | 余额 | 实算战力 | 推荐目标 |', '|---:|---:|---:|---:|---:|---:|---:|---:|---:|');
for (const row of rows) lines.push(`| ${row.stage} | ${row.day} | ${number(row.cumulativeIncome)} | ${number(row.cumulativeEquipmentSpent)} | ${number(row.cumulativeTalentSpent)} | ${row.talentLevel} | ${number(row.cash)} | ${number(row.power)} | ${number(row.recommendedPower)} |`);
lines.push('', '已核验：200关齐全，账本逐日守恒且余额非负，日末能购买的下一点天赋均已购买，首日收入6560/装备1868/天赋13级/余额409，100关40000和200关80000。',
    '', '复算：node outputs/power-balance-preview-20261106/economicRecommendations.cjs。', '');
for (const [name, source] of sources) assert.equal(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8'), source, `正式配置发生变化：${name}`);
fs.writeFileSync(path.join(__dirname, '1至200关经济与推荐战力_百关四万终点八万.md'), lines.join('\n'), 'utf8');
fs.writeFileSync(path.join(__dirname, 'economicRecommendations.json'), JSON.stringify({ model: '每天十关，装备优先，日末余额全升天赋', startDate: '2026-11-06', days, rows }, null, 2) + '\n', 'utf8');
console.table(days.map(day => ({ 天: day.day, 关卡: day.throughStage, 收入: day.income, 装备支出: day.equipmentSpent,
    天赋支出: day.talentSpent, 天赋: day.talentLevel, 余额: day.cash, 实算战力: day.power, 推荐战力: rows[day.throughStage - 1].recommendedPower })));
console.log('逐日经济、200关完整性与两个目标节点核验通过，运行配置未修改。');
