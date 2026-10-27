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

for (const version of [undefined, 1, 2]) test(`商城版本${version === undefined ? '缺省' : version}在配置初始化前恢复，加载后保留次数`, () => {
    /** 模拟App.init尚未创建配置中心的真实阶段。 */
    const app = {};
    const user = createStartupUser(app);
    /** 有效新版本商品编号，分别来自常规池和消耗品池。 */
    const goods = Object.entries(readConfig('shopGoodsPoolData'));
    const regularGoodsId = Number(goods.find(([, row]) => row.enabled === 1 && row.poolId === 100)[0]);
    const consumableGoodsId = Number(goods.find(([, row]) => row.enabled === 1 && row.poolId === 200)[0]);
    const snapshot = { day: new Date().setHours(0, 0, 0, 0), configVersion: version, refreshCount: 5,
        slots: Array.from({ length: version === 2 ? 12 : 8 }, (_, index) => ({ slotId: index + 1,
            goodsId: index < 8 ? regularGoodsId : consumableGoodsId, boughtCount: 1, purchaseRefreshUsed: true })) };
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
