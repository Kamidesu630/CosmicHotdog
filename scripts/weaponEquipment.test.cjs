'use strict';
/** 行为断言与测试入口 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
/** 正式模块、配置及真实属性评分 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 直接执行窗口及存档方法，隔离引擎表现 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式装备实例服务 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 正式品质成长配置 */
const growth = readConfig('equipmentGrowthData');

/** 每个用例独立创建仓库与配置，保存回调可观察 */
function createEquipment(table = readConfig('equipmentData'), onChanged = () => {}) {
    return new EquipmentData(() => table, onChanged, grade => ({ ...growth[grade], grade }), calculatePower);
}

/** 使用正式基础及进化词条配置构建武器环境 */
async function createWeapons() {
    /** 共享的实际配置读取入口 */
    const config = { async ensureLoaded() {}, getTable: readConfig };
    /** 正式武器词条整理器 */
    const { WeaponEntryRuntimeData } = loadSource('assets/script/cfg/weaponEntryRuntimeData.ts');
    const runtime = new WeaponEntryRuntimeData(config);
    await runtime.ensureInitialized();
    /** 仅隔离任务事件，武器持有与升级执行正式实现 */
    const app = { weaponEntryRuntimeData: runtime, taskSystem: {
        recordTaskProgressByMax() {}, recordTaskProgressByAdd() {},
    } };
    /** 实际武器持有类 */
    const { HeroWeapon } = loadSource('assets/script/game/entity/hero/heroWeapon.ts', app);
    return { app, HeroWeapon, config };
}

test('默认武器每个角色只发一次，重登及主动卸装不会自动补装', () => {
    /** 当前持久化次数 */
    let writes = 0;
    /** 两名角色共享同一仓库 */
    const equipment = createEquipment(undefined, () => { writes++; });
    equipment.ensureStarterWeapon(1, 30001);
    equipment.ensureStarterWeapon(2, 30001);
    equipment.ensureStarterWeapon(1, 30001);
    assert.equal(writes, 2);
    /** 分别发放的独立实例 */
    const first = equipment.getSlotInstances(1)[3];
    const second = equipment.getSlotInstances(2)[3];
    assert.notEqual(first.uid, second.uid);
    assert.equal(first.itemId, 30001);
    equipment.unequip(1, first.uid);
    /** 模拟落盘重启后的装备服务 */
    const resumed = createEquipment();
    resumed.restore(JSON.parse(JSON.stringify(equipment.snapshot())));
    resumed.ensureStarterWeapon(1, 30001);
    assert.equal(resumed.getSlotInstances(1)[3], null);
    assert.equal(resumed.getAllInstances().length, 2);
    assert.deepEqual(resumed.getWeaponLoadout(1), { entryId: 0, skillDamageBonusPercent: 0 });
});

test('老账号清理旧武器后获得一次默认武器，已有新武器时保留穿戴', () => {
    /** 原武器已从正式表中删除的旧编号存档 */
    const equipment = createEquipment();
    equipment.restore({ warehouse: [649], heroes: { 1: [0, 0, 0, 650, 0, 0] } });
    equipment.ensureStarterWeapon(1, 30001);
    assert.deepEqual(equipment.getSlots(1), [0, 0, 0, 30001, 0, 0]);
    assert.equal(equipment.getWarehouseInstances().length, 0);
    /** 已装备绿色咒灵力的新角色 */
    const existing = createEquipment();
    const [green] = existing.addItem(30012);
    existing.equip(1, green.uid);
    existing.ensureStarterWeapon(1, 30001);
    assert.equal(existing.getSlotInstances(1)[3].uid, green.uid);
    assert.deepEqual(existing.warehouse, [30001]);
    assert.throws(() => existing.restore({ ...existing.snapshot(), starterWeaponHeroIds: [1, 1] }), /领取记录非法/);
});

test('启动初始化及后续解锁都发放默认武器，锁定角色不提前领取', async () => {
    /** 完整正式配置环境 */
    const world = await createWeapons();
    const { HeroRuntimeData } = loadSource('assets/script/cfg/heroRuntimeData.ts');
    const runtime = new HeroRuntimeData(world.config);
    await runtime.ensureInitialized();
    /** 可保存的角色及装备状态 */
    const user = { heroList: [], equipment: createEquipment() };
    /** 实际角色解锁服务 */
    const { HeroDataSystem } = loadSource('assets/script/game/entity/hero/heroDataSystem.ts', world.app);
    const heroes = new HeroDataSystem(user, runtime);
    heroes.initializeDefaultWeapons();
    assert.equal(user.equipment.getSlots(1)[3], 30001);
    assert.equal(user.equipment.getSlots(2)[3], 0);
    heroes.getHeroData(2);
    assert.equal(user.equipment.getSlots(2)[3], 0);
    heroes.unlockHero(2);
    heroes.unlockHero(2);
    heroes.initializeDefaultWeapons();
    assert.equal(user.equipment.getSlots(2)[3], 30001);
    assert.equal(user.equipment.getAllInstances().length, 2);
});

test('启动云存档覆盖本地装备后，再按最终存档发放默认武器', async () => {
    /** 已有本地赠送记录，稍后会被旧云存档覆盖 */
    const equipment = createEquipment();
    equipment.ensureStarterWeapon(1, 30001);
    /** 启动流程中必要的应用边界 */
    const app = { initBeforeAgree() {}, init() {}, timeMgr: { tick() {} },
        uiMgr: { async waitLoadingGameWindowReady() {}, setLoadingGameWindowDescription() {}, completeLoadingGameWindow() {} },
        dataConfig: { async init() {} }, directPlayMgr: { isActive: false, prepareMapConfig() {} },
        userModel: { normalizeShopUpgradeLevelsByConfig() {}, migrateBalanceV2Rewards() {}, highestClearedMapId: 0 }, async initRuntimeData() {},
        iaaMgr: { async synchronizeCloudSaveOnStartup() { equipment.restore({ warehouse: [], heroes: {} }); } },
        taskSystem: { refreshAfterCloudSaveLoaded() {} },
        heroDataSystem: { initializeDefaultWeapons() { equipment.ensureStarterWeapon(1, 30001); } } };
    /** 无需挂载引擎即可验证实际启动调用次序 */
    class AudioMgr {}
    const Boot = extractClass('assets/script/appBoot.ts', ['initOnce'], { app, AudioMgr });
    const boot = Object.assign(new Boot(), { name: '武器启动测试', schedule() {},
        node: { getComponent: () => ({ initSettingControl() {} }) },
        async initInteract() { assert.equal(equipment.getSlots(1)[3], 30001); } });
    await boot.initOnce();
    assert.equal(equipment.getAllInstances().length, 1);
    equipment.ensureStarterWeapon(1, 30001);
    assert.equal(equipment.getAllInstances().length, 1);
});

test('全品质武器准确绑定开局词条，固定及随机增伤只作用于关联武器', async () => {
    /** 实际词条及武器类 */
    const { HeroWeapon, app } = await createWeapons();
    for (const [id, row] of Object.entries(readConfig('equipmentData'))) {
        if (row.itemType === 'weapon') {
            /** 当前武器的真实穿戴状态 */
            const equipment = createEquipment();
            const [item] = equipment.addItem(Number(id));
            equipment.equip(1, item.uid);
            const weapon = new HeroWeapon(equipment.getWeaponLoadout(1));
            weapon.initializeOwnedWeaponList();
            assert.deepEqual(weapon.ownedWeaponList.map(value => value.entryId), [row.weaponOptionId]);
            /** 对应技能及其进化技能的定向加成 */
            for (const entry of app.weaponEntryRuntimeData.weaponEntryRuntimeList) {
                const bound = entry.entryId === row.weaponOptionId || entry.sourceWeaponEntryId === row.weaponOptionId;
                assert.equal(weapon.skillDamageBonuses.has(entry.skillId), bound);
                if (bound) assert.equal(weapon.skillDamageBonuses.get(entry.skillId),
                    (item.weaponDamageBonusPercent === undefined ? row.weaponEffectValues.reduce((sum, value) => sum + value, 0) : item.weaponDamageBonusPercent)
                    + (item.weaponFeatures === undefined ? 0 : item.weaponFeatures.filter(feature => feature.key === 'damage').reduce((sum, feature) => sum + feature.value, 0)));
            }
            equipment.unequip(1, item.uid);
            assert.equal(weapon.initialWeaponLoadout.entryId, row.weaponOptionId);
            assert.equal(weapon.isInitialWeaponSkill(weapon.ownedWeaponList[0].skillId), true);
        }
    }
    /** 无装备时不从角色的旧配置推导武器 */
    const unarmed = new HeroWeapon({ entryId: 0, skillDamageBonusPercent: 0 });
    unarmed.initializeOwnedWeaponList();
    assert.deepEqual(unarmed.ownedWeaponList, []);
    assert.equal(unarmed.skillDamageBonuses.size, 0);
    assert.throws(() => new HeroWeapon({ entryId: 10006, skillDamageBonusPercent: 20 }), /不能绑定进化/);
});

test('绿色武器升级进化后仍属于初始武器，相关增伤继续生效', async () => {
    /** 绿色符箓及真实等级配置 */
    const { HeroWeapon, app } = await createWeapons();
    const weapon = new HeroWeapon({ entryId: 1006, skillDamageBonusPercent: 20 });
    weapon.initializeOwnedWeaponList();
    for (let level = 2; level <= 5; level++) {
        weapon.applyWeaponEntryReward(app.weaponEntryRuntimeData.getWeaponEntryRuntime(1006).levelMap.get(level));
    }
    weapon.applyWeaponAdvanceReward(1006, app.weaponEntryRuntimeData.getWeaponEntryRuntime(10006).levelMap.get(1));
    assert.deepEqual(weapon.getOwnedWeaponSkillIdList(), [10006]);
    assert.equal(weapon.isInitialWeaponSkill(10006), true);
    assert.equal(weapon.skillDamageBonuses.get(10006), 20);
});

test('配置缺失和未知武器效果直接报错，不把错误当成未装备', () => {
    /** 独立可修改的正式配置 */
    const table = readConfig('equipmentData');
    const equipment = createEquipment(table);
    const [item] = equipment.addItem(30011);
    equipment.equip(1, item.uid);
    table[30011].weaponEffectValues = [];
    assert.throws(() => equipment.getWeaponLoadout(1), /配置非法/);
    table[30011].weaponEffectValues = [20];
    table[30011].weaponEffectKeys = ['unknownEffect'];
    assert.throws(() => equipment.getWeaponLoadout(1), /未支持或非法/);
});

test('未装备进入普通模式先确认，取消不扣体力，确认后仅进入一次', async () => {
    /** 模拟当前窗口及其真实装备查询 */
    const events = [];
    let spent = 0;
    let confirmData;
    const app = { userModel: { useHeroId: 1, equipment: createEquipment(),
        isFirstMapClearFree: () => false, tryConsumePhysical(count) { spent += count; return true; } },
        dataConfig: { getTable: () => ({ '1': { physical: 2, recommendedPower: 200 } }) }, combatData: { isBattleFlowActive: false },
        heroDataSystem: { getHeroPower: () => ({ totalPower: 0 }) },
        battleSaveSystem: { getSaveText: () => '', clearSave() { events.push('clear'); } },
        uiMgr: { async showUniqueWindow(event, data) { confirmData = data; } },
        notification: { emit() { events.push('enter'); app.combatData.isBattleFlowActive = true; } } };
    /** 正式准备界面的进场方法 */
    const Window = extractClass('assets/script/game/window/battlePrepWindow.ts',
        ['startGame', 'enterSelectedBattle', 'getMapPhysicalCost'],
        { app, BattleMode: { NORMAL: 'normal' }, TipsPopUpConfirmType: { NORMAL: 0 }, AppEventType: {} });
    const window = Object.assign(new Window(), { _selectedMapId: 1, consumeOpenActionClick: () => true, closeSelf() {} });
    await window.startGame();
    assert.match(confirmData.content, /<color=#FF0000>战力低于关卡推荐值<\/color>/);
    assert.match(confirmData.content, /未装备武器/);
    assert.equal(spent, 0);
    assert.deepEqual(events, []);
    await confirmData.onCancel();
    assert.equal(spent, 0);
    await confirmData.onConfirm();
    await confirmData.onConfirm();
    assert.equal(spent, 2);
    assert.deepEqual(events, ['clear', 'enter']);
});

test('无尽新局同样确认未装备，取消保留状态，确认不重复进场', async () => {
    /** 无尽模式的可观察状态 */
    const events = [];
    let confirmData;
    const app = { userModel: { useHeroId: 1, equipment: createEquipment(), endlessFreeRemainCount: 1, dailySign: { today: 1 } }, combatData: { isBattleFlowActive: false },
        battleSaveSystem: { getSaveText: () => '', clearSave() { events.push('clear'); } },
        uiMgr: { async showUniqueWindow(event, data) { confirmData = data; } },
        notification: { emit() { events.push('enter'); app.combatData.isBattleFlowActive = true; } } };
    /** 正式无尽新局入口 */
    const Window = extractClass('assets/script/game/window/startWindow.ts', ['startNewEndlessBattle', 'enterNewEndlessBattle', 'beginNewEndlessBattle', 'canChooseSave'],
        { app, isValid: () => true, endlessModeRules: loadSource('assets/script/game/battle/systems/spawn/endlessModeRules.ts').endlessModeRules, BattleMode: { ENDLESS: 'endless' }, TipsPopUpConfirmType: { NORMAL: 0 }, AppEventType: {} });
    const window = new Window();
    await window.startNewEndlessBattle();
    await confirmData.onCancel();
    assert.deepEqual(events, []);
    await confirmData.onConfirm();
    await confirmData.onConfirm();
    assert.deepEqual(events, ['clear', 'enter']);
});

test('续局保留原武器绑定并完全恢复保存列表，不额外加入一级武器', async () => {
    /** 实际开局绑定及武器服务 */
    const { HeroWeapon, app } = await createWeapons();
    /** 模拟从存档恢复的绿色符箓及其进化武器 */
    const saved = { entryId: 1006, skillDamageBonusPercent: 20 };
    const weapon = new HeroWeapon(saved);
    weapon.initializeOwnedWeaponList();
    /** 恢复完成后调用技能刷新次数 */
    let refreshes = 0;
    class HeroController {}
    app.heroRuntimeData = { getHeroLevelRuntimeList: () => [{ needExp: 100 }] };
    app.dataConfig = { getTable: readConfig };
    app.combatData = { heroData: { weapon, stats: { heroData: { expGroupId: 1 }, weaponEntryTypeLimit: 5, restoreBattleExperience() {}, restoreBattleHealth(hp) { assert.equal(hp, 100); } },
        node: { getComponent: () => ({ refreshHeroSkillBySources() { refreshes++; } }) } } };
    /** 正式续局绑定与构筑恢复方法 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['pendingWeaponLoadout', 'restoreHeroBuild'], { app, HeroController, BattleMode: { ENDLESS: 'endless' } });
    const save = Object.assign(new Save(), { _pendingSnapshot: { initialWeaponLoadout: JSON.parse(JSON.stringify(saved)) } });
    assert.deepEqual(save.pendingWeaponLoadout, saved);
    save.restoreHeroBuild({ entryList: [], weaponList: [{ entryId: 10006, level: 1, slotIndex: 1 }],
        colorAffixId: 0, heroLevel: 1, heroExperience: 0, totalBattleExperience: 0, heroHp: 100 });
    assert.deepEqual(weapon.ownedWeaponList.map(row => row.entryId), [10006]);
    assert.equal(weapon.skillDamageBonuses.get(10006), 20);
    assert.equal(refreshes, 1);
    save._pendingSnapshot = {};
    assert.deepEqual(save.pendingWeaponLoadout, { entryId: 0, skillDamageBonusPercent: 0 });
});

test('局内换武器仅替换对应技能增伤，已获得武器技能和等级不重置或额外叠加', async () => {
    /** 实际词条配置与武器模型。 */
    const { HeroWeapon, app } = await createWeapons();
    const weapon = new HeroWeapon({ entryId: 1006, skillDamageBonusPercent: 20 });
    weapon.initializeOwnedWeaponList();
    weapon.applyWeaponEntryReward(app.weaponEntryRuntimeData.getWeaponEntryRuntime(1006).levelMap.get(2));
    /** 换装前技能构成与原开局绑定。 */
    const learned = JSON.parse(JSON.stringify(weapon.ownedWeaponList));
    const initial = weapon.initialWeaponLoadout;
    weapon.setEquipmentLoadout({ entryId: 1001, skillDamageBonusPercent: 30 });
    assert.deepEqual(weapon.ownedWeaponList, learned);
    assert.deepEqual(weapon.initialWeaponLoadout, initial);
    assert.equal(weapon.skillDamageBonuses.has(1006), false);
    assert.equal(weapon.skillDamageBonuses.get(1001), 30);
    weapon.setEquipmentLoadout({ entryId: 1001, skillDamageBonusPercent: 30 });
    assert.equal(weapon.skillDamageBonuses.get(1001), 30);
    weapon.setEquipmentLoadout({ entryId: 0, skillDamageBonusPercent: 0 });
    assert.equal(weapon.skillDamageBonuses.size, 0);
    assert.deepEqual(weapon.ownedWeaponList, learned);
});
