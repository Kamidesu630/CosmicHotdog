'use strict';
/** 测试入口 */
const { test } = require('node:test');
/** 行为断言 */
const assert = require('node:assert/strict');
/** 正式纯模块、配置和属性评分 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 真实界面和用户方法提取入口 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式商店实例服务 */
const { DailyShopData } = loadSource('assets/script/model/dailyShopData.ts');
/** 正式装备实例服务 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');

/** 临时控制获得和刷新时的随机输入，执行完立即还原 */
function withRandom(random, action) {
    /** 原始随机入口 */
    const previous = Math.random;
    Math.random = random;
    try { return action(); } finally { Math.random = previous; }
}

/** 使用正式扣费和发奖方法，商品池固定为单件橙色符箓 */
function createWorld() {
    /** 必需配置，槽位仅隔离商品种类 */
    const tables = { equipmentData: readConfig('equipmentData'), consumableData: readConfig('consumableData'),
        dailyShopSlotData: { 1: { poolId: 100, buyLimit: 1, enabled: 1 } },
        shopGoodsPoolData: { 1: { poolId: 100, itemId: 30041, quantity: 1, weight: 1, enabled: 1, isRepeat: true } } };
    /** 品质成长与实例仓库 */
    const growth = readConfig('equipmentGrowthData');
    const equipment = new EquipmentData(() => tables.equipmentData, () => {}, grade => growth[grade], calculatePower);
    /** 隔离事件和上报，不替代扣费发奖 */
    const app = { dataConfig: { getTable: name => tables[name] }, notification: { emit() {} }, taskSystem: { recordTaskProgressByAdd() {} } };
    const User = extractClass('assets/script/model/userModel.ts', ['purchaseDailyShopGoods'], { app, AppEventType: { GAME_UPDATE_GOLD: 'gold' } });
    /** 正式用户购买入口 */
    const user = Object.assign(new User(), { _gold: 10000000, equipment, reportIaaItemChange() {}, requestItemCloudSave() {} });
    /** 保存回调的实际次数 */
    let saves = 0;
    const shop = new DailyShopData(name => tables[name], () => { saves++; }, () => user._gold,
        (...args) => user.purchaseDailyShopGoods(...args));
    user.dailyShop = shop;
    return { shop, user, equipment, tables, saves: () => saves };
}

test('商品生成后详情、重登和实际购买均不重抽，买前买后属性与特性一致', () => {
    /** 固定生成三条最低冷却缩短 */
    const world = createWorld();
    withRandom(() => 0, () => world.shop.ensureToday());
    const offer = world.shop.getOffers()[0];
    assert.equal(offer.weapon.weaponFeatures.length, 3);
    /** 后续任何随机调用均视为错误 */
    withRandom(() => { throw new Error('陈列后禁止重抽'); }, () => {
        world.shop.ensureToday();
        assert.deepEqual(world.shop.getOffers()[0].weapon, offer.weapon);
        world.shop.restore(JSON.parse(JSON.stringify(world.shop.snapshot())));
        world.shop.ensureToday();
        assert.deepEqual(world.shop.getOffers()[0].weapon, offer.weapon);
        assert.equal(world.shop.buy(1, world.shop.revision), 'success');
    });
    /** 入库的独立武器实例 */
    const item = world.equipment.getWarehouseInstances()[0];
    assert.deepEqual(item.weaponFeatures, offer.weapon.weaponFeatures);
    assert.deepEqual(item.baseValues, offer.weapon.baseValues);
    assert.equal(item.weaponDamageBonusPercent, offer.weapon.weaponDamageBonusPercent);
    assert.equal(world.user._gold, 10000000 - offer.price);
    assert.deepEqual(world.equipment.getWeaponFeatureDescriptions(item), world.equipment.getWeaponFeatureDescriptions(offer.weapon));
});

test('展示数据和存档副本不能修改真实陈列，读取不会增加存档次数', () => {
    /** 固定初始陈列 */
    const world = createWorld();
    withRandom(() => 0, () => world.shop.ensureToday());
    const offer = world.shop.getOffers()[0];
    const snapshot = world.shop.snapshot();
    offer.weapon.weaponFeatures[0].value = 20;
    offer.weapon.baseValues[0] = 999;
    snapshot.slots[0].weapon.weaponFeatures[0].value = 19;
    snapshot.slots[0].weapon.baseValues[0] = 888;
    assert.equal(world.shop.getOffers()[0].weapon.weaponFeatures[0].value, 10);
    assert.equal(world.shop.getOffers()[0].weapon.baseValues[0], 40);
    assert.equal(world.saves(), 1);
});

test('整店刷新生成新武器特性，旧详情轮次无法购买新商品', () => {
    /** 同一物品在两轮拥有不同特性 */
    const world = createWorld();
    withRandom(() => 0, () => world.shop.ensureToday());
    const revision = world.shop.revision;
    const first = world.shop.getOffers()[0].weapon;
    withRandom(() => 0.999999, () => assert.equal(world.shop.refreshGoods(), true));
    const second = world.shop.getOffers()[0].weapon;
    assert.equal(second.weaponDamageBonusPercent, 35);
    assert.notDeepEqual(first.weaponFeatures, second.weaponFeatures);
    assert.equal(world.shop.buy(1, revision), 'refreshed');
    assert.equal(world.equipment.warehouse.length, 0);
    assert.equal(world.user._gold, 10000000);
    withRandom(() => { throw new Error('第二槽购买时不能重抽'); }, () => assert.equal(world.shop.buy(1, world.shop.revision), 'success'));
    assert.equal(world.equipment.getWarehouseInstances()[0].weaponDamageBonusPercent, 35);
});

test('旧版当日陈列只补齐一次，保留商品编号、购买状态和广告次数', () => {
    /** 来自旧版的同日商品 */
    const world = createWorld();
    const day = new Date().setHours(0, 0, 0, 0);
    world.shop.restore({ configVersion: 3, day, refreshCount: 2,
        slots: [{ slotId: 1, goodsId: 1, boughtCount: 1, purchaseRefreshUsed: true }] });
    withRandom(() => 0, () => world.shop.ensureToday());
    const snapshot = world.shop.snapshot();
    assert.equal(snapshot.configVersion, 4);
    assert.equal(snapshot.refreshCount, 2);
    assert.equal(snapshot.slots[0].goodsId, 1);
    assert.equal(snapshot.slots[0].boughtCount, 1);
    assert.equal(snapshot.slots[0].purchaseRefreshUsed, true);
    assert.equal(snapshot.slots[0].weapon.weaponFeatures.length, 3);
    withRandom(() => { throw new Error('旧陈列不能重复迁移'); }, () => world.shop.ensureToday());
    assert.equal(world.saves(), 1);
});

test('新版陈列缺失或特性损坏直接报错，不重抽，也不扣费', () => {
    /** 正式版本4的武器陈列 */
    const world = createWorld();
    withRandom(() => 0, () => world.shop.ensureToday());
    const snapshot = world.shop.snapshot();
    delete snapshot.slots[0].weapon;
    world.shop.restore(snapshot);
    assert.throws(() => world.shop.getOffers(), /陈列武器存档非法/);
    assert.throws(() => world.shop.buy(1, world.shop.revision), /陈列武器存档非法/);
    assert.equal(world.user._gold, 10000000);
    assert.throws(() => world.user.purchaseDailyShopGoods(30041, 1, 825000), /缺少陈列快照/);
    assert.equal(world.user._gold, 10000000);
});

test('武器购买详情使用陈列快照，确认后入库相同特性', () => {
    /** 使用真实点击与购买代码，只隔离弹窗展示 */
    const world = createWorld();
    withRandom(() => 0, () => world.shop.ensureToday());
    const popups = [];
    const app = { userModel: world.user, uiMgr: { showUniqueWindow: (_event, data) => { popups.push(data); return Promise.resolve(); } } };
    const Window = extractClass('assets/script/game/window/shopWindow.ts', ['onClickProduct'],
        { app, AppEventType: { GAME_EQUIP_POP_WINDOW: 'equipment' }, isValid: () => true }, true);
    const window = Object.assign(new Window(), { _refreshing: false, _revision: world.shop.revision, node: {},
        purchaseProduct: (slot, revision) => world.shop.buy(slot, revision) });
    window.onClickProduct({ slotId: 1 });
    assert.deepEqual(popups[0].item, world.shop.getOffers()[0].weapon);
    assert.equal(world.equipment.warehouse.length, 0);
    withRandom(() => { throw new Error('确认购买不得重抽'); }, () => popups[0].onConfirm());
    assert.deepEqual(world.equipment.getWarehouseInstances()[0].weaponFeatures, popups[0].item.weaponFeatures);
});

test('局内掉落仍在获得时随机，每次生成独立结果', () => {
    /** 与商店无关的正式装备获得入口 */
    const world = createWorld();
    const first = world.equipment.rollReward(30041, 'monster', () => 0);
    const second = world.equipment.rollReward(30041, 'monster', () => 0.999999);
    assert.notDeepEqual(first.weaponFeatures, second.weaponFeatures);
    const [item] = world.equipment.addRewardItems([first], true);
    assert.deepEqual(item.weaponFeatures, first.weaponFeatures);
    assert.equal(item.temporary, true);
});
