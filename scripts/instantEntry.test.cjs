'use strict';
/** 正式源码执行与边界回归依赖。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 项目路径和当前词条、效果配置。 */
const root = path.resolve(__dirname, '..');
const readConfig = name => JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8'));
const optionTable = readConfig('optionData');
const effectTable = readConfig('effectData');

/** 从正式源码提取方法执行，避免复制业务实现或依赖编辑器。 */
function methods(file, names, dependencies = {}) {
    /** 当前语法树及目标方法源码。 */
    const ast = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
    const selected = [];
    function visit(node) {
        if (ts.isMethodDeclaration(node) && names.includes(node.name.getText(ast))) selected.push(node.getText(ast));
        ts.forEachChild(node, visit);
    }
    visit(ast);
    assert.equal(selected.length, names.length);
    /** 仅移除类型，原样执行所选正式方法。 */
    const compiled = ts.transpileModule(`class Current { ${selected.join('\n')} }`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    return new Function(...Object.keys(dependencies), compiled + '\nreturn Current;')(...Object.values(dependencies));
}

/** 正式配置整理器，所有字段解析和效果组装均使用生产代码。 */
function runtimeData() {
    /** 当前整理器编译结果与独立模块。 */
    const compiled = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/cfg/entryRuntimeData.ts'), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        if (name === './endlessEntryGrowth') return require('./phase0TestHelpers.cjs').load('assets/script/cfg/endlessEntryGrowth.ts');
        throw new Error('未声明的依赖: ' + name);
    }, module, module.exports);
    return new module.exports.EntryRuntimeData({ ensureLoaded: async () => {}, getTable: () => optionTable }, {
        ensureInitialized: async () => {},
        effectRuntimeMap: new Map(Object.entries(effectTable).map(([id, effect]) => [Number(id), { effectId: Number(id), ...effect }])),
    });
}

test('一次性配置独立于持有等级，80%边界与槽位满时筛选一致', async () => {
    /** 正式运行时及仅开放回血词条的候选环境。 */
    const runtime = runtimeData();
    await runtime.ensureInitialized();
    const entry = runtime.getEntryRuntime(114);
    assert.equal(entry.isInstant, true);
    assert.equal(runtime.entryRuntimeList.some(row => row.entryId === 114), false);
    assert.equal(runtime.instantEntryRuntimeList.length, 7);
    assert.equal(entry.levelList[0].effectList[0].value, 50);
    const app = { combatData: { isEndlessMode: false }, entryRuntimeData: runtime, heroDataSystem: { getAvailableEntryIdList: () => [] } };
    const Service = methods('assets/script/game/battle/ui/EntrySelect/entrySelectCandidateService.ts',
        ['hasAnyStatsCandidate', 'buildStatsEntryRemainCandidateList', 'buildStatsCandidateEntryIdList', 'hasMaxLevelEntry'], { app });
    const hero = { currentHp: 79, maxHealth: 100, entryTypeCount: 6, entryTypeLimit: 6,
        entryLevelMap: new Map(), weaponSkillLevelMap: new Map(), getEntryLevel: () => 0 };
    for (const hp of [0.1, 20, 79.99, 80, 80.01, 100]) {
        hero.currentHp = hp;
        assert.equal(Service.hasAnyStatsCandidate(hero), hp < 80);
        assert.equal(Service.buildStatsEntryRemainCandidateList(hero).length, hp < 80 ? 1 : 0);
    }
});

test('领取复用正式百分比回血，上限截断且不登记等级，低血量可反复领取', async () => {
    /** 正式回血计算和词条领取入口。 */
    const runtime = runtimeData();
    await runtime.ensureInitialized();
    const effect = runtime.getEntryRuntime(114).levelList[0];
    const Effect = methods('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', ['applyHealPercent']);
    const Attribute = methods('assets/script/game/entity/common/battleAttributeStats.ts', ['heal']);
    const hero = { currentHp: 20, _currentHealth: 20, maxHealth: 100, node: {} };
    Object.defineProperty(hero, 'currentHp', { get() { return this._currentHealth; }, set(value) { this._currentHealth = value; } });
    hero.heal = Attribute.prototype.heal;
    const executor = { getAttributeStats: () => hero };
    const app = { combatData: { battleEffectSystem: { applyEffectList(effects, context, node) {
        assert.equal(context.timedEffectSourceKey, 'instantEntry:114');
        for (const item of effects) Effect.prototype.applyHealPercent.call(executor, item, node, context);
    } } } };
    const Hero = methods('assets/script/game/entity/hero/heroStats.ts', ['applyEntryLevelReward'], { app });
    Hero.prototype.applyEntryLevelReward.call(hero, effect);
    assert.equal(hero.currentHp, 70);
    Hero.prototype.applyEntryLevelReward.call(hero, effect);
    assert.equal(hero.currentHp, 100);
    hero.currentHp = 25;
    Hero.prototype.applyEntryLevelReward.call(hero, effect);
    assert.equal(hero.currentHp, 75);
    assert.equal(Object.hasOwn(hero, '_entryLevelMap'), false);
});

test('全部领取在属性槽位已满时仍发放一次性回血一次', () => {
    /** 两个领取入口共享候选，普通新属性因满槽不能领取。 */
    const rewards = [];
    const hero = { entryTypeLimit: 6, entryTypeCount: 6, weaponEntryTypeLimit: 6, weaponEntryTypeCount: 6,
        applyEntryLevelReward: value => rewards.push(value) };
    const instant = { entryRuntime: { isInstant: true }, currentLevel: 0, entryLevelRuntime: { entryId: 114 } };
    const normal = { entryRuntime: { isInstant: false }, currentLevel: 0, entryLevelRuntime: { entryId: 101 } };
    const Window = methods('assets/script/game/battle/ui/EntrySelect/entrySelectWindow.ts',
        ['applyAllStatsEntryReward', 'applyAllMixedEntryReward'], { MixedEntryCandidateType: { stats: 1 } });
    const host = { getHeroStats: () => hero, _statsEntryCandidateList: [normal, instant],
        _mixedEntryCandidateList: [normal, instant].map(value => ({ type: 1, statsEntryCandidate: value })) };
    Window.prototype.applyAllStatsEntryReward.call(host);
    assert.deepEqual(rewards.map(value => value.entryId), [114]);
    rewards.length = 0;
    Window.prototype.applyAllMixedEntryReward.call(host);
    assert.deepEqual(rewards.map(value => value.entryId), [114]);
});

test('同一卡牌复用时，一次性词条隐藏星级及New，普通词条恢复展示', async () => {
    /** 正式卡牌展示方法，资源加载替换为即时完成。 */
    const runtime = runtimeData();
    await runtime.ensureInitialized();
    const app = { combatData: { isEndlessMode: false }, loadResMgr: { loadAsset: async () => ({}) } };
    const Card = methods('assets/script/game/battle/ui/EntrySelect/entrySelectCard.ts',
        ['initializeStatsEntry', 'prepareDisplay', 'updateStarSlots', 'setRecommended'], {
            app, Animation: class {}, SpriteFrame: class {}, Label: class {}, Sprite: class {}, RichText: class {},
            EntrySelectDescBuilder: { buildEffectNameText: () => '', buildStatsDescription: () => '', wrapWeaponDescRichText: value => value },
        });
    /** 固定节点结构，仅保存被正式方法更新的状态。 */
    const node = () => ({ active: true, string: '', play() {}, stop() {}, getComponent() { return this; }, getChildByName() { return this; }, get node() { return this; } });
    const host = { _displayVersion: 0, _starLayout: { active: true }, _starSlots: [],
        views: Object.fromEntries(['level', 'icon', 'light', 'txt', 'txt_1', 'txt_2', 'entry'].map(name => [name, node()])),
        loadEntryLight: async () => ({}), initializeStarSlots() {} };
    host.prepareDisplay = Card.prototype.prepareDisplay;
    host.setRecommended = Card.prototype.setRecommended;
    host.updateStarSlots = Card.prototype.updateStarSlots;
    for (const id of [101, 114, 101]) {
        /** 每轮使用当前真实词条运行时，验证对象池重复使用。 */
        const entry = runtime.getEntryRuntime(id);
        await Card.prototype.initializeStatsEntry.call(host, {
            entryRuntime: entry, entryLevelRuntime: entry.levelList[0], currentLevel: 0, nextLevel: entry.isInstant ? 0 : 1,
        }, () => true);
        assert.equal(host._starLayout.active, id !== 114);
        assert.equal(host.views.level.active, id !== 114);
        assert.equal(host.views.entry.getChildByName('tag').active, false);
    }
});

test('任意属性或武器满级后开放六个低权重补充词条，不受血量及槽位限制', async () => {
    /** 使用真实配置和正式候选筛选，仅替换武器等级配置入口。 */
    const runtime = runtimeData();
    await runtime.ensureInitialized();
    const app = { combatData: { isEndlessMode: false }, entryRuntimeData: runtime, heroDataSystem: { getAvailableEntryIdList: () => [] },
        weaponEntryRuntimeData: { getWeaponEntryRuntimeBySkillId: () => ({ maxLevel: 5 }) } };
    const Service = methods('assets/script/game/battle/ui/EntrySelect/entrySelectCandidateService.ts',
        ['hasAnyStatsCandidate', 'buildStatsEntryRemainCandidateList', 'buildStatsCandidateEntryIdList', 'hasMaxLevelEntry'], { app });
    const hero = { currentHp: 100, maxHealth: 100, entryTypeCount: 6, entryTypeLimit: 6,
        entryLevelMap: new Map(), weaponSkillLevelMap: new Map(), getEntryLevel(id) { return this.entryLevelMap.get(id); } };
    assert.equal(Service.hasAnyStatsCandidate(hero), false);
    hero.entryLevelMap.set(101, 5);
    assert.equal(Service.buildStatsEntryRemainCandidateList(hero).filter(row => row.entryRuntime.isInstant).length, 0);
    hero.entryLevelMap.set(101, 6);
    assert.equal(Service.hasAnyStatsCandidate(hero), true);
    /** 满级后的六个候选没有等级、槽位或血量条件，单项权重低于常规词条。 */
    const candidates = Service.buildStatsEntryRemainCandidateList(hero);
    assert.deepEqual(candidates.map(row => row.entryRuntime.entryId), [115, 116, 117, 118, 119, 120]);
    for (const row of candidates) {
        assert.equal(row.entryLevelRuntime.weight, 10);
        assert.ok(row.entryLevelRuntime.weight < runtime.getEntryRuntime(101).levelList[0].weight);
        assert.equal(row.entryLevelRuntime.effectList[0].duration, 60);
        assert.equal(row.entryLevelRuntime.effectList[0].durationIsFinal, true);
    }
    hero.entryLevelMap.clear();
    hero.weaponSkillLevelMap.set(1001, 4);
    assert.equal(Service.hasAnyStatsCandidate(hero), false);
    hero.weaponSkillLevelMap.set(1001, 5);
    assert.equal(Service.buildStatsEntryRemainCandidateList(hero).length, 6);
});

test('六种增益分别生效，重复选择仅刷新60秒，暂停不计时，到期移除', async () => {
    /** 真实效果列表和正式计时器，持续时间属性故意设置为异常以确认未参与延长。 */
    const runtime = runtimeData();
    await runtime.ensureInitialized();
    const target = { unitId: 1, stats: { buildTimedEffectDuration() { throw new Error('固定60秒不应受持续时间属性影响'); } } };
    const app = { commonModel: { gameStatus: true }, combatData: {
        unitRegistrySystem: { getUnitByNode: () => target, getUnit: () => target }, battleTimeSystem: { deltaSeconds: 20 },
    } };
    const System = methods('assets/script/game/battle/systems/battleEffectSystem/battleEffectSystem.ts',
        ['applyTimedEffect', 'isTimedStatEffect', 'accumulateTimedEffectModifier', 'update'], { app });
    /** 六个效果独立汇总，不复制生产加成公式。 */
    const host = { _timedEffectList: [], _controlEffectList: [], _knockbackEffectList: [], _damageOverTimeList: [], _isPaused: false,
        getAttributeStats: value => value, updateDamageOverTime() {}, updateKnockbackEffects() {},
        refreshTimedEffectModifiers() {
            this.modifiers = { armorAddValue: 0, attackAddValue: 0, speedAddValue: 0,
                coolDownReduceAddPercent: 0, critDamageAddValue: 0, critRateAddValue: 0 };
            for (const effect of this._timedEffectList) System.prototype.accumulateTimedEffectModifier.call(this, this.modifiers, effect);
        } };
    host.isTimedStatEffect = System.prototype.isTimedStatEffect;
    for (const id of [115, 116, 117, 118, 119, 120]) {
        System.prototype.applyTimedEffect.call(host, runtime.getEntryRuntime(id).levelList[0].effectList[0],
            { sourceType: 'entry', sourceId: id, timedEffectSourceKey: `instantEntry:${id}` }, {});
    }
    assert.deepEqual(host.modifiers, { armorAddValue: 20, attackAddValue: 20, speedAddValue: 20,
        coolDownReduceAddPercent: 50, critDamageAddValue: 50, critRateAddValue: 20 });
    System.prototype.update.call(host, 20);
    assert.equal(host._timedEffectList[0].remainingDuration, 40);
    /** 重复领防御词条仅刷新它自己的计时，不影响其他五个增益。 */
    System.prototype.applyTimedEffect.call(host, runtime.getEntryRuntime(115).levelList[0].effectList[0],
        { sourceType: 'entry', sourceId: 115, timedEffectSourceKey: 'instantEntry:115' }, {});
    assert.equal(host._timedEffectList.length, 6);
    assert.equal(host.modifiers.armorAddValue, 20);
    assert.equal(host._timedEffectList[0].remainingDuration, 60);
    host._isPaused = true;
    System.prototype.update.call(host, 20);
    assert.equal(host._timedEffectList[0].remainingDuration, 60);
    host._isPaused = false;
    app.combatData.battleTimeSystem.deltaSeconds = 40;
    System.prototype.update.call(host, 40);
    assert.equal(host._timedEffectList.length, 1);
    assert.equal(host.modifiers.attackAddValue, 0);
    app.combatData.battleTimeSystem.deltaSeconds = 20;
    System.prototype.update.call(host, 20);
    assert.equal(host._timedEffectList.length, 0);
    assert.equal(host.modifiers.armorAddValue, 0);
});

test('冷却加速50%进入速度池，基础6秒变4秒，移除后恢复6秒', () => {
    /** 正式技能冷却计算方法，属性来源仅提供当前测试增益。 */
    const Stats = methods('assets/script/game/entity/common/battleAttributeStats.ts', ['buildActiveSkillCooldown']);
    const host = { bonus: 50, getEntryEffectValue: () => 0,
        readSkillModifiers(key) { return { percent: key === 'cooldownSpeed' ? this.bonus : 0, flat: 0 }; } };
    assert.equal(Stats.prototype.buildActiveSkillCooldown.call(host, 6), 4);
    host.bonus = 0;
    assert.equal(Stats.prototype.buildActiveSkillCooldown.call(host, 6), 6);
});
