'use strict';
/** 测试入口与行为断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 真实装备、配置和统一战力权重 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 正式实例服务及角色养成展示口径 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');

/** 正式装备和品质成长 */
const rows = readConfig('equipmentData');
const growth = readConfig('equipmentGrowthData');

/** 每次创建独立库存，不替代属性或评分公式 */
function createEquipment(growthTable = growth) {
    return new EquipmentData(() => rows, () => {}, grade => growthTable[grade], calculatePower);
}

/** 只忽略浮点乘法的机器精度误差 */
function close(actual, expected) {
    assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
}

test('强化按当前属性递增，保留内部精度，预览、实际强化与重登一致', () => {
    /** 真实灰色符箓 */
    const equipment = createEquipment();
    const [item] = equipment.addItem(30001);
    /** 不使用整数取整的逐级结果 */
    const expected = [40, 42.4, 44.944, 47.64064, 50.4990784];
    for (let index = 0; index < expected.length; index++) {
        close(equipment.getAttributes(item.uid)[0].value, expected[index]);
        if (index === expected.length - 1) continue;
        /** 强化前预览不能修改实例 */
        const preview = equipment.getEnhancePreview(item.uid);
        close(preview.attributes[0].value, expected[index + 1]);
        assert.equal(equipment.getInstance(item.uid).enhanceLevel, index + 1);
        assert.equal(equipment.enhance(item.uid, 10000000, () => {}), 'SUCCESS');
        assert.deepEqual(equipment.getAttributes(item.uid), preview.attributes);
        assert.deepEqual(equipment.getPower(item.uid), preview.power);
    }
    /** 新建服务从原基础值与强化等级复原，同一公式不会积累取整差异 */
    const resumed = createEquipment();
    resumed.restore(JSON.parse(JSON.stringify(equipment.snapshot())));
    close(resumed.getAttributes(item.uid)[0].value, expected[4]);
    assert.equal(resumed.getPower(item.uid).totalPower, 650);
});

test('全部正式装备每一级正属性都有增长，低数值饰品不再出现零提升', () => {
    /** 同一实例服务遍历真实配置，覆盖专属成长 */
    const equipment = createEquipment();
    for (const [id, row] of Object.entries(rows)) {
        /** 从一级到当前品质上限的完整属性序列 */
        let before = equipment.getItemAttributes({ itemId: Number(id), enhanceLevel: 1 });
        for (let level = 2; level <= growth[row.grade].maxLevel; level++) {
            /** 每次使用正式计算入口，不在测试里重写成长公式 */
            const after = equipment.getItemAttributes({ itemId: Number(id), enhanceLevel: level });
            after.forEach((attribute, index) => {
                assert.ok(Number.isFinite(attribute.value));
                if (before[index].value > 0) assert.ok(attribute.value > before[index].value, `${id} ${level} ${attribute.key}`);
            });
            before = after;
        }
    }
    close(equipment.getItemAttributes({ itemId: 665, enhanceLevel: 2 })[0].value, 3.18);
    close(equipment.getItemAttributes({ itemId: 665, enhanceLevel: 3 })[0].value, 3.3708);
    close(equipment.getItemAttributes({ itemId: 40004, enhanceLevel: 1 })[0].value, 3.976802424);
});

test('校准品质初始评分，所有满级战力端点保持原值', () => {
    /** 同一属性输入沿用回退前的原评分口径 */
    const equipment = createEquipment();
    const expected = [[200, 650], [690, 1340], [1410, 2170], [2280, 3290], [3460, 4830]];
    for (let grade = 1; grade <= 5; grade++) {
        for (let type = 1; type <= 5; type++) {
            /** 对应品质与品类的正式武器编号 */
            const id = 30000 + (grade - 1) * 10 + type;
            assert.equal(equipment.getItemPower({ itemId: id, enhanceLevel: 1 }).totalPower, expected[grade - 1][0]);
            assert.equal(equipment.getItemPower({ itemId: id, enhanceLevel: growth[grade].maxLevel }).totalPower, expected[grade - 1][1]);
        }
    }
});
