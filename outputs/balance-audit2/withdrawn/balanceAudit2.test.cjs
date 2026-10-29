'use strict';
/** 测试、断言与正式模块入口。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { table, stage } = require('./balanceV2.cjs');
const { BUILDS, referenceAccount, profile, stageRows, skillOutput, output, combat, economy } = require('./balanceAudit2.cjs');
const { createActiveSkillModel } = require('./activeSkillBalanceModel.cjs');
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 公用配置整理器仅初始化一次。 */
const modelPromise = createActiveSkillModel();

test('验算2武器最高二级，开局不预支局内词条和未获得武器', async () => {
    const model = await modelPromise;
    const account = referenceAccount(10);
    for (const build of BUILDS) {
        const initial = profile(account, build, 0);
        assert.deepEqual([...initial.weapons], [[1006, 1]]);
        assert.equal(initial.attackEntry, 0);
        assert.equal(initial.cooldownEntry, 0);
        const final = profile(account, build, 40);
        assert.ok([...final.weapons.values()].every(level => level <= 2));
        assert.equal(final.state.get('critRate'), table('heroData')[1].baseCritRate);
        assert.equal(skillOutput(model, final, 1006, 2).level, 2);
    }
});

test('正式符箓伤害及暴击与引擎效果构建一致，不能漏掉all属性继承', async () => {
    const model = await modelPromise;
    const actual = model.build(1006, model.profile(1, 0), 1);
    const profileData = profile(referenceAccount(10), BUILDS[0], 0);
    const calculated = skillOutput(model, profileData, 1006, 1);
    const expected = actual.damage * (1 + actual.effect.skillDamageSnapshot.critRate / 100 * actual.effect.skillDamageSnapshot.critDamage / 100);
    assert.ok(Math.abs(calculated.damage - expected) < 1e-8);
    assert.equal(Math.ceil(table('unitData')[110].health / actual.damage), 2);
});

test('青铜远程减伤及青蛙近战减伤按构筑伤害类型结算', async () => {
    const model = await modelPromise;
    const data = profile(referenceAccount(100), BUILDS[1], 30);
    /** 该断言只核对纯远程构筑，移除装备额外提供的免费近战词条。 */
    data.weapons.delete(1005);
    const original = output(model, data, 0, false).single;
    assert.equal(output(model, data, 0, false, .7, false, 106).single, original / 2);
    assert.equal(output(model, data, 0, false, .7, false, 105).single, original);
});

test('200关时间轴最多900秒且精英首领倍率只影响独立波，不重复叠乘', () => {
    const units = table('unitData');
    for (let id = 1; id <= 200; id++) {
        const map = table('mapData')[id];
        const source = table(map.spawnWave);
        const runtime = stage(id);
        const originalDuration = Math.max(...Object.values(source).filter(row => !row.bossWave).map(row => row.startTime)) + 30;
        const scale = 1;
        assert.equal(runtime.plannedDuration, originalDuration);
        for (const wave of runtime.waveList) {
            const row = source[wave.wave];
            assert.equal(wave.startTime, row.startTime * scale);
            assert.equal(wave.duration, row.duration * scale);
            assert.ok(wave.startTime <= runtime.plannedDuration);
            if (row.enemyId.every(enemyId => units[enemyId].unitType === 'boss'))
                assert.equal(wave.baseMultiplier, map.globalMultiplier * row.baseMultiplier * map.bossWaveMultiplier);
            if (row.enemyId.every(enemyId => units[enemyId].unitType === 'elites'))
                assert.equal(wave.baseMultiplier, map.globalMultiplier * row.baseMultiplier * map.eliteWaveMultiplier);
        }
        assert.deepEqual(runtime.waveList, stage(id).waveList);
    }
});

test('计时面板与出生加载器使用相同时长，旧表和无尽模式保持原时间轴', () => {
    const Timer = extractClass('assets/script/game/battle/ui/battleCommon/timerPanel.ts', ['readMapClearTime'], {
        app: { dataConfig: { getTable: table }, combatData: { mapId: 200, battleMode: 'normal' } },
        BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30,
    });
    assert.equal(new Timer().readMapClearTime(), stage(200).plannedDuration);
});

test('经济资源守恒且首通不使用本关奖励，每周奖励不提前领取', () => {
    const summaries = Array.from({ length: 50 }, (_, index) => stageRows(index + 1));
    const result = economy(summaries, { samples: 2, gamesPerDay: 10, refreshes: 0, signSet: true, extraBoxes: 0 });
    for (const row of result.accounts[20]) {
        assert.equal(row.ledger.weeklyClaims, 0);
        assert.ok(row.beforeCombat.items.every(item => item.itemId !== 40001));
        assert.equal(row.ledger.earned - row.ledger.spent, row.ledger.jade);
        assert.equal(row.ledger.materialEarned - row.ledger.materialSpent, row.ledger.material);
    }
});

test('散件二级武器参考下200关不依赖橙装，三种构筑有末段清怪余量', async () => {
    const model = await modelPromise;
    const account = referenceAccount(200);
    assert.ok(account.items.every(item => table('equipmentData')[item.itemId].grade <= 4));
    assert.equal(table('equipmentData')[account.items.find(item => table('equipmentData')[item.itemId].itemType === 'weapon').itemId].grade, 2);
    for (const build of BUILDS) {
        const result = combat(model, account, stageRows(200), build);
        assert.ok(result.lateMargin >= 1.2, `${build.name}末段余量不足：${result.lateMargin}`);
        assert.ok(result.bossSeconds <= 65, `${build.name}首领耗时过长：${result.bossSeconds}`);
    }
});
