'use strict';
/** 使用正式弹仓代码和可控战斗时钟。 */
const { loadSource } = require('./combatPowerTestHelpers.cjs');
const { load, extractClass } = require('./phase0TestHelpers.cjs');
const assert = require('node:assert/strict');
const { test } = require('node:test');

/** 模拟首关已校验的等级，其他武器同样注入等级以检测串用。 */
function setup(hero) {
    /** 每个用例独立初始化。 */
    const data = { useCityRifle: true, cityHeroId: hero, cityWeapon: 'shotgun',
        battleTimeSystem: { elapsedSeconds: 0 }, level: 0,
        cityEntries: { level: id => id === 'SG-02' ? data.level : 0 } };
    /** 每次均通过角色装配入口创建。 */
    const { WeaponMagazine } = loadSource('assets/script/game/entity/hero/heroWeapon.ts', { combatData: data });
    return { data, create: () => WeaponMagazine.forCity(8, 2) };
}

test('只有词条数据损坏后才可截断原扩容量，正常零成长与其他非法弹量必须拒绝',()=>{
    /** 使用同一存档服务连续恢复，检查回退标记不跨局。 */
    const {data,create}=setup(1);
    const {CityEntrySession}=load('assets/script/game/battle/ui/EntrySelect/cityEntrySession.ts');
    /** 真实恢复入口及告警记录。 */
    const warnings=[];
    const Save=extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',['createCityEntries','restoreCityMagazine'],
        {CityEntrySession,app:{combatData:data},console:{warn:m=>warnings.push(m)}},true);
    /** 来自有扩容的对局，但词条数据已损坏。 */
    const save=new Save();
    save._pendingSnapshot={cityHeroId:1,cityWeapon:'shotgun',heroLevel:1,cityEntries:{total:3},magazine:{rounds:13,reloadRemaining:0}};
    data.cityEntries=save.createCityEntries();
    data.heroData={weapon:{magazine:create()}};
    save.restoreCityMagazine(save._pendingSnapshot);
    assert.equal(data.heroData.weapon.magazine.rounds,8);
    assert.equal(warnings.length,2);
    assert.throws(()=>save.restoreCityMagazine({...save._pendingSnapshot,magazine:{rounds:14,reloadRemaining:0}}),/弹匣存档非法/);
    save._pendingSnapshot.cityEntries=data.cityEntries.snapshot();
    data.cityEntries=save.createCityEntries();
    assert.throws(()=>save.restoreCityMagazine(save._pendingSnapshot),/弹匣存档非法/);
});

test('SG-02 每级仅扩容，陆战队初始加成只计算一次，五级满仓可连续读回', () => {
    for (const hero of [1, 2]) {
        /** 两角色基础容量分别为八和九。 */
        const { data, create } = setup(hero);
        /** 初始加成只计一次。 */
        const base = hero === 1 ? 8 : 9;
        /** 反复读档时替换为新实例。 */
        let magazine = create();
        assert.ok(magazine.tryFire());
        for (data.level = 1; data.level <= 5; data.level++) {
            magazine.refreshShotgunCapacity();
            magazine.refreshShotgunCapacity();
            assert.equal(magazine.capacity, base + data.level);
            assert.equal(magazine.rounds, base - 1);
        }
        data.level = 5;
        magazine.restore({ rounds: 1, reloadRemaining: 0 });
        assert.ok(magazine.tryFire());
        data.battleTimeSystem.elapsedSeconds = 2;
        for (let i = 0; i < 3; i++) {
            /** 重新构造的弹仓在恢复余弹前已具有合法上限。 */
            const saved = JSON.parse(JSON.stringify(magazine.snapshot()));
            magazine = create();
            magazine.restore(saved);
            assert.equal(magazine.rounds, base + 5);
            assert.equal(magazine.capacity, base + 5);
            assert.throws(() => magazine.restore({ rounds: base + 6, reloadRemaining: 0 }), /弹匣存档非法/);
        }
    }
});

test('SG-02 换弹途中扩容保持原时钟，暂停与续局不提前补弹，到期按新上限补满', () => {
    /** 从最后一发进入换弹。 */
    const { data, create } = setup(2);
    /** 当前局的陆战队弹仓。 */
    const magazine = create();
    magazine.restore({ rounds: 1, reloadRemaining: 0 });
    assert.ok(magazine.tryFire());
    data.battleTimeSystem.elapsedSeconds = 0.75;
    data.level = 2;
    magazine.refreshShotgunCapacity();
    assert.equal(magazine.capacity, 11);
    assert.equal(magazine.tryFire(), false);
    /** 保存暂停中的换弹。 */
    const saved = magazine.snapshot();
    assert.deepEqual(saved, { rounds: 0, reloadRemaining: 1.25 });
    data.battleTimeSystem.elapsedSeconds = 100;
    /** 续局从不同的绝对时间开始。 */
    const resumed = create();
    resumed.restore(saved);
    data.level = 3;
    resumed.refreshShotgunCapacity();
    assert.deepEqual(resumed.snapshot(), saved);
    data.battleTimeSystem.elapsedSeconds = 101.125;
    assert.equal(resumed.tryFire(), false);
    data.battleTimeSystem.elapsedSeconds = 101.25;
    assert.equal(resumed.rounds, 12);
    assert.ok(resumed.tryFire());
    assert.equal(resumed.rounds, 11);
});

test('SG-02 与换弹到期同帧时按旧上限完成，保存前后扩容结果一致', () => {
    /** 在恰好两秒时先按原容量完成换弹。 */
    const { data, create } = setup(1);
    /** 保留尚未发射的到期弹仓。 */
    const live = create();
    live.restore({ rounds: 0, reloadRemaining: 2 });
    data.battleTimeSystem.elapsedSeconds = 2;
    /** 对照先读档再扩容的路径。 */
    const resumed = create();
    resumed.restore(live.snapshot());
    data.level = 1;
    for (const magazine of [live, resumed]) {
        magazine.refreshShotgunCapacity();
        assert.equal(magazine.capacity, 9);
        assert.deepEqual(magazine.snapshot(), { rounds: 8, reloadRemaining: 0 });
    }
});

test('非霰弹或旧模式、缺成长的旧城市档不扩容', () => {
    /** 即使外部提供满级记录也不得跨武器使用。 */
    const { data, create } = setup(1);
    data.level = 5;
    for (const gun of ['rifle','smg','hmg']) {
        data.cityWeapon = gun;
        assert.equal(create().capacity, 8);
    }
    data.cityWeapon = 'shotgun';
    data.useCityRifle = false;
    assert.equal(create().capacity, 8);
    data.useCityRifle = true;
    data.cityEntries = null;
    assert.equal(create().capacity, 8);
});
