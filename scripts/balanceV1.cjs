'use strict';
/** 文件、路径和断言工具。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 使用项目锁定的编译器加载正式纯计算模块。 */
const { load, readConfig, extractClass } = require('./phase0TestHelpers.cjs');
/** 复用正式生态抽样，估算不再读取旧波次中的占位怪物分布。 */
const { buildEcologyCounts } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
/** 正式角色属性、技能快照及装备计算。 */
const { CharacterAttributeState } = load('assets/script/game/battle/attribute/characterAttributeState.ts');
const { calculateSkillSnapshotDamage } = load('assets/script/game/battle/damage/damageContracts.ts');
const { EquipmentData } = load('assets/script/model/equipmentData.ts');
const { TalentData } = load('assets/script/model/talentData.ts');
const { getHeroStarEffects } = load('assets/script/cfg/heroStarGrowthData.ts');
const { resolveEquipmentSets, getEquipmentSetAttributeEffects } = load('assets/script/model/equipmentSetRuntime.ts');
/** 实际配置缓存，避免每次估算重复读盘。 */
const tables = new Map();
const table = name => { if (!tables.has(name)) tables.set(name, readConfig(name)); return tables.get(name); };
/** 从正式关卡加载器提取生态转换，保持固定种子和预算与游戏一致。 */
const Ecology = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', ['applyMonsterEcology'], {
    app: { dataConfig: { getTable: table } }, buildEcologyCounts,
});
/** 属性效果与正式接口一致的操作映射。 */
const effects = {
    addAttack: ['attack', 'FLAT'], addAttackPct: ['attack', 'ADD_PERCENT'],
    addArmor: ['armor', 'FLAT'], addArmorPct: ['armor', 'ADD_PERCENT'],
    addMaxHp: ['maxHp', 'FLAT'], addMaxHpPct: ['maxHp', 'ADD_PERCENT'],
    addMoveSpeed: ['moveSpeed', 'FLAT'], addMoveSpeedPct: ['moveSpeed', 'ADD_PERCENT'],
    addCritRate: ['critRate', 'FLAT'], addCritRatePct: ['critRate', 'ADD_PERCENT'],
    addCritDamage: ['critDamage', 'FLAT'], addCritDamagePct: ['critDamage', 'ADD_PERCENT'],
    addHealthRegen: ['hpRegen', 'FLAT'], addHealthRegenPct: ['hpRegen', 'ADD_PERCENT'],
    addSkillDamagePct: ['skillDamageBonus', 'ADD_PERCENT'], addDamageReductionPct: ['damageReduction', 'FLAT'],
    addCooldownReducePct: ['cooldownSpeed', 'ADD_PERCENT'], addPickupRadiusPct: ['pickupRange', 'ADD_PERCENT'],
    addDurationPct: ['duration', 'ADD_PERCENT'], addSkillRangePct: ['skillRange', 'ADD_PERCENT'],
    addExperiencePct: ['expGain', 'ADD_PERCENT'], addGoldPct: ['goldGain', 'ADD_PERCENT'],
};
/** 估算情景明确列出，不作为胜率或实测操作输入。 */
const tiers = [
    { name: '零养成', star: 0, talent: 0, upgrade: 0, grade: 1, enhance: 1, fullGear: false },
    { name: '轻度养成', star: 1, talent: 10, upgrade: 2, grade: 1, enhance: 3, fullGear: true },
    { name: '中期养成', star: 2, talent: 30, upgrade: 4, grade: 2, enhance: 8, fullGear: true },
    { name: '较高养成', star: 5, talent: 75, upgrade: 5, grade: 4, enhance: 15, fullGear: true },
];
/** 合理选择预算内的代表构筑，输出命中率为模型假设。 */
const builds = [
    { name: '弱构筑', weapons: ['rocketStorm', 'chainLightning', 'trainCharge'], level: 3, attack: 1, crit: 1, cooldown: 1, hit: 0.5 },
    { name: '常规构筑', weapons: ['runeStrike', 'rocketStorm', 'chainLightning', 'orbitSword'], level: 4, attack: 3, crit: 3, cooldown: 3, hit: 0.7 },
    { name: '合理强势', weapons: ['runeStrike', 'rocketStorm', 'rabbitGun', 'orbitSword', 'boomerang'], level: 4, attack: 4, crit: 3, cooldown: 3, hit: 0.85 },
];

/** 使用正式双层属性来源应用单项效果。 */
function apply(state, key, value) {
    assert.ok(Object.hasOwn(effects, key), `模型尚未覆盖属性效果：${key}`);
    state.add(...effects[key], value);
}

/** 按实际装备实例、天赋增量与星级效果构建角色，品质倍率仅由装备系统计算。 */
function player(tier, build, heroId = 1) {
    /** 首个角色的实际基础属性。 */
    const hero = table('heroData')[heroId];
    /** 正式角色属性计算器。 */
    const state = new CharacterAttributeState({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
        moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage,
        pickupRange: hero.pickupRadius, hpRegen: hero.hpRegen, attackInterval: 0, attackRange: 0, skillRange: 0 });
    /** 正式装备实例系统，模型不计算展示战力。 */
    const gear = new EquipmentData(() => table('equipmentData'), () => {}, grade => ({ ...table('equipmentGrowthData')[grade], grade }), () => { throw new Error('模型不应依赖展示战力'); });
    for (const type of tier.fullGear ? ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'] : ['weapon']) {
        /** 当前部位真实存在的最高可用品质装备。 */
        const candidates = Object.entries(table('equipmentData')).filter(([, row]) => row.itemType === type && row.grade <= tier.grade)
            .sort((a, b) => b[1].grade - a[1].grade || Number(a[0]) - Number(b[0]));
        /** 目标装备及其合法强化等级。 */
        const [id, row] = candidates[0];
        gear.addItem(Number(id));
        /** 本次创建的独立实例。 */
        const item = gear.getWarehouseInstances().at(-1);
        gear.equip(1, item.uid);
        // 模型使用合法实例快照设置已有强化档位，不模拟金币扣费操作。
        const snapshot = gear.snapshot();
        for (const instance of snapshot.heroes[1]) if (instance !== null && instance.uid === item.uid) instance.enhanceLevel = Math.min(tier.enhance, table('equipmentGrowthData')[row.grade].maxLevel);
        gear.restore(snapshot);
    }
    state.setEquipment(gear.getHeroAttributes(1));
    /** 正式账号天赋累计器。 */
    const talent = new TalentData(() => table('talentData'), () => {}, () => 0);
    talent.restore(tier.talent);
    state.begin('outGameUpgrade', 1);
    for (const effect of talent.effects) apply(state, effect.key, effect.value);
    for (const effect of getHeroStarEffects(table('heroStarGrowthData'), hero.starGrowthGroupId, tier.star)) apply(state, effect.key, effect.value);
    for (const effect of getEquipmentSetAttributeEffects(resolveEquipmentSets(gear, 1, table('equipmentSetData')))) apply(state, effect.key, effect.value);
    state.end();
    /** 本档位在购买生命商店之前能否完成其生命值解锁任务。 */
    const healthUpgradeAvailable = state.get('maxHp') >= Object.values(table('taskData')).find(row => row.eventKey === 'heroMaxHealth').value;
    state.begin('outGameUpgrade', 2);
    for (const name of ['attackUpgrade', 'armorUpgrade', 'maxHpUpgrade', 'critRateUpgrade', 'cooldownReduceUpgrade']) {
        if (tier.upgrade === 0) continue;
        if (name === 'maxHpUpgrade' && !healthUpgradeAvailable) continue;
        /** 当前已购买等级总加成。 */
        const row = table(name)[Math.min(tier.upgrade, Object.keys(table(name)).length)];
        /** 与正式局外商店一致的效果字段。 */
        const key = { attackUpgrade: 'addAttackPct', armorUpgrade: 'addArmorPct', maxHpUpgrade: 'addMaxHpPct', critRateUpgrade: 'addCritRate', cooldownReduceUpgrade: 'addCooldownReducePct' }[name];
        apply(state, key, row.value);
    }
    state.end();
    for (const [id, level] of [[101, build.attack], [103, build.crit], [108, build.cooldown]]) {
        /** 当前构筑选取的正式属性词条。 */
        const row = Object.values(table('optionData')).find(r => r.optionId === id && r.level === level);
        state.begin('entry', id);
        apply(state, table('effectData')[row.effectId].effectKey, row.value);
        state.end();
    }
    return { state, talent: talent.totals };
}

/** 配置数组在逐等级行中只使用第一项，与正式技能加载器相同。 */
const first = (row, key) => { assert.ok(Array.isArray(row[key]), `技能字段不是数组：${key}`); return row[key][0]; };

/** 按弹数、波数、持续命中、连锁和穿透估算命中频率；几何命中数为明示假设。 */
function skillRate(name, row, cooldown) {
    switch (name) {
        case 'runeStrike': return { hits: first(row, 'waveCountByLevel'), cycle: cooldown + first(row, 'waveCountByLevel') * row.waveInterval, targets: 1.5 };
        case 'rocketStorm': return { hits: row.projectileCount * first(row, 'waveCountByLevel'), cycle: cooldown + first(row, 'waveCountByLevel') * row.waveInterval, targets: 2.5 };
        case 'chainLightning': return { hits: 1, cycle: cooldown + first(row, 'jumpCountByLevel') * row.jumpInterval,
            targets: Array.from({ length: first(row, 'jumpCountByLevel') }, (_, i) => Math.pow(1 - first(row, 'damageDecayByLevel'), i)).reduce((a, b) => a + b, 0) };
        case 'trainCharge': return { hits: first(row, 'projectileCountByLevel'), cycle: cooldown, targets: 5 };
        case 'rabbitGun': return { hits: first(row, 'durationByLevel') / row.tickInterval, cycle: first(row, 'durationByLevel') + cooldown, targets: 2.5 };
        case 'orbitSword': return { hits: first(row, 'swordCountByLevel') * first(row, 'rotateSpeedByLevel') / 360 * first(row, 'durationByLevel'), cycle: first(row, 'durationByLevel') + cooldown, targets: 2.5 };
        case 'boomerang': return { hits: first(row, 'projectileCountByLevel') * 2, cycle: cooldown, targets: 3 };
        default: throw new Error(`未覆盖模型技能：${name}`);
    }
}

/** 正式伤害快照计算，暴击用固定种子采样；护甲与单位天赋仍按运行公式结算。 */
function output(playerData, build, armor, boss) {
    /** 当前角色属性。 */
    const state = playerData.state;
    /** 固定种子，重复执行结果一致。 */
    let seed = 20261022;
    /** 稳定随机入口。 */
    const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
    /** 当前构筑的单体与群体期望输出。 */
    let single = 0;
    let crowd = 0;
    for (const name of build.weapons) {
        /** 当前等级真实配置。 */
        const row = Object.values(table(name)).find(r => r.skillId < 10000 && r.level === build.level);
        /** 实际更漏间隔缩短与局外冷却速度。 */
        const cooldown = Math.max(0.2, first(row, 'cooldown') / (1 + state.getSkillModifiers('cooldownSpeed', true, []).percent / 100) * (1 - build.cooldown * 8 / 100));
        /** 血滴子的真实移速转伤，其余抽样武器没有此类额外伤害。 */
        const specialDamage = name === 'boomerang' ? state.get('moveSpeed') * row.moveSpeedToDamageRatio : 0;
        /** 施法进攻快照。 */
        const snapshot = { attack: state.get('attack'), specialDamage, bonusPercent: state.getSkillModifiers('skillDamageBonus', true, [], true).percent,
            critRate: state.get('critRate'), critDamage: state.get('critDamage'), rangeScale: 1 };
        /** 采样的单次命中伤害，不把权重解释为百分比。 */
        let damage = 0;
        for (let hit = 0; hit < 4096; hit++) damage += (calculateSkillSnapshotDamage(snapshot, first(row, 'damage'), 0)
            * (random() < Math.min(100, snapshot.critRate) / 100 ? 1 + snapshot.critDamage / 100 : 1)
            + (boss ? playerData.talent.bossDamageBonus : playerData.talent.monsterDamageBonus)) * 1000 / (1000 + armor);
        damage /= 4096;
        /** 技能机制对应的命中率与覆盖数假设。 */
        const rate = skillRate(name, row, cooldown);
        single += damage * rate.hits / rate.cycle * build.hit;
        crowd += damage * rate.hits / rate.cycle * build.hit * rate.targets;
    }
    return { single, crowd };
}

/** 校验导表产物、引用、概率、单位以及养成消耗，不修改运行数据。 */
function validate() {
    /** 没有现有 Excel 源表的运行配置，保留并在报告中列出。 */
    const missingSources = [];
    for (const file of fs.readdirSync(path.join(__dirname, '../assets/res/gameConfig')).filter(f => f.endsWith('.json'))) {
        /** 程序配置源表的导出文件。 */
        const exported = path.join(__dirname, '../配置表_程序/gameConfig', file);
        if (!fs.existsSync(exported)) {
            assert.equal(file, 'endlessData.json', `导表产物缺失：${file}`);
            missingSources.push(file);
            continue;
        }
        assert.deepEqual(JSON.parse(fs.readFileSync(exported, 'utf8')), readConfig(file.slice(0, -5)), `运行表未同步：${file}`);
    }
    for (const row of Object.values(table('dropPoolItemData'))) {
        assert.equal(row.itemId.length, row.weight.length); assert.equal(row.itemId.length, row.count.length);
        for (let i = 0; i < row.itemId.length; i++) {
            assert.ok(Number.isSafeInteger(row.itemId[i]) && row.itemId[i] > 0, '掉落物品编号必须为正整数');
            assert.ok(Number.isSafeInteger(row.weight[i]), '掉落概率必须为整数');
            assert.ok(Number.isSafeInteger(row.count[i]), '掉落数量必须为整数');
            assert.ok(table('dropItemData')[row.itemId[i]] !== undefined || table('consumableData')[row.itemId[i]] !== undefined);
            assert.ok(row.weight[i] >= 0 && row.weight[i] <= 100); assert.ok(row.count[i] > 0);
        }
    }
    for (const row of Object.values(table('equipmentData'))) if (row.itemType !== 'weapon') assert.ok(Object.values(table('equipmentSetData')).some(s => s.setKey === row.setKey));
    for (const row of Object.values(table('taskActivityRewardData'))) {
        assert.equal(row.rewardIds.length, row.rewardCounts.length);
        for (const id of row.rewardIds) assert.ok(table('dropItemData')[id] !== undefined || table('consumableData')[id] !== undefined || table('equipmentData')[id] !== undefined);
    }
    for (const build of builds) assert.ok(build.weapons.length * build.level + build.attack + build.crit + build.cooldown <= 30);
    return missingSources;
}

/** 以可复算情景输出已配置关卡成长、掉落期望与白天 Boss 时间估算。 */
function simulate() {
    /** 无源表配置的明确覆盖限制。 */
    const missingSources = validate();
    /** 关卡预计掉落与等级上限估算，假设击杀并拾取70%普通怪，不含宝箱或技能经验翻倍。 */
    const stages = [];
    for (const [id, map] of Object.entries(table('mapData'))) {
        /** 真实波次及预定时长。 */
        const ecology = new Ecology();
        ecology._mapId = Number(id);
        /** 复用正式普通生态分配和固定精英模板选择。 */
        const waves = Object.entries(table(map.spawnWave)).map(([key, row]) => {
            /** 当前波次运行时的最小数据。 */
            const runtime = { ...row, wave: Number(key), enemySpawnList: row.enemyId.map((enemyId, index) => ({
                enemyId, count: row.count[index] * Math.max(1, row.clusterWave),
            })) };
            ecology.applyMonsterEcology(runtime, map.monsterEcologyId);
            return { ...row, enemyId: runtime.enemySpawnList.map(entry => entry.enemyId),
                count: runtime.enemySpawnList.map(entry => entry.count / Math.max(1, row.clusterWave)) };
        });
        const duration = Math.max(...waves.filter(w => !w.bossWave).map(w => w.startTime)) + 30;
        /** 分十阶段的刷怪数量。 */
        const phases = Array(10).fill(0);
        /** 普通怪生命乘护甲后的等效清怪需求，按十阶段累计。 */
        const normalHealthLoad = Array(10).fill(0);
        /** 已击杀且拾取的累计经验与金币期望。 */
        let experience = 0;
        let gold = 0;
        let total = 0;
        for (const wave of waves) for (let i = 0; i < wave.enemyId.length; i++) {
            /** 当前怪物和掉落池。 */
            const unit = table('unitData')[wave.enemyId[i]];
            const pool = table('dropPoolItemData')[unit.dropPoolId];
            assert.ok(unit && pool); assert.equal(wave.baseMultiplier, 1);
            /** 按真实生成间隔逐只判定半场，而不是按波次开始时间判定整波。 */
            const count = wave.count[i] * Math.max(1, wave.clusterWave);
            for (let j = 0; j < count; j++) {
                const at = wave.startTime + (wave.duration > 0 ? j * wave.duration / count : 0);
                assert.ok(at <= duration);
                phases[Math.min(9, Math.floor(at / duration * 10))]++;
                if (unit.unitType === 'enemy') {
                    /** 当前出生阶段的生命倍率。 */
                    const healthMultiplier = at >= duration / 2 ? map.secondHalfMultiplier[0] : 1;
                    normalHealthLoad[Math.min(9, Math.floor(at / duration * 10))] += unit.health * map.globalMultiplier * healthMultiplier
                        * (1 + unit.armor * map.globalMultiplier / 1000);
                }
                total++;
                /** 模型的普通怪完成率，不把 Boss 或额外支线当作稳定经济来源。 */
                const completed = unit.unitType === 'enemy' ? 0.7 : 0;
                const half = at >= duration / 2 ? (unit.unitType === 'boss' ? map.secondHalfBossMultiplier[4] : map.secondHalfMultiplier[4]) : 1;
                for (let k = 0; k < pool.itemId.length; k++) {
                    const item = table('dropItemData')[pool.itemId[k]];
                    if (item.itemType === 'exp') experience += Math.floor(item.effectValue[0] * unit.experienceDropMultiplier * half) * pool.count[k] * pool.weight[k] / 100 * completed;
                    if (item.itemType === 'currency') gold += pool.count[k] * pool.weight[k] / 100 * completed;
                }
            }
        }
        /** 按正式经验需求逐级结算的估算等级。 */
        let remaining = experience;
        let level = 1;
        while (level < 100 && remaining >= table('expData')[level].needExp) remaining -= table('expData')[level++].needExp;
        stages.push({ map: Number(id), seconds: duration, daytime: map.daytime, total, phases, normalHealthLoad, estimatedLevel: level,
            ordinaryDropGold: Math.round(gold), clearGold: map.rewardNum[map.reward.indexOf(501)], estimatedGold: Math.round(gold) + map.rewardNum[map.reward.indexOf(501)] });
    }
    /** 四种养成与三类构筑的 Boss 估算，不包含主动操作技能、套装触发和空间控制收益。 */
    const combat = [];
    /** 黑夜终局稳态清怪压力，超过一表示模型中的新怪生命需求高于群体输出。 */
    const nightPressure = [];
    for (const tier of tiers) for (const build of builds) {
        const data = player(tier, build);
        for (const stage of stages.filter(s => !s.daytime)) {
            /** 当前关卡末阶段普通怪需求和成型输出。 */
            const dps = output(data, build, 0, false).crowd;
            const hpPerSecond = stage.normalHealthLoad[9] / (stage.seconds / 10);
            const map = table('mapData')[stage.map];
            const hitDamage = Math.max(0, table('unitData')['101'].attack * map.globalMultiplier * map.secondHalfMultiplier[1] - data.talent.monsterDamageReduction)
                * 1000 / (1000 + data.state.get('armor'));
            nightPressure.push({ tier: tier.name, build: build.name, map: stage.map,
                fullBuildReachable: build.weapons.length * build.level + build.attack + build.crit + build.cooldown <= stage.estimatedLevel,
                estimatedCrowdDps: Math.round(dps), lastPhaseHealthPerSecond: Math.round(hpPerSecond),
                estimatedPressureRatio: Number((hpPerSecond / dps).toFixed(2)), monsterHitDamage: Math.round(hitDamage),
                consecutiveHitsToDeath: Math.ceil(data.state.get('maxHp') / hitDamage), naturalRegen: data.state.get('hpRegen') });
        }
        for (const id of stages.filter(stage => stage.daytime).map(stage => stage.map)) {
            const map = table('mapData')[id];
            const bossWave = Object.values(table(map.spawnWave)).find(w => w.bossWave);
            const duration = stages[id - 1].seconds;
            const half = bossWave.startTime >= duration / 2 ? map.secondHalfBossMultiplier : [1, 1, 1, 1, 1];
            const boss = table('unitData')['301'];
            const damage = output(data, build, boss.armor * map.globalMultiplier * half[2], true);
            const incoming = Math.max(0, boss.attack * map.globalMultiplier * half[1] - data.talent.bossDamageReduction) * 1000 / (1000 + data.state.get('armor'));
            combat.push({ tier: tier.name, build: build.name, map: id, attack: data.state.get('attack'), hp: data.state.get('maxHp'), armor: data.state.get('armor'),
                estimatedBossDps: Math.round(damage.single), estimatedBossSeconds: Math.round(boss.health * map.globalMultiplier * half[0] / damage.single),
                bossHitDamage: Math.round(incoming), consecutiveHitsToDeath: Math.ceil(data.state.get('maxHp') / incoming) });
        }
    }
    /** 各品质整件强化总消耗，材料使用正式二次式。 */
    const enhancement = Object.entries(table('equipmentGrowthData')).map(([grade, row]) => {
        const gold = Array.from({ length: row.maxLevel - 1 }, (_, i) => Math.ceil(row.costBase * Math.pow(row.costRate, i))).reduce((a, b) => a + b, 0);
        const rule = table('equipmentEnhanceMaterialData')['1'];
        const material = Array.from({ length: Math.max(0, row.maxLevel - rule.startLevel + 1) }, (_, i) => Math.max(1, Math.round(rule.quadraticRate * (i + 1) ** 2 + rule.linearRate * (i + 1)))).reduce((a, b) => a + b, 0);
        return { grade: Number(grade), maxLevel: row.maxLevel, gold, material };
    });
    return { seed: 20261022, stages, combat, nightPressure, enhancement, missingSources,
        limits: ['命中率、几何覆盖及70%击杀拾取率为设计假设，未模拟走位、围堵、恢复供给和掉落物过期。',
            '输出未计主动技能、套装触发、彩词条、技能进化和击杀加速。',
            '普通生态采用正式固定种子分配；清怪需求尚未计入分类抗性、自爆、召唤和减速对走位的影响。',
            '没有在引擎完成试玩，不代表玩家胜率、真实帧率或通关率。'] };
}

if (require.main === module) {
    /** 可选报告路径，不生成独立于实际配置的数值表。 */
    const destination = process.argv[2];
    const report = simulate();
    if (destination !== undefined) fs.writeFileSync(destination, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.table(report.stages.map(({ phases, normalHealthLoad, ...row }) => row));
    console.table(report.combat);
    console.table(report.enhancement);
    console.log('配置校验通过；战斗数据为固定种子估算。');
}
module.exports = { validate, simulate, player, output, builds, skillRate };
