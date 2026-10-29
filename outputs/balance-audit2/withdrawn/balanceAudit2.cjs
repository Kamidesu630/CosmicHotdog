'use strict';
/** 文件、路径与数值断言。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 正式模块加载器及既有波次读取入口。 */
const { load, extractClass } = require('./phase0TestHelpers.cjs');
const { table, stage, rng, stamina, probability, shopProbability } = require('./balanceV2.cjs');
const { CharacterAttributeState } = load('assets/script/game/battle/attribute/characterAttributeState.ts');
const { TalentData } = load('assets/script/model/talentData.ts');
const { createActiveSkillModel } = require('./activeSkillBalanceModel.cjs');
const { EquipmentData } = load('assets/script/model/equipmentData.ts');
const { TreasureBoxRewardData } = load('assets/script/game/battle/systems/treasureBoxRewardData.ts');
const { DailyShopData } = load('assets/script/model/dailyShopData.ts');
const { calculateSkillSnapshotDamage } = load('assets/script/game/battle/damage/damageContracts.ts');
const { getHeroStarSkillLevels, getHeroStarEffects } = load('assets/script/cfg/heroStarGrowthData.ts');
const { buildCombatPowerWeights, calculateCombatPower } = load('assets/script/model/combatPowerCalculator.ts');
const { getEnemyJadeReward } = load('assets/script/model/balanceProgression.ts');
/** 验算固定口径：仅局内普通武器封顶二级，角色进阶技能继续读取正式配置。 */
const WEAPON_LEVEL_CAP = 2;
/** 全部装备部位及文档要求的成长节点。 */
const PARTS = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];
const MILESTONES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 20, 30, 40, 50, 60, 80, 100, 120, 150, 170, 200];
/** 合理构筑分别覆盖远程、近战和持续清理，几何覆盖数属于显式输入。 */
const BUILDS = [
    { name: '均衡', weapons: [1006, 1005, 1001, 1002] },
    { name: '穿透', weapons: [1006, 1009, 1003, 1011] },
    { name: '持续', weapons: [1006, 1005, 1004, 1007] },
];
/** 稳定输出目录，原有历史报告保留。 */
const DIRECTORY = path.resolve(__dirname, '../outputs/balance-audit2');
/** 正式装备计算器与属性权重，展示补偿分不进入属性比较。 */
const weights = buildCombatPowerWeights(table('combatPowerWeightData'));
const gear = new EquipmentData(() => table('equipmentData'), () => {}, grade => ({ ...table('equipmentGrowthData')[grade], grade }),
    attrs => calculateCombatPower(attrs, weights));
/** 正式武器开局词条与定向增伤读取，只隔离实例仓库。 */
const WeaponLoadout = extractClass('assets/script/model/equipmentData.ts', ['getWeaponLoadout'], {}, true);
/** 同装备等级评分只计算一次，避免蒙特卡洛排序重复解析属性。 */
const scoreCache = new Map();
/** 同一阶段的武器快照按命中情景缓存，怪物抗性换算不重复构建技能。 */
const weaponOutputCache = new WeakMap();
function equipmentScore(item) {
    const key = `${item.itemId}:${item.enhanceLevel}`;
    if (!scoreCache.has(key)) scoreCache.set(key, gear.getItemPower(item).attributePower);
    return scoreCache.get(key);
}
/** 技能定义与正式属性效果映射。 */
const EFFECTS = {
    addWeaponDamagePct: ['weaponDamageBonus', 'ADD_PERCENT'],
    addSkillDamagePct: ['skillDamageBonus', 'ADD_PERCENT'],
    addAttack: ['attack', 'FLAT'], addArmor: ['armor', 'FLAT'], addMaxHp: ['maxHp', 'FLAT'], addMoveSpeed: ['moveSpeed', 'FLAT'],
    addCritDamage: ['critDamage', 'FLAT'], addCritDamagePct: ['critDamage', 'ADD_PERCENT'], addHealthRegen: ['hpRegen', 'FLAT'],
    addAttackPct: ['attack', 'ADD_PERCENT'], addArmorPct: ['armor', 'ADD_PERCENT'], addMaxHpPct: ['maxHp', 'ADD_PERCENT'],
    addCritRate: ['critRate', 'FLAT'], addCooldownReducePct: ['cooldownSpeed', 'ADD_PERCENT'],
    addMoveSpeedPct: ['moveSpeed', 'ADD_PERCENT'], addSkillRangePct: ['skillRange', 'ADD_PERCENT'],
    addDurationPct: ['duration', 'ADD_PERCENT'], addProjectileCount: ['projectileCount', 'FLAT'],
    addExperiencePct: ['expGain', 'ADD_PERCENT'], addPickupRadiusPct: ['pickupRange', 'ADD_PERCENT'],
    addGoldPct: ['goldGain', 'ADD_PERCENT'], addHealthRegenPct: ['hpRegen', 'ADD_PERCENT'],
};
/** 普通防具按部位独立挑选不同主题，避免基线意外触发套装。 */
function referenceAccount(id, gradeOverride) {
    /** 分段参考品质与强化，混搭节点明确以低高品质各半表示。 */
    const grades = id <= 10 ? [0, 0] : id <= 20 ? [1, 1] : id <= 30 ? [1, 2] : id <= 50 ? [2, 2]
        : id <= 60 ? [2, 3] : id <= 100 ? [3, 3] : id <= 120 ? [3, 4] : [4, 4];
    const account = { talent: id <= 10 ? 0 : Math.floor(id / 2), star: id <= 60 ? 0 : Math.min(2, Math.floor(id / 70)), items: [], upgrades: {} };
    for (let index = 0; index < PARTS.length; index++) {
        const grade = gradeOverride === undefined ? grades[index % 2] : gradeOverride;
        if (grade === 0 && PARTS[index] !== 'weapon') continue;
        /** 当前工程武器物品仅灰绿两档，按真实可用品质建模，禁止虚构蓝紫武器。 */
        const actualGrade = PARTS[index] === 'weapon' ? Math.min(2, Math.max(1, grade)) : Math.max(1, grade);
        const choices = Object.entries(table('equipmentData')).filter(([, row]) => row.itemType === PARTS[index] && row.grade === actualGrade && !row.systemOnly);
        const [itemId] = id <= 10 && PARTS[index] === 'weapon' ? choices.find(([itemId]) => Number(itemId) === table('heroData')[1].defaultWeaponItemId) : choices[index % choices.length];
        const cap = table('equipmentGrowthData')[actualGrade].maxLevel;
        const full = [20, 50, 100].includes(id);
        const enhanceLevel = id <= 10 ? 1 : full ? cap : id <= 40 ? Math.ceil(cap / 2) : id <= 150 ? Math.ceil(cap / 2) : Math.round(cap * (.5 + (id - 150) / 100));
        account.items.push({ itemId: Number(itemId), enhanceLevel: Math.min(cap, enhanceLevel) });
    }
    return account;
}
/** 局外所有资源进度和真实装备属性接入同一正式角色状态。 */
function profile(account, build, picks, heroId = 1) {
    /** 完整基础属性、正式天赋累计与进阶效果。 */
    const hero = table('heroData')[heroId];
    const state = new CharacterAttributeState({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
        moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius,
        hpRegen: hero.hpRegen, attackInterval: 0, attackRange: 0, skillRange: 0 });
    const talent = new TalentData(() => table('talentData'), () => {}, () => 0);
    talent.restore(account.talent);
    state.begin('outGameUpgrade', 1);
    for (const effect of [...talent.effects, ...getHeroStarEffects(table('heroStarGrowthData'), hero.starGrowthGroupId, account.star)]) {
        assert.ok(Object.hasOwn(EFFECTS, effect.key), `成长效果未覆盖：${effect.key}`);
        state.add(...EFFECTS[effect.key], effect.value);
    }
    state.end();
    const data = { state, talent: talent.totals };
    /** 装备属性使用实际独立实例，散件基线不加入套装技能的额外优势。 */
    const attributes = { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 };
    for (const item of account.items) for (const effect of gear.getItemAttributes(item)) attributes[effect.key] += effect.value;
    data.state.setEquipment(attributes);
    data.state.begin('outGameUpgrade', 2);
    for (const [id, level] of Object.entries(account.upgrades)) {
        if (level === 0) continue;
        const meta = table('shopUpgradeData')[id];
        const row = table(meta.upgradeTable)[level];
        for (const effectId of meta.effectId) {
            const key = table('effectData')[effectId].effectKey;
            assert.ok(Object.hasOwn(EFFECTS, key), `局外升级效果未覆盖：${key}`);
            data.state.add(...EFFECTS[key], row.value);
        }
    }
    data.state.end();
    /** 先四把一级，再二级，然后攻击词条；冷却词条须有二级血滴子解锁。 */
    /** 当前穿戴武器决定免费开局词条，额外选择不超过五个武器槽。 */
    const weaponItem = account.items.find(item => table('equipmentData')[item.itemId].itemType === 'weapon');
    assert.ok(weaponItem !== undefined, '验算账号必须明确提供开局武器');
    const loadoutHost = Object.assign(new WeaponLoadout(), { getSlotInstances: () => [null, null, null, weaponItem, null, null],
        getRow: id => table('equipmentData')[id] });
    const loadout = loadoutHost.getWeaponLoadout(heroId);
    const initialSkill = Object.values(table('optionData')).find(row => row.optionType === 'weapon' && row.optionId === loadout.entryId).skillId;
    const selected = [initialSkill, ...build.weapons.filter(id => id !== initialSkill)].slice(0, table('gameRules')[1].defaultWeaponSlotCount);
    const weapons = new Map([[initialSkill, 1]]);
    let remaining = picks;
    for (const id of selected.slice(1)) if (remaining > 0) { weapons.set(id, 1); remaining--; }
    for (const id of selected) if (remaining > 0 && weapons.has(id)) { weapons.set(id, WEAPON_LEVEL_CAP); remaining--; }
    const attack = Math.min(3, remaining);
    remaining -= attack;
    const cooldown = weapons.has(1009) && weapons.get(1009) === 2 ? Math.min(3, remaining) : 0;
    remaining -= cooldown;
    for (const [id, level] of [[101, attack], [108, cooldown]]) {
        if (level === 0) continue;
        const row = Object.values(table('optionData')).find(row => row.optionId === id && row.level === level);
        const key = table('effectData')[row.effectId].effectKey;
        data.state.begin('entry', id);
        data.state.add(...EFFECTS[key], row.value);
        data.state.end();
    }
    return { ...data, account, weapons, heroId, loadout, initialSkill, usedPicks: picks - remaining, attackEntry: attack, cooldownEntry: cooldown };
}
/** 逐出生时刻读取生命、攻击、护甲倍率，保留关卡、波次、半场三层。 */
function stageRows(id) {
    const runtime = stage(id);
    const rows = [];
    for (const wave of runtime.waveList) for (const entry of wave.enemySpawnList) {
        const unit = table('unitData')[entry.enemyId];
        for (let index = 0; index < entry.count; index++) {
            const at = wave.startTime + index * entry.spawnInterval;
            const half = at >= runtime.plannedDuration / 2 ? unit.unitType === 'boss' ? runtime.secondHalfBossScaling : runtime.secondHalfScaling
                : { health: 1, attack: 1, armor: 1, speed: 1, experience: 1 };
            rows.push({ id: entry.enemyId, type: unit.unitType, at, health: unit.health * wave.baseMultiplier * half.health,
                attack: unit.attack * wave.baseMultiplier * half.attack, armor: unit.armor * wave.baseMultiplier * half.armor,
                experience: Math.floor(table('dropItemData')[502].effectValue[0] * unit.experienceDropMultiplier * half.experience),
                multiplier: wave.baseMultiplier, half });
        }
    }
    rows.sort((a, b) => a.at - b.at);
    return { id, runtime, rows, seconds: runtime.plannedDuration, daytime: table('mapData')[id].daytime };
}
/** 按累计经验逐级扣除正式需求，等级并不直接等于可用升级次数。 */
function experienceLevel(experience) {
    let level = 1;
    while (table('expData')[level] !== undefined && experience >= table('expData')[level].needExp) experience -= table('expData')[level++].needExp;
    return level;
}
/** 正式纯属性方法提取，冷却、暴击和技能继承规则均不使用旧冻结夹具。 */
const Stats = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['buildSkillDamageEffect', 'buildSkillCritRate', 'buildSkillCritDamage',
    'isSkillAffectedByBaseAttr', 'buildBaseOnlyPercentBonusValue', 'buildEntryOnlyPercentBonusValue', '_applyPercentBonus',
    'readSkillModifiers', 'buildCooldownSpeedFinalValue', 'buildSkillDurationValue', 'readSkillCoefficient', 'buildSkillCountValue', 'calculateTakenDamage', 'buildActiveSkillCooldown'], {
    hasSkillRuntimeAffectedAttrKey: (config, key) => config.affectedAttrIdList[0] === 1 || config.affectedAttrKeyList.includes(key),
    hasSkillRuntimeAffectedEntryId: (config, id) => config.affectedEntryIdList.includes(id),
}, true);
/** 将正式状态绑定给战斗属性方法，仅隔离引擎与未装备的词条。 */
function statHost(data) {
    const hero = table('heroData')[data.heroId];
    return Object.assign(new Stats(), { _characterAttributes: data.state, attack: data.state.get('attack'),
        _baseCritRate: hero.baseCritRate, _baseCritDamage: hero.baseCritDamage, armor: data.state.get('armor'), armorConstant: 1000,
        damageReductionPercent: data.state.get('damageReduction'), getEntryEffectValue: (id, key) => id === 108 && key === 'addCooldownReducePct'
            ? data.cooldownEntry * 8 : 0,
        getTotalSkillEntryIndependentAddValue: key => key === 'addCritRate' ? data.state.get('critRate') - hero.baseCritRate
            : key === 'addCritDamage' ? data.state.get('critDamage') - hero.baseCritDamage : 0,
        getTotalSkillEntryIndependentAddPercent: () => 0, buildSkillRangeValue: value => value });
}
/** 技能频次与覆盖假设分列；不把范围面积当作真实命中数。 */
function skillOutput(model, data, skillId, level, hit = .7) {
    const config = model.runtime.getSkillRuntimeConfig(skillId, level);
    const row = Object.values(table(table('skillData')[skillId].table)).find(row => row.skillId === skillId && row.level === level);
    assert.ok(row !== undefined, `技能等级缺失：${skillId}/${level}`);
    const host = statHost(data);
    const cooldown = host.buildActiveSkillCooldown(config.cooldownByLevel[0], config);
    const special = skillId === 1009 ? data.state.get('moveSpeed') * row.moveSpeedToDamageRatio : 0;
    const effect = host.buildSkillDamageEffect(config, config.damageByLevel[0], special);
    /** 对应武器物品的增伤与普通技能增伤加算，不乘整个技能快照。 */
    const snapshot = skillId === data.initialSkill ? { ...effect.skillDamageSnapshot,
        bonusPercent: effect.skillDamageSnapshot.bonusPercent + data.loadout.skillDamageBonusPercent } : effect.skillDamageSnapshot;
    const damage = calculateSkillSnapshotDamage(snapshot, effect.value, 0) * (1 + Math.min(100, snapshot.critRate) / 100 * snapshot.critDamage / 100);
    const value = key => { assert.ok(Array.isArray(row[key]), `技能数组缺失：${skillId}.${key}`); return row[key][0]; };
    let hits = 0;
    let cycle = cooldown;
    let targets = 1;
    let singleChance = hit;
    let duration = 0;
    switch (skillId) {
        case 1006:
            hits = value('waveCountByLevel'); cycle += Math.max(0, hits - 1) * row.waveInterval; targets = row.piercing ? 2 : 1; break;
        case 1001:
            hits = row.projectileCount * value('waveCountByLevel'); cycle += Math.max(0, value('waveCountByLevel') - 1) * row.waveInterval;
            singleChance *= Math.min(1, (row.explosionRadius + 25) ** 2 / row.spawnRadius ** 2); targets = 2.5; break;
        case 1002:
            hits = 1; cycle += Math.max(0, value('jumpCountByLevel') - 1) * row.jumpInterval;
            targets = Array.from({ length: value('jumpCountByLevel') }, (_, index) => (1 - value('damageDecayByLevel')) ** index).reduce((sum, n) => sum + n, 0); break;
        case 1003: hits = value('projectileCountByLevel'); targets = 4; break;
        case 1004:
            duration = host.buildSkillDurationValue(config, value('durationByLevel')); hits = duration / row.tickInterval; cycle += duration; targets = 2.5; break;
        case 1005:
            duration = host.buildSkillDurationValue(config, value('durationByLevel'));
            hits = host.buildSkillCountValue(config, value('swordCountByLevel')) * value('rotateSpeedByLevel') / 360 * duration;
            cycle += duration; targets = 2.5; singleChance *= .6; break;
        case 1007:
            hits = value('waveCountByLevel'); cycle += Math.max(0, hits - 1) * row.waveInterval; targets = 2;
            break;
        case 1008: hits = 0; targets = 0; break;
        case 1009: hits = value('projectileCountByLevel') * 2; cycle += 1.2; targets = 3; break;
        case 1010: hits = value('explosionCountByLevel'); targets = 5; singleChance *= .5; break;
        case 1011: hits = value('projectileCountByLevel'); cycle += Math.max(0, hits - 1) * row.waveInterval; targets = row.projectileCountPerWave * 2; break;
        default: throw new Error(`普通武器频次未覆盖：${skillId}`);
    }
    assert.ok(Number.isFinite(cycle) && cycle > 0 && Number.isFinite(damage));
    const tickDamage = skillId === 1007 ? calculateSkillSnapshotDamage(snapshot, value('dotDamageByLevel'), 0)
        * (1 + Math.min(100, snapshot.critRate) / 100 * snapshot.critDamage / 100) : 0;
    const dotHits = skillId === 1007 ? value('dotDuration') / row.dotTickInterval : 0;
    return { skillId, level, name: config.skillName, damage, hits, cycle, targets, singleChance, hit,
        single: (damage * hits + tickDamage * dotHits) / cycle * singleChance,
        crowd: (damage * hits + tickDamage * dotHits) / cycle * hit * targets,
        singleHitRate: (hits + dotHits) / cycle * singleChance,
        crowdHitRate: (hits + dotHits) / cycle * hit * targets,
        assumptions: '几何覆盖、保持近战距离、火圈停留及命中率为情景输入；不代表实测。' };
}
/** 正式护甲、固定天赋与消耗品收益只在各自结算层计算一次。 */
function output(model, data, armor, boss, hit = .7, buffs = false, enemyId) {
    let single = 0;
    let crowd = 0;
    if (!weaponOutputCache.has(data)) weaponOutputCache.set(data, new Map());
    const cache = weaponOutputCache.get(data);
    if (!cache.has(hit)) cache.set(hit, [...data.weapons].map(([id, level]) => skillOutput(model, data, id, level, hit)));
    const resistance = { MELEE: 1, RANGED: 1 };
    if (enemyId !== undefined && table('unitData')[enemyId].useSkill !== undefined) {
        for (const id of table('unitData')[enemyId].useSkill) if (table('enemySkillData')[id].table === 'damageResistance') {
            const row = Object.values(table('damageResistance')).find(row => row.skillId === id);
            resistance[row.damageType] *= 1 - row.reductionPercent / 100;
        }
    }
    for (const skill of cache.get(hit)) {
        const fixed = boss ? data.talent.bossDamageBonus : data.talent.monsterDamageBonus;
        const multiplier = buffs ? boss ? 1.2 : 1.1 : 1;
        const typed = resistance[table('skillData')[skill.skillId].damageType];
        single += (skill.single * multiplier + fixed * skill.singleHitRate) * 1000 / (1000 + armor) * typed;
        crowd += (skill.crowd * multiplier + fixed * skill.crowdHitRate) * 1000 / (1000 + armor) * typed;
    }
    return { single, crowd };
}
/** 每阶段真实出生预算与可达等级对照，不将最终构筑套到开场。 */
function combat(model, account, summary, build = BUILDS[0], hit = .7, heroId = 1) {
    const phases = [];
    let experience = 0;
    for (let phase = 0; phase < 10; phase++) {
        const start = phase * summary.seconds / 10;
        const end = (phase + 1) * summary.seconds / 10;
        const ordinary = summary.rows.filter(row => row.type === 'enemy' && row.at >= start && row.at < end);
        const level = experienceLevel(experience);
        const data = profile(account, build, level - 1, heroId);
        const dps = output(model, data, 0, false, hit).crowd;
        /** 青铜远程减伤、青蛙近战减伤必须按当前构筑的伤害类型占比换算。 */
        const typedDps = new Map();
        let work = 0;
        for (const row of ordinary) {
            if (!typedDps.has(row.id)) typedDps.set(row.id, output(model, data, 0, false, hit, false, row.id).crowd);
            work += row.health * (1 + row.armor / 1000) * dps / typedDps.get(row.id);
        }
        phases.push({ phase, level, weapons: Object.fromEntries(data.weapons), attack: data.state.get('attack'),
            hp: data.state.get('maxHp'), armor: data.state.get('armor'), dps, pressure: work / (end - start),
            margin: work === 0 ? null : dps * (end - start) / work });
        experience += ordinary.reduce((sum, row) => sum + row.experience, 0) * .7;
    }
    const finalData = profile(account, build, experienceLevel(experience) - 1, heroId);
    const boss = summary.rows.find(row => row.type === 'boss');
    const bossDps = boss === undefined ? null : output(model, finalData, boss.armor, true, hit).single;
    const bossSeconds = boss === undefined ? null : boss.health / bossDps;
    /** 末期基础接触和多个技能同时命中单列，固定减伤后再过护甲与免伤。 */
    const host = statHost(finalData);
    const incoming = row => Math.max(10, host.calculateTakenDamage(Math.max(0, row.attack - (row.type === 'boss'
        ? finalData.talent.bossDamageReduction : finalData.talent.monsterDamageReduction))));
    const ordinary = summary.rows.filter(row => row.type === 'enemy');
    const contact = Math.max(...ordinary.map(incoming));
    return { id: summary.id, heroId, build: build.name, hit, seconds: summary.seconds, daytime: summary.daytime, phases,
        minimumMargin: Math.min(...phases.filter(row => row.margin !== null).map(row => row.margin)),
        lateMargin: phases[9].margin, bossSeconds, bossDps, bossSpawnAt: boss === undefined ? null : boss.at,
        hp: finalData.state.get('maxHp'), attack: finalData.state.get('attack'), armor: finalData.state.get('armor'),
        maxContact: contact, contactHitsToDeath: finalData.state.get('maxHp') / contact,
        starSkills: Object.fromEntries(getHeroStarSkillLevels(table('heroStarGrowthData'), table('heroData')[heroId].starGrowthGroupId,
            account.star, table('heroData')[heroId].useSkill)),
        activeSkillIncluded: false, limitation: '主动技能、套装、恢复、控制及彩词条不作保底输出，另列配置与收益；夜间狂暴Boss不计必杀目标。' };
}
/** 账号资源账本：真实奖励、价格与强化费用，不提前发当日或每周奖励。 */
function economy(summaries, options = {}) {
    const { samples = 500, gamesPerDay = 10, dailyGames, refreshes = 0, signSet = false, extraBoxes = 2, repeatEvery = 0, failedRetries = false } = options;
    /** 日历预算来自正式体力时间轴，避免把9.6局直接截断成每天9局。 */
    const dayEnds = [];
    for (let day = 0, cumulative = 0; day < 60; day++) {
        cumulative += dailyGames === undefined ? gamesPerDay : dailyGames[day % dailyGames.length]; dayEnds.push(cumulative);
    }
    const dayForRun = runs => { const index = dayEnds.findIndex(end => end > runs); assert.ok(index >= 0, '体力日历不足'); return index + 1; };
    const targets = { 20: 1, 30: 1, 40: 2, 50: 2, 60: 2, 80: 3, 100: 3, 120: 3, 150: 4, 170: 4, 200: 4 };
    const result = Object.fromEntries(Object.keys(targets).map(id => [id, []]));
    const boxes = new Map(summaries.map(summary => [summary.id, new TreasureBoxRewardData(table('mapData')[summary.id], table('globalDropData'), table('equipmentData'), () => {})]));
    for (let trial = 0; trial < samples; trial++) {
        const random = rng(20261028 + trial * 65537);
        const account = { talent: 0, star: 0, upgrades: {}, items: [] };
        const inventory = [];
        const fragment = [0, 0];
        const ledger = { jade: table('gameRules')[1].defaultGold, material: 0, earned: 0, spent: 0, materialEarned: 0, materialSpent: 0,
            equipment: 0, duplicates: 0, purchases: 0, runs: 0, days: 0, weeklyClaims: 0 };
        let nextUid = 1;
        const score = equipmentScore;
        const select = () => { account.items = PARTS.map(part => inventory.filter(item => table('equipmentData')[item.itemId].itemType === part)
            .sort((a, b) => score(b) - score(a))[0]).filter(item => item !== undefined); };
        const grant = (id, count) => {
            if (id === 501) { ledger.jade += count; ledger.earned += count; }
            else if (id === 20004) { ledger.material += count; ledger.materialEarned += count; }
            else if (id === 20007) for (let index = 0; index < count; index++) fragment[Math.floor(random() * 2)]++;
            else if (id === 20001 || id === 20002) fragment[id - 20001] += count;
            else if (table('equipmentData')[id] !== undefined) for (let index = 0; index < count; index++) {
                const row = table('equipmentData')[id];
                if (inventory.some(item => table('equipmentData')[item.itemId].itemType === row.itemType)) ledger.duplicates++;
                inventory.push({ uid: nextUid++, itemId: id, enhanceLevel: row.initEnhanceLevel }); ledger.equipment++;
            }
        };
        const spend = cost => { ledger.jade -= cost; ledger.spent += cost; assert.ok(ledger.jade >= 0); };
        const shop = new DailyShopData(table, () => {}, () => ledger.jade,
            (id, count, price) => { spend(price); grant(id, count); ledger.purchases++; }, () => table('gameRules')[1].shopRefreshLimit);
        shop.buildConfig();
        grant(table('heroData')[1].defaultWeaponItemId, 1); select();
        /** 每日刷新只发生配置允许的次数，购买可在本日战斗收入到账后执行。 */
        let offers = [];
        const openDay = day => {
            ledger.days = day;
            if (day <= 7) {
                const sign = table('dailySignData')[day];
                if (signSet || ![4, 5, 6].includes(day)) grant(sign.rewardIds, sign.rewardCounts);
            }
            const original = Math.random;
            Math.random = random;
            try {
                offers = [];
                shop._state = { day: new Date(new Date().setHours(0, 0, 0, 0)).getTime(), configVersion: 3, refreshCount: 0, slots: shop.rollSlots() };
                offers.push(...shop.getOffers().map(offer => ({ ...offer, bought: false })));
            } finally { Math.random = original; }
        };
        /** 支付所有升级成本，局外攻击/护甲优先；锁定项目不预支权限。 */
        const develop = () => {
            select();
            for (const offer of offers) {
                if (offer.bought || ledger.jade < offer.price) continue;
                const row = table('equipmentData')[offer.itemId];
                const previous = row === undefined ? undefined : account.items.find(item => table('equipmentData')[item.itemId].itemType === row.itemType);
                const better = row !== undefined && (previous === undefined || score({ itemId: offer.itemId, enhanceLevel: row.initEnhanceLevel }) > score(previous));
                if (better || offer.itemId === 20004 && ledger.material < 100) {
                    // 商品来自正式商城报价，保持单件数量和本轮购买限制。
                    spend(offer.price); grant(offer.itemId, offer.quantity); ledger.purchases++; offer.bought = true; select();
                }
            }
            for (const id of [1, 2, 5, 6, 7]) {
                const current = account.upgrades[id] === undefined ? 0 : account.upgrades[id];
                const meta = table('shopUpgradeData')[id];
                const next = table(meta.upgradeTable)[current + 1];
                if (next !== undefined && ledger.jade >= next.cost * 4) { spend(next.cost); account.upgrades[id] = current + 1; }
            }
            while (account.talent < Object.keys(table('talentData')).length && ledger.jade >= table('talentData')[account.talent + 1].price * 4) {
                spend(table('talentData')[account.talent + 1].price); account.talent++;
            }
            while (account.star < 5 && fragment[0] >= table('heroStarGrowthData')[100101 + account.star].fragmentCost) {
                fragment[0] -= table('heroStarGrowthData')[100101 + account.star].fragmentCost; account.star++;
            }
            /** 同部位仅强化一件潜力最高的装备，保留旧装备直到属性更高。 */
            for (const part of PARTS) {
                const candidates = inventory.filter(item => table('equipmentData')[item.itemId].itemType === part);
                candidates.sort((a, b) => score({ ...b, enhanceLevel: table('equipmentGrowthData')[table('equipmentData')[b.itemId].grade].maxLevel })
                    - score({ ...a, enhanceLevel: table('equipmentGrowthData')[table('equipmentData')[a.itemId].grade].maxLevel }));
                if (candidates.length === 0) continue;
                const item = candidates[0];
                const growth = table('equipmentGrowthData')[table('equipmentData')[item.itemId].grade];
                const rule = table('equipmentEnhanceMaterialData')[1];
                while (item.enhanceLevel < growth.maxLevel) {
                    const cost = Math.ceil(growth.costBase * growth.costRate ** (item.enhanceLevel - 1));
                    const n = item.enhanceLevel + 2 - rule.startLevel;
                    const material = n > 0 ? Math.max(1, Math.round(rule.quadraticRate * n * n + rule.linearRate * n)) : 0;
                    if (ledger.jade < cost || ledger.material < material) break;
                    spend(cost); ledger.material -= material; ledger.materialSpent += material; item.enhanceLevel++;
                }
            }
            select();
        };
        let kills = 0;
        let signKillsGranted = false;
        for (const summary of summaries) {
            /** 首通前快照只含已经获得的奖励；禁止用本关结算收入反推本关首通能力。 */
            const openingDay = dayForRun(ledger.runs);
            if (openingDay !== ledger.days) { openDay(openingDay); develop(); }
            const beforeCombat = JSON.parse(JSON.stringify(account));
            /** 可配置固定重刷情景，不假装此比例来自真实玩家胜率。 */
            const repeat = repeatEvery > 0 && summary.id % repeatEvery === 0 ? 1 : 0;
            for (let attempt = 0; attempt <= repeat; attempt++) {
                const day = dayForRun(ledger.runs);
                if (day !== ledger.days) openDay(day);
                ledger.runs++;
                const failed = failedRetries && attempt < repeat;
                const fraction = failed ? .5 : 1;
                const elites = Math.floor(summary.rows.filter(row => row.type === 'elites').length * fraction);
                const bosses = summary.daytime && !failed ? summary.rows.filter(row => row.type === 'boss').length : 0;
                grant(501, failed ? 0 : table('mapData')[summary.id].rewardNum[0]);
                grant(501, elites * getEnemyJadeReward(summary.id, false) + bosses * getEnemyJadeReward(summary.id, true));
                for (let box = 0; box < elites + bosses + Math.floor(extraBoxes * fraction); box++) {
                    const reward = boxes.get(summary.id).rollReward(random)[0];
                    if (reward.kind === 'equipment') grant(reward.equipmentId, 1);
                    else if (reward.kind === 'item') grant(reward.itemId, reward.count);
                }
                if (summary.id === 5 && attempt === repeat) grant(601, 1);
                kills += Math.round(summary.rows.filter(row => row.type === 'enemy').length * .7 * fraction);
                if (signSet && !signKillsGranted && kills >= table('taskData')[9001].value) { grant(40004, 1); signKillsGranted = true; }
                if (signSet && summary.id === 30 && attempt === repeat) grant(40005, 1);
                /** 当前对局不能使用结算后获得的资源；此处仅记录下一场可用的状态。 */
                develop();
                if (ledger.runs === dayEnds[day - 1]) {
                    for (const row of Object.values(table('taskActivityRewardData')).filter(row => row.activityType === 'daily'))
                        row.rewardIds.forEach((id, index) => grant(id, row.rewardCounts[index]));
                    if (day % 7 === 0) {
                        ledger.weeklyClaims++;
                        for (const row of Object.values(table('taskActivityRewardData')).filter(row => row.activityType === 'weekly'))
                            row.rewardIds.forEach((id, index) => grant(id, row.rewardCounts[index]));
                    }
                    /** 广告刷新按顺序消费，旧一轮未买商品不能带入后续轮。 */
                    const original = Math.random;
                    Math.random = random;
                    try {
                        develop();
                        for (let refresh = 1; refresh <= refreshes; refresh++) {
                            shop._state = { day: new Date(new Date().setHours(0, 0, 0, 0)).getTime(), configVersion: 3, refreshCount: refresh, slots: shop.rollSlots() };
                            offers = shop.getOffers().map(offer => ({ ...offer, bought: false }));
                            develop();
                        }
                    } finally { Math.random = original; }
                }
            }
            assert.equal(ledger.earned - ledger.spent, ledger.jade - table('gameRules')[1].defaultGold);
            assert.equal(ledger.materialEarned - ledger.materialSpent, ledger.material);
            if (Object.hasOwn(targets, summary.id)) {
                const qualities = PARTS.map(part => { const item = account.items.find(item => table('equipmentData')[item.itemId].itemType === part);
                    return item === undefined ? 0 : table('equipmentData')[item.itemId].grade; });
                const full = account.items.length === 6 && account.items.every(item => item.enhanceLevel === table('equipmentGrowthData')[table('equipmentData')[item.itemId].grade].maxLevel);
                result[summary.id].push({ account: JSON.parse(JSON.stringify(account)), beforeCombat, ledger: { ...ledger }, qualities,
                    targetComplete: qualities.every(grade => grade >= targets[summary.id]),
                    availableQualityComplete: qualities.every((grade, index) => grade >= (PARTS[index] === 'weapon' ? Math.min(2, targets[summary.id]) : targets[summary.id])),
                    allEnhanced: full, fragment: [...fragment] });
            }
        }
    }
    return { options: { samples, gamesPerDay, dailyGames, refreshes, signSet, extraBoxes, repeatEvery, failedRetries }, targets, accounts: result };
}
/** 百分位统一采用升序最近秩，长尾单独保留。 */
function percentile(values, proportion) { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.max(0, Math.ceil(sorted.length * proportion) - 1)]; }
/** 只以实际账号装备、天赋及星级核对战斗，不用理想装备替代经济产出。 */
function summarizeEconomy(model, simulation, summaries) {
    return { options: simulation.options, milestones: Object.entries(simulation.accounts).map(([id, accounts]) => {
        const fights = accounts.map(row => combat(model, row.beforeCombat, summaries[Number(id) - 1]));
        return { id: Number(id), targetQualityRate: accounts.filter(row => row.targetComplete).length / accounts.length,
            fullyEnhancedRate: accounts.filter(row => row.allEnhanced).length / accounts.length,
            availableQualityRate: accounts.filter(row => row.availableQualityComplete).length / accounts.length,
            days: percentile(accounts.map(row => row.ledger.days), .5), jadeP50: percentile(accounts.map(row => row.ledger.jade), .5),
            talentP50: percentile(accounts.map(row => row.account.talent), .5), starP50: percentile(accounts.map(row => row.account.star), .5),
            meanEnhance: accounts.reduce((sum, row) => sum + row.account.items.reduce((sum, item) => sum + item.enhanceLevel, 0), 0) / accounts.length / 6,
            minMarginP10: percentile(fights.map(row => row.minimumMargin), .1), lateMarginP10: percentile(fights.map(row => row.lateMargin), .1),
            bossSecondsP90: fights[0].bossSeconds === null ? null : percentile(fights.map(row => row.bossSeconds), .9),
            contactHitsP10: percentile(fights.map(row => row.contactHitsToDeath), .1),
            example: accounts[Math.floor(accounts.length / 2)] };
    }) };
}
/** 主动技能、进阶、敌技叠加、套装与消耗品单列，额外优势不作为散件通关前提。 */
function systemsReport(model, summaries) {
    const active = [];
    for (const heroId of [1, 2]) for (const star of [0, 1, 2, 3, 4, 5]) {
        const account = { ...referenceAccount(200), star };
        const data = profile(account, BUILDS[0], 25, heroId);
        const actor = model.profile(heroId, 0);
        Object.assign(actor.stats, statHost(data));
        const levels = getHeroStarSkillLevels(table('heroStarGrowthData'), table('heroData')[heroId].starGrowthGroupId, star, table('heroData')[heroId].useSkill);
        for (const id of heroId === 1 ? [104, 102] : [105, 107]) {
            const result = model.build(id, actor, levels.get(id));
            active.push({ heroId, star, skillId: id, level: levels.get(id), attack: data.state.get('attack'),
                oneHitDamage: result.damage, criticalDamage: result.criticalDamage,
                /** 主动技能允许不声明继承属性，直接复用正式整理器的缺省语义。 */
                cooldown: result.config.cooldownByLevel[0] / (1 + (model.hasSkillRuntimeAffectedAttrKey(result.config, 'cooldownReduce')
                    ? data.state.getSkillModifiers('cooldownSpeed', true, []).percent : 0) / 100), config: result.config });
        }
    }
    const enemies = [];
    for (const id of [1, 10, 20, 50, 100, 150, 200]) {
        const summary = summaries[id - 1];
        const data = profile(referenceAccount(id), BUILDS[0], 25);
        const host = statHost(data);
        const hits = [];
        for (const enemyId of new Set(summary.rows.map(row => row.id))) {
            const instances = summary.rows.filter(row => row.id === enemyId);
            const unit = table('unitData')[enemyId];
            if (unit.useSkill === undefined) continue;
            const late = instances.reduce((selected, row) => row.multiplier * row.half.attack > selected.multiplier * selected.half.attack ? row : selected);
            for (const skillId of unit.useSkill) {
                const definition = table('enemySkillData')[skillId];
                const rows = Object.values(table(definition.table)).filter(row => row.skillId === skillId);
                for (const row of rows) {
                    const fixed = late.type === 'boss' ? data.talent.bossDamageReduction : data.talent.monsterDamageReduction;
                    const damage = typeof row.damage === 'number' ? Math.max(10, host.calculateTakenDamage(Math.max(0, row.damage * late.multiplier * late.half.attack - fixed))) : null;
                    const hit = { enemyId, skillId, damage, config: row, copiesInBudget: instances.length, rawMultiplier: late.multiplier * late.half.attack };
                    hits.push(hit);
                }
            }
        }
        const highest = hits.filter(row => row.damage !== null).map(row => row.damage).sort((a, b) => b - a);
        enemies.push({ id, hp: data.state.get('maxHp'), skills: hits,
            threeSkillOverlap: highest.slice(0, 3).reduce((sum, value) => sum + value, 0),
            limitation: '三种最高单段叠加为伤害上界情景，弹幕多发可继续叠加；未声称已模拟可躲避空间和召唤存活。' });
    }
    const summon = table('unitData')[901];
    const summons = [2, 4, 5].map(pieces => ({ pieces, count: pieces === 5 ? 2 : 1,
        rawDpsIfAlive: summon.attack / summon.attackInterval * (pieces === 5 ? 2 : 1),
        survivalScenarios: [0, .5, 1], respawnCooldown: pieces >= 4 ? 20 : 30, lifetime: '常驻，死亡后独立冷却',
        limitation: '永久存活为理论上限，实际受索敌、寻路、死亡、目标护甲影响，不纳入散件保底。' }));
    const costs = Object.entries(table('equipmentGrowthData')).map(([grade, row]) => ({ grade: Number(grade),
        perItemGold: Array.from({ length: row.maxLevel - 1 }, (_, index) => Math.ceil(row.costBase * row.costRate ** index)).reduce((sum, value) => sum + value, 0) }));
    const buffs = [20, 100, 200].map(id => {
        const data = profile(referenceAccount(id), BUILDS[0], 25);
        const boss = summaries[id - 1].rows.find(row => row.type === 'boss');
        return { id, catGrossBonus: table('mapData')[id].rewardNum[0], catPrice: table('consumableData')[20008].price,
            riceDpsRatio: output(model, data, boss.armor, true, .7, true).single / output(model, data, boss.armor, true).single,
            mercuryDpsRatio: output(model, data, 0, false, .7, true).crowd / output(model, data, 0, false).crowd,
            charmTakenDamageRatioBeforeFloor: .8 };
    });
    return { active, enemies, summons, costs, buffs, sets: table('equipmentSetData'),
        allPlayerSkills: Object.entries(table('skillData')).map(([id, row]) => ({ skillId: Number(id), ...row,
            levels: Object.values(table(row.table)).filter(level => level.skillId === Number(id)) })),
        sideQuests: { config: table('questData'), buildings: table('buildingData'),
            limitation: '本轮未扩展支线功能；指定精英、方尖碑实际地图走位及建塔/保险流程仍需实战验收。' } };
}
/** 主入口：所有建议必须先在前十关通过，再生成全关卡曲线。 */
async function run(options = {}) {
    const { samples = 100, label = 'current' } = options;
    fs.mkdirSync(DIRECTORY, { recursive: true });
    if (label.startsWith('before')) Object.assign(table('mapData'), JSON.parse(fs.readFileSync(path.join(DIRECTORY, 'backup/mapData.json'), 'utf8')));
    const model = await createActiveSkillModel();
    const summaries = Array.from({ length: 200 }, (_, index) => stageRows(index + 1));
    const reference = [];
    for (const summary of summaries) for (const build of BUILDS) reference.push(combat(model, referenceAccount(summary.id), summary, build));
    console.log('200关三种二级武器构筑基线已计算。');
    const gameBudget = stamina(30, 0);
    const suppliedBudget = stamina(30, table('gameRules')[1].physicalAdDailyLimit);
    const natural = gameBudget.meanAfterFirstWeek;
    const supplied = suppliedBudget.meanAfterFirstWeek;
    const economies = [];
    for (const cohort of [
        { gamesPerDay: natural, dailyGames: gameBudget.days, refreshes: 0, signSet: false, extraBoxes: 2 },
        { gamesPerDay: natural, dailyGames: gameBudget.days, refreshes: 0, signSet: true, extraBoxes: 2 },
        { gamesPerDay: supplied, dailyGames: suppliedBudget.days, refreshes: table('gameRules')[1].shopRefreshLimit, signSet: true, extraBoxes: 2 },
        { gamesPerDay: natural, dailyGames: gameBudget.days, refreshes: 0, signSet: false, extraBoxes: 0, repeatEvery: 4, failedRetries: true },
    ]) {
        economies.push(summarizeEconomy(model, economy(summaries, { ...cohort, samples }), summaries));
        console.log(`已完成账号情景：${JSON.stringify(cohort)}`);
    }
    /** 全普通武器一二级清单，主动技能等级与效果另行从进阶表导出。 */
    const skillData = profile(referenceAccount(100), BUILDS[0], 20);
    const weapons = Object.keys(table('skillData')).map(Number).filter(id => id >= 1001 && id <= 1011)
        .flatMap(id => [1, 2].map(level => skillOutput(model, skillData, id, level)));
    const report = { seed: 20261028, weaponLevelCap: WEAPON_LEVEL_CAP, label, stamina: [gameBudget, suppliedBudget],
        rules: table('gameRules')[1], reference, economies, weapons, systems: systemsReport(model, summaries),
        probability: { boxes: [1, 5, 100, 200].map(id => probability(id, 100000)), shops: [1, 200].map(id => shopProbability(id, 30000)) },
        growth: { equipment: table('equipmentGrowthData'), material: table('equipmentEnhanceMaterialData'), hero: table('heroStarGrowthData'), talent: table('talentData') },
        milestones: MILESTONES.map(id => reference.find(row => row.id === id && row.build === '均衡')),
        limitations: ['命中率70%、范围覆盖、70%击杀拾取及额外0/2箱是情景，不是实测胜率。',
            '前三组账号经济假设推进成功；第四组固定每四关一次半程失败后重试，保留半数拾取、不发通关奖励，不当作真实失败率。',
            '账号战斗使用首通前已获得的装备，装备品质达标率另统计节点结算后库存。',
            '角色主动技能、控制、套装和消耗品不作为正常散件通关必须输出；进阶属性已计入。',
            '全部周常完成和日活全领按用户重度情景；实际领取时点按日末、每七日末。'] };
    fs.writeFileSync(path.join(DIRECTORY, `${label}.json`), JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.table(report.milestones.map(row => ({ id: row.id, seconds: row.seconds, attack: row.attack, margin: row.minimumMargin.toFixed(2), late: row.lateMargin.toFixed(2), boss: row.bossSeconds === null ? null : Math.round(row.bossSeconds) })));
    for (const cohort of economies) { console.log(cohort.options); console.table(cohort.milestones.map(({ example, ...row }) => row)); }
    return report;
}
if (require.main === module) run({ label: process.argv[2] === undefined ? 'current' : process.argv[2], samples: process.argv[3] === undefined ? 100 : Number(process.argv[3]) })
    .catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { WEAPON_LEVEL_CAP, BUILDS, PARTS, DIRECTORY, gear, profile, referenceAccount, stageRows, experienceLevel, skillOutput, output, combat, economy, percentile, systemsReport, run };
