'use strict';
/** 原生测试执行器与断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 实际配置与正式宝箱抽取逻辑 */
const { load, readConfig } = require('./phase0TestHelpers.cjs');
const { TreasureBoxRewardData } = load('assets/script/game/battle/systems/treasureBoxRewardData.ts');
const { getUnlockedEquipmentGrade } = load('assets/script/model/balanceProgression.ts');

test('全部关卡宝箱勾玉装备概率相等且各35%，词条降至19%', () => {
    /** 全部正式奖励池 */
    const groups = readConfig('globalDropData');
    for (const row of Object.values(groups)) {
        assert.deepEqual(row.rewardIds, [501, 1, 3, 2, 4]);
        assert.deepEqual(row.rewardWeights, [105, 57, 22, 105, 11]);
        assert.equal(row.rewardWeights[3] / row.rewardWeights.reduce((sum, weight) => sum + weight, 0), 0.35);
        assert.equal(row.rewardWeights[0], row.rewardWeights[3]);
        assert.equal(row.rewardWeights[1] / 300, 0.19);
    }
    assert.deepEqual(groups[1].equipmentQualityWeights, groups[2].equipmentQualityWeights);
    for (const stage of [1, 2, 3, 4, 5]) assert.equal(getUnlockedEquipmentGrade(stage), 2);
    assert.equal(getUnlockedEquipmentGrade(51), 3);
    assert.equal(getUnlockedEquipmentGrade(111), 4);
    assert.equal(getUnlockedEquipmentGrade(151), 5);
});

test('前五关普通宝箱装备35%、Boss宝箱装备105/243，起始宝箱不抽装备', () => {
    /** 使用实际地图、掉落与装备表构建奖励池 */
    const groups = readConfig('globalDropData');
    const gear = readConfig('equipmentData');
    for (const id of [1, 2, 3, 4, 5]) {
        const data = new TreasureBoxRewardData(readConfig('mapData')[id], groups, gear, () => {});
        for (const boss of [false, true]) {
            /** 均匀覆盖每个整数权重单位，直接验证真实抽取结果 */
            const total = boss ? 243 : 300;
            let equipment = 0;
            for (let sample = 0; sample < total; sample++) {
                const rolls = [(sample + 0.5) / total, 0, 0];
                const rewards = data.rollReward(() => rolls.shift(), false, boss);
                assert.equal(rewards.length, 1);
                if (rewards[0].kind === 'equipment') equipment++;
                if (boss) assert.notEqual(rewards[0].kind, 'entry');
            }
            assert.equal(equipment, 105);
        }
        for (const chance of [0, 0.49, 0.5, 0.99999]) {
            assert.notEqual(data.rollReward(() => chance, true, false)[0].kind, 'equipment');
        }
    }
});

test('前五关抽到装备后仍按99.5%白灰装、0.5%绿装分配，不混入系统专属装备', () => {
    /** 当前品质边界与真实装备配置 */
    const groups = readConfig('globalDropData');
    const gear = readConfig('equipmentData');
    for (const id of [1, 2, 3, 4, 5]) {
        const data = new TreasureBoxRewardData(readConfig('mapData')[id], groups, gear, () => {});
        for (const [quality, expectedGrade] of [[0, 1], [0.99499, 1], [0.995, 2], [0.99999, 2]]) {
            const rolls = [0.7, quality, 0.5];
            const reward = data.rollReward(() => rolls.shift())[0];
            assert.equal(reward.kind, 'equipment');
            assert.equal(gear[reward.equipmentId].grade, expectedGrade);
            assert.notEqual(gear[reward.equipmentId].systemOnly, true);
        }
    }
});
