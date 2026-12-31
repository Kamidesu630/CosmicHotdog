'use strict';
/** 以正式弹匣实现和读档方法验证两职业的战斗时钟。 */
const { loadSource } = require('./combatPowerTestHelpers.cjs');
const { extractClass } = require('./phase0TestHelpers.cjs');
const assert = require('node:assert/strict');
const { test } = require('node:test');

function setup(hero) {
    /** 两项独立等级及跨枪型零级对照。 */
    const levels = { 'MG-01': 0, 'MG-02': 0, 'SMG-01': 0, 'SMG-04': 0, 'SG-02': 0, 'AR-02': 0 };
    /** 首关当前战斗。 */
    const data = { useCityRifle: true, cityHeroId: hero, cityWeapon: 'hmg', battleTimeSystem: { elapsedSeconds: 0 },
        cityEntries: { level: id => { assert.ok(Object.hasOwn(levels,id)); return levels[id]; } } };
    /** 正式局内装配方法。 */
    const { WeaponMagazine } = loadSource('assets/script/game/entity/hero/heroWeapon.ts', { combatData: data });
    return { data, levels, create: () => WeaponMagazine.forCity(100, 4) };
}

test('重机枪两职业逐级扩容不赠弹，换弹只在空仓锁定等级，读档不叠加', () => {
    for (const hero of [1, 2]) {
        /** 角色被动只影响初始容量。 */
        const base = hero === 1 ? 100 : 110;
        for (let level = 1; level <= 5; level++) {
            /** 各级从独立战斗开始。 */
            const { data, levels, create } = setup(hero);
            /** 原弹匣。 */
            const live = create();
            assert.equal(live.capacity, base);
            live.restore({ rounds: 1, reloadRemaining: 0 });
            levels['MG-02'] = level;
            assert.ok(live.tryFire());
            /** 从基础秒数计算，不对已缩短的秒数再乘。 */
            const duration = 4 * (1 - 0.08 * level);
            assert.equal(live.reloadRemaining, duration);
            data.battleTimeSystem.elapsedSeconds = 0.125;
            levels['MG-01'] = level;
            levels['MG-02'] = 5;
            live.refreshCityCapacity();
            live.refreshCityCapacity();
            assert.equal(live.capacity, base + 10 * level);
            assert.equal(live.rounds, 0);
            assert.equal(live.reloadRemaining, duration - 0.125);
            /** 读档时英雄可能已取得更高的换弹等级。 */
            const resumed = create();
            resumed.restore(live.snapshot());
            assert.equal(resumed.tryFire(), false);
            assert.deepEqual(resumed.snapshot(), live.snapshot());
            data.battleTimeSystem.elapsedSeconds = duration;
            assert.equal(resumed.rounds, base + 10 * level);
            resumed.restore({ rounds: 1, reloadRemaining: 0 });
            resumed.tryFire();
            assert.ok(Math.abs(resumed.reloadRemaining - 2.4) < 1e-8);
        }
    }
});

test('重机枪换弹到期同帧扩容只增加上限，其他模式不读取成长', () => {
    /** 先按原容量完成换弹。 */
    const { data, levels, create } = setup(1);
    /** 同帧到期的弹匣。 */
    const live = create();
    live.restore({ rounds: 0, reloadRemaining: 4 });
    data.battleTimeSystem.elapsedSeconds = 4;
    levels['MG-01'] = levels['MG-02'] = 5;
    live.refreshCityCapacity();
    assert.equal(live.capacity, 150);
    assert.equal(live.rounds, 100);
    for (const mode of ['smg','shotgun','rifle','hmg']) {
        data.cityWeapon = mode;
        data.useCityRifle = mode !== 'hmg';
        /** 使用同一基础值隔离跨武器读取。 */
        const other = create();
        assert.equal(other.capacity, 100);
        other.restore({ rounds: 1, reloadRemaining: 0 });
        other.tryFire();
        assert.equal(other.reloadRemaining, 4);
    }
});

test('重机枪异常成长仅在明确回退时截断五级以内余弹', () => {
    /** 正式陆战队弹匣和恢复入口。 */
    const { data, create } = setup(2);
    /** 初始容量为一百一十的弹匣。 */
    const magazine = create();
    data.heroData = { weapon: { magazine } };
    /** 只替换应用依赖。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',['restoreCityMagazine'],
        { app:{ combatData:data }, console:{warn(){}} },true);
    /** 同一项存档对照正常与回退情形。 */
    const save = new Save();
    /** 五级扩容可解释的最大余弹。 */
    const snapshot = { cityWeapon:'hmg',cityHeroId:2,magazine:{ rounds:160, reloadRemaining:0 } };
    assert.throws(()=>save.restoreCityMagazine(snapshot), /弹匣存档非法/);
    save.cityEntryFallback = true;
    save.restoreCityMagazine(snapshot);
    assert.equal(magazine.rounds, 110);
    snapshot.magazine.rounds++;
    assert.throws(()=>save.restoreCityMagazine(snapshot), /弹匣存档非法/);
});
