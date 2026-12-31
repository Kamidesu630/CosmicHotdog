'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 装备和角色来源同时含旧技能，模拟旧版本存档刷新。 */
test('城市只注册四枪驱动，读档和动态授予不引入魔法，普通局保留技能来源', () => {
    /** 记录实际注册结果。 */
    const registered = [];
    /** 两种模式共用同一份角色与装备来源。 */
    const app = { combatData: { useCityRifle: true, heroData: {}, battleSkillSystem: {
        registerSkillById: (_, camp, id) => registered.push(id), setSkillLevel() {},
    } }, heroDataSystem: { getHeroSkillLevels: () => new Map([[103, 1]]) },
    weaponEntryRuntimeData: { findWeaponEntryRuntimeBySkillId: () => null } };
    /** 正式技能控制器方法。 */
    const Controller = extractClass('assets/script/game/entity/hero/heroSkillController.ts',
        ['syncCurrentSkillListFromSources','buildBaseSkillList','registerHeroSkill','refreshHeroSkillBySources',
         'addHeroSkill','addOrUpgradeHeroSkill','replaceHeroSkill'], { app }, true);
    /** 可复用的角色组件。 */
    const hero = Object.assign(new Controller(), { _registeredSkillIdList: [], _heroData: { useSkillList: [103] },
        _heroWeapon: { getOwnedWeaponSkillIdList: () => [1006, 1011], getWeaponSkillLevel: () => 2 },
        validateHeroSkillCastMode() {} });
    hero.registerHeroSkill(false);
    hero.addHeroSkill(103);
    hero.addOrUpgradeHeroSkill(1011, 2);
    hero.replaceHeroSkill(1006, 1011, 3);
    hero.syncCurrentSkillListFromSources();
    assert.deepEqual(registered, [1006]);
    assert.deepEqual([...app.combatData.heroData.currentSkillLevelMap], [[1006, 1]]);
    app.combatData.useCityRifle = false;
    registered.length = 0;
    hero.registerHeroSkill(false);
    assert.deepEqual(registered, [103, 1006, 1011]);
});

/** 升级前的暂停与队列必须同时隔离。 */
test('城市、教程照常升级且不等待旧奖励，普通关仍调度奖励', () => {
    for (const [mapId, useCityRifle, expected] of [[1,true,0],[0,false,0],[1,false,1],[2,false,1]]) {
        /** 记录延迟回调次数。 */
        let scheduled = 0;
        /** 关卡和事件依赖。 */
        const app = { combatData: { mapId, useCityRifle }, notification: { emit() {} },
            audioMgr: { playHeroLevelUpClip() {} }, taskSystem: { recordTaskProgressByMax() {} } };
        /** 正式升级逻辑。 */
        const Stats = extractClass('assets/script/game/entity/hero/heroStats.ts', ['checkLevelUp'],
            { app, AppEventType: {}, LEVEL_UP_REWARD_WINDOW_DELAY_SECONDS: 1 }, true);
        /** 满足一次升级的角色。 */
        const hero = Object.assign(new Stats(), { level: 1, maxLevel: 5, experience: 10, nextLevelExp: 10,
            heroData: {}, expGroupList: [{}, { needExp: 20 }], scheduleOnce() { scheduled++; } });
        hero.checkLevelUp();
        assert.equal(hero.level, 2);
        assert.equal(scheduled, expected);
    }
});

test('旧奖励队列与装备图标只在城市隔离，原装备不改写', () => {
    /** 旧档装备技能来源。 */
    const app = { combatData: { useCityRifle: true, heroData: { weapon: { getOwnedWeaponSkillIdList: () => [1011] } } } };
    /** 旧战斗界面目录。 */
    const base = 'assets/script/game/battle/ui/battleCommon/';
    /** 旧奖励入口。 */
    const Common = extractClass(base+'battleCommon.ts', ['enqueueRewardWindow'], { app }, true);
    /** 展开栏武器列表。 */
    const Icons = extractClass(base+'battleIconList.ts', ['buildWeaponSkillDisplayList'], { app }, true);
    /** 模拟窗口队列。 */
    const ui = Object.assign(new Common(), { _rewardWindowQueue: [], tryShowNextRewardWindow() {} });
    for (const mode of ['stats','weapon','advanceWeapon','mixing']) ui.enqueueRewardWindow({ mode });
    assert.equal(ui._rewardWindowQueue.length, 0);
    assert.deepEqual(new Icons().buildWeaponSkillDisplayList(), []);
    app.combatData.useCityRifle = false;
    ui.enqueueRewardWindow({ mode: 'mixing' });
    assert.equal(ui._rewardWindowQueue.length, 1);
    assert.deepEqual(new Icons().buildWeaponSkillDisplayList(), [1011]);
});
