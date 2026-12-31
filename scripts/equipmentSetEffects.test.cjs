'use strict';
/** 行为测试与严格断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 源码与配置读取 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
/** 正式纯配置解析器 */
const { resolveEquipmentSets, getEquipmentSetAttributeEffects } = loadSource('assets/script/model/equipmentSetRuntime.ts');
/** 正式套装配置 */
const table = readConfig('equipmentSetData');

/** 仅替换引擎表现，所有套装规则执行正式源码 */
function createBattle(setIds, count = 5, useCityRifle = false) {
    /** 测试世界坐标 */
    class Vec3 {
        constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
        clone() { return new Vec3(this.x, this.y, this.z); }
    }
    /** 表现绘制替身 */
    class Graphics { clear() {} circle() {} moveTo() {} lineTo() {} stroke() {} }
    /** 冲击波动画与图片尺寸替身 */
    class Animation {
        constructor() { this.defaultClip = { name: 'shockwaveAnim', duration: 0.183333 }; this.state = {}; }
        play() { this.playCount = (this.playCount || 0) + 1; }
        getState() { return this.state; }
    }
    class UITransform { setContentSize(width, height) { this.width = width; this.height = height; } }
    /** 仅保留实际使用的节点操作 */
    class Node {
        constructor() { this.worldPosition = new Vec3(); this.isValid = true; this.active = true; }
        setWorldPosition(value) { this.worldPosition = value.clone(); }
        addComponent(Type) { return new Type(); }
        addChild() {}
        setScale(x, y, z) { this.scale = { x, y, z }; }
        getChildByName() { if (!this.image) this.image = new Node(); return this.image; }
        getComponent(Type) {
            if (!this.components) this.components = new Map();
            if (!this.components.has(Type)) this.components.set(Type, new Type());
            return this.components.get(Type);
        }
        destroy() { this.isValid = false; }
    }
    /** 单位注册表与可观察的请求 */
    const units = new Map();
    const hits = [];
    const ranges = [];
    const spawns = [];
    /** 等待动画事件帧的召唤特效 */
    const summonEffects = [];
    /** 落雷特效注册、播放与音效记录 */
    const lightningEffects = [];
    const effectConfigs = new Map();
    /** 冲击波实际击退请求与回池记录 */
    const knockbacks = [];
    const recycledEffects = [];
    let lightningSoundCount = 0;
    /** 当前递增生命周期编号 */
    let nextId = 1;
    /** 使用正式伤害入口的基础数值替身，死亡仍走 UnitStats 正式实现 */
    class BattleAttributeStats {
        constructor() { this.views = {}; this.currentHp = 10000; this.armor = 0; this.armorConstant = 100; }
        takeDamage(damage, caster, critical, sourceId) {
            hits.push({ target: this.node, damage, caster, critical, sourceId });
            this.currentHp -= damage;
            if (this.currentHp <= 0) this.onCurrentHealthZero();
            return damage;
        }
    }
    /** 测试英雄及可观察属性 */
    const hero = { node: new Node(), attack: 100, maxHealth: 1000, armor: 80, currentHp: 500, critBonus: 0, healed: 0, naturalHpRegen: 10,
        addCritDamage(value) { this.critBonus += value; }, heal(value) { this.healed += value; },
        addEquipmentSetShield(value, cap) { this.shield = Math.min(cap, (this.shield === undefined ? 0 : this.shield) + value); },
        getTalentDamageBonus() { return 500; } };
    /** 实际代码依赖的应用边界 */
    const app = { combatData: { getConsumableDamageBonus: () => 0, heroData: { node: hero.node, stats: hero }, colorAffixId: 214,
        dropRegistrySystem: { trackLogicalReward: () => 1 },
        battleTimeSystem: { elapsedSeconds: 0 }, worldRoot: { effectRoot: new Node(), entityRoot: new Node() },
        battleEffectSystem: { clearEffectsByUnitNode() {},
            applyKnockbackEffect(direction, distance, duration, node) {
                knockbacks.push({ direction: direction.clone(), distance, duration, node });
            } }, battleSkillSystem: { notifyEnemyKilled() {} },
        unitRegistrySystem: {
            getUnitByNode(node) { return Array.from(units.values()).find(unit => unit.node === node) || null; },
            getUnit(id) { return units.has(id) ? units.get(id) : null; },
            hasUnit(id) { return units.has(id); },
            getUnitsByType() { return Array.from(units.values()).filter(unit => unit.campId === 2); },
            unregisterUnitByNode(node) { for (const [id, unit] of units) if (unit.node === node) units.delete(id); },
            findTargetsInRangeByWorldPosition(position, camp, radius) {
                ranges.push({ position: position.clone(), radius });
                return Array.from(units.values()).filter(unit => unit.campId !== camp && unit.stats.currentHp > 0
                    && Math.hypot(unit.node.worldPosition.x - position.x, unit.node.worldPosition.y - position.y) <= radius);
            },
            findTargetsInForwardRectByWorldPosition() { return Array.from(units.values()); },
        } }, dataConfig: { getTable: readConfig }, audioMgr: { playEnemyCriticalHitClip() {}, playEnemyHurtClip() {},
            playChainLightningClip() { lightningSoundCount++; } },
        taskSystem: { recordKillEnemy() {} }, notification: { emit() {} }, itemRuntimeData: { getItemRuntime: () => ({}) },
        objectPoolManager: {
            recycle(key, node) { recycledEffects.push({ key, node }); node.active = false; },
            hasConfig(key) { return effectConfigs.has(key); },
            async registerConfigByPath(key, prefabPath, warmCount, maxCount, bundle) {
                effectConfigs.set(key, { prefabPath, warmCount, maxCount, bundle });
            },
            async spawnEffectAndRecycle(key, parent, position, scale) {
                lightningEffects.push({ key, parent, position: position.clone(), scale });
                return new Node();
            },
            async spawnAndInit(key, data, parent, position) {
            spawns.push({ key, data });
            if (key === 'equipmentSetShockwave' || key === 'equipmentSetFumo') {
                /** 冲击波取池后保留正式代码设置的变换与动画 */
                const node = new Node();
                node.setWorldPosition(position);
                return node;
            }
            if (key === 'gold') return new Node();
            /** 召唤物实际死亡入口需要读取初始化的友军召唤标记 */
            const unit = addTarget('enemy', 1, position.x);
            Object.assign(unit.controller.unitData, data);
            return unit.node;
        } } };
    /** 每个测试隔离编译模块 */
    function loadGame(file) {
        /** 当前源码转译结果 */
        const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), {
            compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
        }).outputText;
        /** 独立模块导出 */
        const container = { exports: {} };
        new Function('require', 'exports', 'module', compiled)(name => {
            if (name === 'cc') return { Vec3, Node, Graphics, Animation, UITransform, Color: class {}, _decorator: { ccclass: () => Type => Type } };
            if (name.endsWith('/app')) return { default: app };
            if (name.endsWith('/balanceProgression')) return require('./phase0TestHelpers.cjs').load('assets/script/model/balanceProgression.ts');
            if (name.endsWith('/appEventType')) return { AppEventType: {} };
            if (name.endsWith('/unitRegistrySystem')) return { BattleUnitType: { ENEMY: 'enemy' } };
            if (name.endsWith('/dropItem')) return { getDropItemPoolKey: () => 'gold' };
            if (name.endsWith('/summonEffect')) return { SummonEffect: {
                async play(position, onSummon) { summonEffects.push({ position, onSummon }); },
            } };
            if (name.endsWith('/battleAttributeStats')) return { BattleAttributeStats };
            if (name.endsWith('/baseEnemySkill')) return { BaseEnemySkill: class {} };
            if (name.endsWith('/enemyHpBar')) return {};
            if (name.endsWith('/showNumber')) return { ShowNumber: { showDamage() {} } };
            throw new Error(`未声明测试依赖: ${name}`);
        }, container.exports, container);
        return container.exports;
    }
    /** 完整套装控制器及单位数值入口 */
    const { EquipmentSetController } = loadGame('assets/script/game/entity/hero/equipmentSetController.ts');
    const { UnitStats } = loadGame('assets/script/game/entity/unit/unitStats.ts');
    /** 当前装备快照 */
    const sets = setIds.map(id => ({ row: table[id], count }));
    app.combatData.useCityRifle = useCityRifle;
    const controller = hero.equipmentSetEffects = new EquipmentSetController(hero, sets);
    // 固定为必定触发，具体概率用例再显式覆盖。
    controller.roll = () => true;
    /** 注册实际 UnitStats 实例，跳过不参与规则验证的表现与掉落 */
    function addTarget(type = 'enemy', campId = 2, x = 0) {
        /** 测试节点与数值组件 */
        const node = new Node();
        const stats = new UnitStats();
        node.worldPosition.x = x;
        node.getComponents = () => [];
        stats.node = node;
        stats.unitController = { unitType: type, campId, unitData: { gmLockHp: false, skipBossDeathSettlement: true },
            activateBossHatredByPlayerAttack() {}, recycleRampageEffect() {}, die() {} };
        stats.hitFlashRed = () => {};
        stats.recycleHpUi = () => {};
        stats.spawnDeathDrops = () => 0;
        stats.readTaskTypeKey = () => type;
        /** 单位本次生命周期 */
        const unit = { unitId: nextId++, node, body: new Node(), stats, campId, controller: stats.unitController };
        units.set(unit.unitId, unit);
        return unit;
    }
    /** 推进真实战斗时间并执行正式计时逻辑 */
    function advance(seconds) { app.combatData.battleTimeSystem.elapsedSeconds += seconds; controller.tick(seconds); }
    return { app, hero, controller, addTarget, advance, hits, ranges, spawns, units, Vec3, summonEffects,
        lightningEffects, effectConfigs, knockbacks, recycledEffects, UITransform, Animation,
        get lightningSoundCount() { return lightningSoundCount; } };
}

test('同品质套装按2、4、5件累计，混品质不凑件，配置缺失直接报错', () => {
    /** 测试装备服务，只替换存档读取 */
    const equipment = { getSlotInstances: () => Array.from({ length: 6 }, (_, itemId) => ({ itemId })),
        getRow: id => ({ itemType: id === 3 ? 'weapon' : 'head', setKey: id < 3 ? 'travelerWhite' : 'travelerGreen' }) };
    /** 混品质得到两个独立二件套 */
    const sets = resolveEquipmentSets(equipment, 1, table);
    assert.deepEqual(sets.map(set => set.count), [3, 2]);
    assert.deepEqual(getEquipmentSetAttributeEffects(sets).map(effect => effect.key), ['addArmorPct', 'addArmorPct']);
    for (let count = 1; count <= 5; count++) {
        equipment.getSlotInstances = () => Array.from({ length: count }, (_, itemId) => ({ itemId }));
        equipment.getRow = () => ({ itemType: 'head', setKey: 'travelerWhite' });
        assert.equal(getEquipmentSetAttributeEffects(resolveEquipmentSets(equipment, 1, table)).length, count < 2 ? 0 : count < 4 ? 1 : 2);
    }
    assert.throws(() => resolveEquipmentSets(equipment, 1, {}), /缺失或重复/);
    assert.throws(() => resolveEquipmentSets(equipment, 1, { 1: { ...table[1], effectValue_3: [] } }), /参数非法/);
});

test('武器不计入二、四、五件套，五个套装部位无需武器即可满套', () => {
    /** 六个穿戴槽位，保留旧武器套装键以验证旧配置也不会凑件 */
    const types = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];
    /** 当前角色的穿戴快照 */
    let slots = [];
    /** 直接执行正式套装统计 */
    const equipment = { getSlotInstances: () => slots,
        getRow: id => ({ itemType: types[id], setKey: 'travelerWhite' }) };
    for (const ids of [[0, 3], [0, 1, 2, 3], [0, 1, 2, 3, 4], [0, 1, 2, 4, 5], [0, 1, 2, 3, 4, 5]]) {
        slots = ids.map(itemId => ({ itemId }));
        /** 仅五个非武器部位参与组合 */
        const count = ids.filter(id => id !== 3).length;
        assert.deepEqual(resolveEquipmentSets(equipment, 1, table).map(set => set.count), count < 2 ? [] : [count]);
    }
});

test('四件尚未激活原六件的回血和暴伤效果，五件即可激活', () => {
    for (const count of [4, 5]) {
        /** 两种最高档击杀效果 */
        const state = createBattle([1, 2], count);
        state.controller.onEnemyDeath(state.addTarget().stats, true);
        assert.equal(state.hero.healed, count === 5 ? 30 : 0);
        assert.equal(state.hero.critBonus, count === 5 ? 40 : 0);
    }
});

test('山野回血与道装临时暴伤只响应玩家直接击杀；暴伤刷新但不叠加', () => {
    /** 两种击杀效果同时激活的测试环境 */
    const state = createBattle([1, 2]);
    const target = state.addTarget();
    state.controller.onEnemyDeath(target.stats, false);
    assert.equal(state.hero.healed, 0);
    state.controller.onEnemyDeath(target.stats, true);
    assert.equal(state.hero.healed, 30);
    assert.equal(state.hero.critBonus, 40);
    state.advance(2);
    state.controller.onEnemyDeath(target.stats, true);
    state.advance(2);
    assert.equal(state.hero.critBonus, 40);
    state.advance(1);
    assert.equal(state.hero.critBonus, 0);
});

test('巡夜四件护盾上限20%，五件提升至35%，不受召唤物击杀触发', () => {
    for (const count of [4, 5]) {
        /** 当前档位战斗状态 */
        const state = createBattle([3], count);
        const target = state.addTarget();
        for (let index = 0; index < 200; index++) state.controller.onEnemyDeath(target.stats, true);
        assert.equal(state.hero.shield, count === 4 ? 200 : 350);
    }
});

test('大型怪物只包括精英和首领，套装与召唤物伤害不接受法衣增伤或彩词条', async () => {
    /** 五件走阴法衣 */
    const state = createBattle([4]);
    for (const type of ['enemy', 'elites', 'boss']) {
        /** 当前类型的敌人 */
        const target = state.addTarget(type);
        assert.equal(state.controller.getDirectDamageBonusPercent(target.stats), type === 'enemy' ? 0 : 20);
        target.stats.takeDamage(50, state.hero.node, false, 0, true);
        assert.equal(state.hits.at(-1).damage, 50);
        target.stats.takeDamage(50, {}, false);
        assert.equal(state.hits.at(-1).damage, 50);
        state.controller.onEnemyDeath(target.stats, true);
    }
    await Promise.resolve();
    assert.equal(state.spawns.length, 2);
    assert.equal(state.spawns[0].data.count, 10);
});

test('天师概率覆盖、共享冷却、额外落雷且不会递归触发套装', () => {
    /** 五件天师套装，两个分离目标 */
    const state = createBattle([13]);
    const target = state.addTarget('enemy', 2, 0);
    state.addTarget('enemy', 2, 300);
    state.controller.afterDirectHit(target.node.worldPosition, target.unitId);
    assert.equal(state.hits.length, 2);
    assert.ok(state.hits.every(hit => hit.damage === 50 && hit.critical === false));
    state.controller.afterDirectHit(target.node.worldPosition, target.unitId);
    assert.equal(state.hits.length, 2);
    state.advance(2);
    state.controller.afterDirectHit(target.node.worldPosition, target.unitId);
    assert.equal(state.hits.length, 4);
    for (const count of [2, 4]) {
        /** 概率在两档之间的固定随机数 */
        const battle = createBattle([13], count);
        battle.controller.roll = chance => 7.5 < chance;
        const enemy = battle.addTarget();
        battle.controller.afterDirectHit(enemy.node.worldPosition, enemy.unitId);
        assert.equal(battle.hits.length, count === 2 ? 0 : 1);
    }
});

test('天师雷击复用奔雷诀特效音效，特效直径与伤害范围同步且不越界命中', async () => {
    /** 两件套只落一道雷，边界内外目标分别验证真实范围 */
    const state = createBattle([13], 2);
    const target = state.addTarget('enemy', 2, 0);
    const edge = state.addTarget('enemy', 2, 80);
    const outside = state.addTarget('enemy', 2, 81);
    state.controller.afterDirectHit(target.node.worldPosition, target.unitId);
    // 等待特效加载和分帧取池异步链完成。
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.lightningEffects.length, 1);
    assert.equal(state.lightningSoundCount, 1);
    /** 本次实际表现与命中查询使用相同直径 */
    const effect = state.lightningEffects[0];
    assert.equal(effect.scale * 100, state.ranges[0].radius * 2);
    assert.equal(effect.parent, state.app.combatData.worldRoot.effectRoot);
    assert.equal(state.effectConfigs.get(effect.key).prefabPath, 'heroSkill/weapon/chainLightning/prefab/frame_3');
    assert.equal(state.effectConfigs.get(effect.key).bundle, 'skill');
    assert.deepEqual(state.hits.map(hit => hit.target), [target.node, edge.node]);
    assert.equal(outside.stats.currentHp, 10000);
});

test('阴司开局立即召唤且永久存活，各名额死亡后独立冷却再补召', async () => {
    for (const count of [2, 4, 5]) {
        /** 当前档位的召唤环境 */
        const state = createBattle([17], count);
        state.advance(0.01);
        await Promise.resolve();
        await Promise.resolve();
        assert.equal(state.spawns.length, 0);
        assert.equal(state.summonEffects.length, count === 5 ? 2 : 1);
        // 只有动画事件帧才实际生成，存活时间从生成后开始计算。
        state.advance(0.3);
        for (const effect of state.summonEffects) await effect.onSummon();
        assert.equal(state.spawns.length, count === 5 ? 2 : 1);
        assert.ok(state.spawns.every(spawn => spawn.key === 'enemy_melee_901' && spawn.data.runtimeCampId === 1
            && spawn.data.brainTypeOverride === 'summon' && spawn.data.useHeroFallback === false && spawn.data.dropPoolId === 0));
        /** 首次召唤物 */
        const first = Array.from(state.units.values())[0];
        state.advance(200);
        assert.ok(first.stats.currentHp > 0);
        assert.equal(state.summonEffects.length, count === 5 ? 2 : 1);
        /** 执行正式死亡结算，冷却从死亡时刻开始而不是出生时刻 */
        first.stats.takeDamage(1e9, state.hero.node, false, 0, true);
        assert.ok(first.stats.currentHp <= 0);
        assert.equal(state.units.has(first.unitId), false);
        state.advance((count >= 4 ? 20 : 30) - 0.01);
        assert.equal(state.summonEffects.length, count === 5 ? 2 : 1);
        state.advance(0.02);
        assert.equal(state.summonEffects.length, (count === 5 ? 2 : 1) + 1);
        /** 动画等待期间再次推进也不能重复占用同一名额 */
        state.advance(100);
        assert.equal(state.summonEffects.length, (count === 5 ? 2 : 1) + 1);
        await state.summonEffects.at(-1).onSummon();
        assert.equal(state.units.size, count === 5 ? 2 : 1);
    }
});

test('阴司在实际生成时继承角色400%生命和100%攻击护甲移速，补召重新取值且保持原攻速', async () => {
    /** 动画开始后改变角色属性，确认使用实际生成帧的数值。 */
    const state = createBattle([17], 2);
    state.advance(0.01);
    state.hero.attack = 240;
    state.hero.maxHealth = 1600;
    state.hero.currentHp = 100;
    state.hero.armor = 120;
    state.hero.speed = 180;
    await state.summonEffects[0].onSummon();
    /** 当前骷髅兵模板和实际初始化属性。 */
    const template = readConfig('unitData')['901'], first = state.spawns[0].data;
    assert.equal(first.attack, 240);
    assert.equal(first.health, 6400);
    assert.equal(first.armor, 120);
    assert.equal(first.speed, 180);
    assert.equal(first.naturalHpRegen, 10);
    assert.equal(first.attackInterval, template.attackInterval);
    state.hero.attack = 400;
    state.hero.maxHealth = 2000;
    state.hero.armor = 0;
    state.hero.speed = 260;
    state.hero.naturalHpRegen = 20;
    assert.equal(first.attack, 240);
    /** 正式死亡入口释放名额，冷却结束后重新召唤。 */
    const unit = Array.from(state.units.values())[0];
    unit.stats.takeDamage(1e9, state.hero.node, false, 0, true);
    state.advance(30.01);
    await state.summonEffects.at(-1).onSummon();
    assert.equal(state.spawns[1].data.attack, 400);
    assert.equal(state.spawns[1].data.health, 8000);
    assert.equal(state.spawns[1].data.armor, 0);
    assert.equal(state.spawns[1].data.speed, 260);
    assert.equal(state.spawns[1].data.naturalHpRegen, 20);
});

test('五件阴司两只先后死亡，分别从死亡时刻冷却且暂停不推进', async () => {
    /** 两个独立召唤名额 */
    const state = createBattle([17], 5);
    state.advance(0.01);
    await Promise.all(state.summonEffects.map(effect => effect.onSummon()));
    /** 两只实际生成的友军 */
    const [first, second] = Array.from(state.units.values());
    first.stats.takeDamage(1e9, state.hero.node, false, 0, true);
    state.advance(5);
    second.stats.takeDamage(1e9, state.hero.node, false, 0, true);
    /** 暂停不推进战斗时间，不消费死亡冷却 */
    state.controller.tick(0);
    assert.equal(state.summonEffects.length, 2);
    state.advance(15.01);
    assert.equal(state.summonEffects.length, 3);
    await state.summonEffects[2].onSummon();
    state.advance(4.98);
    assert.equal(state.summonEffects.length, 3);
    state.advance(0.02);
    assert.equal(state.summonEffects.length, 4);
    await state.summonEffects[3].onSummon();
    assert.equal(state.units.size, 2);
});

test('召唤特效等待期间玩家死亡或换局，动画回调不再生成单位', async () => {
    /** 两种已失效的召唤生命周期 */
    for (const cancelledByDeath of [true, false]) {
        /** 当前待触发召唤的战斗 */
        const state = createBattle([17], 2);
        state.advance(0.01);
        await Promise.resolve();
        assert.equal(state.summonEffects.length, 1);
        if (cancelledByDeath) state.hero.isDead = true;
        else state.app.combatData.unitRegistrySystem = {};
        await state.summonEffects[0].onSummon();
        assert.equal(state.spawns.length, 0);
    }
});

test('玄甲冲击波沿途只命中一次，五件共三道且套装伤害不递归', async () => {
    /** 五件玄甲与触发攻击者 */
    const state = createBattle([15]);
    const attacker = state.addTarget();
    state.controller.onAttacked(attacker.node);
    await new Promise(resolve => setImmediate(resolve));
    state.advance(0.1);
    assert.equal(state.hits.length, 3);
    assert.ok(state.hits.every(hit => hit.damage === 30));
    assert.equal(state.knockbacks.length, 3);
    state.advance(0.1);
    assert.equal(state.hits.length, 3);
    assert.equal(state.knockbacks.length, 3);
    state.advance(1);
    assert.equal(state.controller._waves.length, 0);
    assert.equal(state.recycledEffects.length, 3);
});

test('玄甲使用shockwave特效，以正X为零角度并沿波方向轻度击退，致死不击退', async () => {
    for (const angle of [0, 90, 180, -90]) {
        /** 各方向单波独立验证，避免多道波叠加干扰 */
        const state = createBattle([15], 2);
        const attacker = state.addTarget();
        attacker.node.worldPosition.x = Math.cos(angle * Math.PI / 180) * 50;
        attacker.node.worldPosition.y = Math.sin(angle * Math.PI / 180) * 50;
        state.controller.onAttacked(attacker.node);
        await new Promise(resolve => setImmediate(resolve));
        /** 特效与逻辑共用同一波次坐标和方向 */
        const wave = state.controller._waves[0];
        assert.ok(Math.abs(wave.visual.angle - angle) < 0.0001);
        assert.equal(wave.visual.getChildByName('img').getComponent(state.UITransform).height, 60);
        assert.equal(state.effectConfigs.get('equipmentSetShockwave').prefabPath, 'heroSkill/weapon/suit/prefab/shockwave');
        state.advance(0.1);
        assert.equal(state.knockbacks.length, 1);
        assert.deepEqual(state.knockbacks[0].direction, wave.direction);
        assert.equal(state.knockbacks[0].distance, 30);
        assert.equal(state.knockbacks[0].duration, 0.12);
        assert.deepEqual(wave.visual.worldPosition, wave.position);
    }
    /** 本次套装伤害直接击杀时不对死亡单位追加击退 */
    const lethal = createBattle([15], 2);
    const target = lethal.addTarget();
    target.stats.currentHp = 1;
    lethal.controller.onAttacked(target.node);
    await new Promise(resolve => setImmediate(resolve));
    lethal.advance(0.1);
    assert.equal(lethal.knockbacks.length, 0);
});

test('伏魔印记致死命中立即爆炸，4件仅概率变化，5件扩大范围；套装击杀不连锁', () => {
    for (const count of [2, 4, 5]) {
        /** 各档位伏魔印记 */
        const state = createBattle([16], count);
        const target = state.addTarget();
        const nearby = state.addTarget('enemy', 2, 120);
        target.stats.currentHp = 10;
        target.stats.takeDamage(10, state.hero.node);
        assert.equal(state.ranges[0].radius, count === 5 ? 130 : 100);
        assert.equal(state.hits.filter(hit => hit.target === nearby.node).length, count === 5 ? 1 : 0);
        if (count === 5) assert.equal(state.hits.at(-1).damage, 200);
        assert.equal(state.controller._marks.size, 0);
    }
    /** 套装伤害击杀已被标记的目标不产生额外爆炸 */
    const state = createBattle([16]);
    const target = state.addTarget();
    state.controller.beforeDirectHit(target.stats);
    target.stats.takeDamage(20000, state.hero.node, false, 0, true);
    assert.equal(state.ranges.length, 0);
    assert.equal(state.controller._marks.size, 0);
});

test('伏魔印记超时失效；套装和召唤物击杀不能回血、加盾、加暴伤或掉金币', () => {
    /** 所有击杀效果与印记同时激活的边界测试 */
    const state = createBattle([1, 2, 3, 4, 16]);
    const target = state.addTarget('elites');
    state.controller.beforeDirectHit(target.stats);
    state.advance(5);
    target.stats.takeDamage(20000, {}, false);
    assert.equal(state.ranges.length, 0);
    assert.equal(state.hero.healed, 0);
    assert.equal(state.hero.critBonus, 0);
    assert.equal(state.hero.shield, undefined);
    assert.equal(state.spawns.length, 0);
});

test('两份配置保持一致，召唤与钟馗的各档参数符合文档', () => {
    assert.deepEqual(table, JSON.parse(fs.readFileSync(path.join(__dirname, '../配置表_程序/gameConfig/equipmentSetData.json'), 'utf8')));
    assert.deepEqual(table[17].effectValue_1, [30, 1, 901]);
    assert.deepEqual(table[16].effectValue_1, [10, 5, 3, 200]);
    assert.deepEqual(table[16].effectValue_2, [15]);
    assert.deepEqual(table[16].effectValue_3, [30]);
});

test('同类4+2件混品质时，二件套不会覆盖已激活的四件触发效果', () => {
    /** 走阴同类的四件白装和两件绿装 */
    const state = createBattle([]);
    /** 正式构造器，传入两个独立套装快照 */
    const Type = state.controller.constructor;
    const controller = new Type(state.hero, [{ row: table[4], count: 4 }, { row: table[8], count: 2 }]);
    const target = state.addTarget('elites');
    assert.equal(controller.getDirectDamageBonusPercent(target.stats), 20);
});

test('伏魔特效跟随body世界坐标，播放根动画，刷新复用且到期回收', async () => {
    /** 身体与怪物根节点坐标不同，验证跟随使用正确锚点 */
    const state = createBattle([16]);
    const target = state.addTarget();
    target.body.worldPosition = new state.Vec3(12, 65, 0);
    state.controller.beforeDirectHit(target.stats);
    await new Promise(resolve => setImmediate(resolve));
    /** 印记节点及其根动画 */
    const mark = state.controller._marks.get(target.unitId);
    const visual = mark.visual;
    assert.deepEqual(visual.worldPosition, target.body.worldPosition);
    assert.equal(visual.getComponent(state.Animation).playCount, 1);
    assert.equal(state.effectConfigs.get('equipmentSetFumo').prefabPath, 'heroSkill/weapon/suit/prefab/fumo');
    target.body.worldPosition = new state.Vec3(78, 92, 0);
    state.advance(3);
    assert.deepEqual(visual.worldPosition, target.body.worldPosition);
    state.controller.beforeDirectHit(target.stats);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(state.controller._marks.get(target.unitId), mark);
    assert.equal(mark.visual, visual);
    assert.equal(state.spawns.filter(spawn => spawn.key === 'equipmentSetFumo').length, 1);
    state.advance(3);
    assert.equal(visual.active, true);
    state.advance(2);
    assert.equal(state.controller._marks.size, 0);
    assert.equal(visual.active, false);
    assert.equal(state.recycledEffects.filter(effect => effect.node === visual).length, 1);
});

test('伏魔特效死亡立即回收，加载期间致死或目标回收不残留表现', async () => {
    /** 已显示的印记跟随目标死亡立即回池 */
    const state = createBattle([16]);
    const target = state.addTarget();
    state.controller.beforeDirectHit(target.stats);
    await new Promise(resolve => setImmediate(resolve));
    const visual = state.controller._marks.get(target.unitId).visual;
    state.controller.onEnemyDeath(target.stats, false);
    assert.equal(visual.active, false);
    assert.equal(state.controller._marks.size, 0);
    for (const dies of [true, false]) {
        /** 首次加载尚未完成时目标生命周期结束 */
        const pending = createBattle([16]);
        const enemy = pending.addTarget();
        pending.controller.beforeDirectHit(enemy.stats);
        if (dies) pending.controller.onEnemyDeath(enemy.stats, false);
        else { pending.units.delete(enemy.unitId); pending.advance(0.1); }
        await new Promise(resolve => setImmediate(resolve));
        assert.equal(pending.spawns.filter(spawn => spawn.key === 'equipmentSetFumo').length, 0);
    }
});

test('回收单位立即释放印记，召唤物编号消失后不会误伤其他生命周期', async () => {
    /** 钟馗印记的回收边界 */
    const marks = createBattle([16]);
    const target = marks.addTarget();
    marks.controller.beforeDirectHit(target.stats);
    marks.units.delete(target.unitId);
    marks.advance(0.1);
    assert.equal(marks.controller._marks.size, 0);
    /** 阴司召唤物回收边界 */
    const state = createBattle([17], 2);
    state.advance(30);
    await Promise.resolve();
    await state.summonEffects[0].onSummon();
    const first = Array.from(state.units.values())[0];
    state.units.delete(first.unitId);
    const replacement = state.addTarget();
    state.advance(20);
    assert.equal(replacement.stats.currentHp, 10000);
});

test('局内换装取消旧套装仍在等待的召唤，异步动画完成后不再补生旧召唤物', async () => {
    /** 使用实际套装控制器与受控召唤动画。 */
    const state = createBattle([17], 2);
    state.advance(0.01);
    await Promise.resolve();
    assert.equal(state.summonEffects.length, 1);
    /** 正式注册表在不存在编号时返回undefined。 */
    state.app.combatData.unitRegistrySystem.getUnit = id => state.units.get(id);
    assert.equal(state.controller.replaceSets([]), true);
    await state.summonEffects[0].onSummon();
    assert.equal(state.spawns.length, 0);
    assert.equal(state.controller.replaceSets([]), false);
});

test('局内相同套装刷新不重置冷却，卸装立即撤销旧套装临时暴击伤害', () => {
    /** 游方套装真实触发入口，测试环境固定触发成功。 */
    const state = createBattle([6], 5);
    state.controller.onEnemyDeath(state.addTarget().stats, true);
    assert.ok(state.hero.critBonus > 0);
    assert.equal(state.controller.replaceSets([{ row: table[6], count: 5 }]), false);
    assert.ok(state.hero.critBonus > 0);
    assert.equal(state.controller.replaceSets([]), true);
    assert.equal(state.hero.critBonus, 0);
});

test('新增阴司蓝紫橙沿用动画帧召唤，四件缩短死亡补召冷却，五件保留两个独立名额', async () => {
    for (const setId of [26, 27, 28]) {
        for (const count of [2, 4, 5]) {
            /** 当前品质及档位的真实套装控制器。 */
            const state = createBattle([setId], count);
            const expectedCount = count === 5 ? 2 : 1;
            const interval = count >= 4 ? table[setId].effectValue_2[0] : table[setId].effectValue_1[0];
            state.advance(0.01);
            await Promise.resolve();
            await Promise.resolve();
            assert.equal(state.spawns.length, 0);
            assert.equal(state.summonEffects.length, expectedCount);
            for (const effect of state.summonEffects) await effect.onSummon();
            assert.equal(state.spawns.length, expectedCount);
            assert.equal(state.spawns[0].data.health, state.hero.maxHealth * 4);
            /** 真实死亡后，必须等待当前品质配置的完整冷却再补召。 */
            const first = Array.from(state.units.values())[0];
            first.stats.takeDamage(1e9, state.hero.node, false, 0, true);
            state.advance(interval - 0.01);
            assert.equal(state.summonEffects.length, expectedCount);
            state.advance(0.02);
            assert.equal(state.summonEffects.length, expectedCount + 1);
            await state.summonEffects.at(-1).onSummon();
            assert.equal(state.units.size, expectedCount);
        }
    }
});

test('新增四系列紫橙使用各自配置的回血、暴伤、护盾和大型怪增伤', () => {
    for (const ids of [[18, 20, 22, 24], [19, 21, 23, 25]]) {
        /** 同品质四类效果共用既有战斗入口。 */
        const state = createBattle(ids, 5);
        const target = state.addTarget('elites');
        state.controller.onEnemyDeath(target.stats, true);
        assert.equal(state.hero.healed, state.hero.maxHealth * table[ids[0]].effectValue_3[1] / 100);
        assert.equal(state.hero.critBonus, table[ids[1]].effectValue_3[1]);
        assert.equal(state.hero.shield, state.hero.maxHealth * table[ids[2]].effectValue_2[0] / 100);
        assert.equal(state.controller.getDirectDamageBonusPercent(target.stats), table[ids[3]].effectValue_2[0]);
        state.advance(3.01);
        assert.equal(state.hero.critBonus, 0);
    }
});

test('城市开局与换装均屏蔽四类旧法术触发，保留其他套装收益', () => {
    /** 全套装夹具同时覆盖各类触发。 */
    const ids = Object.keys(table);
    /** 首关装备初始化。 */
    const { controller } = createBattle(ids, 5, true);
    for (const count of [5, 4]) {
        if (count === 4) controller.replaceSets(ids.map(id => ({ row: table[id], count })));
        for (const key of ['underworldSet', 'tianshiSet', 'zhongkuiSet', 'demonGuardSet']) {
            assert.equal(controller._sets.has(key), false);
        }
        assert.equal(controller._summons.length, 0);
        assert.equal(controller._sets.has('travelerSet'), true);
    }
});
