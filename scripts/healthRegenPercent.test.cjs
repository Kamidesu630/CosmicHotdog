'use strict';
/** 正式百分比效果、角色属性和整秒回血结算的行为验证。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { load, extractClass } = require('./phase0TestHelpers.cjs');
const { CharacterAttributeState } = load('assets/script/game/battle/attribute/characterAttributeState.ts');
/** 当前配置允许合法UTF-8 BOM，不替换运行数值。 */
const read = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, ''));
const app = { combatData: { battleTimeSystem: { elapsedSeconds: 0 } } };
const Hero = extractClass('assets/script/game/entity/hero/heroStats.ts',
    ['naturalHpRegen', 'addNaturalHpRegenPercent', 'updateNaturalHpRegen'], { app, HeroHealFeedbackType: { NATURAL: 'natural' } }, true);
const Effect = extractClass('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', ['applyHealthRegenPercent'], {}, true);

/** 只替换回血显示及节点边界，数值与时钟结算均执行正式方法。 */
function createHero(heroId) {
    const config = read('heroData')[heroId];
    const state = new CharacterAttributeState({ attack: config.baseAttack, armor: config.armor, maxHp: config.health,
        moveSpeed: config.speed, critRate: config.baseCritRate, critDamage: config.baseCritDamage,
        pickupRange: config.pickupRadius, hpRegen: config.hpRegen, attackInterval: .5, attackRange: 1, skillRange: 1 });
    const heals = [];
    const hero = Object.assign(new Hero(), { _lastNaturalHpRegenSecond: 0, _isDead: false,
        readCharacterAttribute: key => state.get(key), recordCharacterAttribute: (key, operation, value) => state.add(key, operation, value),
        heal: (amount, type) => heals.push({ amount, type }) });
    const effect = Object.assign(new Effect(), { getHeroStats: () => hero });
    return { config, state, hero, effect, heals };
}

test('血参六级使用百分比效果，两名角色回血及升级撤销不累加旧等级', () => {
    const rows = Object.values(read('optionData')).filter(row => row.optionId === 113);
    assert.deepEqual(rows.map(row => row.value), [30, 60, 90, 120, 160, 200]);
    assert.equal(read('effectData')[44].effectKey, 'addHealthRegenPct');
    for (const id of [1, 2]) {
        const { config, state, hero, effect } = createHero(id);
        let previous = 0;
        for (const row of rows) {
            assert.equal(row.effectId, 44);
            assert.equal(row.desc, '自然回血量提升{value}%');
            state.begin('entry', 113);
            effect.applyHealthRegenPercent({ value: -previous }, {});
            effect.applyHealthRegenPercent({ value: row.value }, {});
            state.end();
            assert.equal(hero.naturalHpRegen, Math.floor(config.hpRegen * (1 + row.value / 100)));
            previous = row.value;
        }
        assert.equal(hero.naturalHpRegen, config.hpRegen * 3);
        state.begin('entry', 113);
        effect.applyHealthRegenPercent({ value: -previous }, {});
        state.end();
        assert.equal(hero.naturalHpRegen, config.hpRegen);
    }
});

test('角色一30%回血为13点，重复帧不重复结算，跨秒补算且死亡不回血', () => {
    const { state, hero, effect, heals } = createHero(1);
    state.begin('entry', 113);
    effect.applyHealthRegenPercent({ value: 30 }, {});
    state.end();
    assert.equal(hero.naturalHpRegen, 13);
    app.combatData.battleTimeSystem.elapsedSeconds = .9;
    hero.updateNaturalHpRegen();
    assert.equal(heals.length, 0);
    app.combatData.battleTimeSystem.elapsedSeconds = 1;
    hero.updateNaturalHpRegen();
    hero.updateNaturalHpRegen();
    assert.deepEqual(heals, [{ amount: 13, type: 'natural' }]);
    app.combatData.battleTimeSystem.elapsedSeconds = 3;
    hero.updateNaturalHpRegen();
    assert.equal(heals[1].amount, 26);
    hero._isDead = true;
    app.combatData.battleTimeSystem.elapsedSeconds = 4;
    hero.updateNaturalHpRegen();
    assert.equal(heals.length, 2);
});

test('局外回血与局内血参按既有层级合成，堆最大生命不改变回血基数', () => {
    const { state, hero, effect } = createHero(1);
    state.begin('outGameUpgrade', 1);
    state.add('hpRegen', 'ADD_PERCENT', 20);
    state.end();
    state.begin('entry', 113);
    effect.applyHealthRegenPercent({ value: 200 }, {});
    state.end();
    assert.equal(hero.naturalHpRegen, 36);
    state.add('maxHp', 'FLAT', 10000);
    assert.equal(hero.naturalHpRegen, 36);
});
