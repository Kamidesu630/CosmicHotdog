'use strict';
/** 行为测试和断言。 */
const { test } = require('node:test');
/** 断言入口。 */
const assert = require('node:assert/strict');
/** 配置文件读取。 */
const fs = require('node:fs');
/** 绝对路径定位。 */
const path = require('node:path');
/** 正式纯模块加载器和原始评分。 */
const h = require('./combatPowerTestHelpers.cjs');
/** 当前源码方法提取。 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 当前配置，技能文件可能带编码标记。 */
const read = name => JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/gameConfig', name + '.json'), 'utf8').replace(/^\uFEFF/, ''));
/** 正式装备、天赋与难度计算。 */
const { EquipmentData } = h.loadSource('assets/script/model/equipmentData.ts');
/** 天赋累计实现。 */
const { TalentData } = h.loadSource('assets/script/model/talentData.ts');
/** 纯倍率计算。 */
const { buildCombatPowerCorrection, applyCombatPowerCorrection, BASE_ENEMY_SPAWN_SCALING } = h.loadSource('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 宝箱与直接装备掉落共用的正式抽取器。 */
const { TreasureBoxRewardData } = h.loadSource('assets/script/game/battle/systems/treasureBoxRewardData.ts');

/** 用当前配置构建独立角色，隔离保存、界面和网络。 */
function createHero() {
    /** 当前装备实例。 */
    const equipment = new EquipmentData(() => read('equipmentData'), () => {}, grade => read('equipmentGrowthData')[grade], h.calculatePower);
    /** 零级天赋。 */
    const talent = new TalentData(() => read('talentData'), () => {}, () => 0);
    /** 独立角色档案。 */
    const user = { equipment, talent, useHeroId: 2, heroList: [{ heroId: 2, unlocked: true, outGameLevel: 0, attributeUpgradeList: [] }], unlockedExtraShopUpgradeEntryKeyList: [] };
    /** 原始评分入口必须保留特殊评价分参数。 */
    const app = { dataConfig: { getTable: read }, combatPowerWeightData: {
        calculate: (attributes, extra = 0) => h.calculateCombatPower(attributes, h.weights, extra),
    }, effectRuntimeData: { getEffectRuntime: id => read('effectData')[id] } };
    /** 实际角色养成系统。 */
    const { HeroDataSystem } = h.loadSource('assets/script/game/entity/hero/heroDataSystem.ts', app);
    /** 当前角色实例。 */
    const heroes = new HeroDataSystem(user, { getHeroRuntime: id => read('heroData')[id] });
    return { equipment, talent, user, heroes };
}

/** 使用合法强化调用创建穿戴物，不篡改实例等级。 */
function equip(world, id, level = 1) {
    /** 本次新建装备。 */
    const item = world.equipment.addItem(id)[0];
    for (let current = 1; current < level; current++) world.equipment.enhance(item.uid, Number.MAX_SAFE_INTEGER, () => {});
    world.equipment.equip(2, item.uid);
    return item.uid;
}

test('裸装零战力、初始白武二百，评分放大不改变真实攻击', () => {
    /** 正式角色环境。 */
    const world = createHero();
    assert.equal(world.heroes.getHeroPower(2).totalPower, 0);
    assert.equal(world.heroes.getHeroPreviewAttributes(2).attack, 360);
    equip(world, 30001);
    assert.equal(world.heroes.getHeroPower(2).totalPower, 200);
    assert.equal(world.equipment.getPower(world.equipment.getSlotInstances(2)[3].uid).totalPower, 200);
    assert.equal(world.heroes.getHeroPreviewAttributes(2).attack, 400);
    world.talent.restore(1);
    assert.equal(world.heroes.getHeroPower(2).totalPower, 220);
    assert.equal(world.heroes.getHeroPreviewAttributes(2).attack, 404);
});

test('战力排除山野套装，头衣两件六百三、三件七百三，真实护甲保留套装', () => {
    /** 当前角色和同套白装。 */
    const world = createHero();
    equip(world, 30001); equip(world, 601); equip(world, 617);
    assert.equal(world.heroes.getHeroPower(2).totalPower, 630);
    assert.equal(world.heroes.getHeroPreviewAttributes(2).powerAttributes.armor, 143);
    equip(world, 633);
    assert.equal(world.heroes.getHeroPower(2).totalPower, 730);
    for (const item of world.equipment.getSlotInstances(2)) if (item !== null) world.equipment.enhance(item.uid, 99999, () => {});
    assert.equal(world.heroes.getHeroPower(2).totalPower, 1160);
    assert.equal(world.heroes.getHeroPreviewAttributes(2).attack, 402);
    /** 原先抬高白装战力的走阴暴击套，实际暴击保留而评分排除。 */
    const shaman = createHero();
    for (const id of [30001, 604, 620, 636]) equip(shaman, id);
    assert.equal(shaman.heroes.getHeroPower(2).totalPower, 730);
    assert.equal(shaman.heroes.getHeroPreviewAttributes(2).powerAttributes.critRate, 28);
});

test('当前满养成仍按实际属性评分，不伪造八万战力或重复累计武器', () => {
    /** 满养成参考角色。 */
    const world = createHero();
    world.talent.restore(100);
    world.user.heroList[0].outGameLevel = 5;
    equip(world, 30011, 10);
    for (const type of ['head', 'clothing', 'legs', 'necklace', 'amulet']) {
        /** 当前品质对应的真实装备。 */
        const id = Number(Object.keys(read('equipmentData')).find(key => read('equipmentData')[key].itemType === type && read('equipmentData')[key].grade === 5));
        equip(world, id, 25);
    }
    assert.equal(world.heroes.getHeroPower(2).totalPower, 32700);
    assert.equal(world.heroes.getHeroPreviewAttributes(2).attack, 744);
    assert.equal(read('mapData')[200].recommendedPower, 80000);
    /** 基准满级绿装按新暴击权重评分，真实暴击属性保持原值。 */
    const green = createHero();
    for (const id of [30011, 605, 621, 637, 669, 685]) equip(green, id, 10);
    assert.equal(green.heroes.getHeroPower(2).totalPower, 7760);
    assert.equal(green.equipment.getPower(green.equipment.getSlotInstances(2)[4].uid).totalPower, 1200);
    assert.equal(green.equipment.getPower(green.equipment.getSlotInstances(2)[5].uid).totalPower, 1500);
    assert.equal(green.heroes.getHeroPreviewAttributes(2).powerAttributes.critRate, 26);
    assert.equal(green.heroes.getHeroPreviewAttributes(2).displayAttributes.critDamage, 70);
});

test('战力差二百为生命两倍攻击一点五倍，差四百封顶；达标不修正', () => {
    assert.deepEqual(buildCombatPowerCorrection(200, 200), { health: 1, attack: 1 });
    assert.deepEqual(buildCombatPowerCorrection(200, 500), { health: 1, attack: 1 });
    assert.deepEqual(buildCombatPowerCorrection(700, 600), { health: 1.5, attack: 1.25 });
    assert.deepEqual(buildCombatPowerCorrection(700, 500), { health: 2, attack: 1.5 });
    assert.deepEqual(buildCombatPowerCorrection(700, 300), { health: 3, attack: 2 });
    assert.deepEqual(buildCombatPowerCorrection(80000, 0), { health: 3, attack: 2 });
    for (const value of [NaN, Infinity, -1]) assert.throws(() => buildCombatPowerCorrection(200, value), /非负有限/);
    /** 正常下半场再乘一点五，不影响经验、移速和护甲。 */
    const half = Object.freeze({ health: 1.5, attack: 1.5, armor: 2, speed: 1, experience: 1.15 });
    assert.deepEqual(applyCombatPowerCorrection(half, buildCombatPowerCorrection(700, 300)),
        { health: 4.5, attack: 3, armor: 2, speed: 1, experience: 1.15 });
    assert.equal(half.health, 1.5);
});

test('修正在刷怪初始化只读取一次局外战力，局内换装不追涨，保存倍率不重叠', async () => {
    /** 用同一组基准模拟九个预合成倍率字段。 */
    const runtime = { mapId: 2, recommendedPower: 700, enemyMaxCount: 250, plannedDuration: 300, waveList: Array(10) };
    for (const key of ['firstHalfScaling', 'firstHalfEliteScaling', 'firstHalfBossScaling']) runtime[key] = BASE_ENEMY_SPAWN_SCALING;
    for (const key of ['secondHalfScaling', 'secondHalfNormalScaling', 'secondHalfClusterScaling', 'secondHalfClusterWolfScaling', 'secondHalfEliteScaling', 'secondHalfBossScaling']) {
        runtime[key] = Object.freeze({ health: 1.5, attack: 1.5, armor: 1, speed: 1, experience: 1.15 });
    }
    /** 角色战力调用计数和后续局内变化。 */
    let calls = 0, power = 200;
    /** 开局必要应用接口。 */
    const app = { userModel: { useHeroId: 2 }, heroDataSystem: { getHeroPower: () => { calls++; return { totalPower: power }; } },
        dataConfig: { getTable: read }, combatData: { battleMode: 'normal', battleTimeSystem: { elapsedSeconds: 0 },
            heroData: { node: { getChildByName: () => ({ getComponent: () => ({}) }) } } } };
    /** 提取真实开局和出生选择方法。 */
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['initSpawnSystems', 'isFirstHalf', 'getSpawnScaling'], {
        app, Camera: class {}, EnemySpawnData: class { initUI() {} getCurrentStageRuntime() { return runtime; } },
        BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, BASE_ENEMY_SPAWN_SCALING, buildCombatPowerCorrection, applyCombatPowerCorrection,
    }, true);
    /** 完成必要异步准备。 */
    const spawn = Object.assign(new Spawn(), { nextWaveIndex: 1, async loadObjectPool() {}, resetWaveState() {} });
    await spawn.initSpawnSystems({ mapId: 2 });
    assert.equal(calls, 1);
    assert.equal(spawn.getSpawnScaling('enemy').health, 3);
    power = 80000;
    assert.equal(spawn.getSpawnScaling('enemy').health, 3);
    assert.equal(calls, 1);
    spawn.nextWaveIndex = 6;
    assert.equal(spawn.getSpawnScaling('boss').health, 4.5);
    assert.equal(spawn.getSpawnScaling('boss').attack, 3);
    /** 实际单位初始化优先使用保存的出生倍率。 */
    const Unit = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { app }, true);
    app.combatData.enemySpawnSystems = spawn;
    /** 已保存单位的倍率不能再乘当前开局修正。 */
    const restored = new Unit().buildSpawnData({ unitType: 'enemy', battleEnemyId: 110, health: 550, attack: 140,
        armor: 0, speed: 85, experienceDropMultiplier: 1, spawnScaling: BASE_ENEMY_SPAWN_SCALING });
    assert.equal(restored.health, 550);
    assert.equal(restored.attack, 140);
});

test('普通宝箱和精英饰品精确百分之二、首领精确百分之三，品质不被部位条件改变', () => {
    /** 第一关装备均为白色。 */
    const data = new TreasureBoxRewardData(read('mapData')[1], read('globalDropData'), read('equipmentData'), () => {});
    for (const [source, expected] of [['chest', 20], ['elite', 20], ['boss', 30]]) {
        /** 均匀覆盖千分位概率分箱，不靠随机统计近似断言。 */
        let accessories = 0;
        for (let sample = 0; sample < 1000; sample++) {
            /** 先品质，再饰品条件概率，最后具体装备。 */
            const values = [0.999999, (sample + 0.5) / 1000, 0.5];
            const reward = data.rollEquipmentReward(() => values.shift(), source);
            /** 真实装备配置。 */
            const row = read('equipmentData')[reward.equipmentId];
            assert.equal(row.grade, 1);
            assert.notEqual(row.systemOnly, true);
            if (row.itemType === 'necklace' || row.itemType === 'amulet') accessories++;
            else assert.ok(['head', 'clothing', 'legs', 'weapon'].includes(row.itemType));
            assert.equal(values.length, 0);
        }
        assert.equal(accessories, expected);
    }
    for (const [boss, expected] of [[false, 30], [true, 100]]) {
        /** 覆盖全部百分位分箱，命中只能一件，未命中为零件。 */
        const counts = Array.from({ length: 100 }, (_, index) => data.rollMonsterEquipmentCount(boss, () => (index + 0.5) / 100));
        assert.ok(counts.every(count => count === 0 || count === 1));
        assert.equal(counts.reduce((sum, count) => sum + count, 0), expected);
    }
    /** 第五关起采用削减后的直接掉装率，前四关保留新手供应。 */
    const afterBeginner = new TreasureBoxRewardData(read('mapData')[5], read('globalDropData'), read('equipmentData'), () => {});
    for (const [boss, expected] of [[false, 20], [true, 30]]) {
        /** 均匀覆盖第五关开始采用的新概率。 */
        const counts = Array.from({ length: 100 }, (_, index) => afterBeginner.rollMonsterEquipmentCount(boss, () => (index + 0.5) / 100));
        assert.equal(counts.reduce((sum, count) => sum + count, 0), expected);
    }
});

test('全部二百关指标和半场倍率同步，第一关白武达标且普通符箓需要两枚', () => {
    /** 当前运行与导表目录的配置。 */
    const maps = read('mapData'), drops = read('globalDropData');
    for (let stage = 1; stage <= 200; stage++) {
        /** 正式导表产物。 */
        const source = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../配置表_程序/gameConfig/mapData.json'), 'utf8'))[stage];
        assert.equal(maps[stage].recommendedPower, source.recommendedPower);
        assert.ok(Number.isSafeInteger(maps[stage].recommendedPower));
        for (const key of ['normalAttributeMultiplier', 'eliteAttributeMultiplier', 'bossAttributeMultiplier', 'secondHalfMultiplier',
            'secondHalfEliteMultiplier', 'secondHalfBossMultiplier', 'secondHalfClusterWolfMultiplier']) assert.deepEqual(maps[stage][key], source[key]);
        assert.deepEqual(maps[stage].secondHalfMultiplier.slice(0, 2), [1.5, 1.5]);
        if (stage > 10) assert.equal(maps[stage].recommendedPower, stage * 400);
        if (stage > 11) assert.equal(maps[stage].recommendedPower - maps[stage - 1].recommendedPower, 400);
    }
    assert.deepEqual([1, 2, 3, 4].map(stage => maps[stage].recommendedPower), [200, 700, 800, 1200]);
    assert.deepEqual(Array.from({ length: 10 }, (_, index) => maps[index + 1].recommendedPower), [200, 700, 800, 1200, 1700, 2100, 2600, 3000, 3000, 4100]);
    assert.equal(maps[11].recommendedPower, 4400);
    assert.equal(maps[50].recommendedPower, 20000);
    assert.equal(maps[150].recommendedPower, 60000);
    assert.equal(maps[100].recommendedPower, 40000);
    assert.equal(maps[200].recommendedPower, 80000);
    /** 实际初始化的蜘蛛生命，配置为六位有效数字，允许微小舍入。 */
    const hp = 550 * maps[1].globalMultiplier * maps[1].normalAttributeMultiplier[0];
    assert.ok(Math.abs(hp - 680) < 0.01);
    assert.equal(Math.ceil(hp / (400 * 0.85)), 2);
    assert.deepEqual(buildCombatPowerCorrection(maps[1].recommendedPower, 200), { health: 1, attack: 1 });
    for (const [id, row] of Object.entries(drops)) {
        assert.equal(row.eliteAccessoryChance, 2);
        assert.equal(row.bossAccessoryChance, 3);
        assert.equal(row.eliteEquipmentChance, Number(id) < 5 ? 30 : 20);
        assert.equal(row.bossEquipmentChance, Number(id) === 1 ? 100 : Number(id) < 5 ? 50 : 30);
    }
});

test('胜利精英的装备来源跨存档保留，开箱仍使用精英饰品概率', () => {
    /** 开箱所需应用依赖。 */
    const app = { combatData: { battleSpatialHashSystem: { unregister() {} } }, taskSystem: { recordTaskProgressByAdd() {} } };
    /** 执行实际保存、恢复和开箱方法。 */
    const Box = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts',
        ['spawnDroppedBox', 'addExtraBoxRecord', 'getSaveData', 'restoreSaveData', 'pickupBox'],
        { app, BattleSpatialHashChannel: { TREASURE_BOX: 1 } }, true);
    /** 未加载地块的掉落只保存记录。 */
    const create = () => Object.assign(new Box(), { _chunkRollMap: new Map(), _extraBoxMap: new Map(),
        _extraBoxesByChunk: new Map(), _openedChunkSet: new Set(), _runtimeByBox: new Map(), _targetLootByBoxId: new Map(), _nextExtraBoxId: 1,
        locationRevision: 0, _pendingBossBoxRewards: 0, removeChunkBox() {},
        _streamingWorld: { worldToChunk: () => ({ x: 0, y: 0 }), getLoadedChunkInstanceId: () => null } });
    /** 胜利精英参与首领收取，但真实掉落来源仍为精英。 */
    const original = create();
    original.spawnDroppedBox({ x: 1, y: 2, z: 0 }, true, undefined, 'elite');
    /** 模拟完整序列化，避免依赖共享对象。 */
    const saved = JSON.parse(JSON.stringify(original.getSaveData()));
    const restored = create();
    restored.restoreSaveData(saved);
    assert.equal(restored.getSaveData()[0].equipmentSource, 'elite');
    /** 捕获实际奖励入口收到的来源。 */
    const sources = [];
    restored._rewardData = { rollReward: (random, starting, boss, source) => { sources.push(source); return [{ kind: 'equipment', equipmentId: 601 }]; } };
    restored.spawnRewardDrop = async () => {};
    /** 测试只替换实体表现，不替换奖励选择。 */
    const box = { pickup() {} };
    restored._runtimeByBox.set(box, { ...restored.getSaveData()[0], extraBoxId: 1, worldPosition: {} });
    restored.pickupBox(box);
    assert.deepEqual(sources, ['elite']);
    assert.throws(() => create().restoreSaveData([{ ...saved[0], equipmentSource: 'invalid' }]), /追加宝箱存档非法/);
});

test('选关面板展示配置推荐值，切换关卡立即同步', () => {
    /** 当前选关配置入口。 */
    const app = { dataConfig: { getTable: read }, userModel: { useHeroId: 2, hasClearedMap: () => false },
        heroDataSystem: { getHeroPower: () => ({ totalPower: 40000 }) } };
    /** 提取正式选择方法，界面仅提供固定节点结构。 */
    const Prep = extractClass('assets/script/game/window/battlePrepWindow.ts', ['selectLevel'],
        { app, Label: class {}, Color: class { constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); } } }, true);
    /** 标题和推荐值标签。 */
    const title = { string: '' }, power = { string: '' };
    /** 最小固定节点，与预制体的combat/num对应。 */
    const node = label => ({ getChildByName: () => ({ getComponent: () => label }) });
    const prep = Object.assign(new Prep(), { _levelViews: new Map(), views: { titleBg: node(title), combat: node(power), through: {} }, updatePhysicalCost() {}, async updateDropGrades() {} });
    for (const [stage, expected] of [[1, '200'], [100, '40000'], [200, '80000']]) {
        prep.selectLevel(stage, { getChildByName: () => ({ active: false }) });
        assert.equal(power.string, expected);
        assert.equal(title.string, read('mapData')[stage].name);
        assert.equal(power.color.g, stage <= 100 ? 204 : 0);
    }
});
