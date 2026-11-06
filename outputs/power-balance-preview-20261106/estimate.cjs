'use strict';
/** 文件读取、路径和结果断言。 */
const fs = require('node:fs');
/** 路径定位。 */
const path = require('node:path');
/** 数值核验。 */
const assert = require('node:assert/strict');
/** 校验配置在推算期间没有变化。 */
const crypto = require('node:crypto');
/** 正式纯模块加载器。 */
const { loadSource, calculatePower } = require('../../scripts/combatPowerTestHelpers.cjs');
/** 当前刷怪方法提取工具。 */
const { extractClass } = require('../../scripts/phase0TestHelpers.cjs');
/** 正式装备计算。 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 正式天赋计算。 */
const { TalentData } = loadSource('assets/script/model/talentData.ts');
/** 正式升阶累计。 */
const { getHeroStarEffects } = loadSource('assets/script/cfg/heroStarGrowthData.ts');
/** 正式角色评分属性快照。 */
const { buildHeroPowerSnapshot } = loadSource('assets/script/model/heroPowerSnapshot.ts');
/** 正式生态和出生倍率解析。 */
const { buildEcologyCounts } = loadSource('assets/script/game/battle/systems/spawn/monsterEcology.ts');
/** 正式倍率解析。 */
const { readEnemySpawnScaling } = loadSource('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 项目根目录。 */
const root = path.resolve(__dirname, '../..');
/** 正式配置读取缓存，明确兼容已有文件的编码标记。 */
const cache = new Map();
/** 每份正式配置读取时的摘要。 */
const configHashes = new Map();
/** 读取当前正式配置，不读历史备份。 */
function table(name) {
    if (!cache.has(name)) {
        /** 原始配置文本。 */
        const source = fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8');
        configHashes.set(name, crypto.createHash('sha256').update(source).digest('hex'));
        cache.set(name, JSON.parse(source.replace(/^\uFEFF/, '')));
    }
    return cache.get(name);
}
/** 只读取当前关卡的应用入口。 */
const app = { dataConfig: { getTable: table }, combatData: { battleMode: 'normal' } };
/** 复用当前正式刷怪加载流程，包含生态、群数与独立首领支援。 */
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildSpawnRuntime', 'buildWaveRuntime', 'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime',
    'sortNumber', 'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
    'assertSameArrayLength', 'parseRequiredPositiveNumber', 'applyMonsterEcology', 'applyPhaseBudget',
], { app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData',
    BATTLE_CLEAR_EXTEND_SECOND: 30, readEnemySpawnScaling, buildEcologyCounts }, true);
/** 已有统一攻击一千的武器表；飞剑碰撞数据沿用原报告并在报告标注。 */
const comparison = JSON.parse(fs.readFileSync(path.join(root, 'outputs/skill-dps-20261104/comparison.json'), 'utf8'));
/** 九种输出武器及参考覆盖数；冰甲作为生存方案另外列出。 */
const weapons = [
    { name: '咒灵力', table: 'rocketStorm', key: 'rocketSpiderExpected', coverage: 2.5 },
    { name: '五雷法', table: 'chainLightning', key: 'lightningDps', coverage: 3 },
    { name: '灵车漂移', table: 'trainCharge', key: 'trainDps', coverage: 3 },
    { name: '辟邪剑', table: 'orbitSword', key: 'orbitDps', coverage: 2.5 },
    { name: '符箓', table: 'runeStrike', key: 'runeSpiderDps', coverage: 1.5 },
    { name: '火弓', table: 'fireBow', key: 'bowDps', coverage: 2.5 },
    { name: '血滴子', table: 'boomerang', key: 'boomerangDps', coverage: 2.5 },
    { name: '跟你爆了！', table: 'orbitalCannon', key: 'cannonSpiderExpected', coverage: 3 },
    { name: '炎炎焰', table: 'shotgunPierce', key: 'pierceDps', coverage: 2.5 },
];
/** 稳定线性插值，仅用于尚未实测的设计假设。 */
function lerp(start, end, progress) { return start + (end - start) * progress; }
/** 当前技能分级配置。 */
function skillRow(name, level) {
    /** 明确匹配的普通武器行。 */
    const row = Object.values(table(name)).find(item => item.skillId < 10000 && item.level === level);
    assert.ok(row, `缺少普通技能配置：${name}/${level}`);
    return row;
}
/** 每个部位分批换装，避免五件装备同关跳档；高品质继承前一档满强化作为基准。 */
function armorPlan(stage, index) {
    if (stage < 5 + index) return null;
    /** 默认白装阶段。 */
    let grade = 1;
    /** 本品质开始和完成养成的关卡。 */
    let start = 5 + index, end = 10, firstLevel = 1;
    for (const [candidateGrade, gradeStart, gradeEnd] of [[2, 11, 30], [3, 51, 100], [4, 111, 150], [5, 151, 200]]) {
        /** 本部位换装时间。 */
        const replaceStage = gradeStart + index * 3;
        if (stage >= replaceStage) {
            grade = candidateGrade; start = replaceStage; end = gradeEnd;
            firstLevel = table('equipmentGrowthData')[grade - 1].maxLevel;
        }
    }
    return { grade, level: Math.round(lerp(firstLevel, table('equipmentGrowthData')[grade].maxLevel,
        Math.min(1, (stage - start) / (end - start)))) };
}
/** 构建无存档副作用的完整角色养成快照。 */
function player(stage, heroId) {
    /** 当前角色和关卡标准养成进度。 */
    const hero = table('heroData')[heroId], talentLevel = Math.round((stage - 1) / 199 * 100), star = Math.floor(stage / 40);
    /** 用户指定的白武五级与第三十关绿武十级。 */
    const weaponGrade = stage <= 10 ? 1 : 2, weaponLevel = stage <= 10 ? 5 : Math.round(lerp(5, 10, Math.min(1, (stage - 11) / 19)));
    /** 独立内存装备服务。 */
    const gear = new EquipmentData(() => table('equipmentData'), () => {}, grade => table('equipmentGrowthData')[grade], calculatePower);
    /** 五件非武器装备的阶段方案。 */
    const armor = ['head', 'clothing', 'legs', 'necklace', 'amulet'].map((type, index) => ({ type, plan: armorPlan(stage, index) }));
    /** 各部位装备设定；使用基础散件，不把随机套装常驻收益设为必需。 */
    const items = [{ type: 'weapon', plan: { grade: weaponGrade, level: weaponLevel } }, ...armor.filter(item => item.plan !== null)];
    for (const item of items) {
        /** 对应品质的实际配置；特定技能的武器选择为符箓系。 */
        const entry = Object.entries(table('equipmentData')).find(([, row]) => row.itemType === item.type && row.grade === item.plan.grade && row.growthRates === undefined);
        assert.ok(entry, `缺少装备：${item.type}/${item.plan.grade}`);
        gear.addItem(Number(entry[0]));
        /** 本次创建的实例。 */
        const instance = gear.getWarehouseInstances()[0];
        for (let level = 1; level < item.plan.level; level++) gear.enhance(instance.uid, Number.MAX_SAFE_INTEGER, () => {});
        gear.equip(heroId, instance.uid);
    }
    /** 正式天赋累计。 */
    const talent = new TalentData(() => table('talentData'), () => {}, () => 0);
    talent.restore(talentLevel);
    /** 与战力预览一致的基础值和养成效果。 */
    const base = { attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health, moveSpeed: hero.speed,
        critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius };
    /** 正式星级效果与天赋固定增量。 */
    const effects = [...getHeroStarEffects(table('heroStarGrowthData'), hero.starGrowthGroupId, star), ...talent.effects];
    /** 最终角色属性。 */
    const snapshot = buildHeroPowerSnapshot(base, gear.getHeroAttributes(heroId), effects);
    /** 裸装评分及强化进阶评价分。 */
    const nakedPower = calculatePower(buildHeroPowerSnapshot(base, { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 }, []).powerAttributes).totalPower;
    /** 当前实际总评分，只在总分取整一次。 */
    const progression = gear.getSlotInstances(heroId).reduce((sum, item) => sum + (item === null ? 0 : (item.enhanceLevel - 1) * 10), 0) + star * 100;
    /** 扣除角色裸装基础后的新口径养成战力。 */
    const power = (Math.round(calculatePower(snapshot.powerAttributes).attributePower + progression) - nakedPower) * 10;
    return { heroId, name: hero.name, talentLevel, star, weaponGrade, weaponLevel, armor,
        attack: snapshot.attack, health: snapshot.health, armorValue: snapshot.powerAttributes.armor,
        critRate: snapshot.powerAttributes.critRate, critDamage: snapshot.powerAttributes.critDamage + hero.baseCritDamage,
        power, talent: talent.totals };
}
/** 对当前正式波次做供给预算，不把顺序推进的名义时刻当成实际出生时刻。 */
function stageBudget(stage) {
    /** 当前关卡正式运行时。 */
    const loader = Object.assign(new Stage(), { _mapId: stage, _battleMode: 'normal' });
    loader.buildSpawnRuntime();
    /** 配置时长及群怪分布。 */
    const runtime = loader._currentStageRuntime;
    /** 不包含重复首领支援的主波次供给。 */
    let ordinaryCount = 0, normalHealthBudget = 0, experience = 0;
    /** 各物种主波次预算，保留波次基础倍率以检查总生命供给。 */
    const ordinaryEntries = [];
    for (const wave of runtime.waveList) for (const entry of wave.enemySpawnList) {
        /** 当前怪物基础值。 */
        const unit = table('unitData')[entry.enemyId];
        if (unit.unitType === 'enemy') {
            ordinaryCount += entry.count;
            normalHealthBudget += unit.health * entry.count;
            ordinaryEntries.push({ health: unit.health, armor: unit.armor, count: entry.count,
                waveRatio: wave.baseMultiplier / table('mapData')[stage].globalMultiplier });
            experience += table('dropItemData')[502].effectValue[0] * unit.experienceDropMultiplier * entry.count * 0.7;
        }
    }
    /** 七成击杀拾取的静态经验预算；不计宝箱、精英和支援重复刷新的额外经验。 */
    let level = 1, spent = 0;
    while (level < 100 && experience - spent >= table('expData')[level].needExp) spent += table('expData')[level++].needExp;
    /** 只靠升级取得五个满级普通武器，需要二十四次选择。 */
    const picks = level - 1;
    return { duration: runtime.plannedDuration, ordinaryCount, normalHealthBudget, ordinaryEntries, expectedLevel: level,
        weaponLevels: Math.min(25, picks + 1),
        fiveWeaponPossibleByExp: picks >= 24, attributeLevel: Math.min(3, Math.floor(Math.max(0, picks - 24) / 3)),
        bossAtOpening: runtime.waveList.find(wave => wave.bossWave).startTime === 0 };
}
/** 当前版本普通武器的周期和伤害拆分，命中几何仍沿用参考表。 */
function weaponReference(weapon, level, cooldownReduction) {
    /** 当前技能配置与参考表结果。 */
    const row = skillRow(weapon.table, level), old = comparison.results[level - 1];
    /** 基准和缩短后的技能冷却。 */
    const cooldown = row.cooldown[0], adjusted = Math.max(0.2, cooldown * (1 - cooldownReduction / 100));
    /** 原完整周期；持续期、发射等待和飞镜回收等待不随更漏缩短。 */
    let cycle = cooldown, hits = 1;
    switch (weapon.table) {
        case 'runeStrike': cycle += (row.waveCountByLevel[0] - 1) * row.waveInterval; hits = row.waveCountByLevel[0] + old.runeScatterHits; break;
        case 'rocketStorm': cycle += (row.waveCountByLevel[0] - 1) * row.waveInterval; hits = row.waveCountByLevel[0] * old.rocketSpiderExpected / old.rocketAllHitUpper; break;
        case 'chainLightning': hits = 1; break;
        case 'trainCharge': hits = row.projectileCountByLevel[0]; break;
        case 'orbitSword': cycle += row.durationByLevel[0]; hits = old.orbitDps * cycle / (1000 * row.damage[0] / 100); break;
        case 'fireBow': cycle += (row.waveCountByLevel[0] - 1) * row.waveInterval; hits = row.waveCountByLevel[0] * (1 + Math.ceil(row.dotDuration[0] / row.dotTickInterval - 1e-8)); break;
        case 'boomerang': cycle += (row.projectileCountByLevel[0] - 1) * old.boomerangFlight; hits = row.projectileCountByLevel[0] * 2; break;
        case 'orbitalCannon': hits = row.explosionCountByLevel[0] * old.cannonSpiderExpected / old.cannonAllHitUpper; break;
        case 'shotgunPierce': hits = 1 + (level === 5 ? cooldown / row.burnTickInterval : 0); break;
        default: throw new Error('未声明的武器周期');
    }
    /** 火圈按驻留一秒折损；其余随机技能已在参考表计概率，不重复打折。 */
    const residence = weapon.table === 'fireBow' ? (row.damage[0] + row.dotDamageByLevel[0] * 5) /
        (row.damage[0] + row.dotDamageByLevel[0] * Math.ceil(row.dotDuration[0] / row.dotTickInterval - 1e-8)) : 1;
    /** 同场火圈数量相同，按跳数单独折算固定附伤频率。 */
    const hitResidence = weapon.table === 'fireBow' ? 6 / (1 + Math.ceil(row.dotDuration[0] / row.dotTickInterval - 1e-8)) : 1;
    return { damageDps: old[weapon.key] * residence * cycle / (cycle - cooldown + adjusted),
        hitRate: hits * hitResidence / (cycle - cooldown + adjusted) };
}
/** 任选五种输出武器的期望总输出，输出包含普通怪与首领不同固定附伤。 */
function damage(playerData, attributeLevel, level = 5, count = 5) {
    /** 实际局内属性词条数值。 */
    const value = optionId => attributeLevel === 0 ? 0 : Object.values(table('optionData')).find(row => row.optionId === optionId && row.level === attributeLevel).value;
    /** 暴击期望使用额外暴伤，普通武器均继承基础属性与五帝钱。 */
    const crit = Math.min(100, Math.floor(playerData.critRate * (1 + value(103) / 100))), criticalFactor = 1 + crit / 100 * playerData.critDamage / 100;
    /** 各武器实际伤害及命中次数估计。 */
    const list = weapons.map(weapon => {
        /** 本武器统一攻击基准和命中频率。 */
        const reference = weaponReference(weapon, level, value(108));
        /** 符箓系绿色武器只给对应的符箓技能增加百分之二十伤害。 */
        const bonus = value(101) + (playerData.weaponGrade === 2 && weapon.table === 'runeStrike' ? 20 : 0);
        /** 各命中事件暴击期望与固定天赋附伤分开计算，统一加七成有效输出假设。 */
        const raw = reference.damageDps * playerData.attack / 1000 * (1 + bonus / 100) * criticalFactor;
        return { name: weapon.name, single: (raw + reference.hitRate * playerData.talent.bossDamageBonus) * 0.7,
            crowd: (raw + reference.hitRate * playerData.talent.monsterDamageBonus) * 0.7 * weapon.coverage };
    });
    return { single: list.reduce((sum, item) => sum + item.single, 0) / 9 * count,
        crowd: list.reduce((sum, item) => sum + item.crowd, 0) / 9 * count, list };
}
/** 按选择次数均匀分配武器等级，不把预算不足的早期关卡按五武器满级处理。 */
function availableDamage(playerData, budget) {
    /** 实际能取得的武器种类、低档等级和高档份额。 */
    const count = Math.min(5, budget.weaponLevels), low = Math.floor(budget.weaponLevels / count), highShare = budget.weaponLevels / count - low;
    /** 相邻武器等级的组合平均输出。 */
    const lower = damage(playerData, budget.attributeLevel, low, count);
    if (highShare === 0) return { single: lower.single, crowd: lower.crowd, count, meanLevel: low };
    /** 升级多一级的武器份额。 */
    const higher = damage(playerData, budget.attributeLevel, low + 1, count);
    return { single: lerp(lower.single, higher.single, highShare), crowd: lerp(lower.crowd, higher.crowd, highShare),
        count, meanLevel: budget.weaponLevels / count };
}
/** 全关卡结果，业务配置全程只读。 */
const results = [];
for (let stage = 1; stage <= 200; stage++) {
    /** 标准进度、两个角色和波次预算。 */
    const progress = (stage - 1) / 199, budget = stageBudget(stage), players = [player(stage, 1), player(stage, 2)];
    /** 五武器成型和局内中期参考输出。 */
    const outputs = players.map(item => ({ full: damage(item, budget.attributeLevel), available: availableDamage(item, budget), mid: damage(item, 0, 3, 3) }));
    /** 用户指定只以霍燃燃的正常养成属性和输出作为敌人数值基准。 */
    const standardHero = players[1], standardOutput = outputs[1];
    /** 霍燃燃经验预算内的实际构筑输出。 */
    const single = standardOutput.available.single, crowd = standardOutput.available.crowd;
    /** 精英和首领保持独立目标护甲，不再指数叠加旧倍率。 */
    const eliteArmor = Math.round(lerp(100, 300, progress)), bossArmor = Math.round(lerp(200, 700, progress));
    /** 目标击杀时间；普通怪按十目标分摊群伤的参考情景。 */
    const normalSeconds = lerp(1, 1.8, progress), eliteSeconds = lerp(12, 24, progress), bossSeconds = lerp(75, 150, progress);
    /** 开场首领计入成型前输出折损，晚出场首领保留更高输出覆盖。 */
    const bossRamp = budget.bossAtOpening ? 0.65 : 0.9;
    /** 普通怪单只生命由参考站场时间估计。 */
    const normalHpByTime = crowd / 10 * normalSeconds;
    /** 普通怪护甲成长；保留物种差异，不把每个怪都当无甲蜘蛛。 */
    const normalArmorGrowth = lerp(1, 1.5, progress);
    /** 将全部主波次按普通怪下半场倍率保守计入，不把名义时刻当作顺序波次实际时间。 */
    const armoredHealthSupply = budget.ordinaryEntries.reduce((sum, entry) => sum + entry.health * entry.count * entry.waveRatio * 1.35 *
        (1 + entry.armor * entry.waveRatio * normalArmorGrowth / 1000), 0);
    /** 主波次占用最多七成平均群体输出，给精英、首领支援和峰值留空间。 */
    const normalHpBySupply = crowd * 0.7 * budget.duration / armoredHealthSupply * 550;
    /** 一级符箓单枚普通伤害；绿武定向增伤只计一次，天赋附伤在暴击乘区后独立加入。 */
    const runeHit = standardHero.attack * skillRow('runeStrike', 1).damage[0] / 100 *
        (standardHero.weaponGrade === 2 ? 1.2 : 1) + standardHero.talent.monsterDamageBonus;
    /** 普通命中目标由两枚渐增至三枚；使用向下取整，避免整数生命略超两枚浮点总伤害。 */
    const normalHpByRune = Math.floor(runeHit * lerp(2, 3, progress));
    /** 单只蜘蛛生存门槛优先，不再为满足波次供给上限反向降低生命。 */
    const normalHp = Math.max(Math.floor(normalHpByTime), normalHpByRune,
        results.length === 0 ? 1 : results[results.length - 1].normal.hp);
    /** 标准一级符箓普通与暴击伤害的击杀枚数，只用于核验，不改变暴击机制。 */
    const runeCritical = (runeHit - standardHero.talent.monsterDamageBonus) * (1 + standardHero.critDamage / 100) + standardHero.talent.monsterDamageBonus;
    /** 真实单枚命中次数，不将暴击期望折算成普通伤害。 */
    const runeHits = Math.ceil(normalHp / runeHit), runeCriticalHits = Math.ceil(normalHp / runeCritical);
    /** 代表精英和首领生命，护甲已在反推时折算一次。 */
    const eliteHp = Math.round(single * 0.8 * 1000 / (1000 + eliteArmor) * eliteSeconds);
    /** 首领的均值生命锚点。 */
    const bossHp = Math.round(single * bossRamp * 1000 / (1000 + bossArmor) * bossSeconds);
    /** 普通怪十二至八次、精英六至四次、首领四至三次有效命中致死的无恢复基线。 */
    const ordinaryHits = lerp(12, 8, progress), eliteHits = lerp(6, 4, progress), bossHits = lerp(4, 3, progress);
    /** 按霍燃燃的承伤门槛反推原始攻击，明确计入固定天赋减伤。 */
    const attackFor = (hits, isBoss) => Math.round(standardHero.health / hits * (1 + standardHero.armorValue / 1000) +
        (isBoss ? standardHero.talent.bossDamageReduction : standardHero.talent.monsterDamageReduction));
    /** 原始攻击锚点。 */
    const normalAttack = attackFor(ordinaryHits, false), eliteAttack = attackFor(eliteHits, false), bossAttack = attackFor(bossHits, true);
    /** 当前关卡全局倍率保持原值，候选局部系数明确除去它，防止重复相乘。 */
    const global = table('mapData')[stage].globalMultiplier;
    /** 代表蜘蛛、鬼卷轴、鬼新娘的有效总倍率；其它物种保留自身基础比例。 */
    const effective = { normal: [normalHp / 550, normalAttack / 140, normalArmorGrowth],
        elite: [eliteHp / 10000, eliteAttack / 380, eliteArmor / 100],
        boss: [bossHp / 180000, bossAttack / 650, bossArmor / 200] };
    /** 直接对应现有配置字段的候选值，尚未应用到运行表。 */
    const coefficients = Object.fromEntries(Object.entries(effective).map(([key, values]) => [key, [...values.map(value => value / global), 1, 1]]));
    /** 已计物种护甲、波次倍率与保守半场的平均主波次压力，不包含支援循环与瞬间峰值。 */
    const normalPressure = armoredHealthSupply * effective.normal[0] / budget.duration / crowd;
    results.push({ stage, global, budget, players, outputs, standardSingleDps: single, standardCrowdDps: crowd,
        normal: { hp: normalHp, attack: normalAttack, referenceTargets: 10, targetSeconds: normalSeconds,
            normalHpByTime, normalHpBySupply, normalHpByRune, normalPressure, runeHit, runeCritical, runeHits, runeCriticalHits,
            supplyConflict: normalPressure > 0.7, requiredCrowdOutputMultiplier: Math.max(1, normalPressure / 0.7) },
        elite: { hp: eliteHp, attack: eliteAttack, armor: eliteArmor, targetSeconds: eliteSeconds },
        boss: { hp: bossHp, attack: bossAttack, armor: bossArmor, targetSeconds: bossSeconds, ramp: bossRamp }, coefficients });
}
/** 结果量纲、完整性和终点口径核验。 */
assert.equal(results.length, 200);
assert.deepEqual(results[199].players.map(item => item.power), [41030, 41050]);
assert.deepEqual(results[199].players.map(item => [item.weaponLevel, item.talentLevel, item.star]), [[10, 100, 5], [10, 100, 5]]);
assert.ok(results.slice(0, 10).every(item => item.players.every(hero => hero.weaponGrade === 1 && hero.weaponLevel === 5)));
assert.equal(results[29].players[0].weaponLevel, 10);
for (const row of results) {
    assert.ok(row.normal.hp > 0 && row.elite.hp > row.normal.hp && row.boss.hp > row.elite.hp);
    assert.ok(row.normal.runeHits >= 2, `一级符箓普通命中少于两枚：${row.stage}`);
    if (row.stage > 1) assert.ok(row.normal.hp >= results[row.stage - 2].normal.hp, `蜘蛛生命倒退：${row.stage}`);
    for (const values of Object.values(row.coefficients)) assert.ok(values.every(value => Number.isFinite(value) && value > 0));
    assert.ok(Math.abs(row.coefficients.boss[0] * row.global * 180000 - row.boss.hp) < 0.01);
}
/** 中文数字格式。 */
const number = value => Math.round(value).toLocaleString('zh-CN');
/** 精确系数显示。 */
const coefficient = values => '[' + values.map(value => Number(value.toPrecision(7))).join(', ') + ']';
/** 关键档位。 */
const anchors = [1, 5, 10, 11, 20, 30, 50, 70, 100, 111, 130, 150, 175, 200];
/** 推算报告内容，完整二百关并保留假设与边界。 */
const lines = [
    '# 1—200关整体战力与怪物系数推算（第二版：霍燃燃基准）', '',
    '本报告只创建推算产物；没有修改业务脚本、运行配置、源表、预制体或场景。数值是设计假设下的离线估计，不代表实战通关验证。', '',
    '## 用户指定的边界', '',
    '- 1—10关采用白板武器强化5级；11关换绿武，约30关达到绿色武器10级上限。',
    '- 第200关按五件25级橙装、10级绿武、100级天赋、5阶角色校准。',
    '- 新口径战力＝（当前完整角色整数评分－该角色裸装基础整数评分）×10；评分内保留强化与升阶评价分。裸装为0，有白武5级的入场角色不为0。',
    '- 局内成型基准为5种5级输出武器，不能理解为角色从开局就具备完整构筑。', '',
    '- 所有关卡统一按霍燃燃正常养成数值校准；一级符箓普通命中至少2枚才能击杀首只蜘蛛，暴击不受此限制。', '',
    '## 本轮可调整假设', '',
    '- 天赋按1关0级至200关100级近似线性分布，升阶在40/80/120/160/200关达到1/2/3/4/5阶；尚未按金币与碎片获取实测验证。',
    '- 非武器装备在5—9关逐件穿白装，10关白装满级；11—23关逐件换绿、30关绿装满级；51—63关逐件换蓝、100关蓝装满级；111—123关换紫、150关紫装满级；151—163关换橙、200关橙装满级。换装时采用前一品质满级强化作为新装备基准，不是自动继承强化的业务提案。',
    '- 只取散件基础属性，未把白绿蓝套装常驻属性设为硬门槛；200关橙套触发伤害另留实测余量。',
    '- 局外属性购买、消耗品、彩词条、角色主动与被动、恢复和护盾循环不计为必须条件。满级满天赋等仅指上面的武器、五件装备、天赋与升阶。',
    '- 普通输出武器有9种，剔除不受击时零输出的冰甲；任选五种的期望＝九种均值×5。带冰甲的四输出构筑需要单独评估，不能继续按五输出均值。',
    '- 武器基准表为攻击1000、静止无甲蜘蛛靶。火弓折算驻留1秒，其余随机技能已在表内扣除命中概率；额外统一按70%有效输出覆盖走位/停火损耗，不是实测命中率。',
    '- 基础攻击、装备、天赋、星级与预览战力使用当前正式模块；输出按实际攻击、暴击期望、技能普通增伤、绿色符箓武器定向增伤和每次命中的天赋固定附伤估算。五帝钱和更漏按实际配置值，不能按旧报告的8%每级推算。',
    '- 局内优先用24次升级选择完成五武器满级，再用多余选择依次购买桃木剑、五帝钱、更漏，各最多3级。预算不足时均匀分配到5种武器的相邻等级，不能按满级输出设怪。经验仅统计正式主波次、70%击杀拾取，不计宝箱、额外支援循环与精英经验；因此只是终局预算，未证明能按时抽到或提前成型。',
    '- 清群覆盖数依次为咒灵力2.5、五雷法3、灵车3、辟邪剑2.5、符箓1.5、火弓2.5、血滴子2.5、轰炸3、炎炎焰2.5，均为待校准情景。', '',
    '## 反推方法与单位', '',
    '同关敌人使用统一数值；输出和承伤统一以霍燃燃的正常养成档位校准，姜世梅只列出属性供参考，不参与标定。不随玩家当局实时数值追涨。战力用于索引完整养成档位，不作为DPS倍率。', '',
    '- 普通蜘蛛生命＝以下三者最大值：群体DPS÷10目标×参考时间（1→1.8秒）、一级符箓普通伤害×目标枚数（2→3枚）向下取整、前一关蜘蛛生命。逐关断言普通命中至少2枚，且蜘蛛基础生命不倒退。',
    '- 一级符箓普通伤害＝霍燃燃该关攻击×85%×（绿武1.2，白武1）＋普通怪天赋固定附伤；首只蜘蛛不计局内其他属性词条。绿武的20%不重复叠加。暴击只放大技能攻击部分，不放大固定附伤。',
    '- 清群预算只用于暴露冲突，不再用于压低生命。全部主波次保守按下半场1.35生命倍率、物种护甲与波次倍率计算，超过70%群体输出的关卡另列；不能据此认定波次已平衡。',
    '- 鬼卷轴生命＝经验预算内构筑单体原始DPS×0.8×1000÷（1000＋精英护甲）×目标时间（12→24秒）。',
    '- 鬼新娘生命＝经验预算内构筑单体原始DPS×成型折损×1000÷（1000＋Boss护甲）×目标时间（75→150秒）。本轮提高精英与Boss候选击杀时间，用于复核整体耐久偏低问题，仍是设计假设。开场Boss折损0.65、晚出场0.9；未模拟升级时间。',
    '- 原始攻击＝霍燃燃生命÷目标承受命中次数×（1＋护甲÷1000）＋对应分类天赋固定减伤。普通怪命中次数12→8、精英6→4、Boss4→3；不包含回血和护盾。攻击不随生命机械倍增。',
    '- 配置候选数组＝[目标生命÷怪物基础生命÷globalMultiplier，目标攻击÷怪物基础攻击÷globalMultiplier，目标护甲÷怪物基础护甲÷globalMultiplier，1，1]。普通怪护甲使用相对成长1→1.5，保留物种基础比例。',
    '- 候选数组用于替换该关原有normal/elite/bossAttributeMultiplier，不能乘在旧数组上。保留globalMultiplier时必须除去它；局部系数小于1是有意抵消旧全局叠加。',
    '- 当前下半场、不同波次baseMultiplier和精英物种差异尚保留；本表生命与攻击锚点对应基础波次、未加下半场增幅。后半场普通怪仍乘1.35生命、1.25攻击，精英乘1.5/1.3，Boss乘1.3/1.2，狼群另按现有配置。', '',
    '## 关键关卡', '',
    '| 关 | 霍战力 | 霍攻击 | 霍生命/护甲 | 预算内单体DPS | 蜘蛛生命/攻击 | 普通命中伤害/所需枚数 | 精英生命/攻击 | Boss生命/攻击 | 经验预算等级 |',
    '|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
];
for (const stage of anchors) {
    /** 当前关键关卡。 */
    const row = results[stage - 1], [first, second] = row.players;
    lines.push(`| ${stage} | ${number(second.power)} | ${second.attack} | ${number(second.health)}/${second.armorValue} | ${number(row.standardSingleDps)} | ${number(row.normal.hp)}/${number(row.normal.attack)} | ${row.normal.runeHit.toFixed(2)}/${row.normal.runeHits}枚 | ${number(row.elite.hp)}/${number(row.elite.attack)} | ${number(row.boss.hp)}/${number(row.boss.attack)} | ${row.budget.expectedLevel} |`);
}
lines.push('', '## 完整二百关推算', '',
    '生命/攻击锚点依次对应蜘蛛、鬼卷轴、鬼新娘；DPS为霍燃燃。养成战力是局外评分，不计局内词条。', '',
    '| 关 | 姜/霍战力 | 姜/霍攻击 | 天赋/阶 | 武器品质/强化 | 霍预算内单体/群体DPS | 霍五武器满级单体DPS | 蜘蛛生命/攻击 | 霍普通符箓命中枚数 | 精英生命/攻击 | Boss生命/攻击 |',
    '|---:|---:|---:|---:|---|---:|---:|---:|---:|---:|---:|');
for (const row of results) {
    /** 两位角色的完整阶段。 */
    const [first, second] = row.players;
    lines.push(`| ${row.stage} | ${number(first.power)}/${number(second.power)} | ${first.attack}/${second.attack} | ${first.talentLevel}/${first.star} | ${first.weaponGrade === 1 ? '白' : '绿'}${first.weaponLevel}级 | ${number(row.standardSingleDps)}/${number(row.standardCrowdDps)} | ${number(row.outputs[1].full.single)} | ${number(row.normal.hp)}/${number(row.normal.attack)} | ${row.normal.runeHits} | ${number(row.elite.hp)}/${number(row.elite.attack)} | ${number(row.boss.hp)}/${number(row.boss.attack)} |`);
}
lines.push('', '## 完整二百关候选系数', '',
    '数组顺序：生命、攻击、护甲、速度、经验。以下只是一张候选表，未写回mapData。所有关卡保留原globalMultiplier。', '',
    '| 关 | 全局 | 普通怪候选数组 | 精英候选数组 | Boss候选数组 |', '|---:|---:|---|---|---|');
for (const row of results) lines.push(`| ${row.stage} | ${row.global} | ${coefficient(row.coefficients.normal)} | ${coefficient(row.coefficients.elite)} | ${coefficient(row.coefficients.boss)} |`);
/** 未满足成型预算和超过平均供给承载的关卡，用于明确剩余限制。 */
const insufficient = results.filter(row => !row.budget.fiveWeaponPossibleByExp).map(row => row.stage);
/** 供给压力峰值。 */
const maxPressure = results.reduce((best, row) => row.normal.normalPressure > best.normal.normalPressure ? row : best);
/** 固定波次预算与新生命约束发生冲突的关卡。 */
const supplyConflicts = results.filter(row => row.normal.supplyConflict);
lines.push('', '## 检查结果与待实测项', '',
    '- 已核验200关齐全、系数有限正数、全局倍率逆算一致、武器阶段符合指定边界，200关两角色战力为41,030/41,050。',
    '- 已逐关核验霍燃燃一级符箓普通命中至少2枚击杀蜘蛛，暴击不受限；蜘蛛基础生命逐关不下降。',
    `- 仅主波次70%经验预算不足以支撑五武器满级的关卡：${insufficient.length === 0 ? '无' : insufficient.join('、')}。足够仅表示终局经验预算，不表示随机选择与成型时间有保证。`,
    `- 保守主波次平均等效生命供给/群体DPS最大为${maxPressure.normal.normalPressure.toFixed(3)}（第${maxPressure.stage}关），已计物种护甲、波次倍率与全部普通怪按下半场生命增幅；未计分类抗性、首领支援循环、异步延迟出生和瞬时群怪，不能当作实战清怪压力或胜率。`,
    `- 超出原70%主波次输出分配预算的关卡共${supplyConflicts.length}关。当前波次数量与清群覆盖假设不能与新生命约束同时满足旧预算，尚未完成整套关卡难度平衡。部署前应验证实际群伤覆盖、升级时序与支援节奏；若调整出怪量，必须同步重算经验和构筑，不能只减少数量。`,
    '- 蜘蛛生命已约束逐关不倒退；精英与Boss仍会受出场时机和经验选择预算影响，部署前需按实测输出与节奏平滑，并评估前后半场容错。',
    '- 辟邪剑参考表沿用11月4日离线碰撞数据；旧脚本与当前源码常量、资源路径不同，尚未完成当前版本全量碰撞重测。其他武器基准表在本次前序只读复算中与当前配置一致。',
    '- 这是按整体战力建立的参考养成方案；同战力的偏攻击与偏防御配装仍可能有明显体验差异。未接入战力差动态修正，避免将同一养成收益重复计入。',
    '- 下轮实测优先取1/10/30/50/100/150/200关：记录成型时刻、Boss存活时间、实际受击、普通怪峰值、金光咒护盾循环及冰甲四输出构筑。', '',
    '## 来源与复算', '',
    '- 正式配置：assets/res/gameConfig，读取heroData、equipmentData、equipmentGrowthData、talentData、heroStarGrowthData、optionData、unitData、mapData及各关波次。',
    '- 正式计算：EquipmentData、TalentData、heroPowerSnapshot、getHeroStarEffects、combatPowerCalculator、EnemySpawnData。',
    '- 武器基准：outputs/skill-dps-20261104/comparison.json与各技能DPS汇总.md。',
    '- 完整机器数据：estimate.json；复算：node outputs/power-balance-preview-20261106/estimate.cjs。', '');
/** 核对每份读取过的正式配置原样保留。 */
for (const [name, hash] of configHashes) {
    /** 当前配置摘要。 */
    const current = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8')).digest('hex');
    assert.equal(current, hash, `正式配置在推算期间变化：${name}`);
}
/** 输出文件仅限当前推算目录。 */
fs.writeFileSync(path.join(__dirname, '1至200关战力与怪物系数推算.md'), lines.join('\n'), 'utf8');
/** 完整精度数据，供后续检查而非游戏加载。 */
fs.writeFileSync(path.join(__dirname, 'estimate.json'), JSON.stringify({ generatedAt: '2026-11-06', status: '仅推算，未应用', results }, null, 2) + '\n', 'utf8');
console.table(anchors.map(stage => {
    /** 控制台关键结果。 */
    const row = results[stage - 1];
    return { 关卡: stage, 战力: row.players[1].power, 攻击: row.players[1].attack, 天赋: row.players[1].talentLevel,
        单体DPS: Math.round(row.standardSingleDps), 蜘蛛生命: row.normal.hp, 普通符箓枚数: row.normal.runeHits, 蜘蛛攻击: row.normal.attack,
        首领生命: row.boss.hp, 首领攻击: row.boss.attack, 预算等级: row.budget.expectedLevel };
}));
console.log(`数值约束核验通过；波次供给冲突${supplyConflicts.length}关仍待校准；未修改业务代码或配置。`);
