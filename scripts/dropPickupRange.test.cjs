/** 拾取范围行为验证，直接执行正式拾取方法 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

test('招魂铃仅扩大经验吸收范围，勾玉、血包和其他物品保持近身拾取', () => {
    /** 使用同一批远近掉落物比较角色吸收范围改变前后 */
    const drops = ['exp', 'jade', 'heal', 'equipment'].flatMap((itemType, index) => [75, 150].map(distance => ({
        itemId: index, itemType, worldPosition: { x: distance }, isPicking: false,
        dropItem: { equipmentItemId: itemType === 'equipment' ? 645 : 0 },
    })));
    /** 实际触发拾取的掉落物 */
    const picked = [];
    /** 当前角色属性与物品类型入口 */
    const app = { gameRulesConfig: readConfig('gameRules')[1], commonModel: { gameStatus: true }, combatData: { heroData: { node: {}, stats: { pickupRadius: 100 } } },
        itemRuntimeData: { getItemRuntime: itemId => {
            assert.notEqual(itemId, 3, '装备不能查询普通物品运行时');
            return { itemType: ['exp', 'jade', 'heal'][itemId] };
        } } };
    /** 提取正式拾取及经验分类方法 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts',
        ['tryPickupNearbyByHero', 'isExpDrop'], { app,
            Vec3: { distance: (left, right) => Math.abs(left.x - right.x) }, BattleSpatialHashChannel: { DROP: 'drop' } }, true);
    /** 以固定空间候选驱动正式拾取流程 */
    const registry = Object.assign(new Registry(), {
        _heroWorldPosition: { x: 0, set(value) { this.x = value.x; } }, _pickupCandidateDropList: drops,
        _battleSpatialHashSystem: { queryWorldBounds() {} }, pickupDrop: drop => picked.push(drop),
        _treasureBoxSystem: { tryPickupNearby() {} }, treasureLocation: { tick() {} },
    });
    registry.tryPickupNearbyByHero(app.combatData.heroData.node, { x: 0 });
    assert.equal(picked.length, 4);
    assert.ok(picked.every(drop => drop.worldPosition.x === 75));
    picked.length = 0;
    app.combatData.heroData.stats.pickupRadius = 200;
    registry.tryPickupNearbyByHero(app.combatData.heroData.node, { x: 0 });
    assert.equal(picked.length, 5);
    assert.deepEqual(picked.filter(drop => drop.worldPosition.x === 150).map(drop => drop.itemType), ['exp']);
});

test('经验磁吸跳过宝箱装备，包含尚未落地和已经落地的装备', () => {
    /** 普通经验可查询物品运行时，装备编号必须走独立流程 */
    const app = { combatData: { heroData: { node: {} } }, itemRuntimeData: {
        getItemRuntime(itemId) {
            assert.equal(itemId, 502, '装备不能查询普通物品运行时');
            return { itemType: 'exp' };
        },
    } };
    /** 已落地和待落地分别记录经验的磁吸行为 */
    const picked = [];
    const finished = [];
    /** 宝箱经验与装备共用掉落表现，但保留各自的类型 */
    const drops = [502, 645].map(itemId => ({ itemId,
        dropItem: { equipmentItemId: itemId === 645 ? 645 : 0,
            rewardPayload: { itemId, source: 'chest' },
            finishPendingSpawn() { finished.push(itemId); } },
    }));
    /** 执行正式经验磁吸入口及待落地筛选 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts',
        ['pickupAllExperienceByHero', 'finishPendingDrops', 'isExpDrop'], { app }, true);
    /** 只隔离奖励账本与拾取动画，类型判定使用正式代码 */
    const registry = Object.assign(new Registry(), {
        _pendingSpawnDrops: new Set(drops.map(drop => drop.dropItem)),
        _dropMap: new Map(drops.map(drop => [drop.itemId, drop])),
        collectReservedRewards() {}, collectLogicalRewards() {},
        pickupDrop(drop) { picked.push(drop.itemId); },
    });
    registry.pickupAllExperienceByHero();
    assert.deepEqual(finished, [502]);
    assert.deepEqual(picked, [502]);
    assert.equal(registry._isPickingAllExperience, false);
});
