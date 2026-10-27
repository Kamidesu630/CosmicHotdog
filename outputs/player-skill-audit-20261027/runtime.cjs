'use strict';
/** 文件、路径和正式TypeScript转译工具。 */
const fs = require('node:fs');
const path = require('node:path');
const { createRequire } = require('node:module');
const ts = require('typescript');
const assert = require('node:assert/strict');
/** 项目根目录、纯模块与配置表。 */
const root = path.resolve(__dirname, '../..');
const helpers = require(path.join(root, 'scripts/phase0TestHelpers.cjs'));
const tableCache = new Map();
/** UTF-8允许带BOM；仅去除编码标记，不修补任何非法JSON或缺失配置。 */
const readConfig = name => JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8').replace(/^\uFEFF/, ''));
const table = name => {
    if (!tableCache.has(name)) tableCache.set(name, readConfig(name));
    return tableCache.get(name);
};
/** 直接复用完整角色及效果系统的测试环境定义，不注册或跳过任何既有测试。 */
const battleFile = path.join(root, 'scripts/phase1CharacterAttribute.test.cjs');
const battleSource = fs.readFileSync(battleFile, 'utf8');
/** 补齐控制路径使用的组件类型标识；这些类只代表引擎身份，不替代控制计时。 */
const prefix = battleSource.slice(0, battleSource.indexOf("test('"))
    .replace("'assets/script/game/entity/unit/unitController.ts': {}", "'assets/script/game/entity/unit/unitController.ts': { UnitController: class UnitController {} }")
    .replace("'assets/script/game/entity/hero/heroController.ts': {}", "'assets/script/game/entity/hero/heroController.ts': { HeroController: class HeroController {} }");
const { createBattle } = new Function('require', '__dirname', prefix + '\nreturn {createBattle};')
    (name => name === './phase0TestHelpers.cjs' ? { ...helpers, readConfig } : createRequire(battleFile)(name), path.dirname(battleFile));
/** 只提供几何计算的引擎向量替身，不替代伤害、属性或技能方法。 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
    set(x, y, z = 0) {
        if (typeof x === 'object') { this.x = x.x; this.y = x.y; this.z = x.z; }
        else { this.x = x; this.y = y; this.z = z; }
        return this;
    }
    clone() { return new Vec3(this.x, this.y, this.z); }
    lengthSqr() { return this.x * this.x + this.y * this.y + this.z * this.z; }
    length() { return Math.sqrt(this.lengthSqr()); }
    normalize() { /** 当前向量长度。 */ const length = this.length(); if (length > 0) this.multiplyScalar(1 / length); return this; }
    multiplyScalar(value) { this.x *= value; this.y *= value; this.z *= value; return this; }
    add(value) { this.x += value.x; this.y += value.y; this.z += value.z; return this; }
    subtract(value) { this.x -= value.x; this.y -= value.y; this.z -= value.z; return this; }
    static subtract(out, left, right) { return out.set(left.x - right.x, left.y - right.y, left.z - right.z); }
    static add(out, left, right) { return out.set(left.x + right.x, left.y + right.y, left.z + right.z); }
    static distance(left, right) { return Math.sqrt(Vec3.squaredDistance(left, right)); }
    static squaredDistance(left, right) { return (left.x - right.x) ** 2 + (left.y - right.y) ** 2 + (left.z - right.z) ** 2; }
    static dot(left, right) { return left.x * right.x + left.y * right.y + left.z * right.z; }
}
/** 无资源表现基类，保留真实技能的继承和初始化方法。 */
class BaseWindow { constructor() { this.views = {}; this.node = { name: '验算技能' }; } }
/** 正式技能类型与数组解析方法。 */
const modes = { AUTO: 'auto', MANUAL: 'manual', PASSIVE: 'passive' };
const shapes = { RECT: 'rect', CIRCLE: 'circle', CONICAL: 'conical' };
const { resolveLevelNumberValue } = helpers.load('assets/script/cfg/levelValueResolver.ts');
const skillRoot = 'assets/script/game/battle/systems/battleSkillSystem/skill/';
/** 已编译工厂跨情景复用；每个情景保留独立技能静态状态。 */
const factories = new Map();
const usedMethods = new Set();
const usedFiles = new Set();

/** 编译完整当前技能类，剥离装饰器与资源导入，所有字段、构造、方法及继承仍来自正式源码。 */
function skillClass(file, battle, classes) {
    if (classes.has(file)) return classes.get(file);
    /** 正式源码语法树。 */
    const relative = skillRoot + file + '.ts';
    const source = fs.readFileSync(path.join(root, relative), 'utf8');
    const ast = ts.createSourceFile(relative, source, ts.ScriptTarget.Latest, true);
    const declaration = ast.statements.find(node => ts.isClassDeclaration(node));
    assert.ok(declaration !== undefined, `技能类缺失：${file}`);
    const imports = new Map();
    for (const node of ast.statements.filter(node => ts.isImportDeclaration(node))) {
        if (node.importClause !== undefined && node.importClause.namedBindings !== undefined && ts.isNamedImports(node.importClause.namedBindings)) {
            for (const entry of node.importClause.namedBindings.elements) imports.set(entry.name.text, node.moduleSpecifier.text);
        }
    }
    /** 正式父类，BaseWindow仅替换表现层。 */
    const parentName = declaration.heritageClauses[0].types[0].expression.getText(ast);
    const Parent = parentName === 'BaseWindow' ? BaseWindow : skillClass(path.basename(imports.get(parentName)), battle, classes);
    if (!factories.has(file)) {
        /** 顶层常量及枚举均保留，不执行引擎组件注册。 */
        const declarations = ast.statements.filter(node => ts.isEnumDeclaration(node)
            || ts.isVariableStatement(node) && node.declarationList.declarations.every(value => ts.isIdentifier(value.name)))
            .map(node => node.getText(ast)).join('\n');
        const className = declaration.name.text;
        const body = declaration.members.map(node => {
            /** 装饰器只注册编辑器元数据，不参与运行数值。 */
            const decorators = ts.canHaveDecorators(node) ? ts.getDecorators(node) : undefined;
            return decorators === undefined ? node.getText(ast)
                : node.getText(ast).slice(decorators[decorators.length - 1].end - node.getStart(ast));
        }).join('\n');
        const compiled = ts.transpileModule(`${file === 'shotgunPierce' ? 'const ExtraAmmo = ImportedExtraAmmo;' : ''}\n${declarations}\nclass ${className} extends Parent {${body}}\nreturn ${className};`,
            { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
        factories.set(file, new Function('Parent', 'app', 'Vec3', 'BattleSkillCastMode', 'BattleManualSkillIndicatorShape',
            'BattleSkillTargetRelation', 'BattleAttributeStats', 'resolveLevelNumberValue', 'hasSkillRuntimeAffectedEntryId',
            'ImportedExtraAmmo', 'HeroStats', 'HeroController', 'BattleUnitType', 'AppEventType', 'exports', compiled));
    }
    /** 只有霰弹需要读取双生火焰的真实静态累计器。 */
    const ExtraAmmo = file === 'shotgunPierce' ? skillClass('extraAmmo', battle, classes) : undefined;
    const Type = factories.get(file)(Parent, battle.app, Vec3, modes, shapes,
        { SELF: 'self', ENEMY: 'enemy' }, battle.BattleAttributeStats, resolveLevelNumberValue,
        (config, id) => config.affectedEntryIdList.includes(id), ExtraAmmo, battle.hero.constructor,
        class HeroController {}, { ENEMY: 'enemy' }, helpers.load('assets/script/appEventType.ts').AppEventType, {});
    classes.set(file, Type);
    usedFiles.add(relative);
    return Type;
}

/** 每次情景使用真实英雄属性及默认武器，清除测试夹具自带的虚构装备。 */
function scenario(heroId = 1, upgrades = []) {
    /** 独立正式战斗环境与装备模型。 */
    const battle = createBattle();
    const { EquipmentData } = helpers.load('assets/script/model/equipmentData.ts');
    const equipment = new EquipmentData(() => table('equipmentData'), () => {},
        grade => ({ ...table('equipmentGrowthData')[grade], grade }), () => { throw new Error('数值验算不使用显示战力'); });
    const row = table('heroData')[heroId];
    equipment.addItem(row.defaultWeaponItemId);
    equipment.equip(heroId, equipment.getWarehouseInstances()[0].uid);
    battle.app.userModel.useHeroId = heroId;
    battle.app.userModel.equipment.getHeroAttributes = () => equipment.getHeroAttributes(heroId);
    battle.hero.heroData = { ...row };
    battle.hero.initHeroAttribute();
    battle.hero.node.uuid = 'audit-hero-' + heroId;
    battle.hero.node.worldPosition = new Vec3();
    battle.hero.node.getWorldPosition = out => out === undefined ? battle.hero.node.worldPosition.clone() : out.set(battle.hero.node.worldPosition);
    battle.units.get(battle.hero.node).body = null;
    battle.app.combatData.unitRegistrySystem.getUnitWorldPositionByNode = (node, out) => out === undefined
        ? node.worldPosition.clone() : out.set(node.worldPosition);
    battle.app.audioMgr = { playOrbitSwordHitClip() {}, playHero2Skill1Clip() {}, playHero1Skill3Clip() {},
        playHero2AttackCastClip() {}, playChainLightningClip() {}, playRocketStormCastClip() {} };
    battle.app.combatData.heroData = { node: battle.hero.node, stats: battle.hero, bodyBack: {} };
    battle.app.combatData.commonBattleHUD = null;
    battle.app.combatData.battleStatusVfxSystem = { applyControlStatusVfx() {}, removeControlStatusVfxByUnitId() {},
        clearControlStatusVfxByUnitId() {}, removeControlStatusVfx() {} };
    for (const [id, level] of upgrades) {
        /** 实际词条效果，依赖正式效果系统应用。 */
        const entry = Object.values(table('optionData')).find(value => value.optionId === id && value.level === level);
        assert.ok(entry !== undefined, `词条等级缺失：${id}/${level}`);
        const effect = table('effectData')[entry.effectId];
        battle.apply([{ effectId: entry.effectId, ...effect, value: entry.value }], 'entry', id);
    }
    battle.classes = new Map();
    return battle;
}

/** 运行配置与组件初始化共用当前源码，无手写配置字段别名。 */
function skill(battle, id, row) {
    /** 索引中的进化别名映射为实际注册脚本。 */
    const registration = table('skillData')[id];
    const names = { rabbitGunAdvanced: 'rabbitGun', orbitSwordAdvanced: 'orbitSword', iceArmorAdvanced: 'iceArmor',
        boomerangAdvanced: 'boomerang', orbitalCannonAdvanced: 'orbitalCannon' };
    const file = Object.hasOwn(names, registration.skillType) ? names[registration.skillType] : registration.skillType;
    const Type = skillClass(file, battle, battle.classes);
    const host = new Type();
    const attributes = table('attributeData');
    const attrIds = row.attrId === undefined ? [] : row.attrId;
    const config = { rangeCoefficient: 1, durationCoefficient: 1, minCooldownSeconds: 0.2,
        ...row, skillId: id, skillName: row.name,
        castMode: [101, 102, 104, 105, 107].includes(id) ? 'manual' : 'auto',
        affectedAttrIdList: attrIds, affectedAttrKeyList: attrIds.map(key => attributes[key].statsKey),
        affectedEntryIdList: row.entryIdList === undefined ? [] : row.entryIdList };
    host.initializeSkillConfig(id);
    host.applyRuntimeConfig(config);
    /** 包装仅记录实际调用，不替换被验证的技能方法。 */
    const invoke = (name, ...args) => {
        usedMethods.add(file + '.' + name);
        assert.equal(typeof host[name], 'function', `实际方法缺失：${file}.${name}`);
        return host[name](...args);
    };
    const source = { skillId: id, skillLevel: row.level, skillRuntimeConfig: config, casterNode: battle.hero.node, campId: 1 };
    return { id, row, host, config, source, invoke, file };
}

/** 正式等级读取入口，单元素等级数组按实际方法复用最后值。 */
function levelValue(instance, values, name) { return instance.invoke('readLevelNumberConfigValue', values, instance.source.skillLevel, name); }
module.exports = { root, fs, path, helpers, table, assert, Vec3, scenario, skill, levelValue, usedMethods, usedFiles };
