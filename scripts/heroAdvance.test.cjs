/** 测试运行入口 */
const test = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 纯模块及真实配置读取 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 真实方法提取器 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 进阶配置计算 */
const growthModule = loadSource('assets/script/cfg/heroStarGrowthData.ts');

/** 使用真实进阶及预览逻辑，存档写入记录保存在测试中 */
function createHeroes() {
    /** 配置访问及实际属性评分 */
    const app = { dataConfig: { getTable: readConfig }, combatPowerWeightData: { calculate: calculatePower },
        effectRuntimeData: { getEffectRuntime: id => readConfig('effectData')[id] } };
    /** 英雄数据服务 */
    const { HeroDataSystem } = loadSource('assets/script/game/entity/hero/heroDataSystem.ts', app);
    /** 英雄配置及编号索引 */
    const map = new Map(Object.entries(readConfig('heroData')).map(([id, row]) => [Number(id), { ...row, heroId: Number(id) }]));
    /** 存档写入次数 */
    let writes = 0;
    /** 当前测试角色存档 */
    let list = [{ heroId: 1, unlocked: true, outGameLevel: 0, fragmentCount: 0, attributeUpgradeList: [] }];
    /** 存档服务替身 */
    const user = { useHeroId: 1, unlockedExtraShopUpgradeEntryKeyList: [], equipment: {
        getHeroAttributes: () => ({ attack: 10, armor: 5, maxHp: 100, moveSpeed: 0, critRate: 0, critDamage: 0 }),
    }, get heroList() { return list; }, set heroList(value) { list = value; writes++; } };
    app.userModel = user;
    /** 实际进阶服务 */
    const heroes = new HeroDataSystem(user, { heroRuntimeMap: map, getHeroRuntime: id => map.get(id) });
    app.heroDataSystem = heroes;
    return { heroes, user, writes: () => writes };
}

test('碎片不足不扣费，恰好够用升一星，连续点击不能重复扣费', () => {
    /** 测试存档与服务 */
    const state = createHeroes();
    assert.equal(state.heroes.advanceHero(1), null);
    state.heroes.addHeroFragments(20001, 10);
    /** 首次进阶结果 */
    const result = state.heroes.advanceHero(1);
    assert.equal(result.star, 1);
    assert.equal(result.before.attack, 30);
    assert.equal(result.after.attack, 30.9);
    assert.equal(result.after.health, 618);
    assert.equal(state.user.heroList[0].fragmentCount, 0);
    assert.equal(state.heroes.advanceHero(1), null);
    assert.equal(state.writes(), 2);
});

test('五星总计消耗385碎片，属性逐星累计，满星不再扣费', () => {
    /** 测试存档与服务 */
    const state = createHeroes();
    state.heroes.addHeroFragments(20001, 400);
    for (let star = 1; star <= 5; star++) assert.equal(state.heroes.advanceHero(1).star, star);
    assert.equal(state.user.heroList[0].fragmentCount, 15);
    assert.equal(state.heroes.getNextHeroStarGrowth(1), null);
    assert.equal(state.heroes.advanceHero(1), null);
    /** 满星实际预览 */
    const preview = state.heroes.getHeroPreviewAttributes(1);
    assert.equal(preview.attack, 36);
    assert.equal(preview.health, 720);
    assert.equal(preview.displayAttributes.armor, 11.2);
    assert.equal(preview.displayAttributes.critRate, 23);
    assert.equal(preview.displayAttributes.critDamage, 58);
    assert.equal(preview.displayAttributes.hpRegen, 1.12);
    assert.ok(state.heroes.getHeroPower(1).totalPower > calculatePower(state.heroes.getHeroPreviewAttributes(1, 0).powerAttributes).totalPower);
});

test('两个角色碎片独立记录，未解锁角色不能进阶，解锁后保留碎片', () => {
    /** 测试存档与服务 */
    const state = createHeroes();
    state.heroes.addHeroFragments(20002, 10);
    assert.equal(state.heroes.advanceHero(2), null);
    assert.equal(state.user.heroList[0].fragmentCount, 0);
    state.heroes.unlockHero(2);
    assert.equal(state.heroes.advanceHero(2).star, 1);
    assert.equal(state.heroes.getHeroData(2).fragmentCount, 0);
    assert.equal(state.heroes.getHeroData(1).outGameLevel, 0);
    assert.throws(() => state.heroes.addHeroFragments(99999, 1), /没有对应角色/);
    assert.throws(() => state.heroes.addHeroFragments(20001, -1), /数量非法/);
});

test('真实存档克隆保留星级与碎片，旧存档迁移补零，损坏存档显式报错', () => {
    /** 正式存档克隆方法 */
    const User = extractClass('assets/script/model/userModel.ts', ['cloneHeroList', 'cloneAttributeUpgradeList']);
    /** 测试存档克隆实例 */
    const user = new User();
    /** 旧存档角色 */
    const old = { heroId: 1, unlocked: true, outGameLevel: 0, attributeUpgradeList: [] };
    assert.equal(user.cloneHeroList([old])[0].fragmentCount, 0);
    assert.deepEqual(user.cloneHeroList([{ ...old, outGameLevel: 3, fragmentCount: 27 }])[0], { ...old, outGameLevel: 3, fragmentCount: 27 });
    assert.throws(() => user.cloneHeroList([{ ...old, fragmentCount: -1 }]), /存档非法/);
    assert.throws(() => user.cloneHeroList([{ ...old, outGameLevel: 6 }]), /存档非法/);
});

test('非法或缺失成长配置显式报错，计算失败不消耗碎片', () => {
    /** 正式配置副本 */
    const table = readConfig('heroStarGrowthData');
    assert.throws(() => growthModule.getHeroStarEffects(table, 1001, 6), /星级非法/);
    delete table['100101'];
    assert.throws(() => growthModule.getHeroStarEffects(table, 1001, 1), /配置缺失/);
    /** 测试存档与服务 */
    const state = createHeroes();
    state.heroes.addHeroFragments(20001, 10);
    state.heroes.getHeroPreviewAttributes = () => { throw new Error('属性计算异常'); };
    assert.throws(() => state.heroes.advanceHero(1), /属性计算异常/);
    assert.equal(state.user.heroList[0].fragmentCount, 10);
    assert.equal(state.user.heroList[0].outGameLevel, 0);
});

test('碎片使用真实物品拾取入口入库', () => {
    /** 测试存档与服务 */
    const state = createHeroes();
    /** 拾取入口 */
    const Items = extractClass('assets/script/game/battle/systems/battleItemSystem.ts', ['applyItemRuntime'], {
        app: { heroDataSystem: state.heroes },
    });
    new Items().applyItemRuntime({ itemId: 20001, itemType: 'fragment' }, {});
    assert.equal(state.heroes.getHeroData(1).fragmentCount, 1);
});
