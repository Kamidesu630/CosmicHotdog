'use strict';
/** 原生测试执行器与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 实际配置与正式宝箱抽取逻辑 */
const { load, readConfig } = require('./phase0TestHelpers.cjs');
const { TreasureBoxRewardData } = load('assets/script/game/battle/systems/treasureBoxRewardData.ts');
const { getUnlockedEquipmentGrade } = load('assets/script/model/balanceProgression.ts');

test('全部关卡探索宝箱装备三成，勾玉三成五与词条一成九不变', () => {
    /** 全部正式奖励池 */
    const groups = readConfig('globalDropData');
    for (const row of Object.values(groups)) {
        assert.deepEqual(row.rewardIds, [501, 1, 3, 2, 4]);
        assert.deepEqual(row.rewardWeights, [210, 114, 59, 180, 37]);
        assert.equal(row.rewardWeights[3] / row.rewardWeights.reduce((sum, weight) => sum + weight, 0), 0.30);
        assert.equal(row.rewardWeights[0] / 600, 0.35);
        assert.equal(row.rewardWeights[1] / 600, 0.19);
    }
    assert.deepEqual(groups[1].equipmentQualityWeights, [100, 0, 0, 0, 0]);
    assert.deepEqual(groups[5].equipmentQualityWeights, [99.5, 0.5, 0, 0, 0]);
    for (const stage of [1, 2, 3, 4]) assert.equal(getUnlockedEquipmentGrade(stage), 1);
    for (const [stage, grade] of [[5, 2], [19, 2], [20, 3], [39, 3], [40, 4], [69, 4], [70, 5], [100, 5]]) {
        assert.equal(getUnlockedEquipmentGrade(stage), grade);
    }
    /** 全部关卡的实际权重与解锁边界一致，紫橙首发仍为极低概率。 */
    for (const [key, map] of Object.entries(readConfig('mapData'))) {
        if (Number(key) === 0) continue;
        const weights = groups[map.dropGroupId].equipmentQualityWeights;
        assert.ok(Math.abs(weights.reduce((sum, weight) => sum + weight, 0) - 100) < 1e-9);
        assert.equal(weights.findLastIndex(weight => weight > 0) + 1, getUnlockedEquipmentGrade(Number(key)));
    }
    assert.equal(groups[20].equipmentQualityWeights[2], 0.5);
    assert.equal(groups[40].equipmentQualityWeights[3], 0.5);
    assert.equal(groups[70].equipmentQualityWeights[4], 0.0375);
    for (const [start, end, grade] of [[5, 19, 2], [20, 39, 3], [40, 69, 4], [70, 200, 5]]) {
        assert.equal(groups[end].equipmentQualityWeights[grade - 1], grade === 5 ? 30 : 80);
        for (let stage = start + 1; stage <= end; stage++) {
            assert.ok(groups[stage].equipmentQualityWeights[grade - 1] >= groups[stage - 1].equipmentQualityWeights[grade - 1]);
            assert.ok(groups[stage].equipmentQualityWeights[grade - 2] <= groups[stage - 1].equipmentQualityWeights[grade - 2]);
        }
    }
    for (const [stage, grade] of [[20, 3], [40, 4], [70, 5]]) {
        /** 同一解锁关既能抽中旧品级，也能极低概率抽中新品级，不保底发放。 */
        const data = new TreasureBoxRewardData(readConfig('mapData')[stage], groups, readConfig('equipmentData'), () => {});
        for (const [roll, expected] of [[0, 1], [0.999999, grade]]) {
            const rolls = [roll, 0.5, 0];
            const reward = data.rollEquipmentReward(() => rolls.shift());
            assert.equal(readConfig('equipmentData')[reward.equipmentId].grade, expected);
        }
    }
});

test('探索箱装备三成、精英两成五、首领四成，起始箱不出装备', () => {
    /** 使用实际地图、掉落与装备表构建奖励池 */
    const groups = readConfig('globalDropData');
    const gear = readConfig('equipmentData');
    for (const id of [1, 2, 3, 4, 5]) {
        const data = new TreasureBoxRewardData(readConfig('mapData')[id], groups, gear, () => {});
        for (const [source, boss, total, expected] of [['chest', false, 600, 180], ['elite', false, 200, 50], ['boss', true, 100, 40], ['elite', true, 200, 50]]) {
            /** 均匀覆盖每个整数权重单位，直接验证真实抽取结果 */
            let equipment = 0;
            /** 各类实际奖励的命中次数。 */
            const types = {};
            for (let sample = 0; sample < total; sample++) {
                const rolls = [(sample + 0.5) / total, 0, 0, 0];
                const rewards = data.rollReward(() => rolls.shift(), false, boss, source);
                assert.equal(rewards.length, 1);
                /** 金币、词条、装备、碎片与消耗品独立统计。 */
                const key = rewards[0].kind === 'item' ? rewards[0].itemId === 501 ? 'gold' : rewards[0].itemId === 20007 ? 'fragment' : 'consumable' : rewards[0].kind;
                types[key] = (types[key] || 0) + 1;
                if (rewards[0].kind === 'equipment') equipment++;
                if (source === 'boss') assert.notEqual(rewards[0].kind, 'entry');
            }
            assert.equal(equipment, expected);
            if (source === 'elite') assert.deepEqual(types, { gold: 60, entry: 60, consumable: 15, equipment: 50, fragment: 15 });
            if (source === 'boss') assert.deepEqual(types, { gold: 40, consumable: 10, equipment: 40, fragment: 10 });
        }
        for (const chance of [0, 0.49, 0.5, 0.99999]) {
            assert.notEqual(data.rollReward(() => chance, true, false)[0].kind, 'equipment');
        }
    }
});

test('前四关掉落白装，第五关保留百分之零点五绿装，不混入系统专属装备', () => {
    /** 当前品质边界与真实装备配置 */
    const groups = readConfig('globalDropData');
    const gear = readConfig('equipmentData');
    for (const id of [1, 2, 3, 4, 5]) {
        const data = new TreasureBoxRewardData(readConfig('mapData')[id], groups, gear, () => {});
        for (const [quality, expectedGrade] of [[0, 1], [0.99499, 1], [0.995, 2], [0.99999, 2]]) {
            const rolls = [0.7, quality, 0.5, 0.5];
            const reward = data.rollReward(() => rolls.shift())[0];
            assert.equal(reward.kind, 'equipment');
            assert.equal(gear[reward.equipmentId].grade, id <= 4 ? 1 : expectedGrade);
            assert.notEqual(gear[reward.equipmentId].systemOnly, true);
        }
    }
});
