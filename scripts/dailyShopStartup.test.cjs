/** 启动时序回归，执行正式用户商城字段初始化与正式存档恢复方法。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
const { DailyShopData } = loadSource('assets/script/model/dailyShopData.ts');

/** 保留正式配置回调，避免测试默认上限掩盖启动阶段提前读表。 */
function createStartupUser(app) {
    /** 正式用户源码语法树。 */
    const source = ts.createSourceFile('userModel.ts', fs.readFileSync(path.join(__dirname, '../assets/script/model/userModel.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
    /** 正式商城字段声明。 */
    const userClass = source.statements.find(node => ts.isClassDeclaration(node) && node.name.text === 'UserModel');
    const shop = userClass.members.find(node => ts.isPropertyDeclaration(node) && node.name.getText(source) === 'dailyShop');
    /** 只隔离用户其他子系统，商城构造参数原样执行。 */
    const compiled = ts.transpileModule(`class StartupUser { ${shop.getText(source)} }`, {
        compilerOptions: { target: ts.ScriptTarget.ES2020 },
    }).outputText;
    const User = new Function('DailyShopData', 'app', compiled + '\nreturn StartupUser;')(DailyShopData, app);
    /** 与App.init一致，存档恢复时尚未设置dataConfig。 */
    const user = new User();
    user.highestClearedMapId = 4;
    user._gold = 10000;
    user.saveToLocalCache = () => {};
    return user;
}

for (const version of [undefined, 1, 2, 3, 4]) test(`商城版本${version === undefined ? '缺省' : version}在配置初始化前恢复，加载后保留次数`, () => {
    /** 模拟App.init尚未创建配置中心的真实阶段。 */
    const app = {};
    const user = createStartupUser(app);
    /** 有效新版本商品编号，分别来自常规池和消耗品池。 */
    const goods = Object.entries(readConfig('shopGoodsPoolData'));
    const regularGoodsId = Number(goods.find(([, row]) => row.enabled === 1 && row.poolId === 100)[0]);
    const consumableGoodsId = Number(goods.find(([, row]) => row.enabled === 1 && row.poolId === 200)[0]);
    /** 三组槽位新版本中的装备池商品。 */
    const equipmentGoodsId = Number(goods.find(([, row]) => row.enabled === 1 && row.poolId === 300)[0]);
    const snapshot = { day: new Date().setHours(0, 0, 0, 0), configVersion: version, refreshCount: 5,
        slots: Array.from({ length: version === 2 || version === 3 || version === 4 ? 12 : 8 }, (_, index) => ({ slotId: index + 1,
            goodsId: (version === 3 || version === 4) && index < 4 ? equipmentGoodsId : index < 8 ? regularGoodsId : consumableGoodsId,
            boughtCount: 1, purchaseRefreshUsed: true })) };
    user.dailyShop.restore(snapshot);
    assert.deepEqual(user.dailyShop.snapshot(), snapshot);
    /** 配置随后初始化，降低额度不会把历史合法次数当损坏存档或产生负剩余次数。 */
    app.dataConfig = { getTable: name => name === 'gameRules' ? { 1: { shopRefreshLimit: 3 } } : readConfig(name) };
    user.dailyShop.ensureToday();
    assert.equal(user.dailyShop.snapshot().refreshCount, 5);
    assert.equal(user.dailyShop.remainingRefreshCount, 0);
    assert.equal(user.dailyShop.getOffers().length, 12);
    assert.equal(user.dailyShop.refreshGoods(), false);
    assert.equal(user.dailyShop.snapshot().slots[0].boughtCount, 1);
    assert.equal(user.dailyShop.snapshot().configVersion, 4);
    assert.ok(user.dailyShop.snapshot().slots.slice(0, snapshot.slots.length).every(slot => slot.boughtCount === 1 && slot.purchaseRefreshUsed));
    assert.ok(user.dailyShop.snapshot().slots.slice(snapshot.slots.length).every(slot => slot.boughtCount === 0 && !slot.purchaseRefreshUsed));
    if (version === 3 || version === 4) assert.deepEqual(user.dailyShop.snapshot(), { ...snapshot, configVersion: 4 });
    /** 同日再次进入不得重抽或恢复已使用额度。 */
    const migrated = user.dailyShop.snapshot();
    user.dailyShop.ensureToday();
    assert.deepEqual(user.dailyShop.snapshot(), migrated);
});

test('正式商店4装备、4全物品含碎片、4消耗品不含碎片，源配置与运行配置一致', () => {
    /** 两份正式配置以及物品分类。 */
    const slots = readConfig('dailyShopSlotData');
    const goods = readConfig('shopGoodsPoolData');
    const equipment = readConfig('equipmentData');
    const consumables = readConfig('consumableData');
    assert.deepEqual(Object.values(slots).map(row => row.poolId), [300, 300, 300, 300, 100, 100, 100, 100, 200, 200, 200, 200]);
    /** 每个池的启用商品，按真实配置检查类别边界。 */
    const pools = new Map([100, 200, 300].map(id => [id, Object.values(goods).filter(row => row.enabled === 1 && row.poolId === id)]));
    assert.ok(pools.get(300).every(row => equipment[row.itemId] !== undefined && equipment[row.itemId].systemOnly !== true));
    assert.ok(pools.get(200).every(row => consumables[row.itemId] !== undefined && consumables[row.itemId].itemType !== 'fragment'));
    assert.deepEqual(pools.get(100).filter(row => consumables[row.itemId] !== undefined && consumables[row.itemId].itemType === 'fragment').map(row => row.itemId).sort(), [20001, 20002]);
    assert.deepEqual(pools.get(300).map(row => row.itemId).sort(), Object.entries(equipment).filter(([, row]) => row.systemOnly !== true).map(([id]) => Number(id)).sort());
    assert.deepEqual(pools.get(100).filter(row => equipment[row.itemId] !== undefined).map(row => [row.itemId, row.weight]), pools.get(300).map(row => [row.itemId, row.weight]));
    for (const name of ['dailyShopSlotData', 'shopGoodsPoolData']) {
        assert.deepEqual(JSON.parse(fs.readFileSync(path.join(__dirname, '../配置表_程序/gameConfig', `${name}.json`), 'utf8')), readConfig(name));
    }
    /** 固定抽取各池首行，全物品槽必须真实抽到碎片。 */
    const originalRandom = Math.random;
    try {
        Math.random = () => 0;
        const shop = new DailyShopData(readConfig, () => {}, () => 0, () => {});
        shop.ensureToday();
        const offers = shop.getOffers();
        assert.ok(offers.slice(0, 4).every(offer => offer.isEquipment));
        assert.ok(offers.slice(4, 8).every(offer => consumables[offer.itemId].itemType === 'fragment'));
        assert.ok(offers.slice(8).every(offer => !offer.isEquipment && consumables[offer.itemId].itemType !== 'fragment'));
    } finally {
        Math.random = originalRandom;
    }
});

test('首次启动无商城存档不读配置；损坏次数仍明确拒绝', () => {
    /** 无配置的新用户。 */
    const user = createStartupUser({});
    user.dailyShop.restore(undefined);
    assert.equal(user.dailyShop.snapshot(), null);
    user.dailyShop.restore(null);
    assert.equal(user.dailyShop.snapshot(), null);
    for (const refreshCount of [-1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
        assert.throws(() => user.dailyShop.restore({ day: 0, refreshCount, slots: [] }), /商城存档非法/);
    }
});
