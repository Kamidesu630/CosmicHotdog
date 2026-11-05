'use strict';
/** 正式模块加载与引擎边界隔离，用于验证真实技能继承链。 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { readConfig, extractClass } = require('./phase0TestHelpers.cjs');
/** 独立敌方技能所在路径 */
const skillRoot = 'assets/script/game/battle/systems/battleSkillSystem/bossSkill/';

/** 创建隔离战斗，配置、工厂、独立技能及生命周期均执行正式源码。 */
function createSkillContext(overrides = {}, deferred = false, loadBossSkills = false) {
    /** 技能表现与效果调用记录 */
    const events = [];
    /** 每帧预警进度 */
    const progress = [];
    /** 每帧预警位置 */
    const positions = [];
    /** 延迟对象池请求 */
    const pending = [];
    /** 当前上下文注册的脚本 */
    const classes = new Map();
    /** 正式模块缓存 */
    const cache = new Map();
    /** 技能所属单位组件的引擎边界 */
    class UnitController { constructor() { this.unitData = {}; this.baseMultiplier = 1; } }
    /** 向量运算边界 */
    class Vec3 {
        constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
        clone() { return new Vec3(this.x, this.y, this.z); }
        set(x, y, z = 0) { Object.assign(this, typeof x === 'object' ? x : { x, y, z }); return this; }
        add(value) { this.x += value.x; this.y += value.y; this.z += value.z; return this; }
        lengthSqr() { return this.x * this.x + this.y * this.y + this.z * this.z; }
        length() { return Math.sqrt(this.lengthSqr()); }
        normalize() { const length = this.length(); this.x /= length; this.y /= length; this.z /= length; return this; }
        static subtract(out, a, b) { return out.set(a.x - b.x, a.y - b.y, a.z - b.z); }
        static squaredDistance(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2; }
    }
    Vec3.UP = new Vec3(0, 1, 0);
    /** 颜色接口边界，保留实际技能的颜色缓动计算 */
    class Color {
        constructor(r = 255, g = 255, b = 255, a = 255) { this.set(r, g, b, a); }
        set(r, g, b, a) {
            if (typeof r === 'object') return this.set(r.r, r.g, r.b, r.a);
            Object.assign(this, { r, g, b, a });
            return this;
        }
    }
    /** 精灵颜色的引擎边界 */
    class Sprite { constructor() { this.color = new Color(); } }
    /** 尺寸组件的引擎边界 */
    class UITransform {}
    /** 只隔离视图基础设施，技能初始化保持真实 */
    class BaseWindow { initUI() {} }
    /** 引擎节点和组件装配边界 */
    class Node {
        constructor() { this.components = []; this.worldPosition = new Vec3(); this.activeInHierarchy = true; this.isValid = true; }
        getWorldPosition(out) { return Object.assign(out, this.worldPosition); }
        getComponents(Type) { return this.components.filter(component => component instanceof Type); }
        getComponent(Type) { return this.getComponents(Type)[0] || null; }
        addComponent(Type) { const component = new Type(); component.node = this; component.isValid = true; this.components.push(component); return component; }
    }
    /** 配置入口及对象池、战斗系统边界 */
    const app = { commonModel: { gameStatus: true }, dataConfig: {
        getTable: name => Object.hasOwn(overrides, name) ? overrides[name] : readConfig(name),
    }, combatData: { mapId: 1, battleTimeSystem: { elapsedSeconds: 0 }, worldRoot: { mapRoot: {}, effectRoot: {} },
        /** 技能生命周期使用正式托管登记接口，测试保留可检查的实际集合 */
        autoPlay: { sources: new Set() },
        heroData: { node: new Node(), stats: { isDead: false } },
        unitRegistrySystem: { findTargetsInRangeByWorldPosition: () => [] },
        battleEffectSystem: { isUnitHardControlled: () => false, applyControlEffect: (...args) => events.push(['slow', ...args]) },
        enemySpawnSystems: { spawnSummonedUnits: async (...args) => events.push(['summon', ...args]) },
    }, objectPoolManager: {
        spawnEffectAndRecycle: (...args) => { events.push(['effect', ...args]); return Promise.resolve(); },
        spawnAndInit: (key, data, parent, position) => {
            events.push(['spawn', key, data, parent, position]);
            return deferred ? new Promise(resolve => pending.push(resolve)) : Promise.resolve({ active: false,
                getChildByName: () => ({ getComponent: () => ({ width: 128 }) }),
                setScale: (...scale) => events.push(['effectScale', ...scale]),
            });
        }, recycle: (key, node) => events.push(['recycle', key, node]),
        getCachedScript: () => ({ setRadius: radius => events.push(['radius', radius]), setProgress: value => progress.push(value),
            setAnchorWorldPosition: position => positions.push({ ...position }), refreshIndicator() {}, playAnimation: () => events.push(['effectPlay']) }),
    } };
    /** 最小引擎接口与装饰器注册 */
    const cc = { Node, Vec3, Color, Sprite, UITransform, js: { getClassByName: name => classes.get(name) },
        _decorator: { ccclass: name => Type => { classes.set(name, Type); return Type; }, property: () => () => {} } };
    /** 递归加载真实技能模块，旧技能只在此上下文中隔离资源依赖 */
    function load(relative) {
        const absolute = path.resolve(relative);
        if (cache.has(absolute)) return cache.get(absolute).exports;
        const module = { exports: {} };
        cache.set(absolute, module);
        const compiled = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
        }).outputText;
        new Function('require', 'module', 'exports', compiled)(name => {
            if (name === 'cc') return cc;
            const target = path.resolve(path.dirname(absolute), name + '.ts');
            if (target.endsWith(path.normalize('/app.ts'))) return { default: app };
            if (target.endsWith(path.normalize('/baseWindow.ts'))) return { BaseWindow };
            if (target.endsWith(path.normalize('/unitController.ts'))) return { UnitController };
            if (loadBossSkills && target.endsWith(path.normalize('/halfSlash.ts'))) return {};
            if (target.endsWith(path.normalize('/circularSkillIndicator.ts')) || target.endsWith(path.normalize('/effectPlayAnim.ts'))) return {};
            if (!loadBossSkills && /[/\\](deathCharge|radialBarrage|scatterBarrage|donutBlast|groundFire|halfSlash|shockwave|waveBarrage)\.ts$/.test(target)) return {};
            return load(target);
        }, module, module.exports);
        return module.exports;
    }
    /** 真实技能工厂及注册基类 */
    const { enemySkillFactory: factory } = load('assets/script/game/entity/unit/enemySkillFactory.ts');
    const { BaseEnemySkill } = load(skillRoot + 'baseEnemySkill.ts');
    /** 创建配置对应的实际技能组件 */
    function createSkill(id, node = new Node(), level = 1) {
        if (node.getComponent(UnitController) === null) {
            const caster = node.addComponent(UnitController);
            /** 当前出生实例的美术精灵 */
            const sprite = new Sprite();
            caster.views = { enemyAnim: { getComponent: () => sprite } };
            const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', [
                'setDamageTypeMultiplier', 'removeDamageTypeMultiplier', 'refreshDamageTypeMultipliers',
            ]);
            caster.unitStats = Object.assign(new Stats(), { attack: 22, isDead: false, _damageTypeModifiers: new Map(),
                _meleeDamageMultiplier: 1, _rangedDamageMultiplier: 1,
                dieBySelfDestruct() { this.isDead = true; events.push(['death']); for (const skill of node.getComponents(BaseEnemySkill)) skill.onCasterDeath(); } });
            Object.assign(caster, { campId: 2, busy: false, lockEnemySkillBehavior() { this.busy = true; },
                unlockEnemySkillBehavior() { this.busy = false; events.push(['unlock']); return false; },
                refreshCurrentStatusAnimation: () => events.push(['restore']), unitMove: { stop() {} },
                unitAnimation: { playCustomLoopAnimation: name => events.push(['cast', name]), playCustomOnceAnimation: name => events.push(['attack', name]) } });
        }
        const definition = factory.getEnemySkillDefinition(id, '测试怪物', level);
        const skill = factory.createEnemySkillRuntimeComponent(node, definition);
        skill.initUI();
        return skill;
    }
    return { app, factory, createSkill, Node, UnitController, BaseEnemySkill, events, pending, progress, positions, load, cc };
}

module.exports = { createSkillContext, skillRoot };
