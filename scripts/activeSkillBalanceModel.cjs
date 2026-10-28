'use strict';
/** 文件、路径、断言与项目锁定编译器。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式成长、装备和技能伤害纯计算模块。 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
const { TalentData } = loadSource('assets/script/model/talentData.ts');
const { CharacterAttributeState } = loadSource('assets/script/game/battle/attribute/characterAttributeState.ts');
const { calculateSkillSnapshotDamage } = loadSource('assets/script/game/battle/damage/damageContracts.ts');
/** 正式技能脚本与属性脚本路径。 */
const skillRoot = 'assets/script/game/battle/systems/battleSkillSystem/skill/';
const statsPath = 'assets/script/game/entity/common/battleAttributeStats.ts';

/** 仅替换引擎边界，运行完整配置整理器。 */
function loadRuntime(file, dependencies) {
    /** 经过项目本地编译器转译的正式源码。 */
    const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        assert.ok(Object.hasOwn(dependencies, name), `主动技能核算缺少依赖: ${name}`);
        return dependencies[name];
    }, module, module.exports);
    return module.exports;
}

/** 按正式角色、配置与效果构建代码建立首关核算环境。 */
async function createActiveSkillModel() {
    /** 配置整理不需要真实场景节点或渲染组件。 */
    const cc = { _decorator: { ccclass: () => Type => Type }, Node: class {}, Vec3: class {}, js: { getClassByName: () => class {} } };
    const base = loadRuntime(skillRoot + 'baseSkillConfig.ts', { cc, '../../../../../app': { default: {} },
        '../../../../../framework/base/baseWindow': { BaseWindow: class {} } });
    const runtimeModule = loadRuntime('assets/script/cfg/skillRuntimeData.ts', { cc, './dataConfig': {},
        '../game/battle/systems/battleSkillSystem/skill/baseSkillConfig': base,
        '../game/battle/systems/battleSkillSystem/skill/registerSkillConfigScripts': {} });
    const runtime = new runtimeModule.SkillRuntimeData({ async ensureLoaded() {}, getTable: readConfig });
    await runtime.ensureInitialized();
    /** 使用真实快照、暴击继承、百分比与承伤方法。 */
    const Stats = extractClass(statsPath, ['buildSkillDamageEffect', 'buildSkillCritRate', 'buildSkillCritDamage',
        'isSkillAffectedByBaseAttr', 'buildBaseOnlyPercentBonusValue', 'buildEntryOnlyPercentBonusValue', '_applyPercentBonus', 'calculateTakenDamage'],
    { hasSkillRuntimeAffectedAttrKey: runtimeModule.hasSkillRuntimeAffectedAttrKey,
        hasSkillRuntimeAffectedEntryId: runtimeModule.hasSkillRuntimeAffectedEntryId }, true);
    const BaseRead = extractClass(skillRoot + 'baseSkillConfig.ts', ['readLevelNumberConfigValue'], {}, true);
    /** 场景只提供明确的施法者查询，实际数值方法不替换。 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: node => node.runtime } } };
    const methods = new Map();
    for (const [id, file, method] of [[104, 'shotgunBurst', 'buildEffectList'], [1006, 'runeStrike', 'buildEffectList'], [102, 'explodeProjectile', 'buildEffectList'],
        [105, 'goldenShield', 'buildDamageEffect'], [107, 'pierceProjectile', 'buildEffectList']]) {
        methods.set(id, { Type: extractClass(skillRoot + file + '.ts', [method], { app }, true), method });
    }
    /** 灰色一级符箓、零星、无其他装备或商店加成。 */
    function profile(heroId, talentLevel) {
        const hero = readConfig('heroData')[heroId];
        const growth = readConfig('equipmentGrowthData');
        const equipment = new EquipmentData(() => readConfig('equipmentData'), () => {}, grade => ({ ...growth[grade], grade }), calculatePower);
        const [weapon] = equipment.addItem(30001);
        equipment.equip(heroId, weapon.uid);
        const talent = new TalentData(() => readConfig('talentData'), () => {}, () => 0);
        talent.restore(talentLevel);
        const state = new CharacterAttributeState({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
            moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius,
            hpRegen: hero.hpRegen, attackInterval: 0, attackRange: 0, skillRange: 0 });
        state.setEquipment(equipment.getHeroAttributes(heroId));
        state.begin('outGameUpgrade', 1);
        state.add('attack', 'FLAT', talent.totals.attack);
        state.add('armor', 'FLAT', talent.totals.armor);
        state.add('maxHp', 'FLAT', talent.totals.maxHp);
        state.end();
        /** 零级和十八级天赋没有暴击修正，明确隔离未选词条与临时效果。 */
        assert.equal(talent.totals.critRate, 0);
        assert.equal(talent.totals.critDamage, 0);
        const stats = Object.assign(new Stats(), { attack: state.get('attack'), _characterAttributes: state,
            _baseCritRate: hero.baseCritRate, _baseCritDamage: hero.baseCritDamage,
            getEntryEffectValue: () => 0, getTotalSkillEntryIndependentAddValue: () => 0,
            getTotalSkillEntryIndependentAddPercent: () => 0, buildSkillRangeValue: value => value });
        return { heroId, heroName: hero.name, talentLevel, state, stats };
    }
    /** 四个正式效果构建入口读取真实等级配置。 */
    function build(skillId, player, level = 1) {
        const config = runtime.getSkillRuntimeConfig(skillId, level);
        const source = { skillId, skillLevel: level, campId: 1, skillRuntimeConfig: config, casterNode: { runtime: { stats: player.stats } } };
        const builder = methods.get(skillId);
        const host = new builder.Type();
        host.configDamageByLevel = config.damageByLevel;
        host.readLevelNumberConfigValue = BaseRead.prototype.readLevelNumberConfigValue;
        const result = host[builder.method](source, player.stats);
        const effect = Array.isArray(result) ? result[0] : result;
        const damage = calculateSkillSnapshotDamage(effect.skillDamageSnapshot, effect.value, 0);
        return { source, effect, config, damage, criticalDamage: damage * (1 + effect.skillDamageSnapshot.critDamage / 100) };
    }
    /** 正式护甲减伤后的单次伤害，蜘蛛不带护甲。 */
    function takenDamage(damage, armor) {
        return Object.assign(new Stats(), { armor, armorConstant: 1000, damageReductionPercent: 0 }).calculateTakenDamage(damage);
    }
    return { runtime, profile, build, takenDamage };
}

/** 输出可复算的首关上下半场定位，不把理论命中视作玩家实战胜率。 */
async function report(directory = 'outputs/active-skills-20261028') {
    const model = await createActiveSkillModel();
    const spiderHealth = readConfig('unitData')[110].health;
    const lateSpiderHealth = spiderHealth * readConfig('mapData')[1].secondHalfMultiplier[0];
    const rows = [];
    for (const [heroId, skillIds] of [[1, [104, 102]], [2, [105, 107]]]) {
        for (const talentLevel of [0, 18]) {
            const player = model.profile(heroId, talentLevel);
            for (const skillId of skillIds) {
                const result = model.build(skillId, player);
                rows.push({ heroId, heroName: player.heroName, talentLevel, skillId, name: result.config.skillName,
                    attack: player.stats.attack, damagePercent: result.effect.value, damage: result.damage,
                    critRate: result.effect.skillDamageSnapshot.critRate, criticalDamage: result.criticalDamage,
                    cooldown: result.config.cooldownByLevel[0], spiderHealth, lateSpiderHealth,
                    hits: Math.ceil(spiderHealth / result.damage), lateHits: Math.ceil(lateSpiderHealth / result.damage),
                    firstPassRemainingHealth: Math.max(0, spiderHealth - result.damage),
                    firstPassLateRemainingHealth: Math.max(0, lateSpiderHealth - result.damage) });
            }
        }
    }
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(`${directory}/first-stage-model.json`, JSON.stringify({ rows }, null, 2) + '\n', 'utf8');
    console.table(rows.map(row => ({ hero: row.heroName, talent: row.talentLevel, skill: row.name, rate: row.damagePercent,
        damage: row.damage, hits: row.hits, lateHits: row.lateHits, cooldown: row.cooldown })));
    return rows;
}
if (require.main === module) report(process.argv[2]).catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { createActiveSkillModel, report };
