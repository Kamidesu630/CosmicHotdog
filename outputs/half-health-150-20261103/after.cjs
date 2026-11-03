'use strict';
/** 离线核验依赖，只读取正式配置与源码，不修改业务文件。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');
const ts = require('../../node_modules/typescript');
const { loadSource } = require('../../scripts/combatPowerTestHelpers.cjs');
const { extractClass } = require('../../scripts/phase0TestHelpers.cjs');
/** 项目根目录与配置缓存，允许项目规则明确支持的 UTF-8 BOM。 */
const root = path.resolve(__dirname, '../..');
const tables = new Map();
function table(name) {
    if (!tables.has(name)) tables.set(name, JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8').replace(/^\uFEFF/, '')));
    // 只在离线缓存中调整第4关起的后半场生命倍率，其他四项不变。
    if (name === 'mapData') {
        for (const [id, row] of Object.entries(tables.get(name))) {
            if (Number(id) >= 4) {
                row.secondHalfMultiplier[0] = 1.5;
                row.secondHalfBossMultiplier[0] = 1.5;
            }
        }
    }
    return tables.get(name);
}
/** 仅在明确的引擎边界替换依赖，配置整理与计算方法使用当前正式实现。 */
function runtimeModule(file, dependencies) {
    /** 转译后的正式源码。 */
    const compiled = ts.transpileModule(fs.readFileSync(path.join(root, file), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    /** 本次模块导出容器。 */
    const container = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        assert.ok(Object.hasOwn(dependencies, name), '核验依赖未声明：' + name);
        return dependencies[name];
    }, container, container.exports);
    return container.exports;
}
/** 正式纯计算模块。 */
const { CharacterAttributeState } = loadSource('assets/script/game/battle/attribute/characterAttributeState.ts');
const { TalentData } = loadSource('assets/script/model/talentData.ts');
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
const { calculateSkillSnapshotDamage } = loadSource('assets/script/game/battle/damage/damageContracts.ts');
const { readEnemySpawnScaling } = loadSource('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
const { buildEcologyCounts } = loadSource('assets/script/game/battle/systems/spawn/monsterEcology.ts');
/** 真实关卡加载器及其明确依赖。 */
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildSpawnRuntime', 'buildWaveRuntime', 'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime',
    'sortNumber', 'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
    'assertSameArrayLength', 'parseRequiredPositiveNumber', 'applyMonsterEcology', 'applyPhaseBudget',
], { app: { dataConfig: { getTable: table } }, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' },
    ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30, readEnemySpawnScaling, buildEcologyCounts }, true);
/** 本次核验的固定构筑；不开放当前已关闭的进化技能。 */
const builds = [
    { name: '仅初始符箓', ids: [1006], level: 1, entries: [] },
    { name: '四武器四级', ids: [1006, 1001, 1004, 1005], level: 4, entries: [[101, 3], [103, 3], [108, 3]] },
    { name: '五武器五级', ids: [1006, 1001, 1004, 1005, 1010], level: 5, entries: [[101, 6], [103, 6], [108, 6]] },
    { name: '预算内火弓五武器', ids: [1006, 1001, 1004, 1007, 1010], level: 5, entries: [[101, 3], [103, 3], [108, 3]] },
];
/** 属性词条操作映射，未覆盖的类型必须显式报错。 */
const effectMap = { addSkillDamagePct: ['skillDamageBonus', 'ADD_PERCENT'], addCritRatePct: ['critRate', 'ADD_PERCENT'],
    addCooldownReducePct: ['cooldownSpeed', 'ADD_PERCENT'] };
/** 明确装备方案，三件方案只取武器、项链、护符，不偷带套装效果。 */
const profiles = [
    { name: '初始装备零天赋', talent: 0, grade: 1, enhance: 1, types: ['weapon'] },
    { name: '仅天赋50', talent: 50, grade: 1, enhance: 1, types: ['weapon'] },
    { name: '仅天赋100', talent: 100, grade: 1, enhance: 1, types: ['weapon'] },
    { name: '仅灰武器强化满', talent: 0, grade: 1, enhance: 5, types: ['weapon'] },
    { name: '仅三件绿装强化满', talent: 0, grade: 2, enhance: 10, types: ['weapon', 'necklace', 'amulet'] },
    { name: '仅三件最高品质攻击装', talent: 0, grade: 5, enhance: 25, types: ['weapon', 'necklace', 'amulet'] },
    { name: '仅六件最高品质', talent: 0, grade: 5, enhance: 25, types: ['weapon', 'head', 'clothing', 'legs', 'necklace', 'amulet'] },
];
/** 读取逐等级行的第一项，拒绝空配置。 */
profiles.push({ name: '天赋100与六件最高品质', talent: 100, grade: 5, enhance: 25, types: ['weapon', 'head', 'clothing', 'legs', 'necklace', 'amulet'] });
function number(row, key) {
    assert.ok(Object.hasOwn(row, key), '技能缺字段：' + key);
    return Array.isArray(row[key]) ? row[key][0] : row[key];
}
/** 构建角色真实属性；不计星级、商店、消耗品、彩词条与套装触发。 */
function player(heroId, profile, build, Stats) {
    /** 当前角色基础配置。 */
    const hero = table('heroData')[heroId];
    /** 本次独立装备实例系统。 */
    const gear = new EquipmentData(() => table('equipmentData'), () => {}, grade => ({ ...table('equipmentGrowthData')[grade], grade }),
        () => { throw new Error('核验不使用展示战力'); });
    for (const type of profile.types) {
        /** 当前部位按品质排序的可用装备。 */
        const candidates = Object.entries(table('equipmentData')).filter(([, row]) => row.itemType === type && row.grade <= profile.grade && row.systemOnly !== true)
            .sort((left, right) => right[1].grade - left[1].grade || Number(left[0]) - Number(right[0]));
        const [item] = gear.addItem(Number(candidates[0][0]));
        gear.equip(heroId, item.uid);
    }
    /** 用于设置合法强化等级的实例快照。 */
    const save = gear.snapshot();
    for (const item of save.heroes[heroId]) if (item !== null) item.enhanceLevel = Math.min(profile.enhance, table('equipmentGrowthData')[gear.getRow(item.itemId).grade].maxLevel);
    gear.restore(save);
    /** 实际穿戴装备提供的属性。 */
    const equipment = gear.getHeroAttributes(heroId);
    /** 本次账号天赋累计器。 */
    const talent = new TalentData(() => table('talentData'), () => {}, () => 0);
    talent.restore(profile.talent);
    /** 当前角色统一属性状态。 */
    const state = new CharacterAttributeState({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
        moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius,
        hpRegen: hero.hpRegen, attackInterval: 0, attackRange: 0, skillRange: 0 });
    state.setEquipment(equipment);
    state.begin('outGameUpgrade', 1);
    for (const key of ['attack', 'armor', 'maxHp', 'moveSpeed', 'critRate', 'critDamage']) state.add(key, 'FLAT', talent.totals[key]);
    state.add('hpRegen', 'FLAT', talent.totals.healthRegen);
    state.end();
    /** 本次选取词条的效果索引。 */
    const entryEffects = new Map();
    for (const [id, level] of build.entries) {
        /** 当前正在处理的配置行。 */
        const row = Object.values(table('optionData')).find(item => item.optionId === id && item.level === level);
        /** 当前词条效果或伤害效果。 */
        const effect = table('effectData')[row.effectId].effectKey;
        assert.ok(Object.hasOwn(effectMap, effect), '未覆盖的词条：' + effect);
        state.begin('entry', id);
        state.add(...effectMap[effect], row.value);
        state.end();
        entryEffects.set(id + ':' + effect, row.value);
    }
    /** 运行正式属性方法的核验对象。 */
    const stats = Object.assign(new Stats(), { attack: state.get('attack'), armor: state.get('armor'), damageReductionPercent: 0,
        armorConstant: 1000, _characterAttributes: state, _baseCritRate: hero.baseCritRate + equipment.critRate,
        _baseCritDamage: hero.baseCritDamage + equipment.critDamage,
        getEntryEffectValue: (id, key) => entryEffects.has(id + ':' + key) ? entryEffects.get(id + ':' + key) : 0,
        getTotalSkillEntryIndependentAddValue: key => {
            assert.ok(key === 'addCritRate' || key === 'addCritDamage');
            return talent.totals[key === 'addCritRate' ? 'critRate' : 'critDamage'];
        },
        getTotalSkillEntryIndependentAddPercent: key => {
            assert.ok(key === 'addCritRatePct' || key === 'addCritDamagePct');
            return key === 'addCritRatePct' && entryEffects.has('103:addCritRatePct') ? entryEffects.get('103:addCritRatePct') : 0;
        } });
    return { state, stats, talent: talent.totals, loadout: gear.getWeaponLoadout(heroId), equipment,
        items: save.heroes[heroId].filter(item => item !== null) };
}
/** 逐只出生时刻汇总真实怪物负荷，不把精英倍率误用成普通怪倍率。 */
function stageSummary(id) {
    /** 本关正式刷怪配置加载器。 */
    const loader = Object.assign(new Stage(), { _mapId: id, _battleMode: 'normal' });
    loader.buildSpawnRuntime();
    /** 本关正式加载结果。 */
    const stage = loader._currentStageRuntime;
    /** 分十段统计的怪物与经验负荷。 */
    const phases = Array.from({ length: 10 }, () => ({ ordinary: 0, elite: 0, boss: 0, exp: 0, normalEhp: 0, eliteEhp: 0 }));
    /** 按类型汇总的波次怪物数量。 */
    const counts = { enemy: 0, elites: 0, boss: 0 };
    /** 本关精英与首领目标列表。 */
    const targets = [];
    /** 按出生时刻记录经验，预算可达时间仍乐观忽略击杀与拾取延迟。 */
    const experienceEvents = [];
    for (const wave of stage.waveList) for (const spawn of wave.enemySpawnList) {
        /** 当前出生单位配置。 */
        const unit = table('unitData')[spawn.enemyId];
        counts[unit.unitType] += spawn.count;
        for (let index = 0; index < spawn.count; index++) {
            /** 本只单位的计划出生时刻。 */
            const at = wave.startTime + (wave.duration > 0 ? index * wave.duration / spawn.count : 0);
            /** 本只单位是否计划在下半场出生。 */
            const late = at >= stage.plannedDuration / 2;
            /** 本只单位对应的类型与半场倍率。 */
            const scaling = unit.unitType === 'boss' ? (late ? stage.secondHalfBossScaling : stage.firstHalfBossScaling)
                : unit.unitType === 'elites' ? (late ? stage.secondHalfEliteScaling : stage.firstHalfEliteScaling)
                    : (late ? stage.secondHalfScaling : stage.firstHalfScaling);
            /** 本只单位出生时生命值。 */
            const health = unit.health * wave.baseMultiplier * scaling.health;
            /** 本只单位出生时护甲。 */
            const armor = unit.armor * wave.baseMultiplier * scaling.armor;
            /** 当前目标的伤害与等效生命信息。 */
            const target = { enemyId: spawn.enemyId, name: unit.name, type: unit.unitType, at, health, armor,
                attack: unit.attack * wave.baseMultiplier * scaling.attack, ehp: health * (1 + armor / 1000) };
            /** 本只单位归属的十段节奏统计。 */
            const phase = phases[Math.min(9, Math.floor(at / stage.plannedDuration * 10))];
            phase[unit.unitType === 'boss' ? 'boss' : unit.unitType === 'elites' ? 'elite' : 'ordinary']++;
            if (unit.unitType === 'enemy') phase.normalEhp += target.ehp;
            else { if (unit.unitType === 'elites') phase.eliteEhp += target.ehp; targets.push(target); }
            if (unit.unitType === 'enemy') {
                /** 当前普通怪的掉落池配置。 */
                const pool = table('dropPoolItemData')[unit.dropPoolId];
                for (let itemIndex = 0; itemIndex < pool.itemId.length; itemIndex++) {
                    /** 当前装备实例或掉落物配置。 */
                    const item = table('dropItemData')[pool.itemId[itemIndex]];
                    if (item !== undefined && item.itemType === 'exp') {
                        const gained = Math.floor(item.effectValue[0] * unit.experienceDropMultiplier * scaling.experience)
                            * pool.count[itemIndex] * pool.weight[itemIndex] / 100 * 0.7;
                        phase.exp += gained;
                        experienceEvents.push({ at, gained });
                    }
                }
            }
        }
    }
    /** 扣除已达等级需求后的经验余量。 */
    let experience = phases.reduce((sum, phase) => sum + phase.exp, 0);
    /** 本局经验能够支持的角色等级。 */
    let level = 1;
    while (Object.hasOwn(table('expData'), level) && experience >= table('expData')[level].needExp) {
        experience -= table('expData')[level].needExp;
        level++;
    }
    experienceEvents.sort((left, right) => left.at - right.at);
    /** 按时刻累加并扣除升级需求后的经验。 */
    let accumulated = 0;
    /** 按时刻推进已达到的等级。 */
    let reachedLevel = 1;
    /** 达到各等级的计划时刻索引。 */
    const reachedAt = {};
    for (const event of experienceEvents) {
        accumulated += event.gained;
        while (Object.hasOwn(table('expData'), reachedLevel) && accumulated >= table('expData')[reachedLevel].needExp) {
            accumulated -= table('expData')[reachedLevel].needExp;
            reachedLevel++;
            reachedAt[reachedLevel] = event.at;
        }
    }
    return { id, daytime: table('mapData')[id].daytime, duration: stage.plannedDuration, counts, phases, targets,
        estimatedLevel70: level, reachedAt70: reachedAt };
}
/** 技能机制的近似命中频率；单体保守不计符箓散射与多枚飞镜全中同一目标。 */
function rate(id, row, cooldown, stats, config) {
    switch (id) {
        case 1006: {
            /** 本次技能施放的总波次数。 */
            const waves = stats.buildSkillCountValue(config, number(row, 'waveCountByLevel'));
            /** 本次额外散射的总弹数。 */
            const extra = row.level >= 4 ? number(row, 'scatterCountByLevel') * (row.level >= 5 ? 2 : 1) : 0;
            /** 本次释放与后续冷却的总周期。 */
            const cycle = cooldown + Math.max(0, waves - 1) * row.waveInterval;
            return { single: waves / cycle, crowd: (waves + extra) / cycle, note: '散射仅计群体总命中预算' };
        }
        case 1001: {
            /** 本次技能施放的总波次数。 */
            const waves = number(row, 'waveCountByLevel');
            /** 本次施法的有效弹丸数量。 */
            const count = stats.buildSkillCountValue(config, row.projectileCount);
            return { single: count * waves / (cooldown + Math.max(0, waves - 1) * row.waveInterval), crowd: count * waves / (cooldown + Math.max(0, waves - 1) * row.waveInterval), note: '爆炸多目标覆盖另计' };
        }
        case 1004: {
            /** 本次技能实际持续秒数。 */
            const duration = stats.buildSkillDurationValue(config, number(row, 'durationByLevel'));
            return { single: Math.floor(duration / row.tickInterval) / (duration + cooldown), crowd: Math.floor(duration / row.tickInterval) / (duration + cooldown), note: '持续期后才进入冷却，扇形覆盖另计' };
        }
        case 1005: {
            /** 本次技能实际持续秒数。 */
            const duration = stats.buildSkillDurationValue(config, number(row, 'durationByLevel'));
            /** 本轮理论接触目标次数。 */
            const hits = number(row, 'swordCountByLevel') * number(row, 'rotateSpeedByLevel') / 360 * duration;
            return { single: hits / (duration + cooldown), crowd: hits / (duration + cooldown), note: '目标保持在剑轨上的理论接触频率，出场渐增未计' };
        }
        case 1010: return { single: number(row, 'explosionCountByLevel') / cooldown, crowd: number(row, 'explosionCountByLevel') / cooldown, note: '假设每次爆炸均覆盖目标，实际随机落点更低' };
        case 1007: {
            /** 本次技能施放的总波次数。 */
            const waves = stats.buildSkillCountValue(config, number(row, 'waveCountByLevel'));
            /** 本次释放与后续冷却的总周期。 */
            const cycle = cooldown + Math.max(0, waves - 1) * row.waveInterval;
            /** 每个火圈完整持续期的伤害次数。 */
            const ticks = Math.ceil(stats.buildSkillDurationValue(config, number(row, 'dotDuration')) / row.dotTickInterval);
            return { single: waves / cycle, crowd: waves / cycle, dotRate: ticks * waves / cycle * 0.5,
                note: '直接命中后火圈按完整持续命中的50%计，不计减速收益' };
        }
        default: throw new Error('构筑包含未覆盖技能：' + id);
    }
}
/** 主动技能与武器技能分开列示，固定天赋附伤在暴击之后加算。 */
function damage(playerData, config, percent, boss) {
    /** 当前词条效果或伤害效果。 */
    const effect = playerData.stats.buildSkillDamageEffect(config, percent);
    /** 本次施法锁定的攻击与暴击快照。 */
    const snapshot = effect.skillDamageSnapshot;
    /** 包含暴击期望及固定天赋附伤的单次伤害。 */
    const expected = calculateSkillSnapshotDamage(snapshot, percent, playerData.loadout.entryId === config.skillId ? playerData.loadout.skillDamageBonusPercent : 0)
        * (1 + Math.min(100, snapshot.critRate) / 100 * snapshot.critDamage / 100)
        + playerData.talent[boss ? 'bossDamageBonus' : 'monsterDamageBonus'];
    return { expected, snapshot };
}
async function main() {
    /** 配置整理所需的明确引擎边界。 */
    const cc = { _decorator: { ccclass: () => Type => Type }, Node: class {}, Vec3: class {}, js: { getClassByName: () => class {} } };
    /** 当前正式技能配置基类模块。 */
    const base = runtimeModule('assets/script/game/battle/systems/battleSkillSystem/skill/baseSkillConfig.ts', { cc, '../../../../../app': { default: {} }, '../../../../../framework/base/baseWindow': { BaseWindow: class {} } });
    /** 当前正式技能配置整理模块。 */
    const runtime = runtimeModule('assets/script/cfg/skillRuntimeData.ts', { cc, './dataConfig': {}, '../game/battle/systems/battleSkillSystem/skill/baseSkillConfig': base,
        '../game/battle/systems/battleSkillSystem/skill/registerSkillConfigScripts': {} });
    /** 按等级整理后的实际技能配置服务。 */
    const skillData = new runtime.SkillRuntimeData({ async ensureLoaded() {}, getTable: table });
    await skillData.ensureInitialized();
    /** 本次使用的正式角色属性与承伤方法。 */
    const Stats = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', [
        'buildSkillDamageEffect', 'buildSkillCritRate', 'buildSkillCritDamage', 'isSkillAffectedByBaseAttr', 'buildBaseOnlyPercentBonusValue',
        'buildEntryOnlyPercentBonusValue', '_applyPercentBonus', 'calculateTakenDamage', 'readSkillModifiers', 'readSkillCoefficient',
        'buildSkillRangeValue', 'buildActiveSkillCooldown', 'buildSkillDurationValue', 'buildSkillCountValue',
    ], { hasSkillRuntimeAffectedAttrKey: runtime.hasSkillRuntimeAffectedAttrKey, hasSkillRuntimeAffectedEntryId: runtime.hasSkillRuntimeAffectedEntryId }, true);
    /** 当前一至二百关的实际配置统计。 */
    const stages = Array.from({ length: 200 }, (_, index) => stageSummary(index + 1));
    /** 所有角色养成与构筑的关卡对照结果。 */
    const rows = [];
    /** 各方案的属性与技能输出拆分。 */
    const skillRows = [];
    for (const heroId of [1, 2]) for (const profile of profiles) for (const build of builds) {
        /** 本次角色的属性和天赋装备状态。 */
        const current = player(heroId, profile, build, Stats);
        /** 本次构筑各技能的输出分项。 */
        const parts = build.ids.map(id => {
            /** 当前技能当前等级的运行时配置。 */
            const config = skillData.getSkillRuntimeConfig(id, build.level);
            /** 当前正在处理的配置行。 */
            const row = Object.values(table(table('skillData')[id].table)).find(item => item.skillId === id && item.level === build.level);
            assert.ok(row !== undefined);
            /** 正式属性方法计算的最终冷却秒数。 */
            const cooldown = current.stats.buildActiveSkillCooldown(number(row, 'cooldown'), config);
            /** 根据技能机制估算的单体与群体命中频率。 */
            const frequency = rate(id, row, cooldown, current.stats, config);
            /** 对普通怪的暴击期望单次伤害。 */
            const ordinary = damage(current, config, number(row, 'damage'), false);
            /** 对首领的暴击期望单次伤害。 */
            const boss = damage(current, config, number(row, 'damage'), true);
            /** 火圈对普通怪的持续伤害贡献。 */
            const dotSingle = id === 1007 ? damage(current, config, number(row, 'dotDamageByLevel'), false).expected * frequency.dotRate : 0;
            /** 火圈对首领的持续伤害贡献。 */
            const dotBoss = id === 1007 ? damage(current, config, number(row, 'dotDamageByLevel'), true).expected * frequency.dotRate : 0;
            return { id, cooldown, frequency, damage: ordinary.expected, bossDamage: boss.expected,
                single: ordinary.expected * frequency.single + dotSingle, boss: boss.expected * frequency.single + dotBoss,
                crowd: ordinary.expected * frequency.crowd + dotSingle };
        });
        skillRows.push({ heroId, profile: profile.name, build: build.name, attributes: Object.fromEntries(['attack', 'armor', 'maxHp', 'critRate', 'critDamage', 'hpRegen'].map(key => [key, current.state.get(key)])), items: current.items, parts });
        /** 构筑对首领的护甲前理论每秒伤害。 */
        const single = parts.reduce((sum, part) => sum + part.boss, 0);
        /** 构筑全部弹丸与范围攻击的基础群体伤害预算。 */
        const crowd = parts.reduce((sum, part) => sum + part.crowd, 0);
        /** 符箓已把散射逐枚计入，不能再把每枚当作范围攻击乘覆盖数。 */
        const runeCrowd = parts.filter(part => part.id === 1006).reduce((sum, part) => sum + part.crowd, 0);
        /** 排除逐枚计数符箓后的范围攻击预算。 */
        const areaCrowd = crowd - runeCrowd;
        /** 扣除免费初始武器后的构筑选择次数。 */
        const choices = build.ids.length * build.level + build.entries.reduce((sum, entry) => sum + entry[1], 0) - 1;
        for (const stage of stages) {
            /** 本关波次中的首领列表。 */
            const bosses = stage.targets.filter(target => target.type === 'boss');
            /** 本关波次中的精英列表。 */
            const elites = stage.targets.filter(target => target.type === 'elites');
            /** 后半场十段中最高普通怪等效生命流入速度。 */
            const normalDemand = Math.max(...stage.phases.slice(5).map(phase => phase.normalEhp / (stage.duration / 10)));
            /** 本关等效生命最高的首领。 */
            const worstBoss = bosses.length === 0 ? null : bosses.reduce((left, right) => left.ehp > right.ehp ? left : right);
            /** 本关等效生命最高的精英。 */
            const worstElite = elites.length === 0 ? null : elites.reduce((left, right) => left.ehp > right.ehp ? left : right);
            rows.push({ heroId, profile: profile.name, build: build.name, stage: stage.id, choices,
                estimatedLevel70: stage.estimatedLevel70, budgetReachable70: choices <= stage.estimatedLevel70 - 1,
                bossSeconds70: worstBoss === null ? null : worstBoss.ehp / (single * 0.7),
                eliteSeconds70: worstElite === null ? null : worstElite.ehp / (single * 0.7),
                normalPressure70Targets2_5: normalDemand / ((runeCrowd + areaCrowd * 2.5) * 0.7),
                requiredAverageTargets70: areaCrowd === 0 ? null : Math.max(0, normalDemand / 0.7 - runeCrowd) / areaCrowd,
                fullBuildEarliestAt70: choices === 0 ? 0 : Object.hasOwn(stage.reachedAt70, choices + 1) ? stage.reachedAt70[choices + 1] : null,
                bossHits: worstBoss === null ? null : current.state.get('maxHp') / Math.max(10, current.stats.calculateTakenDamage(Math.max(0, worstBoss.attack - current.talent.bossDamageReduction))),
                attack: current.state.get('attack'), hp: current.state.get('maxHp'), armor: current.state.get('armor') });
        }
    }
    /** 主动技能独立核算结果。 */
    const manual = [];
    for (const heroId of [1, 2]) for (const profile of profiles.slice(0, 3)) for (const level of [1, 5]) {
        /** 本次角色的属性和天赋装备状态。 */
        const current = player(heroId, profile, builds[1], Stats);
        for (const id of heroId === 1 ? [104, 102] : [105, 107]) {
            /** 当前技能当前等级的运行时配置。 */
            const config = skillData.getSkillRuntimeConfig(id, level);
            /** 本次主动技能的单次期望伤害。 */
            const hit = damage(current, config, number(config, 'damageByLevel'), false);
            manual.push({ heroId, profile: profile.name, level, id, name: config.skillName, damage: hit.expected,
                critRate: hit.snapshot.critRate, damageToShieldRatio: config.damageToShieldRatio,
                shieldPer10Targets: id === 105 ? hit.expected * config.damageToShieldRatio * 10 : null, cooldown: number(config, 'cooldownByLevel') });
        }
    }
    /** 运行表与导表目录的差异清单。 */
    const mismatches = [];
    for (const [name, data] of tables) {
        /** 当前表在导表目录中的路径。 */
        const sourcePath = path.join(root, '配置表_程序/gameConfig', name + '.json');
        if (!fs.existsSync(sourcePath)) { mismatches.push({ name, reason: '导表目录无该表' }); continue; }
        /** 导表目录中的对应配置数据。 */
        const exported = JSON.parse(fs.readFileSync(sourcePath, 'utf8').replace(/^\uFEFF/, ''));
        if (!isDeepStrictEqual(data, exported)) {
            /** 当前配置表中逐字段的实际差异。 */
            const differences = [];
            for (const [id, row] of Object.entries(data)) {
                if (!Object.hasOwn(exported, id)) { differences.push({ id, field: '整行', runtime: '存在', exported: '缺失' }); continue; }
                for (const key of Object.keys(row)) if (!isDeepStrictEqual(row[key], exported[id][key])) differences.push({ id, field: key, runtime: row[key], exported: exported[id][key] });
            }
            mismatches.push({ name, reason: '运行表与导表目录不同', count: differences.length, examples: differences.slice(0, 5) });
        }
    }
    assert.equal(rows.length, 12800);
    assert.ok(rows.every(row => Number.isFinite(row.normalPressure70Targets2_5) && row.normalPressure70Targets2_5 >= 0));
    assert.equal(stages[199].targets.find(target => target.type === 'boss').health, 1450800);
    assert.equal(skillRows.find(row => row.heroId === 1 && row.profile === '仅天赋100').attributes.attack, 520);
    /** 全部普通武器技能的逐级配置留档。 */
    const skillCards = Object.entries(table('skillData')).filter(([id]) => Number(id) >= 1001 && Number(id) < 10000).map(([id, binding]) => ({
        id: Number(id), table: binding.table, levels: Object.values(table(binding.table)).filter(row => row.skillId === Number(id)),
    }));
    /** 完整核验结果与假设边界。 */
    const result = { created: '2026-11-03', assumptions: ['当前正式属性、配置整理、出生生态与护甲公式；几何命中频率为估算。',
        '构筑于末期完全成型，命中率70%、范围攻击平均覆盖2.5仅作敏感性标尺；符箓逐枚计数不再乘覆盖数，不表示胜率。',
        '经验按70%普通怪击杀且拾取，未计精英、Boss、宝箱、经验词条；不证明构筑选择可稳定抽到。',
        '主构筑输出未计主动技能、套装、彩词条、星级、商店、消耗品；抗性怪的50%分类减伤未扣，相关清怪压力低估。',
        '飞剑轨道接触、轨道炮全部命中、符箓扩散覆盖均需场景实测。',
        '预算内火弓五武器额外假设50%火圈持续命中，不可解释成稳定实战输出。'], mismatches, profiles, builds, stages, skillCards, skillRows, manual, rows };
    fs.writeFileSync(path.join(__dirname, 'after.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({ rows: rows.length, mismatches, stageExamples: stages.filter(stage => [1, 20, 50, 100, 150, 200].includes(stage.id)).map(stage => ({ id: stage.id, duration: stage.duration, counts: stage.counts, estimatedLevel70: stage.estimatedLevel70 })),
        samples: rows.filter(row => row.heroId === 1 && row.stage === 200 && row.build === '预算内火弓五武器'), manual: manual.filter(row => row.id === 105 && row.level === 1) }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
