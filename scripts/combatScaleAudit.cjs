'use strict';
/** 文件、路径、断言与项目正式模块加载器。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { extractClass } = require('./phase0TestHelpers.cjs');
const { stage, progression } = require('./balanceV2.cjs');

/** 使用原始配置和正式计算模块分别重放两种数值尺度，保留同一种子与构筑。 */
function createModel(directory, before, continuous) {
    /** 对应版本的源码、配置、模型脚本及模块缓存。 */
    const scriptRoot = before ? `${directory}/backup/script` : 'assets/script';
    const configRoot = before ? `${directory}/backup/runtime` : 'assets/res/gameConfig';
    const sourceFile = before ? `${directory}/backup/balanceV1.cjs` : 'scripts/balanceV1.cjs';
    const modules = new Map();
    /** 配置缓存只服务于离线核算，避免重复读取相同源表。 */
    const configs = new Map();
    const readConfig = name => {
        if (!configs.has(name)) configs.set(name, JSON.parse(fs.readFileSync(`${configRoot}/${name}.json`, 'utf8')));
        return configs.get(name);
    };
    /** 只加载正式纯计算模块；连续值对照组明确去掉固定属性的取整。 */
    function load(relative) {
        /** 对应版本模块的绝对路径。 */
        const file = path.resolve(relative.startsWith('assets/script/') ? scriptRoot + relative.slice('assets/script'.length) : relative);
        if (modules.has(file)) return modules.get(file);
        /** 用于检验单位换算的连续值公式，不改变项目源码。 */
        let source = fs.readFileSync(file, 'utf8');
        if (continuous && file.endsWith('equipmentData.ts')) source = source.replace('Math.floor(row.effectValue[index] * multiplier)', '(row.effectValue[index] * multiplier)');
        if (continuous && file.endsWith('characterAttributeState.ts')) source = source.replaceAll("'floor'", "'none'")
            .replace("key === 'hpRegen' ? Math.floor(value / 10) * 10 : value", 'value');
        /** 转译后的正式模块与明确的依赖边界。 */
        const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
        const container = { exports: {} };
        new Function('require', 'module', 'exports', compiled)(name => {
            assert.ok(name.startsWith('.'), `曲线审计出现非纯计算依赖: ${name}`);
            return load(path.resolve(path.dirname(file), name + '.ts'));
        }, container, container.exports);
        modules.set(file, container.exports);
        return container.exports;
    }
    /** 旧模型仅补充英雄选择参数，其他公式保持原始版本。 */
    let source = fs.readFileSync(sourceFile, 'utf8');
    if (before) source = source.replace('function player(tier, build) {', 'function player(tier, build, heroId = 1) {')
        .replace("const hero = table('heroData')['1'];", "const hero = table('heroData')[heroId];");
    /** 正式模型导出及受控配置入口。 */
    const container = { exports: {} };
    new Function('require', 'module', 'exports', '__dirname', source)(name => name === './phase0TestHelpers.cjs'
        ? { load, readConfig, extractClass: (relative, methods, dependencies) => extractClass(scriptRoot + relative.slice('assets/script'.length), methods, dependencies, true) }
        : require(name), container, container.exports, path.resolve('scripts'));
    /** 从对应版本正式承伤字段读取常数，不用模型中的假定值替代。 */
    const statsSource = fs.readFileSync(`${scriptRoot}/game/entity/common/battleAttributeStats.ts`, 'utf8');
    const armorConstant = Number(statsSource.match(/protected armorConstant(?:\s*:\s*number)?\s*=\s*(\d+)/)[1]);
    const heroSource = fs.readFileSync(`${scriptRoot}/game/entity/hero/heroStats.ts`, 'utf8');
    const minimumDamage = Number(heroSource.match(/Math.max\((\d+), takenDamage\)/)[1]);
    const Incoming = extractClass(`${scriptRoot}/game/entity/common/battleAttributeStats.ts`, ['calculateTakenDamage'], {}, true);
    return { ...container.exports, readConfig, armorConstant, minimumDamage, Incoming };
}

/** 一组比较结果，保留极值所在场景，避免平均数掩盖局部偏差。 */
function comparison() {
    return { count: 0, minPercent: Infinity, maxPercent: -Infinity, totalPercent: 0, worst: null };
}

/** 记录新旧时间或压力的相对变化。 */
function record(summary, before, after, context) {
    assert.ok(Number.isFinite(before) && before > 0 && Number.isFinite(after) && after > 0, JSON.stringify(context));
    /** 百分数形式的变化幅度。 */
    const percent = (after / before - 1) * 100;
    summary.count++;
    summary.totalPercent += percent;
    summary.minPercent = Math.min(summary.minPercent, percent);
    summary.maxPercent = Math.max(summary.maxPercent, percent);
    if (summary.worst === null || Math.abs(percent) > Math.abs(summary.worst.percent)) summary.worst = { ...context, before, after, percent };
}

/** 汇总全关卡实际出生预算对应的十阶段普通怪等效生命。 */
function stageDemand(runtime, model) {
    /** 当前尺度下的普通怪负荷及总出生数量。 */
    const phases = Array(10).fill(0);
    const counts = { enemy: 0, elites: 0, boss: 0 };
    const units = model.readConfig('unitData');
    for (const wave of runtime.waveList) {
        for (const spawn of wave.enemySpawnList) {
            /** 当前生态分配的怪物。 */
            const unit = units[spawn.enemyId];
            counts[unit.unitType] += spawn.count;
            if (unit.unitType !== 'enemy') continue;
            for (let index = 0; index < spawn.count; index++) {
                /** 逐只出生时刻及其锁定的半场倍率。 */
                const time = wave.startTime + (wave.duration > 0 ? index * wave.duration / spawn.count : 0);
                const half = time >= runtime.plannedDuration / 2 ? runtime.secondHalfScaling : { health: 1, armor: 1 };
                const phase = Math.min(9, Math.floor(time / runtime.plannedDuration * 10));
                phases[phase] += unit.health * wave.baseMultiplier * half.health
                    * (1 + unit.armor * wave.baseMultiplier * half.armor / model.armorConstant);
            }
        }
    }
    return { phases, counts };
}

/** 只复用正式角色成长与输出模型，固定命中率不是实测胜率。 */
function run(directory = 'outputs/combat-scale-20261027') {
    /** 实际取整模型与排除取整损失的连续值对照模型。 */
    const models = [false, true].map(continuous => ({ continuous,
        before: createModel(directory, true, continuous), after: createModel(directory, false, continuous) }));
    const summaries = [];
    const curves = [];
    for (const pair of models) {
        /** 本组的输出、承伤、生存与清怪压力差异。 */
        const summary = { continuous: pair.continuous, killTime: comparison(), survivalHits: comparison(), regenTime: comparison(), crowdPressure: comparison() };
        const cache = new Map();
        for (let id = 1; id <= 200; id++) {
            /** 正式关卡及其前后半场配置，本次所有关卡时间、倍率、波次不变。 */
            const runtime = stage(id);
            const oldMap = pair.before.readConfig('mapData')[id];
            const newMap = pair.after.readConfig('mapData')[id];
            assert.deepEqual(newMap, oldMap);
            /** 正式生态出生后的阶段负荷。 */
            const oldDemand = stageDemand(runtime, pair.before);
            const newDemand = stageDemand(runtime, pair.after);
            assert.deepEqual(newDemand.counts, oldDemand.counts);
            for (let phase = 0; phase < 10; phase++) assert.ok(Math.abs(newDemand.phases[phase] / 10 - oldDemand.phases[phase]) < Math.max(1, oldDemand.phases[phase]) * 1e-10);
            /** 零养成、正常推进与额外养成采用同一原有推进口径。 */
            const normal = progression(id);
            const tiers = [{ name: '零养成', star: 0, talent: 0, upgrade: 0, grade: 1, enhance: 1, fullGear: false },
                { ...normal, name: '正常养成' }, { ...normal, name: '额外养成', talent: Math.min(100, normal.talent + 20), star: Math.min(5, normal.star + 1) }];
            for (const heroId of [1, 2]) for (const tier of tiers) for (const build of pair.after.builds) {
                /** 相同档位的模型复用一次，避免为每个怪物重复采样技能。 */
                const key = JSON.stringify([heroId, tier, build]);
                if (!cache.has(key)) {
                    const oldPlayer = pair.before.player(tier, build, heroId);
                    const newPlayer = pair.after.player(tier, build, heroId);
                    cache.set(key, { oldPlayer, newPlayer,
                        oldNormal: pair.before.output(oldPlayer, build, 0, false), newNormal: pair.after.output(newPlayer, build, 0, false),
                        oldBoss: pair.before.output(oldPlayer, build, 0, true), newBoss: pair.after.output(newPlayer, build, 0, true) });
                }
                /** 当前场景正式结果与可定位上下文。 */
                const data = cache.get(key);
                const context = { stage: id, heroId, tier: tier.name, build: build.name };
                const oldStats = data.oldPlayer.state;
                const newStats = data.newPlayer.state;
                for (const [enemyId, oldEnemy] of Object.entries(pair.before.readConfig('unitData')).filter(([, row]) => ['enemy', 'elites', 'boss'].includes(row.unitType))) {
                    const newEnemy = pair.after.readConfig('unitData')[enemyId];
                    for (const late of [false, true]) {
                        /** 与正式出生相同的生命、攻击和护甲倍率。 */
                        const half = late ? (oldEnemy.unitType === 'boss' ? runtime.secondHalfBossScaling : runtime.secondHalfScaling) : { health: 1, armor: 1, attack: 1 };
                        const multiplier = oldMap.globalMultiplier;
                        const oldDamage = oldEnemy.unitType === 'boss' ? data.oldBoss : data.oldNormal;
                        const newDamage = oldEnemy.unitType === 'boss' ? data.newBoss : data.newNormal;
                        const oldDps = oldDamage.single * pair.before.armorConstant / (pair.before.armorConstant + oldEnemy.armor * multiplier * half.armor);
                        const newDps = newDamage.single * pair.after.armorConstant / (pair.after.armorConstant + newEnemy.armor * multiplier * half.armor);
                        const oldSeconds = oldEnemy.health * multiplier * half.health / oldDps;
                        const newSeconds = newEnemy.health * multiplier * half.health / newDps;
                        record(summary.killTime, oldSeconds, newSeconds, { ...context, enemyId: Number(enemyId), late });
                        /** 正式承伤入口，固定天赋减伤及最低有效伤害也同步换算。 */
                        const talentKey = oldEnemy.unitType === 'boss' ? 'bossDamageReduction' : 'monsterDamageReduction';
                        const oldIncoming = Object.assign(new pair.before.Incoming(), { armor: oldStats.get('armor'), armorConstant: pair.before.armorConstant, damageReductionPercent: oldStats.get('damageReduction') });
                        const newIncoming = Object.assign(new pair.after.Incoming(), { armor: newStats.get('armor'), armorConstant: pair.after.armorConstant, damageReductionPercent: newStats.get('damageReduction') });
                        const oldHit = Math.max(pair.before.minimumDamage, oldIncoming.calculateTakenDamage(Math.max(0, oldEnemy.attack * multiplier * half.attack - data.oldPlayer.talent[talentKey])));
                        const newHit = Math.max(pair.after.minimumDamage, newIncoming.calculateTakenDamage(Math.max(0, newEnemy.attack * multiplier * half.attack - data.newPlayer.talent[talentKey])));
                        record(summary.survivalHits, oldStats.get('maxHp') / oldHit, newStats.get('maxHp') / newHit, { ...context, enemyId: Number(enemyId), late });
                        if (!pair.continuous && enemyId === '301' && !late && build.name === '常规构筑') curves.push({ ...context,
                            beforeAttack: oldStats.get('attack'), afterAttack: newStats.get('attack'), beforeHp: oldStats.get('maxHp'), afterHp: newStats.get('maxHp'),
                            beforeDps: oldDps, afterDps: newDps, beforeBossSeconds: oldSeconds, afterBossSeconds: newSeconds });
                    }
                }
                if (oldStats.get('hpRegen') > 0) record(summary.regenTime, oldStats.get('maxHp') / oldStats.get('hpRegen'), newStats.get('maxHp') / newStats.get('hpRegen'), context);
                for (let phase = 0; phase < 10; phase++) {
                    if (oldDemand.phases[phase] > 0) record(summary.crowdPressure, oldDemand.phases[phase] / data.oldNormal.crowd,
                        newDemand.phases[phase] / data.newNormal.crowd, { ...context, phase });
                }
            }
        }
        for (const result of Object.values(summary).filter(value => typeof value === 'object')) {
            result.meanPercent = result.totalPercent / result.count;
            delete result.totalPercent;
            if (pair.continuous) assert.ok(Math.max(Math.abs(result.minPercent), Math.abs(result.maxPercent)) < 1e-8, JSON.stringify(result));
        }
        summaries.push(summary);
    }
    /** 完整曲线与汇总，供报告、可视化和后续复算。 */
    const report = { stages: 200, heroes: 2, tiers: 3, builds: 3, seed: 20261022, summaries, curves,
        assumptions: ['复用正式成长、装备、技能快照、护甲与生态模型；命中率及覆盖数沿用原模型。',
            '连续值对照组只在审计内去掉取整，用于验证单位换算；实际游戏仍保留原有整数规则。',
            '未模拟走位、弹幕重叠、技能组合的实际帧序及玩家胜率。'] };
    fs.writeFileSync(`${directory}/model-comparison.json`, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({ stages: report.stages, summaries }, null, 2));
    return report;
}
if (require.main === module) run(process.argv[2]);
module.exports = { run };
