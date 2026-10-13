'use strict';
/** 技能索引与等级切换的实际运行验证。 */
const assert = require('node:assert/strict');
/** 自动化测试入口。 */
const { test } = require('node:test');
/** 正式源码读取。 */
const fs = require('node:fs');
/** 项目路径解析。 */
const path = require('node:path');
/** 项目锁定的编译器。 */
const ts = require('typescript');
/** 共享的配置读取与真实方法提取。 */
const { readConfig, extractClass } = require('./phase0TestHelpers.cjs');
/** 技能脚本所在目录。 */
const skillRoot = 'assets/script/game/battle/systems/battleSkillSystem/skill/';
/** 引擎注册替身，仅隔离节点和装饰器。 */
class RegisteredSkill {
    initializeSkillConfig(skillId) { this.initializationSkillId = skillId; }
}
/** 配置节点替身。 */
class ConfigNode {
    constructor(name) { this.name = name; }
    addComponent(ctor) { return new ctor(); }
}
/** 提供正式模块所需的最小引擎接口。 */
const cc = { Node: ConfigNode, Vec3: class {}, js: { getClassByName: () => RegisteredSkill },
    _decorator: { ccclass: () => ctor => ctor } };

/** 转译并执行完整正式模块，业务代码保持原样。 */
function loadSource(relative, dependencies) {
    /** 正式源码转译结果。 */
    const compiled = ts.transpileModule(fs.readFileSync(path.resolve(__dirname, '..', relative), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    /** 模块导出容器。 */
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        assert.ok(Object.hasOwn(dependencies, name), `测试缺少依赖: ${name}`);
        return dependencies[name];
    }, module, module.exports);
    return module.exports;
}

/** 执行真实基类，验证元数据和配置应用。 */
const base = loadSource(skillRoot + 'baseSkillConfig.ts', {
    cc, '../../../../../app': { default: {} },
    '../../../../../framework/base/baseWindow': { BaseWindow: class {} },
});
/** 完整技能运行时模块。 */
const { SkillRuntimeData, readSkillRuntimeLevelNumberValue } = loadSource('assets/script/cfg/skillRuntimeData.ts', {
    cc, './dataConfig': {}, '../game/battle/systems/battleSkillSystem/skill/baseSkillConfig': base,
    '../game/battle/systems/battleSkillSystem/skill/registerSkillConfigScripts': {},
});

/** 通过正式初始化入口加载真实配置，可替换指定表验证非法协议。 */
async function createRuntime(overrides = {}) {
    /** 独立的运行时缓存。 */
    const runtime = new SkillRuntimeData({
        ensureLoaded: async () => {},
        getTable: name => Object.hasOwn(overrides, name) ? overrides[name] : readConfig(name),
    });
    await runtime.ensureInitialized();
    return runtime;
}

test('全部技能按行内编号加载，JSON 行索引改变不影响普通及进化技能', async () => {
    /** 符箓拆分表使用与技能编号无关的新行索引。 */
    const rune = readConfig('runeStrike');
    /** 真实运行时。 */
    const runtime = await createRuntime({ runeStrike: { arbitrary: rune['1'], another: rune['2'] } });
    assert.equal(runtime.skillDefinitionMap.size, Object.keys(readConfig('skillData')).length);
    assert.equal(runtime.getSkillRuntimeConfig(1006).skillName, '符箓');
    assert.equal(runtime.getSkillRuntimeConfig(10006).skillName, '通天箓');
    assert.equal(runtime.getSkillRuntimeConfig(1003).skillId, 1003);
    assert.throws(() => runtime.getSkillDefinition(1), /技能定义不存在/);
    assert.equal(runtime.createSkillConfigNode(1006).name, 'skill_1006');
});

test('同技能多等级精确取行，单行数组保留原有升级数值', async () => {
    /** 修改二级配置以确认读取的是二级行。 */
    const shotgun = readConfig('shotgunBurst');
    shotgun['2'].damage = [123];
    shotgun['2'].projectileFlySpeed = 900;
    /** 真实运行时。 */
    const runtime = await createRuntime({ shotgunBurst: shotgun });
    assert.equal(runtime.getSkillRuntimeConfig(104).damageByLevel[0], 70);
    assert.equal(runtime.getSkillRuntimeConfig(104, 2).damageByLevel[0], 123);
    assert.equal(runtime.getSkillRuntimeConfig(104, 2).projectileFlySpeed, 900);
    assert.throws(() => runtime.getSkillRuntimeConfig(104, 3), /技能等级配置不存在/);
    assert.throws(() => runtime.getSkillRuntimeConfig(104, 1.5), /技能等级非法/);
    assert.equal(runtime.getSkillRuntimeConfig(1006, 5), runtime.getSkillRuntimeConfig(1006));
    assert.equal(readSkillRuntimeLevelNumberValue(runtime.getSkillRuntimeConfig(1006, 5), 'damageByLevel', 5), 140);
});

test('字段缺失、重复等级及一级缺失直接暴露配置错误', async () => {
    /** 一级符箓原始行。 */
    const row = readConfig('runeStrike')['1'];
    await assert.rejects(createRuntime({ runeStrike: { 1: { ...row, skillId: undefined } } }), /field=skillId/);
    await assert.rejects(createRuntime({ runeStrike: { 1: { ...row, level: 0 } } }), /field=level/);
    await assert.rejects(createRuntime({ runeStrike: { 1: row, 2: row } }), /技能等级配置重复/);
    await assert.rejects(createRuntime({ runeStrike: { 1: { ...row, level: 2 } } }), /缺少一级配置/);
});

test('等级属于元数据，应用配置时不要求组件具有 configLevel', () => {
    /** 正式基类实例。 */
    const component = new base.BaseSkillConfig();
    component.applyRuntimeConfig({ skillId: 1006, level: 1, affectedAttrKeyList: [], damage: [60] });
    assert.deepEqual(component.configDamageByLevel, [60]);
    assert.equal(Object.hasOwn(component, 'configLevel'), false);
    assert.throws(() => component.applyRuntimeConfig({ skillId: 1006, level: 1,
        affectedAttrKeyList: [], invalidField: 1 }), /没有对应组件配置/);
});

test('战斗升级同步组件参数与来源配置，同等级不重复应用，缺级保留原状态', async () => {
    /** 真实配置缓存与战斗入口依赖。 */
    const runtime = await createRuntime();
    /** 实际等级更新及来源构建方法。 */
    const Battle = extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts',
        ['setSkillLevel', 'buildSkillSourceRuntime'], { app: { skillRuntimeData: runtime } });
    /** 独立战斗系统实例。 */
    const battle = new Battle();
    /** 配置应用次数。 */
    let applyCount = 0;
    /** 技能记录与组件参数。 */
    const record = { skillId: 104, skillLevel: 1, skillRuntimeConfig: runtime.getSkillRuntimeConfig(104),
        isSkillLevelInitialized: true, needRefreshDefaultCooldownByInitialLevel: false,
        skillConfig: { applyRuntimeConfig(config) { applyCount++; this.config = config; } } };
    battle.buildSourceKey = () => 'source';
    battle.requireSkillRecord = () => record;
    /** 已创建来源必须能看到升级后的配置。 */
    const source = battle.buildSkillSourceRuntime(record);
    battle.setSkillLevel({}, 104, 2);
    assert.equal(record.skillLevel, 2);
    assert.equal(source.skillRuntimeConfig.level, 2);
    assert.equal(record.skillConfig.config, runtime.getSkillRuntimeConfig(104, 2));
    battle.setSkillLevel({}, 104, 2);
    assert.equal(applyCount, 1);
    assert.throws(() => battle.setSkillLevel({}, 104, 3), /技能等级配置不存在/);
    assert.equal(record.skillLevel, 2);
    assert.equal(source.skillRuntimeConfig.level, 2);
});

test('英雄窗口按技能编号显示一级配置，缺失及重复直接报错', () => {
    /** 可替换的技能拆分表。 */
    let rune = readConfig('runeStrike');
    /** 当前正式窗口读取方法。 */
    const HeroWindow = extractClass('assets/script/game/window/heroWindow.ts', ['getSkillData'], {
        app: { dataConfig: { getTable: name => name === 'runeStrike' ? rune : readConfig(name) } },
    });
    /** 窗口读取实例。 */
    const window = new HeroWindow();
    assert.equal(window.getSkillData(1006).name, '符箓');
    assert.equal(window.getSkillData(10006).name, '通天箓');
    assert.equal(window.getSkillData(104).level, 1);
    rune = { arbitrary: rune['1'] };
    assert.equal(window.getSkillData(1006).skillId, 1006);
    assert.throws(() => window.getSkillData(10006), /一级配置不存在/);
    rune.another = rune.arbitrary;
    assert.throws(() => window.getSkillData(1006), /一级配置重复/);
});

test('怪物技能按编号和等级缓存，应用组件时排除新增元数据', () => {
    /** 带有第二等级的死亡冲撞配置。 */
    const table = readConfig('deathCharge');
    table.other = { ...table['1'], level: 2, damage: 200 };
    /** 仅隔离引擎注册与脑基类的依赖。 */
    const dependencies = { cc, '../../../app': { default: { dataConfig: {
        getTable: name => name === 'deathCharge' ? table : readConfig(name),
    } } }, './unitBrainBase': { UnitBrainBase: class {} },
    '../../battle/systems/battleSkillSystem/bossSkill/baseEnemySkill': { BaseEnemySkill: class {} } };
    for (const name of ['deathCharge', 'deathExecution', 'donutBlast', 'groundFire', 'halfSlash', 'shockwave', 'waveBarrage']) {
        dependencies[`../../battle/systems/battleSkillSystem/bossSkill/${name}`] = {};
    }
    /** 完整正式怪物技能脑模块。 */
    const { EnemySkillBrainBase } = loadSource('assets/script/game/entity/unit/enemySkillBrainBase.ts', dependencies);
    /** 脑实例与两级定义。 */
    const brain = new EnemySkillBrainBase();
    /** 默认等级定义。 */
    const first = brain.getEnemySkillDefinition(101, '测试怪物');
    /** 二级定义。 */
    const second = brain.getEnemySkillDefinition(101, '测试怪物', 2);
    assert.equal(first.skillRow.damage, 100);
    assert.equal(second.skillRow.damage, 200);
    assert.equal(brain.getEnemySkillDefinition(101, '测试怪物', 2), second);
    assert.throws(() => brain.getEnemySkillDefinition(101, '测试怪物', 3), /拆分表缺少配置/);
    /** 组件的真实配置字段约定。 */
    const component = { configDamage: 0, configCooldownSeconds: 0, configReactionDuration: 0,
        configSearchRange: 0, triggeredAnimationDuration: 0, configChargeDistance: 0,
        configChargeWidth: 0, configChargeDuration: 0 };
    brain.applyEnemySkillTableConfig(component, second.skillRow, 'deathCharge', 'other');
    assert.equal(component.configDamage, 200);
    assert.equal(Object.hasOwn(component, 'configLevel'), false);
    EnemySkillBrainBase._enemySkillDefinitionMap.clear();
    table.duplicate = table.other;
    assert.throws(() => brain.getEnemySkillDefinition(101, '测试怪物', 2), /等级配置重复/);
});
