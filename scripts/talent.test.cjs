/** 测试入口 */
const { test } = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 正式模块与配置读取 */
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
/** 正式天赋模型 */
const { TalentData, getTalentDescription } = loadSource('assets/script/model/talentData.ts');

/** 以真实配置构建带存档观察的天赋账号 */
function account(initialGold = 1000000000) {
    /** 账号金币 */
    let gold = initialGold;
    /** 最近保存的快照 */
    let saved = null;
    /** 实际进化模型 */
    const talent = new TalentData(() => readConfig('talentData'), price => {
        gold -= price;
        saved = { gold, level: talent.level };
    }, () => gold);
    return { talent, gold: () => gold, saved: () => saved };
}

test('真实百级配置连续解锁，越级、重复和满级点击不扣费', () => {
    /** 可完成全部进化的账号 */
    const state = account();
    assert.equal(state.talent.rows.length, 100);
    assert.equal(state.talent.evolve(2), 'unavailable');
    for (const row of state.talent.rows) {
        /** 购买前余额 */
        const before = state.gold();
        assert.equal(state.talent.evolve(row.level), 'success');
        assert.deepEqual(state.saved(), { gold: before - row.price, level: row.level });
        assert.equal(state.talent.evolve(row.level), 'unavailable');
        assert.equal(state.gold(), before - row.price);
    }
    assert.equal(state.talent.evolve(101), 'unavailable');
});

test('金币不足无修改，恰好够用只扣一次', () => {
    /** 当前第一级价格用于检查差一勾玉与恰好够用的边界。 */
    const firstPrice = readConfig('talentData')[1].price;
    /** 金币不足账号 */
    const poor = account(firstPrice - 1);
    assert.equal(poor.talent.evolve(1), 'insufficientGold');
    assert.equal(poor.talent.level, 0);
    assert.equal(poor.saved(), null);
    /** 恰好够用账号 */
    const exact = account(firstPrice);
    assert.equal(exact.talent.evolve(1), 'success');
    assert.equal(exact.gold(), 0);
    assert.equal(exact.talent.evolve(1), 'unavailable');
});

test('旧存档迁移、重新打开与无效存档显式报错', () => {
    /** 恢复账号 */
    const state = account();
    state.talent.restore(undefined);
    assert.equal(state.talent.level, 0);
    state.talent.restore(33);
    assert.equal(state.talent.level, 33);
    assert.equal(state.talent.evolve(33), 'unavailable');
    assert.equal(state.talent.evolve(34), 'success');
    assert.throws(() => state.talent.restore(-1), /存档等级非法/);
    assert.throws(() => state.talent.restore(1.5), /存档等级非法/);
    assert.throws(() => account().talent.restore(NaN), /存档等级非法/);
    assert.throws(() => state.talent.restore(101), /超出/);
});

test('配置缺级或未知属性直接报错，保存失败回滚进化状态', () => {
    /** 不连续配置 */
    const broken = new TalentData(() => ({ 1: { level: 2, talentType: 'attack', value: 1, price: 1 } }), () => {}, () => 1);
    assert.throws(() => broken.rows, /配置非法/);
    /** 无法识别的配置 */
    const unknown = new TalentData(() => ({ 1: { level: 1, talentType: 'unknown', value: 1, price: 1 } }), () => {}, () => 1);
    assert.throws(() => unknown.rows, /配置非法/);
    /** 模拟存档失败 */
    const failed = new TalentData(() => readConfig('talentData'), () => { throw new Error('保存失败'); }, () => 1000);
    assert.throws(() => failed.evolve(1), /保存失败/);
    assert.equal(failed.level, 0);
    assert.equal(failed.totals.attack, 0);
});

test('累计使用每级新增量，暴击单位转换一致，恢复后缓存正确失效', () => {
    /** 三级账号 */
    const state = account();
    state.talent.restore(3);
    assert.equal(state.talent.totals.attack, 4);
    assert.equal(state.talent.totals.maxHp, 100);
    assert.equal(state.talent.totals.armor, 10);
    assert.equal(state.talent.totals, state.talent.totals);
    state.talent.restore(33);
    assert.equal(state.talent.totals.critRate, 0.5);
    assert.equal(state.talent.totals.critDamage, 10);
    assert.equal(state.talent.totals.moveSpeed, 5);
    assert.equal(state.talent.totals.monsterDamageReduction, 10);
    assert.equal(state.talent.totals.bossDamageReduction, 20);
    assert.equal(state.talent.totals.monsterDamageBonus, 6);
    assert.equal(state.talent.totals.bossDamageBonus, 12);
    assert.equal(getTalentDescription(state.talent.rows[30]), '暴击率+0.5%');
    assert.equal(getTalentDescription(state.talent.rows[31]), '暴击伤害+10%');
    assert.equal(getTalentDescription(state.talent.rows[14]), '生命恢复+2');
    assert.equal(state.talent.effects.find(effect => effect.key === 'addCritRate').value, 0.5);
    // 满级攻击与固定附伤遵守本轮预算，生存属性仍使用原来的累计值。
    state.talent.restore(100);
    assert.equal(state.talent.totals.attack, 180);
    assert.equal(state.talent.totals.monsterDamageBonus, 36);
    assert.equal(state.talent.totals.bossDamageBonus, 63);
    assert.equal(state.talent.totals.maxHp, 3500);
    assert.equal(state.talent.totals.armor, 470);
});

test('实际用户扣费方法一次保存金币和进度，保存失败时两者均回滚', () => {
    /** 正式用户方法提取器 */
    const { extractClass } = require('./phase0TestHelpers.cjs');
    /** 可观察的余额通知 */
    const notifications = [];
    /** 提取的正式扣费与进化入口 */
    const User = extractClass('assets/script/model/userModel.ts', ['purchaseTalent', 'evolveTalent'], {
        app: { notification: { emit: event => notifications.push(event) } },
        AppEventType: { GAME_UPDATE_GOLD: 'gold' },
    });
    /** 本次账号 */
    const user = new User();
    user._gold = readConfig('talentData')[1].price;
    user.talent = new TalentData(() => readConfig('talentData'), price => user.purchaseTalent(price), () => user._gold);
    /** 实际落盘内容 */
    let saved = null;
    user.saveToLocalCache = () => { saved = { gold: user._gold, talentLevel: user.talent.level }; };
    user.reportIaaItemChange = () => {};
    assert.equal(user.evolveTalent(1), 'success');
    assert.deepEqual(saved, { gold: 0, talentLevel: 1 });
    assert.deepEqual(notifications, ['gold']);
    assert.equal(user.evolveTalent(1), 'unavailable');
    user._gold = 340;
    user.saveToLocalCache = () => { throw new Error('本地存储写入失败'); };
    assert.throws(() => user.evolveTalent(2), /本地存储写入失败/);
    assert.equal(user._gold, 340);
    assert.equal(user.talent.level, 1);
    assert.deepEqual(notifications, ['gold']);
});
