'use strict';
/** 断言与实际源码测试工具 */
const assert = require('node:assert/strict');
const { load, readConfig, extractClass } = require('../../scripts/phase0TestHelpers.cjs');

/** 使用正式运行时加载全部两百级经验配置 */
async function verify() {
    /** 正式英雄运行时索引 */
    const { HeroRuntimeData } = load('assets/script/cfg/heroRuntimeData.ts');
    const runtime = new HeroRuntimeData({ async ensureLoaded() {}, getTable: readConfig });
    await runtime.ensureInitialized();
    /** 实际英雄经验列表 */
    const levels = runtime.getHeroLevelRuntimeList(1);
    assert.equal(levels.length, 200);
    assert.equal(runtime.getHeroRuntime(1).maxLevel, 200);
    /** 仅替换音效、窗口和事件的应用接口 */
    const app = { combatData: { isEndlessMode: false, mapId: 1 }, notification: { emit() {} },
        audioMgr: { playHeroLevelUpClip() {} }, taskSystem: { recordTaskProgressByMax() {} } };
    /** 真实升级与读档方法 */
    const Hero = extractClass('assets/script/game/entity/hero/heroStats.ts', ['checkLevelUp', 'restoreBattleExperience'],
        { app, AppEventType: {}, LEVEL_UP_REWARD_WINDOW_DELAY_SECONDS: 0 }, true);
    /** 当前边界验证英雄 */
    const hero = Object.assign(new Hero(), { level: 199, maxLevel: 200, expGroupList: levels,
        experience: levels[198].needExp, nextLevelExp: levels[198].needExp,
        heroData: { key: 'hero_1' }, scheduleOnce() {} });
    hero.checkLevelUp();
    assert.equal(hero.level, 200);
    assert.equal(hero.nextLevelExp, 0);
    hero.restoreBattleExperience(150, 100, 1000000);
    assert.equal(hero.nextLevelExp, 25320);
    hero.restoreBattleExperience(200, 0, 1000000);
    assert.equal(hero.nextLevelExp, 0);
    assert.throws(() => hero.restoreBattleExperience(201, 0, 1000000), /恢复等级非法/);
    app.combatData.isEndlessMode = true;
    hero.restoreBattleExperience(200, 0, 1000000);
    assert.equal(hero.nextLevelExp, 41880);
    hero.experience = 41880;
    hero.checkLevelUp();
    assert.equal(hero.level, 201);
    assert.equal(hero.nextLevelExp, 41880);
    console.log('正式运行时及边界验证通过：普通模式满200级、150和200级读档、无尽201级继续升级。');
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
