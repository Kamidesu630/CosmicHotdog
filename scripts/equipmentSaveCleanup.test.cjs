/** 测试入口与断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 加载正式装备模块并提取局内存档方法 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式装备存档类 */
const { EquipmentData } = load('assets/script/model/equipmentData.ts');
/** 当前有效装备配置 */
const table = { '601': { key: 'head', name: '头部装备', desc: '测试装备', itemType: 'head', itemPath: 'item/head',
    grade: 1, initEnhanceLevel: 1, effectKey: 'maxHp', effectValue: [30] },
    '616': { key: 'weapon', name: '武器', desc: '测试武器', itemType: 'weapon', itemPath: 'item/weapon',
        grade: 1, initEnhanceLevel: 1, effectKey: 'attack', effectValue: [3] } };

test('阴司降为绿色后旧超限等级迁移为10级，保留普通装备及穿戴位置', () => {
    /** 使用当前配置验证迁移后的实例确实可读取，避免只检查存档表面值。 */
    const data = new EquipmentData(() => readConfig('equipmentData'), () => {},
        grade => readConfig('equipmentGrowthData')[grade], () => ({ totalPower: 0 }));
    data.restore({ version: 2, nextUid: 7, warehouse: [
        { uid: 1, itemId: 40002, enhanceLevel: 11 },
        { uid: 2, itemId: 40003, enhanceLevel: 10 },
        { uid: 3, itemId: 40004, enhanceLevel: 1 },
        { uid: 4, itemId: 40005, enhanceLevel: 19 },
        { uid: 5, itemId: 645, enhanceLevel: 20 },
    ], heroes: { '1': [{ uid: 6, itemId: 40001, enhanceLevel: 20 }, null, null, null, null, null] } });
    assert.deepEqual(data.getWarehouseInstances().map(item => [item.uid, item.itemId, item.enhanceLevel]),
        [[1, 40002, 10], [2, 40003, 10], [3, 40004, 1], [4, 40005, 10], [5, 645, 20]]);
    assert.deepEqual(data.getSlotInstances(1)[0], { uid: 6, itemId: 40001, enhanceLevel: 10 });
    assert.equal(data.snapshot().nextUid, 7);
    /** 重复加载不会再次改动合法等级或普通装备。 */
    const snapshot = data.snapshot();
    data.restore(snapshot);
    assert.deepEqual(data.snapshot(), snapshot);
});

test('旧编号存档清理仓库和角色装备槽，保留有效装备并保存一次', () => {
    /** 触发保存的次数 */
    let saves = 0;
    /** 正式装备数据实例 */
    const data = new EquipmentData(() => table, () => saves++, () => ({ maxLevel: 5 }), () => ({ totalPower: 0 }));
    data.restore({ warehouse: [507, 601], heroes: { '1': [601, 0, 0, 522, 0, 0] } });
    assert.deepEqual(data.warehouse, [601]);
    assert.deepEqual(data.getSlots(1), [601, 0, 0, 0, 0, 0]);
    assert.equal(saves, 1);
    data.getSlots(1); data.warehouse;
    assert.equal(saves, 1);
    assert.ok(data.snapshot().warehouse.every(item => item.itemId === 601));
});

test('实例存档只删除缺失装备，保留有效实例编号、强化等级和下次编号', () => {
    /** 正式装备数据实例 */
    const data = new EquipmentData(() => table, () => {}, () => ({ maxLevel: 5 }), () => ({ totalPower: 0 }));
    data.restore({ version: 2, nextUid: 10, warehouse: [
        { uid: 1, itemId: 507, enhanceLevel: 2 }, { uid: 2, itemId: 601, enhanceLevel: 3 },
    ], heroes: { '1': [null, null, null, { uid: 3, itemId: 616, enhanceLevel: 4 }, { uid: 4, itemId: 522, enhanceLevel: 1 }, null] } });
    assert.deepEqual(data.getWarehouseInstances(), [{ uid: 2, itemId: 601, enhanceLevel: 3 }]);
    assert.deepEqual(data.getSlotInstances(1)[3], { uid: 3, itemId: 616, enhanceLevel: 4 });
    assert.equal(data.getSlotInstances(1)[4], null);
    assert.equal(data.snapshot().nextUid, 10);
    assert.throws(() => data.addItem(522), /装备编号或类型非法/);
});

test('局内暂存背包仅删除配置缺失装备，保留有效装备与体力', () => {
    /** 正式局内背包校验方法 */
    const Combat = extractClass('assets/script/model/combatData.ts', ['validateBattleBackpack'], {
        app: { dataConfig: { getTable: name => name === 'equipmentData' ? table : { '505': {} } },
            userModel: { equipment: { getRow: id => table[String(id)], validateBaseValues() {} } } },
    });
    /** 外部续关存档中的暂存背包 */
    const items = [{ itemId: 522, count: 1, enhanceLevel: 1 }, { itemId: 616, count: 1, enhanceLevel: 1 }, { itemId: 505, count: 3 }];
    new Combat().validateBattleBackpack(items);
    assert.deepEqual(items, [{ itemId: 616, count: 1, enhanceLevel: 1 }, { itemId: 505, count: 3 }]);
    assert.throws(() => new Combat().validateBattleBackpack([{ itemId: -1, count: 1, enhanceLevel: 1 }]), /条目非法/);
});
