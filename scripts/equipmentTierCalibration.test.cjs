'use strict';
/** 正式实现与行为断言 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./combatPowerTestHelpers.cjs');
/** 正式装备实例服务 */
const { EquipmentData } = h.loadSource('assets/script/model/equipmentData.ts');
/** 真实配置及回退后的原始满级规则 */
const rows = h.readConfig('equipmentData');
const growth = h.readConfig('equipmentGrowthData');

/** 独立库存，不读写真实用户 */
function createEquipment() { return new EquipmentData(() => rows, () => {}, grade => growth[grade], h.calculatePower); }

/** 校准前的属性规则，作为冻结满级端点的独立基线 */
function originalAttributes(row, grade, level, values = row.effectValue, special = false) {
    /** 原始品质配置和专属成长参数 */
    const config = growth[grade];
    const rates = special && row.growthRates !== undefined && row.growthRates.length > 0 ? row.growthRates : [config.attributeRate, config.enhanceRate];
    const keys = Array.isArray(row.effectKey) ? row.effectKey : [row.effectKey];
    return values.map((base, index) => {
        /** 原始满级实际属性，不在中途取整 */
        let value = base * rates[0];
        for (let current = 1; current < level; current++) value += value * rates[1];
        return { key: keys[index], value };
    });
}

/** 原单件评分，未加入任何校准倍率 */
function originalPower(attributes, level) {
    return (h.calculatePower(Object.fromEntries(attributes.map(a => [a.key, a.value]))).totalPower + (level - 1) * 10) * 10;
}

test('160件装备逐级校验：初始超过前品质满级、成长单调、所有满级端点严格不变', () => {
    /** 正式库存与配置 */
    const equipment = createEquipment();
    for (const [id, row] of Object.entries(rows)) {
        /** 原满级属性与战力 */
        const maxLevel = growth[row.grade].maxLevel;
        const end = originalAttributes(row, row.grade, maxLevel, row.effectValue, true);
        const maxPower = originalPower(end, maxLevel);
        assert.deepEqual(equipment.getItemAttributes({ itemId: +id, enhanceLevel: maxLevel }), end);
        assert.equal(equipment.getItemPower({ itemId: +id, enhanceLevel: maxLevel }).totalPower, maxPower);
        /** 当前品质真实初始值 */
        let before = equipment.getItemAttributes({ itemId: +id, enhanceLevel: 1 });
        let previousPower = equipment.getItemPower({ itemId: +id, enhanceLevel: 1 }).totalPower;
        if (row.grade > 1) {
            /** 同基值前品质满级，作为衔接下限 */
            const previousLevel = growth[row.grade - 1].maxLevel;
            const previous = originalAttributes(row, row.grade - 1, previousLevel);
            before.forEach((a, index) => { if (a.value > 0) assert.ok(a.value > previous[index].value); });
            assert.ok(previousPower > originalPower(previous, previousLevel));
        }
        for (let level = 2; level <= maxLevel; level++) {
            /** 正式逐级实际结果 */
            const item = { itemId: +id, enhanceLevel: level };
            const after = equipment.getItemAttributes(item);
            const power = equipment.getItemPower(item).totalPower;
            after.forEach((a, index) => { if (a.value > 0) assert.ok(a.value > before[index].value, `${id} level=${level}`); });
            assert.ok(power >= previousPower && power <= maxPower);
            before = after;
            previousPower = power;
        }
    }
});

test('随机基础值与特性贯穿旧存档、商店奖励、强化预览和胜利转正，不重抽', () => {
    /** 固定随机输入生成真实陈列武器 */
    const account = createEquipment();
    const reward = account.rollReward(30041, 'shop', () => 0.8);
    const battle = account.createBattleCopy(1, () => {});
    const [item] = battle.addRewardItems([reward], true);
    const preview = battle.getEnhancePreview(item.uid);
    assert.equal(battle.enhance(item.uid, 1e12, () => {}), 'SUCCESS');
    assert.deepEqual(battle.getAttributes(item.uid), preview.attributes);
    assert.deepEqual(battle.getPower(item.uid), preview.power);
    battle.equip(1, item.uid);
    account.commitBattle(1, battle);
    const resumed = createEquipment();
    resumed.restore(JSON.parse(JSON.stringify(account.snapshot())));
    const actual = resumed.getSlotInstances(1)[3];
    assert.deepEqual(actual.baseValues, reward.baseValues);
    assert.deepEqual(actual.weaponFeatures, reward.weaponFeatures);
    assert.equal(actual.weaponDamageBonusPercent, reward.weaponDamageBonusPercent);
    assert.deepEqual(resumed.getAttributes(actual.uid), preview.attributes);
    assert.deepEqual(resumed.getPower(actual.uid), preview.power);
});

test('五件橙装满级、绿武满级、满天赋和五星，角色总战力保持原37910与37930', () => {
    for (const heroId of [1, 2]) {
        /** 正式天赋与六个装备部位 */
        const equipment = createEquipment();
        const { TalentData } = h.loadSource('assets/script/model/talentData.ts');
        const talent = new TalentData(() => h.readConfig('talentData'), () => {}, () => 0);
        talent.restore(100);
        const ids = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'].map(type => type === 'weapon' ? 30011
            : +Object.keys(rows).find(id => rows[id].grade === 5 && rows[id].itemType === type));
        equipment.restore({ version: 2, nextUid: 7, warehouse: [], heroes: { [heroId]: ids.map((itemId, index) => ({
            uid: index + 1, itemId, enhanceLevel: index === 3 ? 10 : 25 })) } });
        const user = { equipment, talent, useHeroId: heroId, heroList: [{ heroId, unlocked: true, outGameLevel: 5, attributeUpgradeList: [] }], unlockedExtraShopUpgradeEntryKeyList: [] };
        const app = { dataConfig: { getTable: h.readConfig }, combatPowerWeightData: {
            calculate: (attributes, extra = 0) => h.calculateCombatPower(attributes, h.weights, extra) },
            effectRuntimeData: { getEffectRuntime: id => h.readConfig('effectData')[id] } };
        const { HeroDataSystem } = h.loadSource('assets/script/game/entity/hero/heroDataSystem.ts', app);
        const heroes = new HeroDataSystem(user, { getHeroRuntime: id => h.readConfig('heroData')[id] });
        assert.equal(heroes.getHeroPower(heroId).totalPower, heroId === 1 ? 37910 : 37930);
    }
});
