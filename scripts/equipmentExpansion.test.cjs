'use strict';
/** 行为断言、项目配置与正式源码加载入口。 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
const { resolveEquipmentSets } = loadSource('assets/script/model/equipmentSetRuntime.ts');
const { TreasureBoxRewardData } = loadSource('assets/script/game/battle/systems/treasureBoxRewardData.ts');
/** 正式装备、套装、成长及本次扩展编号。 */
const items = readConfig('equipmentData');
const sets = readConfig('equipmentSetData');
const growth = readConfig('equipmentGrowthData');
const expandedIds = Object.keys(items).map(Number).filter(id => id >= 41001 && id <= 42015);
/** 使用真实装备服务，不替换穿戴和套装统计逻辑。 */
function createEquipment() {
    return new EquipmentData(() => items, () => {}, grade => growth[grade], calculatePower);
}

test('新增十一套五部位装备均可穿戴、强化，同品质达到2/4/5件才激活对应档位', () => {
    assert.equal(expandedIds.length, 55);
    for (const setId of Array.from({ length: 11 }, (_, index) => index + 18)) {
        /** 当前套装五件装备及独立穿戴状态。 */
        const row = sets[setId];
        const ids = expandedIds.filter(id => items[id].setKey === row.setKey);
        const equipment = createEquipment();
        assert.equal(ids.length, 5);
        assert.equal(new Set(ids.map(id => items[id].itemType)).size, 5);
        for (const [index, id] of ids.entries()) {
            /** 发放后使用正式穿戴接口，核对成长与激活件数。 */
            const item = equipment.addItem(id)[0];
            assert.equal(items[id].systemOnly, undefined);
            assert.equal(items[id].growthRates, undefined);
            /** 高品质初始属性应高于同基值前品质满级 */
            const previous = growth[items[id].grade - 1];
            const expectedValue = items[id].effectValue[0] * previous.attributeRate * Math.pow(1 + previous.enhanceRate, previous.maxLevel - 1) * 1.05;
            assert.equal(equipment.getAttributes(item.uid)[0].key, items[id].effectKey);
            assert.ok(Math.abs(equipment.getAttributes(item.uid)[0].value - expectedValue) < 1e-7);
            equipment.equip(1, item.uid);
            assert.deepEqual(resolveEquipmentSets(equipment, 1, sets).map(set => [set.row.setKey, set.count]),
                index === 0 ? [] : [[row.setKey, index + 1]]);
            /** 满套后的真实强化预览必须能提交，并保留穿戴状态。 */
            if (index === 4) {
                const preview = equipment.getEnhancePreview(item.uid);
                assert.equal(equipment.enhance(item.uid, 1e9, () => {}), 'SUCCESS');
                assert.deepEqual(equipment.getAttributes(item.uid), preview.attributes);
            }
        }
    }
});

test('阴司赠送绿保持专属成长且不与蓝紫橙混穿凑套装', () => {
    /** 五部位混穿，只有两件蓝装构成同品质二件套。 */
    const equipment = createEquipment();
    for (const id of [40001, 42002, 42003, 42009, 42015]) equipment.equip(1, equipment.addItem(id)[0].uid);
    assert.deepEqual(resolveEquipmentSets(equipment, 1, sets).map(set => [set.row.setKey, set.count]),
        [['underworldBlue', 2]]);
    for (const id of [40001, 40002, 40003, 40004, 40005]) {
        assert.equal(items[id].grade, 2);
        assert.equal(items[id].systemOnly, true);
        assert.deepEqual(items[id].growthRates, [1.24, 0.05]);
    }
    assert.equal(Object.values(items).some(row => row.setKey === 'underworldGreen'), false);
});

test('新增普通防具均进入宝箱候选和两类商城装备池，赠送阴司继续排除', () => {
    /** 第200关允许全品质掉落，用正式奖励服务检查候选。 */
    const data = new TreasureBoxRewardData(readConfig('mapData')[200], readConfig('globalDropData'), items, () => {});
    const candidates = new Set(data.getEquipmentIds());
    const goods = Object.values(readConfig('shopGoodsPoolData'));
    for (const id of expandedIds) {
        assert.equal(candidates.has(id), true);
        for (const poolId of [100, 300]) {
            const entries = goods.filter(row => row.enabled === 1 && row.poolId === poolId && row.itemId === id);
            assert.equal(entries.length, 1);
            assert.ok(entries[0].weight > 0);
        }
    }
    for (const id of [40001, 40002, 40003, 40004, 40005]) {
        assert.equal(candidates.has(id), false);
        assert.equal(goods.some(row => row.enabled === 1 && row.itemId === id), false);
    }
});
