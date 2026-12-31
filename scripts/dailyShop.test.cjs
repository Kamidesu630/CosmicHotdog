/** 测试运行入口 */
const test = require('node:test');
/** 行为断言 */
const assert = require('node:assert/strict');
/** 真实源码与配置读取 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 正式商城数据规则，不依赖关卡进度。 */
const { DailyShopData } = loadSource('assets/script/model/dailyShopData.ts');
/** 用户快照新增的正式签到数据 */
const { DailySignData } = loadSource('assets/script/model/dailySignData.ts');
/** 正式装备入库规则 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 使用正式用户模型方法核验整份快照 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 构造同物品跨池、不同数量的去重测试配置 */
function createRepeatTables(isRepeat) {
    return {
        equipmentData: readConfig('equipmentData'),
        consumableData: readConfig('consumableData'),
        dailyShopSlotData: {
            1: { poolId: 101, buyLimit: 1, enabled: 1 },
            2: { poolId: 102, buyLimit: 1, enabled: 1 },
            3: { poolId: 102, buyLimit: 1, enabled: 1 },
        },
        shopGoodsPoolData: {
            1: { poolId: 101, itemId: 601, quantity: 1, weight: 100, enabled: 1, isRepeat },
            2: { poolId: 102, itemId: 601, quantity: 5, weight: 999, enabled: 1, isRepeat },
            3: { poolId: 102, itemId: 602, quantity: 1, weight: 1, enabled: 1, isRepeat },
            4: { poolId: 102, itemId: 603, quantity: 1, weight: 3, enabled: 1, isRepeat },
        },
    };
}

test('禁止重复按物品编号跨池剔除，数量不同也不能重复，刷新后恢复候选', () => {
    /** 本轮跨池去重配置 */
    const tables = createRepeatTables(false);
    /** 固定抽取首个可选商品，便于核对刷新前后结果 */
    const originalRandom = Math.random;
    try {
        Math.random = () => 0;
        /** 使用真实抽取方法的商城 */
        const shop = new DailyShopData(name => tables[name], () => {}, () => 0, () => {});
        shop.ensureToday();
        assert.deepEqual(shop.getOffers().map(offer => offer.itemId), [601, 602, 603]);
        assert.equal(shop.refreshGoods(), true);
        assert.deepEqual(shop.getOffers().map(offer => offer.itemId), [601, 602, 603]);
    } finally {
        Math.random = originalRandom;
    }
});

test('允许重复的物品保留候选，同物品可跨池以不同数量出现', () => {
    /** 所有物品均允许重复的配置 */
    const tables = createRepeatTables(true);
    /** 固定抽取首个候选 */
    const originalRandom = Math.random;
    try {
        Math.random = () => 0;
        /** 使用真实抽取方法的商城 */
        const shop = new DailyShopData(name => tables[name], () => {}, () => 0, () => {});
        shop.ensureToday();
        assert.deepEqual(shop.getOffers().map(offer => [offer.itemId, offer.quantity]), [[601, 1], [601, 5], [601, 5]]);
    } finally {
        Math.random = originalRandom;
    }
});

test('剔除后按剩余权重重新抽取，正确处理累计权重边界', () => {
    /** 待验证的边界随机值与预期第二槽商品 */
    const cases = [[0.249999, 602], [0.25, 603]];
    /** 保留随机数原方法 */
    const originalRandom = Math.random;
    try {
        /** 第二槽剩余权重为1与3，分界点为四分之一 */
        for (const [boundary, expectedItemId] of cases) {
            /** 本轮配置，首槽抽走权重较大的同物品候选 */
            const tables = createRepeatTables(false);
            /** 当前随机数调用次数 */
            let calls = 0;
            Math.random = () => calls++ === 1 ? boundary : 0;
            /** 使用真实抽取方法的商城 */
            const shop = new DailyShopData(name => tables[name], () => {}, () => 0, () => {});
            shop.ensureToday();
            assert.equal(shop.getOffers()[1].itemId, expectedItemId);
        }
    } finally {
        Math.random = originalRandom;
    }
});

test('去重耗尽显式报错且不保存半轮商品，重复规则缺失或冲突直接报错', () => {
    /** 后续槽位只有已抽中物品的配置 */
    const tables = createRepeatTables(false);
    delete tables.shopGoodsPoolData[3];
    delete tables.shopGoodsPoolData[4];
    /** 存档写入次数 */
    let writes = 0;
    /** 将在第二槽耗尽候选的商城 */
    const shop = new DailyShopData(name => tables[name], () => { writes++; }, () => 0, () => {});
    assert.throws(() => shop.ensureToday(), /去重后商品池为空.*slotId=2, poolId=102/);
    assert.equal(shop.snapshot(), null);
    assert.equal(writes, 0);
    /** 缺少布尔字段的配置不使用默认兜底 */
    const missing = createRepeatTables(false);
    delete missing.shopGoodsPoolData[1].isRepeat;
    assert.throws(() => new DailyShopData(name => missing[name], () => {}, () => 0, () => {}).ensureToday(), /商品池配置非法/);
    /** 同物品在两个池的规则冲突 */
    const conflicting = createRepeatTables(false);
    conflicting.shopGoodsPoolData[2].isRepeat = true;
    assert.throws(() => new DailyShopData(name => conflicting[name], () => {}, () => 0, () => {}).ensureToday(), /重复规则不一致/);
});

test('正式配置允许重复的装备和消耗品均可多次抽中', () => {
    /** 固定抽取候选末端，使相同装备和消耗品重复出现 */
    const originalRandom = Math.random;
    try {
        Math.random = () => 0.999999;
        /** 使用正式配置的商城 */
        const state = createShop();
        state.shop.ensureToday();
        /** 本轮实际商品编号 */
        const itemIds = state.shop.getOffers().map(offer => offer.itemId);
        /** 本轮装备编号列表 */
        const equipmentIds = itemIds.filter(id => readConfig('equipmentData')[id] !== undefined);
        assert.ok(new Set(equipmentIds).size < equipmentIds.length);
        assert.ok(itemIds.filter(id => readConfig('consumableData')[id] !== undefined).length > 1);
    } finally {
        Math.random = originalRandom;
    }
});

/** 创建使用正式配置的商城与发奖入口 */
function createShop() {
    /** UI购买行为固定首两格为装备/碎片，避免商品类别随机导致测试不稳定。 */
    const slotTable = readConfig('dailyShopSlotData');
    slotTable[1].poolId = 901;
    slotTable[2].poolId = 902;
    const goodsTable = { ...readConfig('shopGoodsPoolData'),
        900001: { poolId: 901, itemId: 601, quantity: 1, weight: 1, enabled: 1, isRepeat: true },
        900002: { poolId: 902, itemId: 20001, quantity: 1, weight: 1, enabled: 1, isRepeat: true } };
    const getTable = name => name === 'dailyShopSlotData' ? slotTable : name === 'shopGoodsPoolData' ? goodsTable : readConfig(name);
    /** 本轮金币余额 */
    let gold = 1000000;
    /** 最近一次持久化快照 */
    let saved;
    /** 碎片入库记录 */
    const fragments = new Map();
    /** 正式装备配置 */
    const equipmentTable = readConfig('equipmentData');
    /** 正式品质成长配置 */
    const growthTable = readConfig('equipmentGrowthData');
    /** 装备仓库 */
    const equipment = new EquipmentData(() => equipmentTable, () => {}, grade => growthTable[grade], calculatePower);
    /** 使用实际权重池和槽位表的商城 */
    const shop = new DailyShopData(getTable, () => { saved = shop.snapshot(); }, () => gold, (itemId, count, price) => {
        gold -= price;
        if (equipmentTable[itemId] !== undefined) equipment.addItem(itemId, count);
        else fragments.set(itemId, (fragments.has(itemId) ? fragments.get(itemId) : 0) + count);
    });
    return { shop, equipment, fragments, gold: () => gold, setGold: value => { gold = value; }, saved: () => saved };
}

test('朱砂与复活币使用正式价格、扣费和消耗品入库入口，测试物品仍被拒绝', () => {
    /** 两个新增商品使用真实商品行，只隔离各自抽取池。 */
    const goods = readConfig('shopGoodsPoolData');
    /** 本次商城测试配置。 */
    const tables = { equipmentData: readConfig('equipmentData'), consumableData: readConfig('consumableData'),
        shopGoodsPoolData: { 55: { ...Object.values(goods).find(row => row.enabled === 1 && row.itemId === 20004), poolId: 200 },
            57: { ...Object.values(goods).find(row => row.enabled === 1 && row.itemId === 20005), poolId: 201 } },
        dailyShopSlotData: { 1: { poolId: 200, enabled: 1, buyLimit: 1 }, 2: { poolId: 201, enabled: 1, buyLimit: 1 } } };
    /** 实际用户购买入口及其必需依赖。 */
    const app = { dataConfig: { getTable: name => tables[name] }, notification: { emit() {} }, taskSystem: { recordTaskProgressByAdd() {} } };
    const User = extractClass('assets/script/model/userModel.ts', ['purchaseDailyShopGoods'], { app, AppEventType: { GAME_UPDATE_GOLD: 'gold' } });
    /** 消耗品库存记录。 */
    const inventory = new Map();
    /** 使用正式扣费函数的用户。 */
    const user = Object.assign(new User(), { _gold: 3500, saveToLocalCache() {}, reportIaaItemChange() {}, requestItemCloudSave() {},
        addConsumableItem: (id, count) => inventory.set(id, count), equipment: { addItem() { assert.fail('消耗品不能按装备发奖'); } } });
    /** 两个独立限购槽位。 */
    const shop = new DailyShopData(name => tables[name], () => {}, () => user._gold, (...args) => user.purchaseDailyShopGoods(...args));
    shop.ensureToday();
    assert.deepEqual(shop.getOffers().map(offer => offer.price), [160, 1500]);
    assert.equal(shop.buy(1, shop.revision), 'success');
    assert.equal(shop.buy(2, shop.revision), 'success');
    assert.equal(user._gold, 1840);
    assert.deepEqual([...inventory], [[20004, 1], [20005, 1]]);
    tables.shopGoodsPoolData[55].itemId = 20003;
    assert.throws(() => new DailyShopData(name => tables[name], () => {}, () => 1000, () => {}).ensureToday(), /类型或价格非法/);
});

test('十二槽测试配置首两格固定装备和碎片，关闭重开不重抽', () => {
    /** 当前测试商城 */
    const state = createShop();
    assert.equal(state.shop.ensureToday(), true);
    /** 首次抽中的商品列表 */
    const offers = state.shop.getOffers();
    assert.equal(offers.length, 12);
    assert.ok(readConfig('equipmentData')[offers[0].itemId]);
    assert.equal(readConfig('consumableData')[offers[1].itemId].itemType, 'fragment');
    assert.equal(state.shop.ensureToday(), false);
    assert.deepEqual(state.shop.getOffers(), offers);
    /** 模拟关闭应用后从已保存快照恢复 */
    const reopened = createShop();
    reopened.shop.restore(state.saved());
    assert.equal(reopened.shop.ensureToday(), false);
    assert.deepEqual(reopened.shop.getOffers(), offers);
});

test('购买按单价乘数量扣费，装备与碎片入库，售罄不能重复扣费', () => {
    /** 当前测试商城 */
    const state = createShop();
    state.shop.ensureToday();
    for (const offer of state.shop.getOffers().slice(0, 2)) {
        /** 购买前余额 */
        const before = state.gold();
        /** 物品单价配置 */
        const table = readConfig('equipmentData')[offer.itemId] === undefined ? 'consumableData' : 'equipmentData';
        assert.equal(offer.price, readConfig(table)[offer.itemId].price * offer.quantity);
        assert.equal(state.shop.buy(offer.slotId, state.shop.revision), 'success');
        assert.equal(state.gold(), before - offer.price);
        assert.equal(state.shop.getOffers().find(value => value.slotId === offer.slotId).remainingCount, 0);
        assert.equal(state.shop.buy(offer.slotId, state.shop.revision), 'soldOut');
        assert.equal(state.gold(), before - offer.price);
        if (table === 'equipmentData') assert.equal(state.equipment.warehouse.length, offer.quantity);
        else assert.equal(state.fragments.get(offer.itemId), offer.quantity);
    }
    /** 重新打开仍保留售罄记录 */
    const reopened = createShop();
    reopened.shop.restore(state.saved());
    reopened.shop.ensureToday();
    assert.equal(reopened.shop.getOffers()[0].remainingCount, 0);
    assert.equal(reopened.shop.getOffers()[1].remainingCount, 0);
});

test('金币不足不扣费不消耗限购，购买失败显式抛错并撤销购买记录', () => {
    /** 当前测试商城 */
    const state = createShop();
    state.shop.ensureToday();
    state.setGold(0);
    assert.equal(state.shop.buy(1, state.shop.revision), 'insufficientGold');
    assert.equal(state.shop.getOffers()[0].remainingCount, 1);
    assert.equal(state.gold(), 0);
    /** 模拟发奖接口失败 */
    const failing = new DailyShopData(readConfig, () => {}, () => 1000000, () => { throw new Error('发奖失败'); });
    failing.ensureToday();
    assert.throws(() => failing.buy(1, failing.revision), /发奖失败/);
    assert.equal(failing.getOffers()[0].remainingCount, 1);
});

test('广告刷新最多五次，重启后保留次数，刷新解除售罄并拒绝旧商品轮次', () => {
    /** 当前测试商城 */
    const state = createShop();
    state.shop.ensureToday();
    /** 刷新前轮次 */
    const oldRevision = state.shop.revision;
    state.shop.buy(1, oldRevision);
    assert.equal(state.shop.refreshGoods(), true);
    assert.equal(state.shop.remainingRefreshCount, 4);
    assert.equal(state.shop.getOffers()[0].remainingCount, 1);
    /** 刷新前余额 */
    const before = state.gold();
    assert.equal(state.shop.buy(1, oldRevision), 'refreshed');
    assert.equal(state.gold(), before);
    for (let i = 0; i < 4; i++) assert.equal(state.shop.refreshGoods(), true);
    assert.equal(state.shop.remainingRefreshCount, 0);
    assert.equal(state.shop.refreshGoods(), false);
    /** 模拟退出应用后的商城 */
    const reopened = createShop();
    reopened.shop.restore(state.saved());
    reopened.shop.ensureToday();
    assert.equal(reopened.shop.remainingRefreshCount, 0);
    assert.equal(reopened.shop.refreshGoods(), false);
});

test('跨日重置商品、限购与次数，跨日旧商品点击不会扣费', () => {
    /** 当前测试商城 */
    const state = createShop();
    state.shop.ensureToday();
    /** 昨日存档 */
    const yesterday = state.shop.snapshot();
    yesterday.day = new Date(new Date(yesterday.day).setDate(new Date(yesterday.day).getDate() - 1)).getTime();
    yesterday.refreshCount = 5;
    yesterday.slots.forEach(slot => { slot.boughtCount = 1; });
    state.shop.restore(yesterday);
    /** 跨日前商品轮次 */
    const oldRevision = state.shop.revision;
    assert.equal(state.shop.buy(1, oldRevision), 'refreshed');
    assert.equal(state.gold(), 1000000);
    assert.equal(state.shop.remainingRefreshCount, 5);
    assert.ok(state.shop.getOffers().every(offer => offer.remainingCount === 1));
    /** 下一次刷新确实位于本地零点 */
    const midnight = new Date(state.shop.nextRefreshTime);
    assert.equal(midnight.getHours(), 0);
    assert.equal(midnight.getMinutes(), 0);
});

test('权重边界抽取、禁用槽位、外部存档损坏与缺失商品池明确处理', () => {
    /** 各配置表测试副本 */
    const tables = Object.fromEntries(['dailyShopSlotData', 'shopGoodsPoolData', 'equipmentData', 'consumableData'].map(name => [name, readConfig(name)]));
    tables.dailyShopSlotData[8].enabled = 0;
    /** 可控随机数的原方法 */
    const originalRandom = Math.random;
    try {
        Math.random = () => 0;
        /** 固定抽取首个候选的商城 */
        const first = new DailyShopData(name => tables[name], () => {}, () => 0, () => {});
        first.ensureToday();
        assert.equal(first.getOffers().length, 11);
        assert.equal(first.getOffers()[0].itemId, 601);
        assert.equal(first.getOffers()[1].quantity, 1);
        Math.random = () => 0.999999;
        /** 固定抽取最后候选的商城 */
        const last = new DailyShopData(name => tables[name], () => {}, () => 0, () => {});
        last.ensureToday();
        assert.equal(tables.equipmentData[last.getOffers()[0].itemId].grade, 5);
        assert.equal(last.getOffers()[4].itemId, 30045);
        assert.equal(last.getOffers()[1].quantity, 1);
        assert.throws(() => last.restore({ day: 1, refreshCount: -1, slots: [] }), /存档非法/);
        /** 重复槽位的损坏存档 */
        const corrupt = last.snapshot();
        corrupt.slots.push({ ...corrupt.slots[0] });
        assert.throws(() => last.restore(corrupt), /槽位存档非法/);
        tables.dailyShopSlotData[1].poolId = 999;
        assert.throws(() => new DailyShopData(name => tables[name], () => {}, () => 0, () => {}).ensureToday(), /商品池为空/);
    } finally {
        Math.random = originalRandom;
    }
});

test('真实用户模型扣费与装备、碎片、限购状态一起保存，用户快照保留商城', () => {
    /** 配置与事件入口 */
    const app = { dataConfig: { getTable: readConfig }, notification: { emit() {} }, heroDataSystem: null,
        taskSystem: { recordTaskProgressByAdd() {} } };
    /** 真实用户模型的快照与购买方法 */
    const User = extractClass('assets/script/model/userModel.ts', [
        'purchaseDailyShopGoods', 'createDefaultCacheSnapshot', 'buildCacheSnapshot', 'applyProgressCacheData',
        'addConsumableItem', 'cloneConsumableCounts',
        'cloneHeroList', 'cloneAttributeUpgradeList', 'cloneNumberList', 'cloneStringList', 'cloneTaskProgressMap', 'cloneTaskCycleData',
        'buildMapHighestUnlockedLevelRecord', 'applyMapHighestUnlockedLevelRecord',
    ], { app, GAME_SAVE_EPOCH: 1, UserModel: { CACHE_VERSION: 1 }, AppEventType: { GAME_UPDATE_GOLD: 'gold' },
        BATTLE_ENTRY_SLOT_CAPACITY: 6, BATTLE_WEAPON_SLOT_CAPACITY: 6 });
    /** 当前用户实例 */
    const user = new User();
    // 纯业务用例隔离异步上传，上传完整性由云存档集成测试验证。
    user.requestItemCloudSave = () => {};
    user.dailySign = new DailySignData(() => readConfig('dailySignData'), () => {});
    /** 最近一次完整持久化快照 */
    let saved;
    user._physical = { maxPhysical: 30 };
    user._mapHighestUnlockedLevelMap = new Map();
    user._clearedMapIdSet = new Set();
    user._iaaStatistics = null;
    user.reportIaaItemChange = () => {};
    user.saveToLocalCache = () => { saved = user.buildCacheSnapshot(); };
    user.dailyShop = new DailyShopData(readConfig, user.saveToLocalCache, () => user._gold,
        (itemId, count, price) => user.purchaseDailyShopGoods(itemId, count, price));
    /** 正式装备和成长表 */
    const equipmentTable = readConfig('equipmentData');
    /** 正式装备成长参数 */
    const growthTable = readConfig('equipmentGrowthData');
    user.equipment = new EquipmentData(() => equipmentTable, user.saveToLocalCache, grade => growthTable[grade], calculatePower);
    // 用户快照新增账号天赋字段，测试账号使用正式模型迁移旧存档。
    user.talent = new (loadSource('assets/script/model/talentData.ts').TalentData)(() => readConfig('talentData'), () => {}, () => user._gold);
    user.applyProgressCacheData(user.createDefaultCacheSnapshot().progress);
    user._gold = 100000;
    /** 正式碎片发奖方法 */
    const { HeroDataSystem } = loadSource('assets/script/game/entity/hero/heroDataSystem.ts', app);
    /** 本次发奖使用的角色编号索引 */
    const heroMap = new Map(Object.entries(readConfig('heroData')).map(([key, row]) => [Number(key), { ...row, heroId: Number(key) }]));
    app.heroDataSystem = new HeroDataSystem({
        get heroList() { return user._heroList; },
        set heroList(value) { user._heroList = value; user.saveToLocalCache(); },
    }, { heroRuntimeMap: heroMap, getHeroRuntime: id => heroMap.get(id) });
    /** 使用第一个候选，使碎片固定发给初始角色 */
    const originalRandom = Math.random;
    try {
        Math.random = () => 0;
        user.dailyShop.ensureToday();
    } finally {
        Math.random = originalRandom;
    }
    /** 购买前余额 */
    const before = user._gold;
    /** 购买前两件商品 */
    const offers = user.dailyShop.getOffers();
    assert.equal(user.dailyShop.buy(1, user.dailyShop.revision), 'success');
    assert.equal(saved.progress.gold, before - offers[0].price);
    assert.equal(saved.progress.equipment.warehouse[0].itemId, offers[0].itemId);
    assert.equal(saved.progress.dailyShop.slots[0].boughtCount, 1);
    assert.equal(user.dailyShop.buy(2, user.dailyShop.revision), 'success');
    assert.equal(saved.progress.gold, before - offers[0].price - offers[1].price);
    assert.equal(saved.progress.equipment.warehouse.length, 2);
    assert.equal(saved.progress.dailyShop.slots[1].boughtCount, 1);
    user.dailyShop.restore(undefined);
    user.applyProgressCacheData(saved.progress);
    assert.deepEqual(user.dailyShop.snapshot(), saved.progress.dailyShop);
    assert.equal(user._gold, saved.progress.gold);
    user.dailySign.restore({ claimedDays: 1, lastClaimDate: user.dailySign.today });
    user.saveToLocalCache();
    user.dailySign.restore(undefined);
    user.applyProgressCacheData(saved.progress);
    assert.deepEqual(user.dailySign.snapshot(), saved.progress.dailySign);
    assert.equal(user.dailySign.getStatus(2), 'locked');
    /** 非碎片消耗品购买与金币在同一份用户快照中保存 */
    const beforeConsumable = user._gold;
    user.purchaseDailyShopGoods(20003, 2, 100);
    assert.equal(saved.progress.gold, beforeConsumable - 100);
    assert.equal(saved.progress.consumableCounts[20003], 2);
    user._consumableCounts[20003] = 99;
    user.applyProgressCacheData(saved.progress);
    assert.equal(user._consumableCounts[20003], 2);
    user._consumableCounts[20003] = 3;
    assert.equal(saved.progress.consumableCounts[20003], 2);
});

test('真实广告按钮取消不扣次数，重复点击只播放一次，窗口销毁后仍兑现奖励', async () => {
    /** 当前测试商城 */
    const state = createShop();
    /** 广告调用次数 */
    let adCalls = 0;
    /** 当前待完成广告的回调 */
    let finishAd;
    /** 模拟窗口是否仍然有效 */
    let valid = true;
    /** 界面刷新计数 */
    let draws = 0;
    /** 广告与商城入口 */
    const app = { userModel: { dailyShop: state.shop }, uiMgr: { showTopWindow() {} }, sdkMgr: {
        playRewardedVideo() { adCalls++; return new Promise(resolve => { finishAd = resolve; }); },
        trackRewardedVideoAdPlacementShow() {},
    } };
    /** 真实广告刷新方法 */
    const Window = extractClass('assets/script/game/window/shopWindow.ts', ['onClickRefresh'], {
        app, AppEventType: { GAME_TIPS_WINDOW: 'tips' }, RewardedVideoAdPlacement: { REFRESH: 25 }, isValid: () => valid,
    });
    /** 测试窗口，节点渲染独立计数 */
    const window = new Window();
    window.node = {};
    window._refreshing = false;
    window.refreshTime = () => { state.shop.ensureToday(); draws++; };
    /** 第一次广告，取消不刷新 */
    const cancelled = window.onClickRefresh();
    await window.onClickRefresh();
    assert.equal(adCalls, 1);
    assert.equal(state.shop.remainingRefreshCount, 5);
    finishAd(false);
    await cancelled;
    assert.equal(state.shop.remainingRefreshCount, 5);
    assert.equal(window._refreshing, false);
    /** 第二次广告播放完成前窗口已经销毁 */
    const rewarded = window.onClickRefresh();
    /** 销毁前已有的界面刷新次数 */
    const before = draws;
    valid = false;
    finishAd(true);
    await rewarded;
    assert.equal(state.shop.remainingRefreshCount, 4);
    assert.equal(draws, before);
    assert.equal(window._refreshing, false);
});

/** 创建使用真实点击和购买方法的确认流程 */
function createPurchaseWindow(state) {
    /** 已展示的购买确认参数 */
    const popups = [];
    /** 用户可见的业务提示 */
    const tips = [];
    /** 购买成功后显示的物品及数量 */
    const receivedItems = [];
    /** 售罄动画和音效的实际触发次数 */
    let animations = 0;
    /** 售罄音效触发次数 */
    let sounds = 0;
    /** 本次确认流程的应用入口 */
    /** 使用真实装备表初始化确认窗 */
    const equipmentData = readConfig('equipmentData');
    const app = { userModel: { dailyShop: state.shop, equipment: { getRow: id => equipmentData[id] } }, audioMgr: {
        playSoldOutClip() { sounds++; },
    }, uiMgr: {
        showTopWindow(event, message) { tips.push(message); },
        showUniqueWindow(event, data) { popups.push(data); return Promise.resolve({}); },
        showWindow(event, data) { receivedItems.push(data); return Promise.resolve({}); },
    } };
    /** 正式商城点击和确认后购买方法 */
    const Window = extractClass('assets/script/game/window/shopWindow.ts', ['onClickProduct', 'purchaseProduct', 'refreshProducts', 'revealSoldOut', 'onClickRefreshPurchase'], {
        app, AppEventType: { GAME_TIPS_WINDOW: 'tips', GAME_ITEM_POP_WINDOW: 'confirm', GAME_GET_ITEM_WINDOW: 'received' },
        isValid: node => node.valid, Animation: 'Animation', UITransform: 'UITransform',
        RewardedVideoAdPlacement: { REFRESH: 25 },
    });
    /** 测试商城窗口 */
    const window = new Window();
    state.shop.ensureToday();
    window._revision = state.shop.revision;
    window._refreshing = false;
    window.node = { valid: true };
    window._pendingSoldOut = new Map();
    window._products = state.shop.getOffers().map(offer => ({
        slotId: offer.slotId, node: {}, item: { setData() {} }, title: {}, price: { node: { setPosition() {} } }, limit: {},
        goldIcon: {}, refreshIcon: {},
        soldOut: { active: false, getComponent() { return { play() { animations++; } }; } },
    }));
    window._scroll = { stopAutoScroll() {} };
    window._content = { getComponent: () => ({}), setPosition() {} };
    window._page = { text() {} };
    app.sdkMgr = { trackRewardedVideoAdPlacementShow() {} };
    window.refreshTime = () => window.refreshProducts();
    return { window, app, popups, tips, receivedItems, animations: () => animations, sounds: () => sounds };
}

test('点击未售罄商品只打开确认弹窗，确认后才扣费发奖；售罄点击只提示', () => {
    /** 当前商城及确认流程 */
    const state = createShop();
    /** 使用真实方法的商城窗口 */
    const flow = createPurchaseWindow(state);
    /** 首个槽位展示商品 */
    const offer = state.shop.getOffers()[0];
    /** 打开确认前余额 */
    const before = state.gold();
    flow.window.onClickProduct({ slotId: offer.slotId });
    assert.equal(flow.popups.length, 1);
    assert.equal(flow.popups[0].item.itemId, offer.itemId);
    assert.equal(flow.popups[0].item.enhanceLevel, readConfig("equipmentData")[offer.itemId].initEnhanceLevel);
    assert.equal(state.gold(), before);
    assert.equal(state.equipment.warehouse.length, 0);
    assert.equal(flow.receivedItems.length, 0);
    flow.popups[0].onConfirm();
    assert.equal(state.gold(), before - offer.price);
    assert.equal(state.equipment.warehouse.length, offer.quantity);
    assert.deepEqual(flow.receivedItems.flatMap(data => data.items), [{ itemId: offer.itemId, count: offer.quantity }]);
    assert.equal(flow.window._products[0].soldOut.active, false);
    flow.window.refreshProducts();
    assert.equal(flow.window._products[0].soldOut.active, false);
    assert.equal(flow.animations(), 0);
    assert.equal(flow.sounds(), 0);
    flow.receivedItems[0].onClosed();
    assert.equal(flow.window._products[0].soldOut.active, true);
    assert.equal(flow.animations(), 1);
    assert.equal(flow.sounds(), 1);
    flow.receivedItems[0].onClosed();
    assert.equal(flow.animations(), 1);
    assert.equal(flow.sounds(), 1);
    flow.window.onClickProduct({ slotId: offer.slotId });
    assert.equal(flow.popups.length, 1);
    assert.equal(flow.tips.at(-1), '今日已售罄');
    assert.equal(flow.receivedItems.length, 1);
    assert.equal(state.gold(), before - offer.price);
});

test('确认时重新检查金币和商品轮次，弹窗期间刷新不会购买新商品', () => {
    /** 当前商城及确认流程 */
    const state = createShop();
    /** 使用真实方法的商城窗口 */
    const flow = createPurchaseWindow(state);
    flow.window.onClickProduct({ slotId: 1 });
    state.setGold(0);
    flow.popups[0].onConfirm();
    assert.equal(state.gold(), 0);
    assert.equal(state.shop.getOffers()[0].remainingCount, 1);
    assert.equal(flow.tips.at(-1), '金币不足');
    assert.equal(flow.receivedItems.length, 0);
    state.setGold(1000000);
    flow.window.onClickProduct({ slotId: 1 });
    state.shop.refreshGoods();
    flow.window.refreshProducts();
    flow.popups[1].onConfirm();
    assert.equal(state.gold(), 1000000);
    assert.equal(state.equipment.warehouse.length, 0);
    assert.equal(flow.tips.at(-1), '商品已刷新，请重新选择');
    assert.equal(flow.receivedItems.length, 0);
});

test('购买弹窗取消不扣费，关闭动画期间连续确认只执行一次购买', () => {
    /** 当前商城及确认流程 */
    const state = createShop();
    /** 使用真实方法的商城窗口 */
    const flow = createPurchaseWindow(state);
    flow.window.onClickProduct({ slotId: 1 });
    /** 正式购买弹窗的确认和取消方法 */
    const Popup = extractClass('assets/script/game/window/itemPopWindow.ts', ['onClickConfirm', 'onClickCancel']);
    /** 即将取消的弹窗 */
    const cancelled = new Popup();
    cancelled._data = flow.popups[0];
    cancelled._handled = false;
    cancelled.closeSelf = () => {};
    cancelled.onClickCancel();
    cancelled.onClickConfirm();
    assert.equal(state.gold(), 1000000);
    assert.equal(state.equipment.warehouse.length, 0);
    assert.equal(flow.receivedItems.length, 0);
    /** 确认购买的弹窗 */
    const confirmed = new Popup();
    confirmed._data = flow.popups[0];
    confirmed._handled = false;
    confirmed.closeSelf = () => {};
    confirmed.onClickConfirm();
    confirmed.onClickConfirm();
    confirmed.onClickCancel();
    assert.equal(state.equipment.warehouse.length, 1);
    assert.equal(flow.receivedItems.length, 1);
});

test('奖励关闭前商品刷新或商城销毁，不对新商品播放旧售罄反馈', () => {
    /** 奖励弹窗仍打开时，将实际商城推进到下一轮 */
    const currentState = createShop();
    const current = createPurchaseWindow(currentState);
    current.window.onClickProduct({ slotId: 1 });
    current.popups[0].onConfirm();
    currentState.shop.refreshGoods();
    current.window.refreshProducts();
    current.receivedItems[0].onClosed();
    assert.equal(current.animations(), 0);
    assert.equal(current.sounds(), 0);
    assert.equal(current.window._products[0].soldOut.active, false);
    /** 已销毁商城的回调只结束等待，不访问节点组件 */
    const destroyed = createPurchaseWindow(createShop());
    destroyed.window.onClickProduct({ slotId: 1 });
    destroyed.popups[0].onConfirm();
    destroyed.window.node.valid = false;
    destroyed.receivedItems[0].onClosed();
    assert.equal(destroyed.animations(), 0);
    assert.equal(destroyed.sounds(), 0);
});

test('限购多次的商品未买完时，关闭奖励弹窗不播放售罄反馈', () => {
    /** 配置测试副本 */
    const tables = Object.fromEntries(['dailyShopSlotData', 'shopGoodsPoolData', 'equipmentData', 'consumableData'].map(name => [name, readConfig(name)]));
    tables.dailyShopSlotData[1].buyLimit = 2;
    /** 固定装备商品，测试限购耗尽后的售罄表现而非道具广告恢复。 */
    tables.dailyShopSlotData[1].poolId = 901;
    tables.shopGoodsPoolData[900001] = { poolId: 901, itemId: 601, quantity: 1, weight: 1, enabled: 1, isRepeat: true };
    /** 支持两次购买的商城 */
    const shop = new DailyShopData(name => tables[name], () => {}, () => 1000000, () => {});
    /** 使用真实购买与展示方法 */
    const flow = createPurchaseWindow({ shop });
    flow.window.onClickProduct({ slotId: 1 });
    flow.popups[0].onConfirm();
    flow.receivedItems[0].onClosed();
    assert.equal(flow.window._products[0].soldOut.active, false);
    assert.equal(flow.animations(), 0);
    assert.equal(flow.sounds(), 0);
    flow.window.onClickProduct({ slotId: 1 });
    flow.popups[1].onConfirm();
    assert.equal(flow.window._products[0].soldOut.active, false);
    flow.receivedItems[1].onClosed();
    assert.equal(flow.window._products[0].soldOut.active, true);
    assert.equal(flow.animations(), 1);
    assert.equal(flow.sounds(), 1);
});

test('获得物品窗口在销毁阶段才通知关闭，未传回调的其他奖励保持兼容', () => {
    /** 记录销毁生命周期顺序 */
    const events = [];
    /** 正式奖励窗口销毁方法 */
    const Reward = extractClass('assets/script/game/window/getItemWindow.ts', ['onDestroy']);
    Object.setPrototypeOf(Reward.prototype, { onDestroy() { events.push('base'); } });
    /** 已绑定关闭回调的商城奖励窗口 */
    const reward = new Reward();
    reward._onClosed = () => events.push('closed');
    assert.deepEqual(events, []);
    reward.onDestroy();
    assert.deepEqual(events, ['base', 'closed']);
    /** 签到等未绑定关闭回调的奖励窗口 */
    const ordinary = new Reward();
    ordinary.onDestroy();
    assert.deepEqual(events, ['base', 'closed', 'base']);
});

test('非装备商品每天可恢复一次购买，广告不扣金币不发奖，装备不允许恢复', () => {
    /** 使用正式商品配置和购买入口 */
    const state = createShop();
    state.shop.ensureToday();
    /** 当前商品轮次 */
    const revision = state.shop.revision;
    /** 固定装备槽位及非装备槽位 */
    const [equipment, fragment] = state.shop.getOffers();
    assert.equal(state.shop.refreshPurchase(fragment.slotId, revision), 'unavailable');
    state.shop.buy(equipment.slotId, revision);
    assert.equal(state.shop.refreshPurchase(equipment.slotId, revision), 'unavailable');
    state.shop.buy(fragment.slotId, revision);
    assert.equal(state.shop.getOffers()[1].canRefreshPurchase, true);
    /** 广告前金币和物品数量 */
    const beforeGold = state.gold();
    /** 广告前碎片数量 */
    const beforeFragments = state.fragments.get(fragment.itemId);
    assert.equal(state.shop.refreshPurchase(fragment.slotId, revision), 'success');
    assert.equal(state.gold(), beforeGold);
    assert.equal(state.fragments.get(fragment.itemId), beforeFragments);
    assert.equal(state.shop.getOffers()[1].remainingCount, 1);
    assert.equal(state.shop.remainingRefreshCount, 5);
    assert.equal(state.shop.refreshPurchase(fragment.slotId, revision), 'unavailable');
    assert.equal(state.shop.buy(fragment.slotId, revision), 'success');
    assert.equal(state.gold(), beforeGold - fragment.price);
    assert.equal(state.shop.getOffers()[1].canRefreshPurchase, false);
    assert.equal(state.shop.refreshPurchase(fragment.slotId, revision), 'unavailable');
    /** 重启后仍不得恢复第二次 */
    const reopened = createShop();
    reopened.shop.restore(state.saved());
    reopened.shop.ensureToday();
    assert.equal(reopened.shop.refreshPurchase(fragment.slotId, revision), 'unavailable');
});

test('恢复额度按槽位独立记录，整店刷新保留已用额度，跨日重置并拒绝旧广告', () => {
    /** 正式商城及当日轮次 */
    const state = createShop();
    state.shop.ensureToday();
    /** 恢复前轮次 */
    const revision = state.shop.revision;
    state.shop.buy(2, revision);
    state.shop.refreshPurchase(2, revision);
    assert.equal(state.shop.snapshot().slots[0].purchaseRefreshUsed, false);
    assert.equal(state.shop.snapshot().slots[1].purchaseRefreshUsed, true);
    state.shop.refreshGoods();
    assert.equal(state.shop.snapshot().slots[1].purchaseRefreshUsed, true);
    assert.equal(state.shop.refreshPurchase(2, revision), 'refreshed');
    state.shop.buy(2, state.shop.revision);
    assert.equal(state.shop.getOffers()[1].canRefreshPurchase, false);
    /** 模拟昨日用完恢复额度的存档 */
    const yesterday = state.shop.snapshot();
    yesterday.day = new Date(new Date(yesterday.day).setDate(new Date(yesterday.day).getDate() - 1)).getTime();
    state.shop.restore(yesterday);
    /** 昨日广告所对应的商品轮次 */
    const oldRevision = state.shop.revision;
    assert.equal(state.shop.refreshPurchase(2, oldRevision), 'refreshed');
    assert.ok(state.shop.snapshot().slots.every(slot => slot.purchaseRefreshUsed === false));
    assert.ok(state.shop.getOffers().every(offer => offer.remainingCount === offer.buyLimit));
    state.shop.buy(2, state.shop.revision);
    assert.equal(state.shop.getOffers()[1].canRefreshPurchase, true);
});

test('旧存档迁移购买恢复字段，损坏字段显式报错且快照不共享引用', () => {
    /** 当前商城存档 */
    const state = createShop();
    state.shop.ensureToday();
    /** 模拟旧版本尚未存储恢复额度 */
    const legacy = state.shop.snapshot();
    legacy.slots.forEach(slot => { delete slot.purchaseRefreshUsed; });
    state.shop.restore(legacy);
    assert.ok(state.shop.snapshot().slots.every(slot => slot.purchaseRefreshUsed === false));
    legacy.slots[1].boughtCount = 1;
    assert.equal(state.shop.getOffers()[1].remainingCount, 1);
    legacy.slots[1].purchaseRefreshUsed = 'false';
    assert.throws(() => state.shop.restore(legacy), /商城槽位存档非法/);
});

test('非装备购买后切换广告图标和刷新购买，恢复后回到金币购买且不触发售罄动画', async () => {
    /** 使用真实窗口方法及正式商城数据 */
    const state = createShop();
    /** 当前窗口交互与渲染记录 */
    const flow = createPurchaseWindow(state);
    /** 广告播放次数 */
    let adCalls = 0;
    flow.app.sdkMgr = { trackRewardedVideoAdPlacementShow() {}, async playRewardedVideo() { adCalls++; return true; } };
    flow.window.onClickProduct({ slotId: 2 });
    flow.popups[0].onConfirm();
    flow.receivedItems[0].onClosed();
    /** 当前非装备商品视图 */
    const product = flow.window._products[1];
    assert.equal(product.soldOut.active, false);
    assert.equal(product.price.string, '刷新购买');
    assert.equal(product.goldIcon.active, false);
    assert.equal(product.refreshIcon.active, true);
    assert.equal(flow.animations(), 0);
    await flow.window.onClickRefreshPurchase(2, state.shop.revision);
    assert.equal(adCalls, 1);
    assert.equal(product.price.string, String(state.shop.getOffers()[1].price));
    assert.equal(product.goldIcon.active, true);
    assert.equal(product.refreshIcon.active, false);
    flow.window.onClickProduct({ slotId: 2 });
    flow.popups[1].onConfirm();
    flow.receivedItems[1].onClosed();
    assert.equal(product.soldOut.active, false);
    assert.equal(product.price.string, '今日已售罄');
    assert.equal(product.refreshIcon.active, false);
    flow.window.onClickProduct({ slotId: 2 });
    assert.equal(adCalls, 1);
    assert.equal(flow.tips.at(-1), '今日已售罄');
    assert.equal(flow.animations(), 0);
});

test('恢复购买广告取消保留额度，连续点击不重复播放，销毁后仍保存有效奖励', async () => {
    /** 当前商城及真实点击流程 */
    const state = createShop();
    /** 当前窗口交互 */
    const flow = createPurchaseWindow(state);
    state.shop.buy(2, state.shop.revision);
    flow.window.refreshProducts();
    /** 广告实际调用次数 */
    let adCalls = 0;
    /** 当前广告完成回调 */
    let finishAd;
    flow.app.sdkMgr = { trackRewardedVideoAdPlacementShow() {}, playRewardedVideo() { adCalls++; return new Promise(resolve => { finishAd = resolve; }); } };
    /** 第一次广告取消，点击购买入口不会重放 */
    const cancelled = flow.window.onClickRefreshPurchase(2, state.shop.revision);
    flow.window.onClickProduct({ slotId: 2 });
    assert.equal(adCalls, 1);
    finishAd(false);
    await cancelled;
    assert.equal(flow.window._refreshing, false);
    assert.equal(state.shop.getOffers()[1].canRefreshPurchase, true);
    /** 第二次通过真实商品入口播放，窗口销毁仍兑现奖励 */
    flow.window.onClickProduct({ slotId: 2 });
    assert.equal(adCalls, 2);
    flow.window.node.valid = false;
    finishAd(true);
    await Promise.resolve();
    assert.equal(state.shop.getOffers()[1].remainingCount, 1);
    assert.equal(state.saved().slots[1].purchaseRefreshUsed, true);
    assert.equal(flow.window._refreshing, false);
});

test('恢复购买广告期间整店刷新，完成回调不覆盖新商品和恢复额度', async () => {
    /** 当前商城与真实广告恢复方法 */
    const state = createShop();
    /** 当前窗口交互 */
    const flow = createPurchaseWindow(state);
    state.shop.buy(2, state.shop.revision);
    /** 广告完成回调 */
    let finishAd;
    flow.app.sdkMgr = { trackRewardedVideoAdPlacementShow() {}, playRewardedVideo() { return new Promise(resolve => { finishAd = resolve; }); } };
    /** 广告播放期间换成新一轮商品 */
    const rewarded = flow.window.onClickRefreshPurchase(2, state.shop.revision);
    state.shop.refreshGoods();
    finishAd(true);
    await rewarded;
    assert.equal(state.shop.getOffers()[1].remainingCount, 1);
    assert.equal(state.shop.snapshot().slots[1].purchaseRefreshUsed, false);
    assert.equal(flow.tips.at(-1), '商品已刷新，请重新选择');
});

