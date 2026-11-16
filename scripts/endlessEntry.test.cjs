/** 无尽词条突破、真实组件参数和候选行为回归。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 正式源码和配置读取。 */
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const { load, extractClass } = require('./phase0TestHelpers.cjs');
/** 配置允许UTF-8字节标记。 */
const read = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/gameConfig', name + '.json'), 'utf8').replace(/^\uFEFF/, ''));
/** 纯业务成长算法与正式运行时整理器。 */
const growth = load('assets/script/cfg/endlessEntryGrowth.ts');
const { EntryRuntimeData } = load('assets/script/cfg/entryRuntimeData.ts');
const { WeaponEntryRuntimeData } = load('assets/script/cfg/weaponEntryRuntimeData.ts');

/** 使用完整正式词条与效果配置初始化，不复制等级构建逻辑。 */
async function runtimes() {
    /** 配置与效果整理边界。 */
    const config = { ensureLoaded: async () => {}, getTable: read };
    const effects = { ensureInitialized: async () => {}, effectRuntimeMap: new Map(Object.entries(read('effectData'))
        .map(([id, row]) => [Number(id), { effectId: Number(id), ...row }])) };
    /** 当前独立的属性与武器配置。 */
    const entries = new EntryRuntimeData(config, effects), weapons = new WeaponEntryRuntimeData(config);
    await entries.ensureInitialized();
    await weapons.ensureInitialized();
    return { entries, weapons };
}

/** 将原技能表整理为实际施放和描述共用的完整满级模板。 */
function baseSkill(id) {
    /** 当前技能拆分表中的五级行。 */
    const row = Object.values(read(read('skillData')[id].table)).find(row => row.skillId === id && row.level === 5);
    return { ...row, damageByLevel: row.damage, cooldownByLevel: row.cooldown, affectedAttrKeyList: [], minCooldownSeconds: 0.2 };
}

test('桃木剑满级后每级继续加4，普通模式和一次性词条保留原等级限制', async () => {
    /** 真实属性运行时。 */
    const { entries } = await runtimes();
    assert.equal(entries.getEntryLevelRuntime(101, 6).effectValue, 24);
    assert.equal(entries.getEntryLevelRuntime(101, 7), undefined);
    assert.equal(entries.getEntryLevelRuntime(101, 7, true).effectValue, 28);
    assert.equal(entries.getEntryLevelRuntime(101, 1000, true).effectValue, 4000);
    assert.equal(entries.getEntryRuntime(101).levelMap.size, 6);
    assert.equal(entries.getEntryLevelRuntime(114, 2, true), undefined);
    assert.throws(() => entries.getEntryLevelRuntime(101, 7.5, true), /等级非法/);
    /** 所有属性原满级效果与下一等级效果对象互不改写。 */
    for (const runtime of entries.entryRuntimeList) {
        const before = JSON.stringify(runtime.levelList);
        const extended = entries.getEntryLevelRuntime(runtime.entryId, runtime.maxLevel + 1, true);
        assert.ok(Number.isFinite(extended.effectValue));
        assert.equal(extended.effectList[0].value, extended.effectValue);
        assert.equal(JSON.stringify(runtime.levelList), before);
    }
});

test('更漏六级后每级增加两个百分点，超高等级的武器冷却与射击间隔仍为正', async () => {
    /** 从真实六级配置验证突破固定增量。 */
    const { entries } = await runtimes();
    for (const [level, expected] of [[6, 24], [7, 26], [8, 28], [10, 32], [15, 42], [20, 52], [44, 100], [1000, 2012]]) {
        /** 正式推导的更漏累计数值。 */
        const runtime = entries.getEntryLevelRuntime(108, level, true);
        assert.equal(runtime.effectValue, expected);
        assert.equal(runtime.effectList[0].value, expected);
    }
    for (const id of [1003]) {
        const config = growth.buildEndlessWeaponSkill(baseSkill(id), 1000000, 5);
        assert.equal(config.cooldown[0], 0.2);
        assert.equal(config.cooldownByLevel[0], config.cooldown[0]);
    }
    const rune = growth.buildEndlessWeaponSkill(baseSkill(1006), 1000000, 5);
    assert.ok(rune.waveInterval >= 0.01 && rune.projectileInterval >= 0.01);
});

test('十种武器从原满级固定基准成长，突破第5级触发第一次额外效果', async () => {
    /** 真实武器词条给出满级及后续候选。 */
    const { weapons } = await runtimes();
    for (const runtime of weapons.weaponEntryRuntimeList.filter(value => !value.isAdvance)) {
        const base = baseSkill(runtime.skillId), before = JSON.stringify(base);
        const six = growth.buildEndlessWeaponSkill(base, 6, 5), nine = growth.buildEndlessWeaponSkill(base, 9, 5);
        const ten = growth.buildEndlessWeaponSkill(base, 10, 5), fifteen = growth.buildEndlessWeaponSkill(base, 15, 5);
        assert.equal(JSON.stringify(base), before);
        assert.equal(six.level, 6);
        assert.equal(weapons.getWeaponEntryLevelRuntime(runtime.entryId, 6), undefined);
        assert.equal(weapons.getWeaponEntryLevelRuntime(runtime.entryId, 1000, true).level, 1000);
        assert.equal(runtime.levelMap.size, 5);
        switch (runtime.skillId) {
            case 1001:
                assert.equal(six.waveCountByLevel[0], 39);
                assert.equal(nine.waveInterval, base.waveInterval);
                assert.equal(ten.waveInterval, base.waveInterval / 1.2);
                break;
            case 1002:
                assert.equal(six.damage[0], base.damage[0] * 1.1);
                assert.equal(nine.jumpCountByLevel[0], base.jumpCountByLevel[0]);
                assert.equal(ten.jumpCountByLevel[0], base.jumpCountByLevel[0] + 1);
                assert.equal(fifteen.jumpCountByLevel[0], base.jumpCountByLevel[0] + 2);
                break;
            case 1003: assert.equal(ten.hitLength[0], base.hitLength[0] * 1.1); break;
            case 1005: assert.equal(six.rotateSpeedByLevel[0], base.rotateSpeedByLevel[0] * 1.1); break;
            case 1006:
                assert.equal(six.waveCountByLevel[0], base.waveCountByLevel[0] + 1);
                for (const field of ['waveInterval', 'projectileInterval']) {
                    assert.equal(six[field], base[field]);
                    assert.equal(nine[field], base[field]);
                    assert.equal(ten[field], base[field] / 1.1);
                    assert.equal(fifteen[field], base[field] / 1.2);
                }
                assert.equal(six.desc, '子弹数量+1');
                assert.equal(ten.desc, '子弹数量+1，攻速提高10%');
                break;
            case 1007: assert.equal(six.dotDuration[0], base.dotDuration[0] * 1.1); break;
            case 1008:
                assert.equal(six.burstKnockbackDistance, base.burstKnockbackDistance * 1.05);
                assert.equal(six.damage[0], base.damage[0] * 1.05);
                break;
            case 1009: assert.equal(ten.projectileCountByLevel[0], base.projectileCountByLevel[0] + 1); break;
            case 1010:
                assert.equal(six.damage[0], base.damage[0] * 1.1);
                assert.equal(ten.damage[0], base.damage[0] * 1.5);
                assert.equal(fifteen.damage[0], base.damage[0] * 2);
                assert.deepEqual(six.cooldown, base.cooldown);
                assert.deepEqual(fifteen.cooldown, base.cooldown);
                assert.equal(six.desc, '伤害提升10%');
                break;
            case 1011: assert.equal(ten.projectileCountByLevel[0], base.projectileCountByLevel[0] + 1); break;
            default: assert.fail('未覆盖当前武器');
        }
    }
});

test('真实组件应用突破配置时，伤害和冷却原表字段同步别名，不只改变描述', () => {
    /** 执行完整组件基类以复用正式字段映射及类型校验。 */
    const source = fs.readFileSync(path.resolve(__dirname, '../assets/script/game/battle/systems/battleSkillSystem/skill/baseSkillConfig.ts'), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020, experimentalDecorators: true } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        if (name === 'cc') return { _decorator: { ccclass: () => type => type }, Vec3: class {} };
        if (name.endsWith('/baseWindow')) return { BaseWindow: class {} };
        if (name.endsWith('/app')) return { default: {} };
        throw new Error('未声明依赖: ' + name);
    }, module, module.exports);
    for (const id of [1002, 1003, 1008, 1010, 1011]) {
        /** 原级模板提供组件字段的实际数据类型。 */
        const base = baseSkill(id), component = new module.exports.BaseSkillConfig();
        for (const [field, value] of Object.entries(base)) {
            const key = 'config' + field[0].toUpperCase() + field.slice(1);
            if (!(key in component)) component[key] = Array.isArray(value) ? value.slice() : value;
        }
        const extended = growth.buildEndlessWeaponSkill(base, 10, 5);
        component.applyRuntimeConfig(extended);
        assert.deepEqual(component.configDamageByLevel, extended.damageByLevel);
        assert.deepEqual(component.configCooldownByLevel, extended.cooldownByLevel);
    }
});

test('无尽满级属性和武器继续入候选，槽位限制保留，切回普通模式后停止突破', async () => {
    /** 只有持有的两个属性与一把武器，禁止满槽后额外新增种类。 */
    const { entries, weapons } = await runtimes();
    const app = { combatData: { isEndlessMode: true }, entryRuntimeData: entries, weaponEntryRuntimeData: weapons,
        heroDataSystem: { getAvailableEntryIdList: () => [101, 108, 103], getAvailableWeaponEntryIdList: () => [1001, 1002] } };
    const Service = extractClass('assets/script/game/battle/ui/EntrySelect/entrySelectCandidateService.ts', [
        'hasAnyStatsCandidate', 'hasAnyWeaponCandidate', 'buildStatsEntryRemainCandidateList', 'buildWeaponEntryRemainCandidateList',
        'buildStatsCandidateEntryIdList', 'buildWeaponCandidateEntryIdList', 'hasMaxLevelEntry', 'shouldBlockBaseWeaponCandidate',
        'canAdvanceWeaponEntryAppear',
    ], { app, WEAPON_ADVANCE_ENABLED: false });
    const hero = { entryTypeCount: 2, entryTypeLimit: 2, weaponEntryTypeCount: 1, weaponEntryTypeLimit: 1,
        entryLevelMap: new Map([[101, 6], [108, 100]]), weaponSkillLevelMap: new Map([[1001, 5]]),
        currentHp: 100, maxHealth: 100, getEntryLevel(id) { return this.entryLevelMap.get(id) || 0; },
        getWeaponSkillLevel(id) { return this.weaponSkillLevelMap.get(id) || 0; } };
    assert.equal(Service.hasAnyWeaponCandidate(hero), true);
    const stats = Service.buildStatsEntryRemainCandidateList(hero).filter(value => !value.entryRuntime.isInstant);
    assert.deepEqual(stats.map(value => value.nextLevel), [7, 101]);
    assert.deepEqual(Service.buildWeaponEntryRemainCandidateList(hero).map(value => value.nextLevel), [6]);
    app.combatData.isEndlessMode = false;
    assert.equal(Service.hasAnyWeaponCandidate(hero), false);
    assert.equal(Service.buildStatsEntryRemainCandidateList(hero).filter(value => !value.entryRuntime.isInstant).length, 0);
});

test('卡牌隐藏星星并显示实际Lv.x，一次性和彩词条不显示突破等级', () => {
    /** 固定UI依赖直接提供，验证真实更新方法。 */
    const app = { combatData: { isEndlessMode: true } };
    const Card = extractClass('assets/script/game/battle/ui/EntrySelect/entrySelectCard.ts', ['updateStarSlots'], { app, Label: class {} });
    const text = { active: false, string: '', getComponent() { return this; } };
    const card = Object.assign(new Card(), { views: { entry: { getChildByName: () => text } },
        _starLayout: { active: true }, _starSlots: [], initializeStarSlots() {} });
    card.updateStarSlots(5, 300);
    assert.equal(text.string, 'Lv.300');
    assert.equal(card._starLayout.active, false);
    assert.equal(text.active, true);
    app.combatData.isEndlessMode = false;
    card.updateStarSlots(6, 3);
    assert.equal(text.active, false);
    assert.equal(card._starLayout.active, true);
});

test('属性升级撤销旧等级再应用新等级，连续突破不重复叠加累计值', async () => {
    /** 用正式升级和缓存方法验证累计值只保留当前等级。 */
    const { entries } = await runtimes();
    let applied = 24;
    const app = { combatData: { isEndlessMode: true, battleEffectSystem: { applyEffectList(list) {
        applied += list.reduce((sum, effect) => sum + effect.value, 0);
    } } }, entryRuntimeData: entries, taskSystem: { recordTaskProgressByMax() {} }, notification: { emit() {} } };
    const Stats = extractClass('assets/script/game/entity/hero/heroStats.ts',
        ['applyEntryLevelReward', 'buildNegativeEffectList', 'refreshEntryEffectCache'], { app, AppEventType: {} }, true);
    const hero = Object.assign(new Stats(), { node: {}, _entryLevelMap: new Map([[101, 6]]), _entryEffectValueMap: new Map(),
        _entryLevelValueMap: new Map(), getEntryLevel(id) { return this._entryLevelMap.get(id); },
        beginAttributeSource() {}, endAttributeSource() {}, allocateEntryStatusSlot() {} });
    hero.applyEntryLevelReward(entries.getEntryLevelRuntime(101, 7, true));
    assert.equal(applied, 28);
    hero.applyEntryLevelReward(entries.getEntryLevelRuntime(101, 8, true));
    assert.equal(applied, 32);
    assert.equal(hero._entryLevelValueMap.get(101), 32);
});

test('无尽超过经验表末级仍能升级并恢复，普通模式仍按原上限停止', () => {
    /** 只替代窗口、音效和暂停事件，等级与经验执行正式方法。 */
    const app = { combatData: { isEndlessMode: true, mapId: 1 }, notification: { emit() {} },
        audioMgr: { playHeroLevelUpClip() {} }, taskSystem: { recordTaskProgressByMax() {} } };
    const Hero = extractClass('assets/script/game/entity/hero/heroStats.ts', ['checkLevelUp', 'restoreBattleExperience'],
        { app, AppEventType: {}, LEVEL_UP_REWARD_WINDOW_DELAY_SECONDS: 0 }, true);
    const hero = Object.assign(new Hero(), { level: 2, maxLevel: 2, expGroupList: [{ needExp: 10 }, { needExp: 20 }],
        experience: 20, nextLevelExp: 20, heroData: { key: 1 }, scheduleOnce() {} });
    hero.checkLevelUp();
    assert.equal(hero.level, 3);
    assert.equal(hero.nextLevelExp, 20);
    hero.restoreBattleExperience(30, 5, 1000);
    assert.equal(hero.level, 30);
    assert.equal(hero.nextLevelExp, 20);
    app.combatData.isEndlessMode = false;
    assert.throws(() => hero.restoreBattleExperience(30, 5, 1000), /恢复等级非法/);
});

test('技能运行时缓存当前突破等级，普通模式不读取无尽缓存，高等级不累计配置', () => {
    /** 真实索引查询方法，仅隔离引擎技能定义加载。 */
    const Runtime = extractClass('assets/script/cfg/skillRuntimeData.ts', ['getSkillRuntimeConfig'],
        { buildEndlessWeaponSkill: growth.buildEndlessWeaponSkill }, true);
    const base = baseSkill(1002), definitions = new Map([[5, base]]);
    const runtime = Object.assign(new Runtime(), { _endlessSkillConfigMap: new Map(), getSkillDefinition: () => ({ configByLevel: definitions, config: base }) });
    const ten = runtime.getSkillRuntimeConfig(1002, 10, true);
    assert.equal(runtime.getSkillRuntimeConfig(1002, 10, true), ten);
    assert.throws(() => runtime.getSkillRuntimeConfig(1002, 10, false), /等级配置不存在/);
    runtime.getSkillRuntimeConfig(1002, 100000, true);
    assert.equal(runtime._endlessSkillConfigMap.size, 1);
    assert.equal(definitions.size, 1);
});

test('无尽满级模板异常时抛出诊断现场，不调用成长算法或写入缓存', () => {
    /** 成长算法调用次数及异常时读取的配置来源。 */
    let growthCalls = 0, diagnosticCalls = 0;
    /** 正式查询方法，异常必须在进入成长算法之前暴露。 */
    const Runtime = extractClass('assets/script/cfg/skillRuntimeData.ts', ['getSkillRuntimeConfig'], {
        buildEndlessWeaponSkill() { growthCalls++; throw new Error('不应进入成长算法'); },
    }, true);
    /** 包含正常一级和损坏满级模板的实际索引。 */
    const base = baseSkill(1002), definitions = new Map([[1, base], [5, undefined]]);
    /** 模拟远程更新失败后使用完整缓存的配置来源。 */
    const configLoad = { source: '本地缓存', cdnUrl: '测试配置地址', updateError: '请求超时' };
    /** 独立运行实例，正常查询不得读取诊断或输出日志。 */
    const runtime = Object.assign(new Runtime(), {
        _endlessSkillConfigMap: new Map(),
        _dataConfig: { getLoadDiagnostics() { diagnosticCalls++; return configLoad; } },
        getSkillDefinition: () => ({ configByLevel: definitions, config: base }),
    });
    assert.equal(runtime.getSkillRuntimeConfig(1002, 1, true), base);
    assert.equal(diagnosticCalls, 0);
    assert.throws(() => runtime.getSkillRuntimeConfig(1002, 6, true), error => {
        /** 从真实抛错正文读取可导出的完整现场。 */
        const prefix = '[SkillRuntimeData] 无尽武器满级模板缺失: ';
        assert.ok(error.message.startsWith(prefix));
        const diagnostic = JSON.parse(error.message.slice(prefix.length));
        assert.equal(diagnostic.build, 'endless-config-diag-20261116-01');
        assert.equal(diagnostic.skillId, 1002);
        assert.equal(diagnostic.skillLevel, 6);
        assert.equal(diagnostic.maxLevel, '5');
        assert.equal(diagnostic.mapSize, 2);
        assert.deepEqual(diagnostic.levels.map(row => [row.key, row.keyType]), [['1', 'number'], ['5', 'number']]);
        assert.equal(diagnostic.levels[1].config, 'undefined');
        assert.deepEqual(diagnostic.defaultConfig, base);
        assert.deepEqual(diagnostic.configLoad, configLoad);
        assert.match(error.stack, /getSkillRuntimeConfig/);
        return true;
    });
    assert.equal(diagnosticCalls, 1);
    assert.equal(growthCalls, 0);
    assert.equal(runtime._endlessSkillConfigMap.size, 0);
});

test('小游戏降级编译后正确读取无尽武器原等级与突破满级模板', () => {
    /** 正式技能运行时源码语法树。 */
    const filename = path.resolve(__dirname, '../assets/script/cfg/skillRuntimeData.ts');
    const source = ts.createSourceFile(filename, fs.readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true);
    /** 仅隔离引擎依赖，保留正式技能配置查询方法。 */
    const declaration = source.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'SkillRuntimeData');
    const method = declaration.members.find(node => ts.isMethodDeclaration(node) && node.name.getText(source) === 'getSkillRuntimeConfig');
    /** 模拟小游戏对迭代器展开不启用兼容转换的降级产物。 */
    const compiled = ts.transpileModule(`class Runtime { ${method.getText(source)} }`, {
        compilerOptions: { target: ts.ScriptTarget.ES5, downlevelIteration: false },
    }).outputText;
    /** 降级后的真实配置查询类。 */
    const Runtime = new Function('buildEndlessWeaponSkill', compiled + '\nreturn Runtime;')(growth.buildEndlessWeaponSkill);
    /** 使用真实五雷法各级配置，并打乱插入顺序验证最大等级计算。 */
    const rows = Object.values(read('chainLightning')).filter(row => row.skillId === 1002);
    const definitions = new Map([5, 1, 3, 2, 4].map(level => {
        /** 当前等级对应的真实技能配置。 */
        const row = rows.find(row => row.level === level);
        return [level, { ...row, damageByLevel: row.damage, cooldownByLevel: row.cooldown }];
    }));
    /** 独立查询实例及其未突破满级模板。 */
    const base = definitions.get(5);
    const before = JSON.stringify(base);
    const runtime = Object.assign(new Runtime(), { _endlessSkillConfigMap: new Map(),
        getSkillDefinition: () => ({ configByLevel: definitions, config: definitions.get(1) }) });
    assert.equal(runtime.getSkillRuntimeConfig(1002, 1, true), definitions.get(1));
    assert.equal(runtime.getSkillRuntimeConfig(1002, 5, true), base);
    /** 第一次突破必须从五级模板成长，不误取空配置。 */
    const six = runtime.getSkillRuntimeConfig(1002, 6, true);
    assert.equal(six.damageByLevel[0], base.damageByLevel[0] * 1.1);
    assert.equal(six.jumpCountByLevel[0], base.jumpCountByLevel[0]);
    assert.equal(runtime.getSkillRuntimeConfig(1002, 6, true), six);
    assert.equal(runtime.getSkillRuntimeConfig(1002, 10, true).jumpCountByLevel[0], base.jumpCountByLevel[0] + 1);
    assert.equal(runtime.getSkillRuntimeConfig(1002, 5, false), base);
    assert.throws(() => runtime.getSkillRuntimeConfig(1002, 6, false), /等级配置不存在/);
    assert.equal(definitions.size, 5);
    assert.equal(JSON.stringify(base), before);
    assert.equal(runtime._endlessSkillConfigMap.size, 1);
});
