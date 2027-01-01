'use strict';
/** 使用正式装备数据和正式方法体验证对局事务，不加载引擎表现。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式配置、装备模型与事件常量。 */
const { EquipmentData } = load('assets/script/model/equipmentData.ts');
const { AppEventType } = load('assets/script/appEventType.ts');
const tables = Object.fromEntries(['equipmentData', 'equipmentGrowthData', 'consumableData', 'dropItemData'].map(name => [name, readConfig(name)]));
/** 新建隔离的账号与战斗环境，数量和配置使用正式模型。 */
function createBattle(snapshot) {
    /** 对外可观察的存档和事件记录。 */
    const records = { accountSaves: 0, battleSaves: 0, refreshes: 0, events: [], sources: [] };
    /** 正式装备模型，评分只隔离权重，不替代任何装备计算。 */
    const account = new EquipmentData(() => tables.equipmentData, () => records.accountSaves++,
        grade => tables.equipmentGrowthData[grade], attributes => ({ totalPower: Object.values(attributes).reduce((sum, value) => sum + value, 0), specialEffectPower: 0 }));
    if (snapshot !== undefined) account.restore(snapshot);
    else { account.addItem(601, 2); account.equip(1, account.getWarehouseInstances()[0].uid); }
    /** 真实库存消耗方法与明示的账号依赖。 */
    const app = { dataConfig: { getTable: name => tables[name] }, notification: { emit: (...args) => records.events.push(args) },
        battleSaveSystem: { saveCurrentBattle: () => records.battleSaves++ } };
    const User = extractClass('assets/script/model/userModel.ts', ['consumeConsumableItem', 'useBattleBuff', 'useTreasureMap'],
        { app, AppEventType, TREASURE_MAP_ITEM_ID: 20006 }, true);
    const user = new User();
    Object.assign(user, { equipment: account, useHeroId: 1, _consumableCounts: { 20008: 2, 20009: 2, 20006: 2, 20012: 1, 20005: 1 },
        saveToLocalCache() { records.accountSaves++; }, getConsumableItems() {
            return [...Object.entries(this._consumableCounts).map(([itemId, count]) => ({ itemId: Number(itemId), count })),
                { itemId: 20001, count: 100 }, { itemId: 20004, count: 3 }];
        }, addConsumableItem(itemId, count) { this._consumableCounts[itemId] = (this._consumableCounts[itemId] || 0) + count; }, addPhysical() {} });
    app.userModel = user;
    /** 完整本次业务方法及属性访问入口。 */
    const Combat = extractClass('assets/script/model/combatData.ts', ['beginBattleEquipment', 'battleEquipment', 'refreshBattleEquipment',
        'addBattleEquipment', 'addBattleBackpackItem', 'getBattleConsumableItems', 'consumeBattleItem', 'getBattlePickupItemCount',
        'useBattleItem', 'consumeBattleTeleport', 'getBattleBackpackSaveData', 'copyBackpackItem', 'validateBattleBackpack',
        'restoreBattleBackpack', 'settleBattleBackpack', 'reviveCount', 'reviveCoinUseCount', 'restoreReviveCounts'], { app, AppEventType }, true);
    const combat = new Combat();
    combat.restoreReviveCounts(0, 0);
    Object.assign(combat, { _battleEquipment: null, _battleBackpack: [], _battleBackpackStackMap: new Map(), _hasBattleBackpackSettled: false,
        _battleGoldGain: 17, battleBuffs: [], isBattleFlowActive: true, mapId: 2, battleTimeSystem: { elapsedSeconds: 35 },
        heroData: { stats: { refreshEquipmentAttributes: () => records.refreshes++ } },
        dropRegistrySystem: { treasureLocation: { mapToken: '', setSource: (key, profile) => records.sources.push({ key, profile }) } } });
    app.combatData = combat;
    combat.beginBattleEquipment();
    return { combat, account, app, records, user };
}

test('临时装备可立即穿脱，账号原装备与仓库在对局失败时保持入场状态', () => {
    /** 对局开始前已存在的账号装备快照。 */
    const state = createBattle();
    const initial = state.account.snapshot();
    assert.equal(state.account.getWarehouseInstances().length, 1);
    assert.equal(state.combat.battleEquipment.getWarehouseInstances().length, 0);
    const picked = state.combat.addBattleEquipment(601, 2, 'monster');
    assert.ok(picked.every(item => item.temporary === true));
    state.combat.battleEquipment.equip(1, picked[0].uid);
    state.combat.refreshBattleEquipment();
    assert.equal(state.combat.battleEquipment.getSlotInstances(1)[0].uid, picked[0].uid);
    assert.deepEqual(state.account.snapshot(), initial);
    assert.equal(state.records.refreshes, 1);
    assert.equal(state.records.battleSaves, 1);
    /** 放弃本局后下一场仍从账号入场装备开始。 */
    state.combat.beginBattleEquipment();
    assert.deepEqual(state.combat.battleEquipment.getSlotInstances(1), state.account.getSlotInstances(1));
    assert.equal(state.combat.battleEquipment.getWarehouseInstances().length, 0);
});

test('胜利把穿戴中和仓库中的临时装备一次转正，随机属性和原强化等级不丢失', () => {
    /** 局外装备与局内新装备共用配置，编号在提交时分离。 */
    const state = createBattle();
    const picked = state.combat.addBattleEquipment(601, 2, 'monster');
    state.combat.battleEquipment.equip(1, picked[0].uid);
    state.combat.settleBattleBackpack();
    state.combat.settleBattleBackpack();
    const owned = state.account.getAllInstances();
    assert.equal(owned.length, 4);
    assert.ok(owned.every(item => item.temporary !== true));
    assert.deepEqual(state.account.getSlotInstances(1)[0].baseValues, picked[0].baseValues);
    assert.equal(new Set(owned.map(item => item.uid)).size, owned.length);
});

test('对局中额外发放的账号装备与临时编号碰撞时，胜利提交不会覆盖额外奖励', () => {
    /** 临时编号来自入场副本，账号随后继续分配自己的编号。 */
    const state = createBattle();
    const picked = state.combat.addBattleEquipment(601, 2, 'monster');
    const extra = state.account.addItem(602)[0];
    assert.equal(picked[0].uid, extra.uid);
    state.combat.battleEquipment.equip(1, picked[0].uid);
    state.combat.settleBattleBackpack();
    assert.equal(state.account.getAllInstances().length, 5);
    assert.equal(state.account.getInstance(extra.uid).itemId, 602);
    assert.deepEqual(state.account.getSlotInstances(1)[0].baseValues, picked[0].baseValues);
});

test('续关恢复局内穿戴、临时标记和随机属性，局外账号仍保持原装备', () => {
    /** 新旧对局通过实际装备快照恢复。 */
    const first = createBattle();
    const picked = first.combat.addBattleEquipment(601, 1, 'monster')[0];
    first.combat.battleEquipment.equip(1, picked.uid);
    const snapshot = first.combat.battleEquipment.snapshot();
    const resumed = createBattle(first.account.snapshot());
    resumed.combat.beginBattleEquipment(snapshot);
    const equipped = resumed.combat.battleEquipment.getSlotInstances(1)[0];
    assert.equal(equipped.temporary, true);
    assert.deepEqual(equipped.baseValues, picked.baseValues);
    assert.deepEqual(resumed.account.snapshot(), first.account.snapshot());
    resumed.combat.settleBattleBackpack();
    assert.equal(resumed.account.getAllInstances().length, 3);
});

test('无尽续局结算仅入库临时奖励，不覆盖局外换装强化或恢复已删除装备', () => {
    for (const removed of [false, true]) {
        /** 入场正式装备与本局拾取的两件武器。 */
        const first = createBattle();
        const original = first.account.getSlotInstances(1)[0];
        const picked = first.combat.addBattleEquipment(30041, 2, 'monster');
        // 覆盖旧版存档中已穿戴临时装备的情况，结算后仍只进入仓库。
        first.combat.battleEquipment.equip(1, picked[0].uid);
        /** 实际快照顺序为仓库后穿戴槽，按该顺序核对奖励属性。 */
        const expectedRewards = first.combat.battleEquipment.getAllInstances().filter(item => item.temporary === true);
        /** 保存当时局内的装备状态。 */
        const battleSnapshot = first.combat.battleEquipment.snapshot();
        /** 存档后在局外换上另一件装备并强化。 */
        const replacement = first.account.getWarehouseInstances()[0];
        first.account.equip(1, replacement.uid);
        assert.equal(first.account.enhance(replacement.uid, 100000000, () => {}), 'SUCCESS');
        if (removed) first.account.remove(original.uid);
        else first.account.equip(2, original.uid);
        /** 续局前最新的局外状态。 */
        const before = first.account.snapshot();
        const resumed = createBattle(before);
        resumed.combat.isEndlessMode = true;
        resumed.combat.beginBattleEquipment(battleSnapshot);
        resumed.combat.settleBattleBackpack();
        assert.deepEqual(resumed.account.snapshot().heroes, before.heroes);
        for (const item of first.account.getAllInstances()) assert.deepEqual(resumed.account.getInstance(item.uid), item);
        /** 两件临时武器均入库，保留随机属性、特性和伤害加成。 */
        const rewards = resumed.account.getWarehouseInstances().filter(item => item.itemId === 30041);
        assert.equal(rewards.length, 2);
        for (let index = 0; index < rewards.length; index++) {
            assert.equal(rewards[index].temporary, undefined);
            assert.deepEqual(rewards[index].baseValues, expectedRewards[index].baseValues);
            assert.deepEqual(rewards[index].weaponFeatures, expectedRewards[index].weaponFeatures);
            assert.equal(rewards[index].weaponDamageBonusPercent, expectedRewards[index].weaponDamageBonusPercent);
        }
        assert.equal(resumed.account.getAllInstances().length, first.account.getAllInstances().length + 2);
        /** 重复结算不重复发奖，也不改动穿戴。 */
        const settled = resumed.account.snapshot();
        resumed.combat.settleBattleBackpack();
        assert.deepEqual(resumed.account.snapshot(), settled);
    }
});

test('旧版暂存装备迁移成可穿戴临时实例，已有随机属性不重抽', () => {
    /** 旧版仅有背包条目，没有局内装备快照。 */
    const state = createBattle();
    const reward = state.account.rollReward(601, 'monster', () => 0);
    state.combat.restoreBattleBackpack([{ ...reward, count: 1 }, { itemId: 20008, count: 2 }]);
    const migrated = state.combat.battleEquipment.getWarehouseInstances().find(item => item.temporary);
    assert.deepEqual(migrated.baseValues, reward.baseValues);
    assert.equal(state.combat.getBattleBackpackSaveData().filter(item => item.enhanceLevel !== undefined).length, 0);
    assert.equal(state.combat.getBattlePickupItemCount(20008), 2);
});

test('勾玉固定排首格，带入全部已有消耗品并合并临时库存，指定及随机碎片都不显示', () => {
    /** 本局拾取随机碎片仍保留原来的胜利发放逻辑。 */
    const state = createBattle();
    state.combat.addBattleBackpackItem(20007, 2);
    state.combat.addBattleBackpackItem(20008, 1);
    const items = state.combat.getBattleConsumableItems();
    assert.deepEqual(items[0], { itemId: 501, count: 17 });
    assert.equal(items.find(item => item.itemId === 20008).count, 3);
    assert.ok(items.some(item => item.itemId === 20005));
    assert.ok(items.some(item => item.itemId === 20004));
    assert.ok(items.every(item => item.itemId !== 20001 && item.itemId !== 20007));
    assert.equal(state.combat.getBattlePickupItemCount(20007), 2);
});

test('同种增益重复使用扣数量且效果不叠加，不同种增益可同时使用', () => {
    /** 先消耗新拾取的增益，再检查账号带入库存。 */
    const state = createBattle();
    state.combat.addBattleBackpackItem(20008, 1);
    assert.equal(state.combat.useBattleItem(20008), 'success');
    assert.equal(state.combat.getBattlePickupItemCount(20008), 0);
    assert.equal(state.user._consumableCounts[20008], 2);
    assert.equal(state.combat.useBattleItem(20008), 'success');
    assert.equal(state.user._consumableCounts[20008], 1);
    assert.equal(state.combat.useBattleItem(20009), 'success');
    assert.equal(state.user._consumableCounts[20009], 1);
    assert.deepEqual(state.combat.battleBuffs, [20008, 20009]);
    assert.equal(state.records.battleSaves, 3);
    assert.equal(state.combat.useBattleItem(20008), 'success');
    assert.equal(state.user._consumableCounts[20008], undefined);
    assert.equal(state.combat.useBattleItem(20008), 'empty');
    assert.deepEqual(state.combat.battleBuffs, [20008, 20009]);
    assert.equal(state.records.battleSaves, 4);
});

test('宝图重复使用照常扣库存，效果不叠加也不重置定位批次与冷却', () => {
    /** 本局宝图定位与其他技能定位继续共用统一入口。 */
    const state = createBattle();
    assert.equal(state.combat.useBattleItem(20006), 'success');
    assert.equal(state.records.sources.length, 1);
    assert.equal(state.records.sources[0].key, 'item:20006');
    assert.equal(state.user._consumableCounts[20006], 1);
    /** 重复使用保留原定位批次，不能通过消耗更多宝图刷新定位 */
    const token = state.combat.dropRegistrySystem.treasureLocation.mapToken;
    state.combat.battleTimeSystem.elapsedSeconds += 10;
    assert.equal(state.combat.useBattleItem(20006), 'success');
    assert.equal(state.user._consumableCounts[20006], undefined);
    assert.equal(state.combat.dropRegistrySystem.treasureLocation.mapToken, token);
    assert.equal(state.records.sources.length, 1);
    state.combat.battleBuffs = [];
    state.user._consumableCounts[20006] = 1;
    assert.equal(state.combat.useBattleItem(20006), 'success');
    assert.equal(state.user._consumableCounts[20006], undefined);
    assert.equal(state.records.sources.length, 1);
    assert.equal(state.combat.useBattleItem(20006), 'empty');
});

test('局外不能预使用下局增益或宝图，原有数量保持不变', () => {
    /** 局外按钮不创建任何待生效状态。 */
    const state = createBattle();
    state.combat.isBattleFlowActive = false;
    assert.equal(state.user.useBattleBuff(20008), false);
    assert.equal(state.user.useTreasureMap(), false);
    assert.equal(state.user._consumableCounts[20008], 2);
    assert.equal(state.user._consumableCounts[20006], 2);
});

test('临时复活币和传送符优先消耗，带入物品使用后即使失败也不返还', () => {
    /** 实际消费入口用于自动复活与撤离。 */
    const state = createBattle();
    state.combat.addBattleBackpackItem(20005, 1);
    assert.equal(state.combat.consumeBattleItem(20005), true);
    assert.equal(state.user._consumableCounts[20005], 1);
    assert.equal(state.combat.consumeBattleTeleport(), true);
    assert.equal(state.user._consumableCounts[20012], undefined);
    state.combat.beginBattleEquipment();
    assert.equal(state.user._consumableCounts[20012], undefined);
});

test('局内装备图标在仓库和穿戴槽都显示临时标签，正式装备不带标签', () => {
    /** 正式渲染方法只替换界面组件输出。 */
    const Window = extractClass('assets/script/game/window/equipWindow.ts', ['renderItem'], {}, true);
    const window = new Window();
    const rendered = [];
    const view = { itemIcon: { setData: data => rendered.push(data) } };
    window.renderItem(view, { uid: 1, itemId: 601, enhanceLevel: 1, temporary: true });
    window.renderItem(view, { uid: 2, itemId: 601, enhanceLevel: 1 });
    assert.equal(rendered[0].tagText, '临时');
    assert.equal(rendered[1].tagText, undefined);
});

test('原背包按钮打开局内装备页，并只持有自己的暂停来源', async () => {
    /** 正式按钮处理流程，模拟窗口创建成功。 */
    const calls = [];
    const pauseSystem = { pause: reason => calls.push(['pause', reason]), resume: reason => calls.push(['resume', reason]) };
    const app = { combatData: { mapId: 2, battlePauseSystem: pauseSystem }, uiMgr: {
        showUniqueWindow: async (event, data) => { calls.push([event, data]); return {}; } } };
    const Hud = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', ['openBackpack'],
        { app, AppEventType, BattlePauseReason: { BACKPACK: 'equipment' } }, true);
    await new Hud().openBackpack();
    assert.equal(calls[1][0], AppEventType.GAME_EQUIP_WINDOW);
    assert.equal(calls[1][1].battle, true);
    assert.equal(calls[1][1].pauseSystem, pauseSystem);
    // 无尽隐藏背包后，即使直接触发旧点击回调，也不打开窗口或暂停战斗。
    calls.length = 0;
    app.combatData.isEndlessMode = true;
    await new Hud().openBackpack();
    assert.deepEqual(calls, []);
});

test('正式续关保存包含当前穿戴和临时装备，复活次数跨续局保留', async () => {
    /** 真实对局装备及已穿戴临时实例。 */
    const state = createBattle();
    const picked = state.combat.addBattleEquipment(601, 1, 'monster')[0];
    state.combat.battleEquipment.equip(1, picked.uid);
    /** 其余存档字段提供明确的战斗服务边界。 */
    Object.assign(state.combat.heroData.stats, { entryLevelMap: new Map(), entryStatusSlotMap: new Map(),
        currentHp: 50, currentLevel: 2, currentExperience: 0, currentTotalBattleExperience: 100 });
    Object.assign(state.combat.heroData, { node: { worldPosition: { x: 1, y: 2, z: 0 } },
        weapon: { ownedWeaponList: [], magazine: { snapshot: () => undefined }, initialWeaponLoadout: { entryId: 0, skillDamageBonusPercent: 0 } } });
    Object.assign(state.combat, { battleMode: 'normal', mapId: 1, useCityRifle: true, autoPlay: {},
        battlePauseSystem: { hasReason: () => false }, worldSeed: 1, spawnChunk: { x: 0, y: 0 },
        enemySpawnSystems: { getSaveWaveProgress: () => ({ wave: 1, isBossWave: false }), getBossSaveData: () => undefined },
        commonBattleHUD: { getSideQuestSaveData: () => undefined } });
    Object.assign(state.combat.dropRegistrySystem, { getLogicalRewardSaveData: () => [], getTreasureBoxSaveData: () => [] });
    state.combat.dropRegistrySystem.treasureLocation.getSaveData = () => ({ mapToken: '', sources: [] });
    state.app.sdkMgr = { currentLevelRewardedAdCount: 0 };
    /** 执行正式存档写入，只隔离本地缓存介质。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['saveCurrentBattle', 'canStartCityBattle', 'getSaveText', 'cancelResume', 'getCacheKey', 'pendingEquipment', 'restorePendingBattle'],
        { app: state.app, AppEventType, BattlePauseReason: { VICTORY: 'victory' }, LocalCacheModule: { BATTLE: 'battle' }, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' } }, true);
    const save = new Save();
    let stored;
    Object.assign(save, { _isEnabled: true, _saveVersion: 8, _normalCacheKey: 'battle', _endlessCacheKey: 'endless',
        _activeText: '', _localCacheMgr: { getString: () => stored ? JSON.stringify(stored) : '', has: () => !!stored,
            setString(module, key, text) { stored = JSON.parse(text); } } });
    state.combat.restoreReviveCounts(2, 1);
    save.saveCurrentBattle();
    assert.deepEqual(stored.equipment, state.combat.battleEquipment.snapshot());
    assert.equal(stored.reviveCount, 2);
    assert.equal(stored.reviveCoinUseCount, 1);
    save._pendingText = JSON.stringify(stored);
    save._pendingSnapshot = stored;
    const resumed = createBattle(state.account.snapshot());
    resumed.combat.beginBattleEquipment(save.pendingEquipment);
    assert.equal(resumed.combat.battleEquipment.getSlotInstances(1)[0].temporary, true);
    assert.deepEqual(resumed.combat.battleEquipment.getSlotInstances(1)[0].baseValues, picked.baseValues);
    /** 仅替代无关的英雄构建和计时表现，复活次数走正式恢复流程。 */
    save.restoreHeroBuild = () => {};
    state.combat.battleTimeSystem.restoreElapsedSeconds = () => {};
    state.combat.dropRegistrySystem.treasureLocation.rebaseRestoredTime = () => {};
    state.combat.playerCollisionSystem = { cityRoads: null };
    state.combat.dropRegistrySystem.restoreLogicalRewards = async (rows, cityRoads) => {
        assert.deepEqual(rows, []);
        assert.equal(cityRoads, null);
    };
    state.combat.setBattleGoldGain = () => {};
    state.combat.initializeAffixRerollRemainCount = () => {};
    state.combat.initializeEntrySelectAdRemainCount = () => {};
    state.combat.enemySpawnSystems.resumeFromSaveWave = async () => {};
    state.combat.commonBattleHUD.restoreSideQuests = async () => {};
    state.combat.restoreReviveCounts(0, 0);
    await save.restorePendingBattle();
    assert.equal(state.combat.reviveCount, 2);
    assert.equal(state.combat.reviveCoinUseCount, 1);
});

test('无尽传送符箓无法消耗，背包点击不打开使用弹窗，普通模式仍可正常使用', () => {
    /** 正式道具消耗路径。 */
    const state = createBattle();
    state.combat.isEndlessMode = true;
    assert.equal(state.combat.consumeBattleTeleport(), false);
    assert.equal(state.user._consumableCounts[20012], 1);
    /** 无尽背包图标保留物品查看，禁止开启使用确认。 */
    const Backpack = extractClass('assets/script/game/window/backpackPopWindow.ts', ['onItemClick'],
        { app: state.app, TREASURE_MAP_ITEM_ID: 20006 }, true);
    const icon = {};
    const backpack = Object.assign(new Backpack(), { _isHome: false,
        _itemDataMap: new Map([[icon, { itemId: 20012, count: 1 }]]) });
    backpack.onItemClick(icon);
    state.combat.isEndlessMode = false;
    assert.equal(state.combat.consumeBattleTeleport(), true);
    assert.equal(state.user._consumableCounts[20012], undefined);
});
