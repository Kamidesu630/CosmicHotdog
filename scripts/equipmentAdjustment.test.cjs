'use strict';
/** 正式源码加载、行为断言与测试入口。 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 实际装备模型与正式品质成长。 */
const { EquipmentData } = load('assets/script/model/equipmentData.ts');
const growth = readConfig('equipmentGrowthData');
/** 使用攻击十点、生命一百点检验独立随机与取整。 */
const rows = { 1: { key: 'test', name: '测试武器', desc: '随机属性测试', itemType: 'weapon',
    itemPath: 'item/test', grade: 1, initEnhanceLevel: 1, effectKey: ['attack', 'maxHp'], effectValue: [10, 100] } };
/** 新建真实模型，评分直接累计属性以便核对。 */
function createEquipment() {
    return new EquipmentData(() => rows, () => {}, grade => growth[grade], attributes => ({
        totalPower: Object.values(attributes).reduce((sum, value) => sum + value, 0), specialEffectPower: 0,
        attributePower: Object.values(attributes).reduce((sum, value) => sum + value, 0), breakdown: { ...attributes },
    }));
}

test('怪物装备逐属性随机取整，覆盖七成、基准与一百三十个百分点', () => {
    /** 正式装备数据。 */
    const data = createEquipment();
    for (const [roll, expected] of [[0, [7, 70]], [0.5, [9, 85]], [Math.SQRT1_2, [10, 100]], [0.999999, [13, 130]]]) {
        assert.deepEqual(data.rollReward(1, 'monster', () => roll).baseValues, expected);
    }
    /** 两项属性分别抽取，不共用同一个随机值。 */
    const rolls = [0, 0.999999];
    assert.deepEqual(data.rollReward(1, 'monster', () => rolls.shift()).baseValues, [7, 130]);
});

test('局内装备偏向低值，高于基准的怪物装备少于三成，商店保持均匀随机', () => {
    /** 正式装备数据。 */
    const data = createEquipment();
    assert.deepEqual(data.rollReward(1, 'chest', () => 0.5).baseValues, [11, 108]);
    assert.deepEqual(data.rollReward(1, 'shop', () => 0.5).baseValues, [12, 115]);
    /** 等宽属性区间的命中数量，由低值到高值排列。 */
    const counts = [0, 0, 0];
    /** 高于基准的装备数量，使用实际取整结果统计。 */
    let aboveBaseline = 0;
    for (let index = 0; index < 10000; index++) {
        /** 均匀遍历随机输入，避免概率测试偶发失败。 */
        const value = data.rollReward(1, 'monster', () => (index + 0.5) / 10000).baseValues[1];
        counts[value < 90 ? 0 : value < 110 ? 1 : 2]++;
        if (value > 100) aboveBaseline++;
    }
    assert.ok(counts[0] > counts[1] && counts[1] > counts[2]);
    assert.ok(aboveBaseline > 2800 && aboveBaseline < 3000);
});

test('商店与地图宝箱不低于基准，系统赠品沿用基准', () => {
    /** 正式装备数据。 */
    const data = createEquipment();
    for (const source of ['shop', 'chest']) {
        assert.deepEqual(data.rollReward(1, source, () => 0).baseValues, [10, 100]);
        assert.deepEqual(data.rollReward(1, source, () => 0.999999).baseValues, [13, 130]);
    }
    assert.deepEqual(data.rollReward(1, 'reward', () => { throw new Error('赠品不应抽取'); }).baseValues, [10, 100]);
    /** 商店实际购买入口应显式选择商店属性区间。 */
    const app = { dataConfig: { getTable: () => rows }, notification: { emit() {} },
        taskSystem: { recordTaskProgressByAdd() {} } };
    const User = extractClass('assets/script/model/userModel.ts', ['purchaseDailyShopGoods'],
        { app, AppEventType: { GAME_UPDATE_GOLD: 'gold' } }, true);
    const user = new User();
    Object.assign(user, { _gold: 100, equipment: data, reportIaaItemChange() {}, requestItemCloudSave() {} });
    user.purchaseDailyShopGoods(1, 10, 5);
    assert.equal(user._gold, 95);
    for (const item of data.getWarehouseInstances()) assert.ok(item.baseValues[0] >= 10 && item.baseValues[1] >= 100);
});

test('随机属性经过穿脱、强化、保存恢复保持一致，预览与战力共用实际属性', () => {
    /** 本次怪物掉落的低属性装备。 */
    const data = createEquipment();
    const reward = data.rollReward(1, 'monster', () => 0);
    data.addRewardItems([reward]);
    const item = data.getWarehouseInstances()[0];
    assert.deepEqual(item.baseValues, [7, 70]);
    data.equip(1, item.uid);
    const preview = data.getEnhancePreview(item.uid);
    assert.equal(data.enhance(item.uid, 100000, () => {}), 'SUCCESS');
    assert.deepEqual(data.getAttributes(item.uid), preview.attributes);
    data.unequip(1, item.uid);
    const restored = createEquipment();
    restored.restore(data.snapshot());
    assert.deepEqual(restored.getAttributes(item.uid), preview.attributes);
    assert.deepEqual(restored.getPower(item.uid), preview.power);
    /** 外部副本不得篡改正式初始属性。 */
    item.baseValues[0] = 999;
    reward.baseValues[0] = 888;
    assert.deepEqual(data.getInstance(item.uid).baseValues, [7, 70]);
});

test('旧装备存档保持原属性，不重新抽取；损坏属性显式报错', () => {
    /** 没有新增字段的旧版实例。 */
    const data = createEquipment();
    data.restore({ version: 2, nextUid: 2, warehouse: [{ uid: 1, itemId: 1, enhanceLevel: 1 }], heroes: {} });
    assert.deepEqual(data.getAttributes(1), [{ key: 'attack', value: 10 }, { key: 'maxHp', value: 100 }]);
    assert.throws(() => data.addRewardItems([{ itemId: 1, enhanceLevel: 1, baseValues: [1] }]), /初始属性非法/);
    assert.throws(() => data.restore({ version: 2, nextUid: 2, warehouse: [
        { uid: 1, itemId: 1, enhanceLevel: 1, baseValues: [NaN, 1] }], heroes: {} }), /初始属性非法/);
});

test('拾取数值经过背包快照、续关、胜利入库不重抽且不重复发放', () => {
    /** 正式装备服务与战斗数据依赖。 */
    const equipment = createEquipment();
    const app = { userModel: { equipment, useHeroId: 1 }, notification: { emit() {} }, dataConfig: { getTable: name => name === 'equipmentData' ? rows : {} } };
    const Combat = extractClass('assets/script/model/combatData.ts', ['beginBattleEquipment', 'battleEquipment', 'addBattleEquipment', 'validateBattleBackpack',
        'getBattleBackpackSaveData', 'copyBackpackItem', 'restoreBattleBackpack', 'settleBattleBackpack'], { app, AppEventType: {} }, true);
    const first = new Combat();
    Object.assign(first, { _battleBackpack: [], _battleBackpackStackMap: new Map(), _hasBattleBackpackSettled: false });
    first.beginBattleEquipment();
    const picked = first.addBattleEquipment(1, 3, 'monster');
    const snapshot = first.battleEquipment.snapshot();
    assert.deepEqual(snapshot.warehouse.map(item => item.baseValues), picked.map(item => item.baseValues));
    picked[0].baseValues[0] = 999;
    assert.notEqual(snapshot.warehouse[0].baseValues[0], 999);
    const resumed = new Combat();
    Object.assign(resumed, { _battleBackpack: [], _battleBackpackStackMap: new Map(), _hasBattleBackpackSettled: false });
    resumed.beginBattleEquipment(snapshot);
    resumed.restoreBattleBackpack([]);
    snapshot.warehouse[0].baseValues[0] = 888;
    assert.notEqual(resumed.battleEquipment.getWarehouseInstances()[0].baseValues[0], 888);
    const expected = resumed.battleEquipment.getWarehouseInstances().map(item => item.baseValues);
    resumed.settleBattleBackpack();
    resumed.settleBattleBackpack();
    assert.deepEqual(equipment.getWarehouseInstances().map(item => item.baseValues), expected);
});

test('精英三成首领五成直接掉一件，未命中不生成，沿用怪物属性来源', async () => {
    /** 正式散落方法，表现生成替换为计数记录。 */
    const Treasure = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['spawnMonsterEquipment'], {}, true);
    const system = new Treasure();
    const originalRandom = Math.random;
    try {
        for (const [isBoss, roll, count] of [[false, 0.29, 1], [false, 0.3, 0], [true, 0.49, 1], [true, 0.5, 0]]) {
            const drops = [];
            system._rewardData = { rollEquipmentReward: () => ({ kind: 'equipment', equipmentId: 1 }),
                rollMonsterEquipmentCount: boss => Math.random() < (boss ? 0.5 : 0.3) ? 1 : 0 };
            system.spawnRewardDrop = async (reward, position, source) => drops.push({ reward, source });
            Math.random = () => roll;
            await system.spawnMonsterEquipment({}, isBoss);
            assert.equal(drops.length, count);
            assert.ok(drops.every(drop => drop.source === 'monster'));
        }
    } finally { Math.random = originalRandom; }
});

test('真实死亡链仅敌方非召唤精英与首领生成额外装备', () => {
    /** 死亡掉落最小依赖，保留正式方法和位置传递。 */
    const calls = [];
    const app = { combatData: { autoPlay: { beginTargetLoot: () => null }, dropRegistrySystem: {
        spawnMonsterEquipment: async (position, isBoss) => calls.push(isBoss), pickupAllExperienceByHero() {},
    } } };
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['spawnDeathDrops'], { app }, true);
    const stats = new Stats();
    Object.assign(stats, { unitController: { campId: 2, unitType: 'elites', unitData: { dropPoolId: 1 } },
        buildDropResultList: () => [{ itemId: 506, count: 1 }], readExperienceDropMultiplier: () => 1,
        _deathExperienceDropMultiplier: 1, node: { getWorldPosition() {} }, _dropSpawnWorldPosition: { clone: () => ({}) },
        isBossUnit() { return this.unitController.unitType === 'boss'; }, resolveDeathDropItemId: id => id,
    });
    app.itemRuntimeData = { getItemRuntime: () => ({ itemType: 'box' }) };
    app.combatData.dropRegistrySystem.spawnDroppedTreasureBox = () => {};
    for (const type of ['enemy', 'elites', 'boss']) {
        stats.unitController.unitType = type;
        stats.spawnDeathDrops();
    }
    stats.unitController.unitData.summonerUnitId = 10;
    stats.spawnDeathDrops();
    delete stats.unitController.unitData.summonerUnitId;
    stats.unitController.campId = 1;
    stats.spawnDeathDrops();
    assert.deepEqual(calls, [false, true]);
});

test('首领宝箱统一走来源奖励池，不再绕过概率必出装备', () => {
    /** 提取实际开箱流程，验证每关均命中装备抽取入口。 */
    const app = { combatData: { mapId: 1, battleSpatialHashSystem: { unregister() {} } }, taskSystem: { recordTaskProgressByAdd() {} } };
    const Box = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['pickupBox'],
        { app, BattleSpatialHashChannel: { TREASURE_BOX: 1 } }, true);
    const system = new Box();
    let gearRolls = 0;
    let normalRolls = 0;
    Object.assign(system, { _runtimeByBox: new Map(), _extraBoxMap: new Map(), _openedChunkSet: new Set(),
        locationRevision: 0, _pendingBossBoxRewards: 0, removeChunkBox() {},
        _rewardData: { rollEquipmentReward() { gearRolls++; return { kind: 'equipment', equipmentId: 1 }; },
            rollReward() { normalRolls++; return []; } }, spawnRewardDrop: async () => {},
    });
    for (const map of [1, 2, 5, 10, 51, 151]) {
        app.combatData.mapId = map;
        const box = {};
        system._runtimeByBox.set(box, { isBossDrop: true, isMonsterDrop: true, chunkKey: '0,0', worldPosition: {} });
        system.pickupBox(box);
    }
    const ordinary = {};
    system._runtimeByBox.set(ordinary, { isBossDrop: false, isMonsterDrop: false, chunkKey: '0,0', worldPosition: {} });
    system.pickupBox(ordinary);
    assert.equal(gearRolls, 0);
    assert.equal(normalRolls, 7);
});

test('首关与友军不增幅，第二关起生命攻击护甲及技能伤害提高8%，恢复不叠加', () => {
    /** 实际控制器倍率、普通属性倍率及技能伤害方法。 */
    const app = { combatData: { mapId: 1 } };
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['stageAttributeMultiplier'], { app }, true);
    const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['readBaseMultiplier'], {}, true);
    const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts', ['buildScaledSkillDamage'], {}, true);
    const controller = new Controller();
    Object.assign(controller, { campId: 2, baseMultiplier: 2, unitData: { spawnScaling: { attack: 1.5 } } });
    const stats = new Stats();
    stats.unitController = controller;
    const skill = new Skill();
    skill._unitController = controller;
    assert.equal(stats.readBaseMultiplier(), 2);
    assert.equal(skill.buildScaledSkillDamage(100), 300);
    for (const map of [2, 10, 51, 151]) {
        app.combatData.mapId = map;
        assert.equal(stats.readBaseMultiplier(), 2.16);
        assert.equal(stats.readBaseMultiplier(), 2.16);
        assert.equal(skill.buildScaledSkillDamage(100), 324);
        assert.equal(controller.baseMultiplier, 2);
    }
    controller.campId = 1;
    assert.equal(stats.readBaseMultiplier(), 2);
    app.combatData.mapId = 0;
    controller.campId = 2;
    assert.equal(stats.readBaseMultiplier(), 2);
});

test('Boss磁吸只读取怪物勾玉和两类经验，装备不误吸也不进入普通物品读表', () => {
    /** 正式筛选方法无需读配置即可排除新装备来源。 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['isBossMagnetEligible'], {}, true);
    const registry = new Registry();
    for (const itemId of [501, 502, 504]) assert.equal(registry.isBossMagnetEligible({ source: 'monster', itemId }), true);
    for (const itemId of [601, 30031, 506, 20007]) assert.equal(registry.isBossMagnetEligible({ source: 'monster', itemId }), false);
    for (const source of ['map', 'chest']) assert.equal(registry.isBossMagnetEligible({ source, itemId: 501 }), false);
});
