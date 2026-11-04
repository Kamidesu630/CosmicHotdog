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
    const map = new Map(Object.entries(readConfig('heroData')).map(([id, row]) => [Number(id), { ...row, heroId: Number(id), useSkillList: row.useSkill }]));
    /** 按正式拆分表校验实际技能等级 */
    app.skillRuntimeData = { getSkillRuntimeConfig(skillId, level) {
        /** 对应技能等级的正式配置 */
        const row = Object.values(readConfig(readConfig('skillData')[skillId].table)).find(value => value.skillId === skillId && value.level === level);
        if (row === undefined) throw new Error(`技能等级配置不存在: skillId=${skillId}, level=${level}`);
        return row;
    } };
    /** 存档写入次数 */
    let writes = 0;
    /** 当前测试角色存档 */
    let list = [{ heroId: 1, unlocked: true, outGameLevel: 0, fragmentCount: 0, attributeUpgradeList: [] }];
    /** 存档服务替身 */
    const user = { requestItemCloudSave() {}, talent: { effects: [] }, useHeroId: 1, unlockedExtraShopUpgradeEntryKeyList: [], equipment: {
        ensureStarterWeapon() {},
        getSlotInstances: () => [],
        getHeroAttributes: () => ({ attack: 100, armor: 50, maxHp: 1000, moveSpeed: 0, critRate: 0, critDamage: 0 }),
    }, get heroList() { return list; }, set heroList(value) { list = value; writes++; } };
    app.userModel = user;
    /** 实际进阶服务 */
    const heroes = new HeroDataSystem(user, { heroRuntimeMap: map, getHeroRuntime: id => map.get(id) });
    app.heroDataSystem = heroes;
    return { heroes, user, app, writes: () => writes };
}

test('套装常驻属性同步进入局外角色预览，卸装恢复原值', () => {
    for (const id of [1, 2, 3, 4]) {
        /** 当前角色及套装配置 */
        const state = createHeroes();
        const row = readConfig('equipmentSetData')[id];
        const before = state.heroes.getHeroPreviewAttributes(1);
        state.user.equipment.getSlotInstances = () => Array.from({ length: 6 }, (_, itemId) => ({ itemId }));
        state.user.equipment.getRow = () => ({ setKey: row.setKey });
        /** 装备六件套后的实际预览 */
        const after = state.heroes.getHeroPreviewAttributes(1);
        if (id === 1) {
            assert.equal(after.powerAttributes.armor, Math.floor(before.powerAttributes.armor * 1.1));
            assert.equal(after.displayAttributes.hpRegen, Math.floor(before.displayAttributes.hpRegen * 1.2));
        }
        if (id === 2) {
            assert.equal(after.attack, Math.floor(before.attack * 1.08));
            assert.equal(after.powerAttributes.critDamage, before.powerAttributes.critDamage + 40);
        }
        if (id === 3) assert.equal(after.health, Math.floor(before.health * 1.1));
        if (id === 4) assert.equal(after.powerAttributes.critRate, before.powerAttributes.critRate + 8);
        state.user.equipment.getSlotInstances = () => [];
        assert.deepEqual(state.heroes.getHeroPreviewAttributes(1), before);
    }
});

test('角色预览与战斗属性在加成汇总后向下取整，小数来源仍可累计生效', () => {
    /** 当前角色及其基础配置 */
    const state = createHeroes();
    /** 实际角色配置 */
    const hero = state.heroes._heroRuntimeData.getHeroRuntime(1);
    Object.assign(hero, { baseAttack: 20.8, armor: 5.7, health: 100.9, speed: 101.2,
        baseCritRate: 5.4, baseCritDamage: 30.8, pickupRadius: 20.9, hpRegen: 1.9 });
    /** 小数装备来源不能在汇总前丢失 */
    const equipment = { attack: 0.4, armor: 0.4, maxHp: 0.4, moveSpeed: 0.4, critRate: 0.4, critDamage: 0.4 };
    state.user.equipment.getHeroAttributes = () => equipment;
    state.user.talent.effects = [{ key: 'addAttackPct', value: 1.25 }, { key: 'addAttackPct', value: 1.25 }];
    /** 正式战斗属性状态 */
    const { CharacterAttributeState } = loadSource('assets/script/game/battle/attribute/characterAttributeState.ts');
    /** 战斗侧使用相同基础值及局外来源 */
    const battle = new CharacterAttributeState({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
        moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius,
        hpRegen: hero.hpRegen, attackInterval: 0.5, attackRange: 1, skillRange: 1 });
    battle.setEquipment(equipment);
    battle.begin('outGameUpgrade', 1);
    battle.add('attack', 'ADD_PERCENT', 1.25);
    battle.add('attack', 'ADD_PERCENT', 1.25);
    battle.end();
    /** 局外最终预览 */
    const preview = state.heroes.getHeroPreviewAttributes(1);
    assert.equal(preview.attack, 21);
    for (const key of ['attack', 'armor', 'maxHp', 'moveSpeed', 'critRate', 'critDamage', 'pickupRange', 'hpRegen']) {
        assert.ok(Number.isInteger(preview.displayAttributes[key]));
        assert.equal(battle.get(key), preview.displayAttributes[key]);
    }
    assert.equal(preview.displayAttributes.critDamage, 31);
});

test('局外回血面板保留整数点，10点基础提升30%显示13点', () => {
    /** 使用正式角色面板汇总入口，避免局外仍按十点取整。 */
    const state = createHeroes();
    state.heroes._heroRuntimeData.getHeroRuntime(1).hpRegen = 10;
    state.user.talent.effects = [{ key: 'addHealthRegenPct', value: 30 }];
    assert.equal(state.heroes.getHeroPreviewAttributes(1).displayAttributes.hpRegen, 13);
});

test('碎片不足不扣费，恰好够用升一星，连续点击不能重复扣费', () => {
    /** 测试存档与服务 */
    const state = createHeroes();
    assert.equal(state.heroes.advanceHero(1), null);
    state.heroes.addHeroFragments(20001, 10);
    /** 首次进阶结果 */
    const result = state.heroes.advanceHero(1);
    assert.equal(result.star, 1);
    assert.equal(result.before.attack, 400);
    assert.equal(result.after.attack, 412);
    assert.equal(result.after.health, 6180);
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
    assert.equal(preview.attack, 480);
    assert.equal(preview.health, 7200);
    assert.equal(preview.displayAttributes.armor, 112);
    assert.equal(preview.displayAttributes.critRate, 23);
    assert.equal(preview.displayAttributes.critDamage, 58);
    assert.equal(preview.displayAttributes.hpRegen, 11);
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

test('碎片使用真实物品拾取入口暂存，胜利或撤离后才入库', () => {
    /** 测试存档与服务 */
    const state = createHeroes();
    /** 拾取入口 */
    const pending = [];
    const Items = extractClass('assets/script/game/battle/systems/battleItemSystem.ts', ['applyItemRuntime'], {
        app: { combatData: { addBattleBackpackItem: (itemId, count) => pending.push({ itemId, count }) } },
    });
    new Items().applyItemRuntime({ itemId: 20001, itemType: 'fragment' }, {});
    assert.equal(state.heroes.getHeroData(1).fragmentCount, 0);
    assert.deepEqual(pending, [{ itemId: 20001, count: 1 }]);
});

test('两个角色每一星均提升三个技能，五星六级并在重新加载后恢复', () => {
    /** 当前角色服务及存档 */
    const state = createHeroes();
    assert.deepEqual([...state.heroes.getHeroSkillLevels(1)], [[103, 1], [104, 1], [102, 1]]);
    state.heroes.getHeroData(2).unlocked = true;
    for (const heroId of [1, 2]) {
        state.heroes.addHeroFragments(readConfig('heroData')[heroId].fragmentItemId, 385);
        for (let star = 1; star <= 5; star++) {
            /** 正式扣费、升级及返回弹窗强化列表。 */
            const result = state.heroes.advanceHero(heroId);
            assert.equal(result.skillUpgrades.length, 3);
            assert.deepEqual(result.skillUpgrades.map(upgrade => upgrade.skillLevel), [star + 1, star + 1, star + 1]);
            assert.deepEqual([...state.heroes.getHeroSkillLevels(heroId).values()], [star + 1, star + 1, star + 1]);
        }
        assert.equal(state.heroes.getHeroData(heroId).fragmentCount, 0);
    }
    /** 实际存档克隆入口 */
    const User = extractClass('assets/script/model/userModel.ts', ['cloneHeroList', 'cloneAttributeUpgradeList']);
    /** 重新加载后的角色服务 */
    const reloaded = createHeroes();
    reloaded.user.heroList = new User().cloneHeroList(state.user.heroList);
    for (const heroId of [1, 2]) assert.deepEqual([...reloaded.heroes.getHeroSkillLevels(heroId).values()], [6, 6, 6]);
});

test('强化数组缺项、长度不一致、重复技能或非法等级直接报错', () => {
    /** 正式一星配置 */
    const row = readConfig('heroStarGrowthData')['100101'];
    assert.throws(() => growthModule.readHeroStarSkillUpgrades({ ...row, skillLevel: undefined }), /数组不完整/);
    assert.throws(() => growthModule.readHeroStarSkillUpgrades({ ...row, skillUpgradeDesc: ['描述'] }), /长度不一致/);
    assert.throws(() => growthModule.readHeroStarSkillUpgrades({ ...row, skillId: [104, 104, 103] }), /配置非法/);
    assert.throws(() => growthModule.readHeroStarSkillUpgrades({ ...row, skillLevel: [0, 2, 2] }), /配置非法/);
    assert.throws(() => growthModule.readHeroStarSkillUpgrades({ ...row, skillUpgradeName: ['', '名称', '名称'] }), /配置非法/);
    /** 成长配置副本 */
    const table = readConfig('heroStarGrowthData');
    table['100101'].skillId = [999, 102, 103];
    assert.throws(() => growthModule.getHeroStarSkillLevels(table, 1001, 1, [103, 104, 102]), /技能不属于/);
    table['100101'] = row;
    table['100102'] = { ...table['100102'], skillId: [104], skillLevel: [2], skillUpgradeName: ['强化'], skillUpgradeDesc: ['描述'] };
    assert.throws(() => growthModule.getHeroStarSkillLevels(table, 1001, 2, [103, 104, 102]), /目标等级未提升/);
    table['100102'].skillLevel = [3];
    assert.equal(growthModule.getHeroStarSkillLevels(table, 1001, 2, [103, 104, 102]).get(104), 3);
});

test('技能等级配置不存在时进阶失败，不扣碎片也不改变星级', () => {
    /** 当前角色服务及存档 */
    const state = createHeroes();
    state.heroes.addHeroFragments(20001, 10);
    state.app.skillRuntimeData.getSkillRuntimeConfig = () => { throw new Error('技能等级配置不存在'); };
    assert.throws(() => state.heroes.advanceHero(1), /技能等级配置不存在/);
    assert.equal(state.heroes.getHeroData(1).outGameLevel, 0);
    assert.equal(state.heroes.getHeroData(1).fragmentCount, 10);
    assert.equal(state.writes(), 1);
});

test('账号天赋与角色预览属性共用累计值', () => {
    /** 真实角色预览服务 */
    const state = createHeroes();
    /** 无天赋的对照属性 */
    const before = state.heroes.getHeroPreviewAttributes(1);
    /** 账号天赋模型 */
    const { TalentData } = loadSource('assets/script/model/talentData.ts');
    state.user.talent = new TalentData(() => readConfig('talentData'), () => {}, () => 0);
    state.user.talent.restore(33);
    /** 加点后的角色属性 */
    const after = state.heroes.getHeroPreviewAttributes(1);
    assert.equal(after.attack - before.attack, state.user.talent.totals.attack);
    assert.equal(after.health - before.health, state.user.talent.totals.maxHp);
    assert.equal(after.displayAttributes.hpRegen - before.displayAttributes.hpRegen, 4);
    assert.equal(after.displayAttributes.critRate - before.displayAttributes.critRate, 0);
    assert.equal(after.displayAttributes.critDamage - before.displayAttributes.critDamage, 10);
});
