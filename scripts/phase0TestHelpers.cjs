/** 项目锁定编译器与源码解析。 */
const ts = require('typescript');
/** 文件读取。 */
const fs = require('node:fs');
/** 项目路径解析。 */
const path = require('node:path');
/** 独立模块缓存。 */
const modules = new Map();
/** 项目根目录。 */
const root = path.resolve(__dirname, '..');
/** Phase 1 已迁移的角色源码留存原文，旧伤害基线不随实现变动重录。 */
const originalAttributeSources = require('./fixtures/phase0OriginalAttributeSources.json');
/** 迁移清单仅供测试及实施核对，不进入游戏资源目录。 */
const PHASE0_SKILL_MIGRATIONS = Object.freeze(require('./fixtures/phase0SkillMigration.json')
    .map(row => Object.freeze({ ...row, inherit: Object.freeze([...row.inherit]) })));

/** 只允许加载无引擎依赖的原型模块。 */
function load(relative) {
    /** 模块绝对路径。 */
    const filename = path.resolve(root, relative);
    if (modules.has(filename)) return modules.get(filename);
    /** 转译模块容器。 */
    const container = { exports: {} };
    /** 已转译源码。 */
    const compiled = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    new Function('require', 'exports', 'module', compiled)(name => {
        if (!name.startsWith('.')) throw new Error(`Phase0模块不能依赖引擎或应用: ${name}`);
        return load(path.relative(root, path.resolve(path.dirname(filename), name + '.ts')));
    }, container.exports, container);
    modules.set(filename, container.exports);
    return container.exports;
}

/** 从当前正式源码提取真实方法体，保留旧计算基线。 */
function extractClass(relative, methods, dependencies = {}, readCurrent = false) {
    /** 当前源码语法树。 */
    const ast = ts.createSourceFile(relative, !readCurrent && Object.hasOwn(originalAttributeSources, relative)
        ? originalAttributeSources[relative] : fs.readFileSync(path.resolve(root, relative), 'utf8'), ts.ScriptTarget.Latest, true);
    /** 已找到方法。 */
    const found = new Map();
    /** 遍历类方法，不执行Cocos装饰器。 */
    function visit(node) {
        if ((ts.isMethodDeclaration(node) || ts.isGetAccessorDeclaration(node)) && methods.includes(node.name.getText(ast))) found.set(node.name.getText(ast), node.getText(ast));
        ts.forEachChild(node, visit);
    }
    visit(ast);
    for (const method of methods) if (!found.has(method)) throw new Error(`旧源码方法缺失: ${relative}:${method}`);
    /** 独立测试类只包含实际源码方法。 */
    const compiled = ts.transpileModule(`class SourceMethods { ${Array.from(found.values()).join('\n')} }`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    return new Function(...Object.keys(dependencies), compiled + '\nreturn SourceMethods;')(...Object.values(dependencies));
}

/** 当前JSON配置。 */
function readConfig(name) { return JSON.parse(fs.readFileSync(path.resolve(root, 'assets/res/gameConfig', name + '.json'), 'utf8')); }

/** 稳定属性键判断与当前旧编号判断作为外部依赖。 */
const attributeDependencies = {
    hasSkillRuntimeAffectedAttrKey: (config, key) => config.affectedAttrIdList[0] === 1
        || Array.isArray(config.affectedAttrKeyList) && config.affectedAttrKeyList.includes(key),
    hasSkillRuntimeAffectedEntryId: (config, id) => config.affectedEntryIdList.includes(id),
};
/** 正式伤害构建及其分层辅助方法。 */
const LegacyStats = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', [
    'buildSkillFinalDamage', 'buildSkillCritRate', 'buildSkillCritDamage', 'isSkillAffectedByBaseAttr',
    'buildBaseOnlyPercentBonusValue', 'buildEntryOnlyPercentBonusValue', '_applyPercentBonus',
], attributeDependencies);

/** 建立受控属性输入，计算方法仍来自正式源码。 */
function createLegacyStats(options = {}) {
    /** 旧角色属性测试实例。 */
    const stats = new LegacyStats();
    Object.assign(stats, { _baseAttack: 30, _baseCritRate: 0, _baseCritDamage: 100,
        _skillDamageAddPercent: 20, _timedEffectModifiers: { skillDamageAddPercent: 0 },
        armor: 100, maxHealth: 200, speed: 150, calls: 0, attackAdds: 0, ...options });
    stats.getTotalSkillEntryIndependentAddValue = () => 0;
    stats.getTotalSkillEntryIndependentAddPercent = key => key === 'addAttackPct' && options.attackPercent !== undefined ? options.attackPercent : 0;
    stats.getEntryEffectValue = () => 0;
    /** 实际方法绑定并记录G次数。 */
    const original = stats.buildSkillFinalDamage.bind(stats);
    stats.buildSkillFinalDamage = (...args) => {
        stats.calls++;
        /** 实际G结果，扣除原伤害倍率后识别攻击池贡献。 */
        const result = original(...args);
        if (result > args[1] * (1 + stats._skillDamageAddPercent / 100) + 1e-8) stats.attackAdds++;
        return result;
    };
    return stats;
}

/** 从当前配置建立完整及自建策略，准确复现属性键缺失差异。 */
function legacyConfig(row, complete) {
    /** 属性编号映射。 */
    const attributes = readConfig('attributeData');
    return { affectedAttrIdList: row.attrId === undefined ? [] : row.attrId,
        affectedEntryIdList: row.entryIdList === undefined ? [] : row.entryIdList,
        affectedAttrKeyList: complete && row.attrId !== undefined ? row.attrId.map(id => attributes[id].statsKey) : undefined };
}

/** 调用各技能真实预计算方法，命中入口使用另一组真实方法。 */
function legacyPreparedDamage(migration, row, stats, dot = false, level = 1) {
    /** 标准技能目录。 */
    const directory = 'assets/script/game/battle/systems/battleSkillSystem/skill/';
    /** 真实源码中的预计算方法映射。 */
    const method = migration.script === 'goldenShield' ? 'buildDamageEffect'
        : migration.script === 'iceArmor' ? 'buildBurstDamage'
        : migration.script === 'orbitalCannon' ? 'buildDamageEffectList'
        : migration.script === 'fireBow' ? (dot ? 'buildDotEffectList' : 'buildHitEffectList') : 'buildEffectList';
    if (['chainLightning', 'lightningStrike', 'rabbitGun', 'orbitSword'].includes(migration.script)) {
        // 这些技能直接用配置构建原始效果，专项测试另检查当前调用链。
        return row.damage[Math.min(level - 1, row.damage.length - 1)];
    }
    /** 需要保留的专属辅助方法。 */
    const methods = [method];
    if (migration.script === 'iceArmor') methods.push('buildScaledFinalAttributeDamageBonus', 'readEntryDamageScale');
    if (migration.script === 'boomerang') methods.push('buildMoveSpeedBonusDamage', 'buildMoveSpeedToDamageRatio');
    if (migration.script === 'orbitalCannon') methods.push('buildExperienceBonusDamage', 'readExperienceBonusDamageRatio');
    /** 只注入真实方法使用的稳定常量。 */
    const Skill = extractClass(directory + (migration.script === 'foxRush' ? 'pierceProjectile' : migration.script) + '.ts', methods, {
        ...attributeDependencies, BOOMERANG_MOVE_SPEED_ENTRY_ID: 105, ICE_ARMOR_ARMOR_ENTRY_ID: 102,
        ICE_ARMOR_MAX_HP_ENTRY_ID: 104, ORBITAL_CANNON_EXP_GAIN_ENTRY_ID: 110,
    });
    /** 方法宿主与当前配置。 */
    const instance = new Skill();
    Object.assign(instance, { configDamageByLevel: row.damage, configDotDamageByLevel: row.dotDamageByLevel,
        configArmorEntryDamageScale: row.armorEntryDamageScale, configMaxHpEntryDamageScale: row.maxHpEntryDamageScale,
        configMoveSpeedToDamageRatio: row.moveSpeedToDamageRatio, configExperienceBonusDamageRatio: row.experienceBonusDamageRatio });
    instance.readLevelNumberConfigValue = (values, level) => values[Math.min(level - 1, values.length - 1)];
    instance.findEffectTemplateByKey = () => ({ effectId: 0, name: 'damage', effectKey: 'damage' });
    instance.buildAttributeSkillConfig = () => legacyConfig(row, false);
    /** 当前技能来源。 */
    const source = { skillId: migration.skillId, skillLevel: level, skillRuntimeConfig: legacyConfig(row, true) };
    /** 返回值可能为效果列表、单效果或数值。 */
    const result = migration.script === 'iceArmor' ? instance[method](stats, source.skillRuntimeConfig, level)
        : instance[method](source, stats, { currentTotalBattleExperience: 100 });
    return typeof result === 'number' ? result : Array.isArray(result) ? result[0].value : result.value;
}

/** 使用实际效果系统命中方法，不自行重写第二次G。 */
function legacyHitDamage(config, stats, prepared) {
    /** 旧效果系统依赖的单位查询与技能配置。 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: () => ({ stats }) } },
        skillRuntimeData: { getSkillRuntimeConfig: () => config } };
    /** 真实命中阶段。 */
    const Effect = extractClass('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', ['buildDamageResult'],
        { app, BattleAttributeStats: LegacyStats });
    return new Effect().buildDamageResult(prepared, { sourceType: 'skill', sourceId: 1, casterNode: {} }).damage;
}

/** 执行正式applyDamage与takeDamage方法，记录目标结算基线。 */
function legacyDamageEvent(config, stats, prepared, changes = {}) {
    /** 本次目标身份与受击前生命。 */
    const targetNode = {};
    /** 施法者身份。 */
    const casterNode = {};
    /** 目标数值宿主。 */
    const target = new LegacyStats();
    Object.assign(target, { armor: 0, armorConstant: 100, maxHealth: 10000, _currentHealth: 10000, settlements: 0, ...changes });
    Object.defineProperty(target, 'currentHp', { get() { return this._currentHealth; },
        set(value) { this._currentHealth = Math.max(0, Math.min(value, this.maxHealth)); } });
    target.getMinimumHealthAfterDamage = () => 0;
    /** 原有父类受击方法。 */
    const TargetMethods = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['takeDamage'], { ShowNumber: { showDamage: () => {} } });
    target.takeDamage = (...args) => { target.settlements++; return TargetMethods.prototype.takeDamage.apply(target, args); };
    /** 明确替换引擎注册与任务上报，数值方法保持原样。 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: node => ({ stats: node === targetNode ? target : stats }) },
        heroData: { node: casterNode }, commonBattleHUD: null, battleEffectSystem: { isUnitStunned: () => false } },
        skillRuntimeData: { getSkillRuntimeConfig: () => config }, taskSystem: { recordTaskProgressByAdd: () => {} } };
    /** 正式伤害效果入口与其依赖方法。 */
    const Effect = extractClass('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', [
        'applyDamage', 'getAttributeStats', 'resolveDamageBaseValue', 'buildDamageResult', 'reportSkillDamageStatistic',
    ], { app, BattleAttributeStats: LegacyStats });
    /** 旧入口返回值，可包含过量伤害。 */
    const returned = new Effect().applyDamage({ value: prepared }, targetNode, { sourceType: 'skill', sourceId: 1, casterNode });
    return { returned, actualHpLost: (changes._currentHealth === undefined ? 10000 : changes._currentHealth) - target._currentHealth,
        settlements: target.settlements };
}

module.exports = { root, load, readConfig, extractClass, createLegacyStats, legacyConfig, legacyPreparedDamage, legacyHitDamage, legacyDamageEvent, PHASE0_SKILL_MIGRATIONS };
