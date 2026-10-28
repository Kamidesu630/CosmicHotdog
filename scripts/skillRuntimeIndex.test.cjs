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
    const runtime = await createRuntime({ runeStrike: Object.fromEntries(Object.values(rune).map((row, index) => ['arbitrary_' + index, row])) });
    assert.equal(runtime.skillDefinitionMap.size, Object.keys(readConfig('skillData')).length);
    assert.equal(runtime.getSkillRuntimeConfig(1006).skillName, '符箓');
    assert.equal(runtime.getSkillRuntimeConfig(10006).skillName, '通天箓');
    assert.equal(runtime.getSkillRuntimeConfig(1003).skillId, 1003);
    assert.throws(() => runtime.getSkillDefinition(1), /技能定义不存在/);
    assert.equal(runtime.createSkillConfigNode(1006).name, 'skill_1006');
});

test('普通武器精确读取五级行，主动与进化技能保留既有配置', async () => {
    /** 修改二级配置以确认读取的是二级行。 */
    const shotgun = readConfig('shotgunBurst');
    shotgun['2'].damage = [123];
    shotgun['2'].projectileFlySpeed = 900;
    /** 真实运行时。 */
    const runtime = await createRuntime({ shotgunBurst: shotgun });
    assert.equal(runtime.getSkillRuntimeConfig(104).damageByLevel[0], 85);
    assert.equal(runtime.getSkillRuntimeConfig(104, 2).damageByLevel[0], 123);
    assert.equal(runtime.getSkillRuntimeConfig(104, 2).projectileFlySpeed, 900);
    assert.throws(() => runtime.getSkillRuntimeConfig(104, 999), /技能等级配置不存在/);
    assert.throws(() => runtime.getSkillRuntimeConfig(104, 1.5), /技能等级非法/);
    assert.notEqual(runtime.getSkillRuntimeConfig(1006, 5), runtime.getSkillRuntimeConfig(1006));
    assert.equal(runtime.getSkillRuntimeConfig(1006, 5).level, 5);
    assert.throws(() => runtime.getSkillRuntimeConfig(1006, 6), /技能等级配置不存在/);
    assert.equal(readSkillRuntimeLevelNumberValue(runtime.getSkillRuntimeConfig(1006, 5), 'damageByLevel', 5), 120);
});

test('四个主动技能描述跟随实际配置与等级，不依赖表内手写数字', async () => {
    /** 四张独立配置表，故意保留过时的静态说明。 */
    const shotgunBurst = readConfig('shotgunBurst');
    const explodeProjectile = readConfig('explodeProjectile');
    const goldenShield = readConfig('goldenShield');
    const foxRush = readConfig('foxRush');
    Object.assign(shotgunBurst['2'], { damage: [123.45], cooldown: [9], waveCountByLevel: [4], projectileCountByLevel: [6], desc: '旧描述' });
    Object.assign(explodeProjectile['2'], { damage: [456], cooldown: [21], explosionRadius: 360, desc: '旧描述' });
    Object.assign(goldenShield['1'], { damage: [180], cooldown: [11], damageRadius: 160, invincibleDurationSeconds: 2.5,
        damageToShieldRatio: 0.333, shieldDurationSeconds: 6, desc: '旧描述' });
    Object.assign(foxRush['1'], { damage: [95], cooldown: [7], bounceCount: 2, desc: '旧描述' });
    /** 正式配置初始化后缓存生成的描述。 */
    const runtime = await createRuntime({ shotgunBurst, explodeProjectile, goldenShield, foxRush });
    assert.equal(runtime.getSkillRuntimeConfig(104, 2).desc, '冷却9秒，朝瞄准方向连续释放4波、每波6枚符箓，每枚造成123.45%攻击力伤害，可暴击。');
    assert.equal(runtime.getSkillRuntimeConfig(102, 2).desc, '冷却21秒，朝瞄准方向发射咒灵爆弹，命中后在360范围内爆炸，造成456%攻击力伤害。');
    assert.equal(runtime.getSkillRuntimeConfig(105).desc, '冷却11秒，对自身周围160范围内敌人造成180%攻击力伤害，获得2.5秒无敌，将本次造成总实际伤害的33.3%转化为持续6秒的护盾；重复释放保留较高护盾。');
    assert.equal(runtime.getSkillRuntimeConfig(107).desc, '冷却7秒，朝瞄准方向释放狐爷，单次命中造成95%攻击力伤害，贯穿路径敌人并削弱血线；在可视区域边缘最多反弹2次。');
    assert.ok(runtime.getSkillRuntimeConfig(105).desc.includes('持续6秒'));
    assert.ok((await createRuntime()).getSkillRuntimeConfig(105).desc.includes('永久护盾'));
});

test('动态描述缺少必需数值时暴露错误，其他技能沿用原描述', async () => {
    /** 缺少半径的错误配置。 */
    const explodeProjectile = readConfig('explodeProjectile');
    delete explodeProjectile['1'].explosionRadius;
    await assert.rejects(createRuntime({ explodeProjectile }), /技能描述数值非法.*explosionRadius/);
    /** 移除基础和词条暴击继承的灵符配置。 */
    const shotgunBurst = readConfig('shotgunBurst');
    shotgunBurst['1'].attrId = [1001];
    shotgunBurst['1'].entryIdList = [101];
    /** 正式技能运行缓存。 */
    const runtime = await createRuntime({ shotgunBurst });
    assert.ok(!runtime.getSkillRuntimeConfig(104).desc.includes('可暴击'));
    assert.equal(runtime.getSkillRuntimeConfig(1006).desc, Object.values(readConfig('runeStrike')).find(row => row.skillId === 1006 && row.level === 1).desc);
});

test('角色窗口使用当前等级的动态描述，忽略拆分表中的过时说明', async () => {
    /** 通过真实运行缓存提供二级描述。 */
    const runtime = await createRuntime();
    /** 标签边界与节点替身。 */
    const Label = class {};
    const makeNode = () => ({ active: false, getChildByName: () => ({ getComponent: () => ({ string: '' }) }) });
    /** 只替换引擎和角色等级查询，执行正式刷新方法。 */
    const Hero = extractClass('assets/script/game/window/heroWindow.ts', ['refreshSkillList'], {
        Label, app: { skillRuntimeData: runtime, heroDataSystem: { getHeroSkillLevels: () => new Map([[103, 1], [104, 2], [102, 2]]) } },
    });
    /** 窗口容器及故意错误的原始表说明。 */
    const hero = Object.assign(new Hero(), { _passiveSkillNode: makeNode(), _normalSkillNodeList: [makeNode(), makeNode()],
        _skillTipsViewList: Array.from({ length: 3 }, () => ({ tipsLabel: { string: '' }, titleLabel: { string: '' } })),
        hideAllSkillTipsImmediately() {}, isHeroPassiveSkill: id => id === 103,
        getSkillData: id => ({ name: String(id), desc: '过时静态说明' }), loadSkillIcon: async () => {} });
    await hero.refreshSkillList({ heroId: 1, useSkillList: [104, 103, 102] }, 1);
    assert.equal(hero._skillTipsViewList[1].tipsLabel.string, runtime.getSkillRuntimeConfig(104, 2).desc);
    assert.equal(hero._skillTipsViewList[2].tipsLabel.string, runtime.getSkillRuntimeConfig(102, 2).desc);
    assert.ok(hero._skillTipsViewList[1].tipsLabel.string.includes('97.75%'));
});

test('寻龙诀通过正式索引逐级读取，角色二使用新被动，缺少五级直接报错', async () => {
    /** 已初始化的正式技能索引 */
    const runtime = await createRuntime();
    assert.deepEqual(readConfig('heroData')['2'].useSkill, [105, 108, 107]);
    assert.equal(runtime.getSkillRuntimeConfig(108, 1).maxTargets, 1);
    assert.equal(runtime.getSkillRuntimeConfig(108, 2).maxTargets, 2);
    assert.equal(runtime.getSkillRuntimeConfig(108, 3).maxDistance, 8000);
    assert.equal(runtime.getSkillRuntimeConfig(108, 4).maxErrorDeg, 10);
    assert.throws(() => runtime.getSkillRuntimeConfig(108, 5), /技能等级配置不存在/);
});

test('字段缺失、重复等级及一级缺失直接暴露配置错误', async () => {
    /** 一级符箓原始行。 */
    const row = Object.values(readConfig('runeStrike')).find(row => row.skillId === 1006 && row.level === 1);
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
    assert.throws(() => battle.setSkillLevel({}, 104, 999), /技能等级配置不存在/);
    assert.equal(record.skillLevel, 2);
    assert.equal(source.skillRuntimeConfig.level, 2);
});

test('十一种普通武器逐级升级和降级均切换整行配置，缺级不延续一级', async () => {
    /** 正式配置索引及战斗等级切换入口。 */
    const runtime = await createRuntime();
    const Battle = extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts',
        ['setSkillLevel', 'buildSkillSourceRuntime'], { app: { skillRuntimeData: runtime } });
    for (let skillId = 1001; skillId <= 1011; skillId++) {
        /** 当前武器的独立战斗记录，组件应用保留真实行引用。 */
        const record = { skillId, skillLevel: 1, skillRuntimeConfig: runtime.getSkillRuntimeConfig(skillId),
            isSkillLevelInitialized: true, needRefreshDefaultCooldownByInitialLevel: false,
            skillConfig: { applyRuntimeConfig(config) { this.config = config; } } };
        const battle = new Battle();
        battle.buildSourceKey = () => 'weapon';
        battle.requireSkillRecord = () => record;
        /** 已创建施法来源在升级后读取新行。 */
        const source = battle.buildSkillSourceRuntime(record);
        for (const level of [2, 3, 4, 5, 1]) {
            battle.setSkillLevel({}, skillId, level);
            assert.equal(source.skillRuntimeConfig.level, level);
            assert.equal(record.skillConfig.config, runtime.getSkillRuntimeConfig(skillId, level));
            assert.equal(record.skillConfig.config.damageByLevel.length, 1);
        }
        assert.throws(() => battle.setSkillLevel({}, skillId, 6), /技能等级配置不存在/);
        assert.equal(record.skillLevel, 1);
    }
    /** 普通武器误删到只剩一级时，也不能复用一级配置。 */
    const table = Object.fromEntries(Object.entries(readConfig('runeStrike')).filter(([, row]) => row.skillId !== 1006 || row.level === 1));
    const missing = await createRuntime({ runeStrike: table });
    assert.throws(() => missing.getSkillRuntimeConfig(1006, 2), /技能等级配置不存在/);
});

test('英雄窗口按技能编号和指定等级显示配置，缺失及重复直接报错', () => {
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
    assert.equal(window.getSkillData(104, 2).level, 2);
    assert.equal(window.getSkillData(102, 2).level, 2);
    rune = { arbitrary: Object.values(rune).find(row => row.skillId === 1006 && row.level === 1) };
    assert.equal(window.getSkillData(1006).skillId, 1006);
    assert.throws(() => window.getSkillData(10006), /等级配置不存在/);
    rune.another = rune.arbitrary;
    assert.throws(() => window.getSkillData(1006), /等级配置重复/);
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
    for (const name of ['deathCharge', 'radialBarrage', 'donutBlast', 'groundFire', 'halfSlash', 'shockwave', 'waveBarrage', 'selfDestruct', 'summonUnits', 'bell', 'damageResistance']) {
        dependencies[`../../battle/systems/battleSkillSystem/bossSkill/${name}`] = {};
    }
    dependencies['./enemySkillConfig'] = loadSource('assets/script/game/entity/unit/enemySkillConfig.ts', dependencies);
    /** 完整正式怪物技能脑模块。 */
    const { enemySkillFactory } = loadSource('assets/script/game/entity/unit/enemySkillFactory.ts', dependencies);
    /** 脑实例与两级定义。 */
    const brain = enemySkillFactory;
    /** 默认等级定义。 */
    const first = brain.getEnemySkillDefinition(101, '测试怪物');
    /** 二级定义。 */
    const second = brain.getEnemySkillDefinition(101, '测试怪物', 2);
    assert.equal(first.skillRow.damage, 1000);
    assert.equal(second.skillRow.damage, 200);
    assert.equal(brain.getEnemySkillDefinition(101, '测试怪物', 2), second);
    assert.throws(() => brain.getEnemySkillDefinition(101, '测试怪物', 3), /缺少技能等级配置/);
    /** 组件的真实配置字段约定。 */
    const component = { configDamage: 0, configCooldownSeconds: 0, configReactionDuration: 0,
        configSearchRange: 0, triggeredAnimationDuration: 0, configChargeDistance: 0,
        configChargeWidth: 0, configChargeDuration: 0 };
    brain.applyEnemySkillTableConfig(component, second.skillRow, 'deathCharge', 'other');
    assert.equal(component.configDamage, 200);
    assert.equal(Object.hasOwn(component, 'configLevel'), false);
    brain._enemySkillDefinitionMap.clear();
    table.duplicate = table.other;
    Object.assign(dependencies['./enemySkillConfig'], loadSource('assets/script/game/entity/unit/enemySkillConfig.ts', dependencies));
    assert.throws(() => brain.getEnemySkillDefinition(101, '测试怪物', 2), /等级配置重复/);
});

test('英雄一星后以二级技能入局，刷新来源及重新入局保留强化并正确切换实际技能配置', async () => {
    /** 完整技能运行时缓存 */
    const runtime = await createRuntime();
    /** 正式进阶等级计算入口 */
    const { getHeroStarSkillLevels } = require('./combatPowerTestHelpers.cjs').loadSource('assets/script/cfg/heroStarGrowthData.ts');
    /** 当前角色星级 */
    let star = 0;
    /** 此技能控制器所需的运行时服务 */
    const app = { skillRuntimeData: runtime, heroDataSystem: {
        getHeroSkillLevels: () => getHeroStarSkillLevels(readConfig('heroStarGrowthData'), 1001, star, [103, 104, 102]),
    }, weaponEntryRuntimeData: { findWeaponEntryRuntimeBySkillId: () => null },
        notification: { emit() {} }, combatData: { heroData: { currentSkillList: [], currentSkillLevelMap: new Map() } } };
    /** 正式技能等级切换入口 */
    const Battle = extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts', ['setSkillLevel'], { app });
    /** 实际技能记录 */
    const records = new Map();
    /** 以明确的节点注册边界隔离引擎，等级切换沿用正式逻辑 */
    const battle = Object.assign(new Battle(), { buildSourceKey: (node, id) => id, requireSkillRecord: id => records.get(id),
        registerSkillById(node, camp, skillId) {
            assert.equal(records.has(skillId), false);
            records.set(skillId, { skillId, skillRuntimeConfig: runtime.getSkillRuntimeConfig(skillId), skillLevel: 1,
                isSkillLevelInitialized: false, needRefreshDefaultCooldownByInitialLevel: false,
                skillConfig: { applyRuntimeConfig(config) { this.config = config; } } });
        } });
    app.combatData.battleSkillSystem = battle;
    /** 正式英雄技能来源同步、注册及刷新方法 */
    const Controller = extractClass('assets/script/game/entity/hero/heroSkillController.ts', [
        'registerHeroSkill', 'refreshHeroSkillBySources', 'syncCurrentSkillListFromSources', 'buildBaseSkillList', 'readCurrentSkillList', 'validateHeroSkillCastMode',
    ], { app, readSkillCastMode: config => config.castMode, BattleSkillCastMode: base.BattleSkillCastMode, AppEventType: {} });
    /** 每次入局重新创建的控制器 */
    function createController() {
        return Object.assign(new Controller(), { _heroNode: {}, _heroData: { heroId: 1, useSkillList: [103, 104, 102] },
            _registeredSkillIdList: [], _heroWeapon: { getOwnedWeaponSkillIdList: () => [] } });
    }
    createController().registerHeroSkill();
    assert.equal(records.get(104).skillLevel, 1);
    records.clear();
    star = 1;
    /** 进阶后的实际控制器 */
    const controller = createController();
    controller.registerHeroSkill();
    assert.equal(records.get(103).skillLevel, 1);
    assert.equal(records.get(104).skillLevel, 2);
    assert.equal(records.get(102).skillLevel, 2);
    assert.equal(records.get(104).skillConfig.config, runtime.getSkillRuntimeConfig(104, 2));
    assert.equal(records.get(102).skillConfig.config, runtime.getSkillRuntimeConfig(102, 2));
    assert.equal(records.get(104).skillRuntimeConfig.damageByLevel[0], readConfig('shotgunBurst')['2'].damage[0]);
    star = 5;
    controller.refreshHeroSkillBySources();
    assert.equal(records.get(104).skillLevel, 2);
    assert.equal(records.get(102).skillLevel, 2);
    records.clear();
    createController().registerHeroSkill();
    assert.equal(records.get(104).skillLevel, 2);
    assert.equal(records.get(102).skillLevel, 2);
});
