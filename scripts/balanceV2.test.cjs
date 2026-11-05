/** 测试运行器、断言和正式模块加载。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
const { stage, summarizeStage, probability, shopProbability, stamina } = require('./balanceV2.cjs');
const { getEnemyJadeReward } = load('assets/script/model/balanceProgression.ts');
const { EquipmentData } = load('assets/script/model/equipmentData.ts');
const { resolveEquipmentSets } = load('assets/script/model/equipmentSetRuntime.ts');

test('v2前10关正式加载器、时长、生态预算及通关奖励一致', () => {
    for (let id = 1; id <= 10; id++) {
        /** 正式配置与加载结果。 */
        const runtime = stage(id);
        const row = readConfig('mapData')[id];
        assert.equal(runtime.plannedDuration, Math.min(600, 180 + 60 * id));
        assert.deepEqual(row.reward, [501]);
        assert.equal(row.physical, 12);
        for (const wave of runtime.waveList) assert.equal(wave.enemySpawnList.reduce((sum, entry) => sum + entry.count, 0), wave.totalCount);
        assert.ok(summarizeStage(id).expectedLevel >= 10);
    }
    assert.deepEqual(readConfig('dropPoolItemData')[101].itemId, [502]);
    assert.equal(readConfig('dropPoolItemData')[103].count.at(-1), 1);
    for (const id of [1, 10, 11, 20, 200]) assert.equal(getEnemyJadeReward(id, true), getEnemyJadeReward(id, false) + 5);
});

test('v2宝箱只抽一种奖励，前4关无装备，正常池类型概率与子池有效', () => {
    /** 固定种子足量抽样，验证5%最稀有的奖励类型。 */
    const first = probability(1, 50000);
    const fifth = probability(5, 100000);
    assert.equal(first.kinds.equipment, 0);
    assert.equal(first.kinds.fragment, 0);
    for (const [kind, rate] of Object.entries({ jade: .3, entry: .3, consumable: .1, equipment: .25, fragment: .05 })) {
        assert.ok(Math.abs(fifth.rates[kind] - rate) < .006, `${kind}: ${fifth.rates[kind]}`);
    }
    assert.equal(fifth.qualities.slice(2).reduce((a, b) => a + b, 0), 0);
});

test('v2商店12槽，初期即可刷新所有普通品质，4个道具专槽不出现装备', () => {
    assert.equal(Object.keys(readConfig('dailyShopSlotData')).length, 12);
    const first = shopProbability(1, 10000);
    assert.ok(first.qualities.every(count => count > 0));
    assert.ok(first.counts.purple > 0);
    assert.ok(first.counts.orange > 0);
    for (const row of Object.values(readConfig('shopGoodsPoolData'))) if (row.enabled === 1) assert.equal(row.quantity, 1);
});

test('v2初期商店橙装可攒钱购买，余额不足不扣款不消耗购买次数', () => {
    /** 正式商店和全品质装备配置。 */
    const { DailyShopData } = load('assets/script/model/dailyShopData.ts');
    const equipment = readConfig('equipmentData');
    const goods = readConfig('shopGoodsPoolData');
    /** 固定正式橙装商品，隔离随机性以验证真实购买路径。 */
    const [goodsId, row] = Object.entries(goods).find(([, value]) => value.enabled === 1
        && equipment[value.itemId] !== undefined && equipment[value.itemId].grade === 5);
    const price = equipment[row.itemId].price;
    const tables = { equipmentData: equipment, consumableData: readConfig('consumableData'),
        shopGoodsPoolData: { [goodsId]: row }, dailyShopSlotData: { 1: { poolId: row.poolId, buyLimit: 1, enabled: 1 } } };
    /** 玩家先缺一枚勾玉，随后攒够售价。 */
    let gold = price - 1;
    const granted = [];
    const shop = new DailyShopData(name => tables[name], () => {}, () => gold,
        (id, count, cost) => { gold -= cost; granted.push([id, count]); });
    shop.ensureToday();
    assert.equal(shop.buy(1, shop.revision), 'insufficientGold');
    assert.equal(gold, price - 1);
    assert.equal(shop.getOffers()[0].remainingCount, 1);
    assert.deepEqual(granted, []);
    gold = price;
    assert.equal(shop.buy(1, shop.revision), 'success');
    assert.equal(gold, 0);
    assert.deepEqual(granted, [[row.itemId, 1]]);
    assert.equal(shop.buy(1, shop.revision), 'soldOut');
});

test('阴司绿装五件成套，初始对齐白装满级、满级接近蓝装初始，普通紫装不受影响', () => {
    /** 正式装备实例和配置，不替代属性成长。 */
    const gear = new EquipmentData(() => readConfig('equipmentData'), () => {}, grade => readConfig('equipmentGrowthData')[grade], () => ({ attributePower: 0, specialEffectPower: 0, totalPower: 0, breakdown: {} }));
    for (let id = 40001; id <= 40005; id++) {
        gear.addItem(id);
        gear.equip(1, gear.getWarehouseInstances().at(-1).uid);
    }
    const sets = resolveEquipmentSets(gear, 1, readConfig('equipmentSetData'));
    assert.equal(sets.length, 1);
    assert.equal(sets[0].count, 5);
    gear.addItem(30011);
    gear.equip(1, gear.getWarehouseInstances().at(-1).uid);
    assert.equal(resolveEquipmentSets(gear, 1, readConfig('equipmentSetData'))[0].count, 5);
    assert.equal(readConfig('equipmentData')[40006], undefined);
    assert.equal(readConfig('taskData')[9003], undefined);
    const row = readConfig('equipmentData')[40001];
    assert.equal(row.grade, 2);
    assert.deepEqual(row.growthRates, [1.24, .05]);
    assert.equal(readConfig('equipmentGrowthData')[row.grade].maxLevel, 10);
    assert.ok(Math.abs(row.growthRates[0] - (1 + 4 * .06)) < 1e-8);
    assert.ok(Math.abs(row.growthRates[0] + row.growthRates[1] * 9 - 1.7) < .011);
    assert.equal(readConfig('equipmentGrowthData')[4].attributeRate, 2.3);
});

test('v2签到与日周活跃采用新结构，第7天恰好满足首次进阶', () => {
    const sign = readConfig('dailySignData');
    assert.deepEqual([sign[2].rewardIds, sign[2].rewardCounts, sign[3].rewardIds, sign[3].rewardCounts], [20005, 1, 20005, 2]);
    assert.equal(sign[7].rewardCounts, readConfig('heroStarGrowthData')[100101].fragmentCost);
    const rewards = Object.values(readConfig('taskActivityRewardData'));
    const fragments = type => rewards.filter(row => row.activityType === type).reduce((sum, row) => sum + row.rewardIds.reduce((n, id, index) => n + (id === 20007 ? row.rewardCounts[index] : 0), 0), 0);
    assert.equal(fragments('daily'), 1);
    assert.equal(fragments('weekly'), 5);
});

test('v2精英与Boss磁吸按类型/来源分流，拾取实例防重入', () => {
    /** 真正执行正式磁吸筛选，不伪造筛选实现。 */
    const Methods = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['isBossMagnetEligible', 'pickupAllExperienceByHero', 'finishBossMagnet',
        'finishPendingDrops', 'collectReservedRewards', 'collectLogicalRewards', 'rewardKey'], { app: { combatData: { heroData: { node: {} } } } });
    const calls = [];
    const drops = [
        { itemId: 502, source: 'monster' }, { itemId: 501, source: 'monster' },
        { itemId: 502, source: 'map' }, { itemId: 501, source: 'map' }, { itemId: 506, source: 'monster' }, { itemId: 501, source: 'chest' },
    ].map(row => ({ ...row, dropItem: { equipmentItemId: 0 } }));
    const registry = Object.assign(new Methods(), { _dropMap: new Map(drops.map((row, index) => [index, row])),
        _pendingSpawnDrops: new Set(), _reservedRewards: new Map(), _logicalRewards: new Map(),
        _hudPickupCompletions: new Set(), clearHudPickups() {},
        isExpDrop: id => id === 502 || id === 504, pickupDrop: row => calls.push(row), stopPickupAllDrops() {} });
    registry.pickupAllExperienceByHero();
    assert.deepEqual(calls, [drops[0], drops[2]]);
    calls.length = 0;
    registry.finishBossMagnet();
    assert.deepEqual(calls, [drops[0], drops[1]]);
});

test('v2Boss第9秒启动磁吸，第10秒继续等待，第11秒保底补收', () => {
    const calls = [];
    const app = { combatData: { commonBattleHUD: { refreshBossSettlementCountdown() {} }, dropRegistrySystem: { hasPendingBossPickup: true, pickupAllDropsByHero: () => calls.push('start'), finishBossMagnet: () => calls.push('flush') } } };
    const Methods = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['updateBossDeathSettlementDelay'], { app, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1 });
    const spawn = Object.assign(new Methods(), { _isBossDeathSettlementActive: true, _bossDeathSettlementRemainingTime: 10,
        _hasTriggeredBossDeathPickup: false, _bossDeathSettlementVersion: 1, finishBossDeathSettlementWait: () => calls.push('finish') });
    spawn.updateBossDeathSettlementDelay(8.9); assert.deepEqual(calls, []);
    spawn.updateBossDeathSettlementDelay(.1); assert.deepEqual(calls, ['start']);
    spawn.updateBossDeathSettlementDelay(1); assert.deepEqual(calls, ['start']);
    spawn.updateBossDeathSettlementDelay(1); assert.deepEqual(calls, ['start', 'flush', 'finish']);
});

test('v2满体力10局、多次登录约12局、补给额外约4局，允许浮动', () => {
    /** 使用正式恢复、扣费和补给方法，不强制日均等于目标整数。 */
    const normal = stamina(12, 0);
    const supplied = stamina(16, 3);
    assert.ok(normal.meanAfterFirstWeek >= 9 && normal.meanAfterFirstWeek <= 15);
    assert.ok(supplied.meanAfterFirstWeek - normal.meanAfterFirstWeek >= 3);
    assert.ok(supplied.meanAfterFirstWeek - normal.meanAfterFirstWeek <= 5);
    assert.equal(normal.costPerGame, 12);
    assert.equal(normal.maximumStoredGames, 10);
    assert.ok(supplied.adsUsed.every(count => count <= 3));
});

test('体力广告每次15点且可超过120，每日三次，取消不扣次数', async () => {
    /** 配置及当日计数使用正式入口，隔离广告平台与界面。 */
    const rules = readConfig('gameRules')[1];
    const counts = new Map();
    let adCalls = 0;
    let rewarded = true;
    const app = { gameRulesConfig: rules, dataConfig: { getTable: readConfig }, notification: { emit() {} },
        timeMgr: { getTodayCount: key => counts.get(key) || 0, addTodayCount: key => counts.set(key, (counts.get(key) || 0) + 1) },
        sdkMgr: { async playRewardedVideo() { adCalls++; return rewarded; } }, userModel: null };
    const User = extractClass('assets/script/model/userModel.ts', ['addPhysical'], { app, AppEventType: {} }, true);
    const user = Object.assign(new User(), { _physical: { physical: 120, maxPhysical: 120, time: 0 }, saveToLocalCache() {}, reportIaaItemChange() {} });
    app.userModel = user;
    const Window = extractClass('assets/script/game/window/rewardAdPopUpWindow.ts', ['tripleReward', 'getTodayAdRewardCount',
        'getPhysicalSupplyCount', 'getRewardDailyLimit', 'getBaseReward', 'getDailyAdRewardKey', 'getRewardedVideoPlacement', 'grantReward'],
        { app, RewardAdType: { GOLD: 'gold', PHYSICAL: 'physical' }, RewardedVideoAdPlacement: { PHYSICAL: 'physical' } });
    /** 每次重新打开窗口，仍共享同一份每日次数。 */
    const open = () => Object.assign(new Window(), { _isRewardProcessing: false, _rewardType: 'physical',
        _physicalDailyShareRewardKey: 'physicalShare', _physicalDailyAdRewardKey: 'physicalAd', closeWindow() {}, showDailyRewardLimitTip() {} });
    assert.equal(rules.maxStamina, 120);
    assert.equal(rules.physicalAdReward, 15);
    assert.equal(rules.physicalAdDailyLimit, 3);
    for (let index = 0; index < 3; index++) await open().tripleReward();
    assert.equal(user._physical.physical, 165);
    assert.equal(adCalls, 3);
    await open().tripleReward();
    assert.equal(adCalls, 3);
    assert.equal(user._physical.physical, 165);
    /** 次日计数由时间管理器重置，取消广告仍不产生补给和扣次。 */
    counts.clear(); rewarded = false;
    await open().tripleReward();
    assert.equal(user._physical.physical, 165);
    assert.equal(counts.size, 0);
});

test('广告超出自然上限时不截断余额，消耗到120以下才重新计时恢复', () => {
    /** 调用正式消耗与自然恢复代码，时间和UI可控。 */
    let nowSecond = 10000;
    const app = { gameRulesConfig: readConfig('gameRules')[1], notification: { emit() {} }, userModel: null };
    const clock = { now: () => nowSecond * 1000 };
    const User = extractClass('assets/script/model/userModel.ts', ['tryConsumePhysical'], { app, Date: clock }, true);
    const user = Object.assign(new User(), { _physical: { physical: 150, maxPhysical: 120, time: 1 }, reportIaaItemChange() {} });
    Object.defineProperty(user, 'physical', { get: () => user._physical, set: value => { user._physical = { ...value }; } });
    app.userModel = user;
    const Physical = extractClass('assets/script/game/common/physcialUpdate.ts', ['refreshPhysicalDisplay'], { app, Date: clock }, true);
    const updater = Object.assign(new Physical(), { updatePhysicalText() {}, updatePhysicalTimeText() {} });
    updater.refreshPhysicalDisplay();
    assert.equal(user.physical.physical, 150);
    for (let index = 0; index < 3; index++) assert.equal(user.tryConsumePhysical(12), true);
    assert.equal(user.physical.physical, 114);
    assert.equal(user.physical.time, 10000);
    nowSecond += 599; updater.refreshPhysicalDisplay();
    assert.equal(user.physical.physical, 114);
    nowSecond++; updater.refreshPhysicalDisplay();
    assert.equal(user.physical.physical, 115);
});

test('v2下场增益重复使用扣件但不叠加，持久化失败回滚', () => {
    /** 直接执行用户库存方法，隔离表现和存储介质。 */
    const app = { dataConfig: { getTable: readConfig }, notification: { emit() {} } };
    const User = extractClass('assets/script/model/userModel.ts', ['useBattleBuff', 'consumePendingBattleBuffs'], { app, AppEventType: {} });
    const user = Object.assign(new User(), { _consumableCounts: { 20009: 3 }, _pendingBattleBuffs: [], saveToLocalCache() {} });
    assert.equal(user.useBattleBuff(20009), true);
    assert.equal(user.useBattleBuff(20009), true);
    assert.equal(user._consumableCounts[20009], 1);
    assert.deepEqual(user._pendingBattleBuffs, [20009]);
    user.saveToLocalCache = () => { throw new Error('保存失败'); };
    assert.throws(() => user.useBattleBuff(20009), /保存失败/);
    assert.equal(user._consumableCounts[20009], 1);
    assert.deepEqual(user._pendingBattleBuffs, [20009]);
    user.saveToLocalCache = () => {};
    user.consumePendingBattleBuffs([20009]);
    assert.deepEqual(user._pendingBattleBuffs, []);
});

test('v2旧8槽存档迁移为12槽，保留购买与广告额度且只迁移一次', () => {
    const { DailyShopData } = load('assets/script/model/dailyShopData.ts');
    let saves = 0;
    const shop = new DailyShopData(readConfig, () => saves++, () => 1e6, () => {});
    const day = new Date().setHours(0, 0, 0, 0);
    shop.restore({ day, refreshCount: 4, slots: Array.from({ length: 8 }, (_, index) => ({ slotId: index + 1, goodsId: 1, boughtCount: 1, purchaseRefreshUsed: true })) });
    shop.ensureToday();
    assert.equal(shop.getOffers().length, 12);
    assert.equal(shop.remainingRefreshCount, 1);
    assert.equal(shop.getOffers().slice(0, 8).every(row => row.remainingCount === 0), true);
    assert.equal(shop.snapshot().slots.slice(0, 8).every(row => row.purchaseRefreshUsed), true);
    shop.ensureToday();
    assert.equal(saves, 1);
});

test('v2旧签到补发专属紫装只执行一次，保留旧签到天数', () => {
    const User = extractClass('assets/script/model/userModel.ts', ['migrateBalanceV2Rewards']);
    const added = [];
    const user = Object.assign(new User(), { _balanceV2Migrated: false, _consumableCounts: {}, highestClearedMapId: 5,
        dailySign: { snapshot: () => ({ claimedDays: 6 }) }, equipment: { addItems: ids => added.push(...ids) }, saveToLocalCache() {} });
    user.migrateBalanceV2Rewards();
    user.migrateBalanceV2Rewards();
    assert.deepEqual(added, [40001, 40002, 40003, 601]);
    assert.equal(user._consumableCounts[20005], 3);
});

test('v2怪物技能伤害复用出生攻击半场倍率，旧入口倍率保持1', () => {
    const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts', ['buildScaledSkillDamage']);
    const skill = Object.assign(new Skill(), { _unitController: { baseMultiplier: 2, unitData: { spawnScaling: { attack: 1.15 } } } });
    assert.ok(Math.abs(skill.buildScaledSkillDamage(100) - 230) < 1e-8);
    skill._unitController.unitData = {};
    assert.equal(skill.buildScaledSkillDamage(100), 200);
});

test('v2全200关生态、独立普通波倍率和阶段预算合法', () => {
    assert.equal(Object.keys(readConfig('mapData')).filter(id => Number(id) > 0).length, 200);
    for (let id = 1; id <= 200; id++) {
        const runtime = stage(id);
        assert.ok(runtime.plannedDuration >= 240 && runtime.plannedDuration <= 900);
        for (const wave of runtime.waveList) {
            assert.equal(wave.enemySpawnList.reduce((sum, value) => sum + value.count, 0), wave.totalCount);
            if (wave.bossWave) {
                /** Boss独立波次倍率同样参与正式加载，不能再假定全部固定为1。 */
                const map = readConfig('mapData')[id];
                assert.equal(wave.baseMultiplier, map.globalMultiplier * readConfig(map.spawnWave)[wave.wave].baseMultiplier);
            }
        }
    }
});

test('v2对象池无可用视觉节点时，3000份排队经验和金币仍能幂等结算与续局恢复', async () => {
    /** 只隔离引擎节点和存储介质，奖励ID、聚合、保存与领取均执行正式方法。 */
    class Vec3 { constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); } clone() { return new Vec3(this.x, this.y, this.z); } }
    const granted = [];
    /** 批量结算成功后请求播放的拾取音效次数 */
    let pickupSoundCount = 0;
    const app = { audioMgr: { playPickUpClip() { pickupSoundCount++; } }, itemRuntimeData: { getItemRuntime: id => ({ itemId: id, key: id === 501 ? 'gold' : 'exp', itemType: id === 501 ? 'currency' : 'exp' }) },
        taskSystem: { recordTaskProgressByAdd() {} }, notification: { emit() {} }, objectPoolManager: { spawnAndInit: async () => ({}) },
        combatData: { heroData: { node: {} }, worldRoot: { entityRoot: {} }, battleItemSystem: {
            applyItemRuntime: (item, hero, multiplier, count) => granted.push({ itemId: item.itemId, count, multiplier }),
        } } };
    const Methods = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['trackLogicalReward', 'hasLogicalReward', 'claimLogicalReward',
        'collectLogicalRewards', 'getLogicalRewardSaveData', 'restoreLogicalRewards', 'rewardKey', 'startExpHudPickup', 'finishDropPickup'], { app, Vec3, AppEventType: {}, getDropItemPoolKey: () => 'dropExp' });
    /** 等待经验代理飞抵的回调，奖励与计数使用正式代码 */
    const arrivals = [];
    const create = () => Object.assign(new Methods(), { _logicalRewards: new Map(), _nextLogicalRewardId: 1,
        _hudPickupRewardIds: new Set(), _hudPickupCompletions: new Set(), _hudPickupVersion: 0, _activePickupCount: 0,
        playExpHudPickup(reward, position, onArrive) { arrivals.push(onArrive); return Promise.resolve(); },
        tryFinishPickupAllDrops() {}, isExpDrop: id => id === 502 || id === 504 });
    const registry = create();
    for (let index = 0; index < 3000; index++) registry.trackLogicalReward({ itemId: 502, count: 1, experienceMultiplier: 1.15, source: 'monster' }, new Vec3(100, 200));
    registry.trackLogicalReward({ itemId: 501, count: 123, experienceMultiplier: 1, source: 'monster' }, new Vec3(300, 400));
    const save = JSON.parse(JSON.stringify(registry.getLogicalRewardSaveData()));
    assert.equal(save.length, 2);
    assert.equal(save[0].count, 3000);
    registry.collectLogicalRewards(false);
    registry.collectLogicalRewards(false);
    assert.deepEqual(granted, [{ itemId: 501, count: 123, multiplier: 1 }]);
    assert.equal(arrivals.length, 1);
    assert.equal(registry.getLogicalRewardSaveData()[0].count, 3000);
    arrivals.shift()();
    assert.deepEqual(granted, [{ itemId: 501, count: 123, multiplier: 1 }, { itemId: 502, count: 3000, multiplier: 1.15 }]);
    assert.equal(pickupSoundCount, 2);
    assert.equal(registry.hasLogicalReward(1), false);
    assert.equal(registry.claimLogicalReward(1), false);
    assert.deepEqual(registry.getLogicalRewardSaveData(), []);
    /** 恢复成两个批次而非3001个视觉节点，旧领取记录不会重复补发。 */
    const restored = create();
    await restored.restoreLogicalRewards(save);
    assert.equal(restored.getLogicalRewardSaveData()[0].count, 3000);
    await assert.rejects(restored.restoreLogicalRewards([{ ...save[0], count: 0 }]), /非法/);
});

test('v2聚合经验先逐件取整再累加，只触发一次经验刷新', () => {
    const events = [];
    const Hero = extractClass('assets/script/game/entity/hero/heroStats.ts', ['updateExperience'], { app: { notification: { emit: (...args) => events.push(args) } }, AppEventType: {} }, true);
    const hero = Object.assign(new Hero(), { level: 1, maxLevel: 100, experience: 0, totalBattleExperience: 0,
        calculateExperienceGain: value => Math.floor(value * 1.17), checkLevelUp() {} });
    hero.updateExperience(23, 100);
    assert.equal(hero.experience, 2600);
    assert.equal(hero.totalBattleExperience, 2600);
    assert.equal(events.length, 1);
});

test('v2满池强制结束拾取后，旧动画完成回调不会重发或影响下一次复用', () => {
    const Drop = extractClass('assets/script/game/battle/common/dropItem.ts', ['playPickupAnimation', 'finishActivePickup'], { Tween: { stopAllByTarget() {} } });
    let visualFinish;
    let granted = 0;
    let completed = 0;
    const drop = Object.assign(new Drop(), { node: { getPosition() {} }, _pickupStartLocalPosition: {}, setVisualCulled() {},
        playPickupFlightAnimation: (position, hero, finish) => { visualFinish = finish; } });
    drop.playPickupAnimation({}, () => granted++, () => completed++);
    const oldFinish = visualFinish;
    assert.equal(drop.finishActivePickup(), true);
    oldFinish();
    assert.equal(granted, 1); assert.equal(completed, 1);
    drop.playPickupAnimation({}, () => granted++, () => completed++);
    oldFinish();
    assert.notEqual(drop._pickupComplete, null);
    visualFinish();
    assert.equal(granted, 2); assert.equal(completed, 2);
});

test('v2传送按局内时钟蓄力3秒，带出战利品并播放离场特效，不发通关奖励', () => {
    /** 记录撤离结算及调度，未提供通关发奖和解锁接口。 */
    const calls = [];
    const clock = { elapsedSeconds: 10 };
    const app = { commonModel: { gameStatus: true }, combatData: { battleMode: 'normal', mapId: 5, battleTimeSystem: clock, heroData: { bodyBack: {} },
        heroWorldVelocity: { set() {} },
        consumeBattleTeleport: () => true, settleBattleGoldGain: multiple => { assert.equal(multiple, 1); return 123; },
        settleBattleBackpack: () => calls.push('backpack'), battlePauseSystem: { pause: () => calls.push('pause') } },
        userModel: { addGold: amount => calls.push(amount) },
        uiMgr: { showTopWindow() {}, showUniqueWindow: () => calls.push('settlement') },
        audioMgr: { stopBgAudio() {}, stopLowHealthClip() {}, playVictoryClip() {}, playTransferClip() {} },
        battleSaveSystem: { clearSave: () => calls.push('clear') },
        sdkMgr: { trackLevelExit: () => calls.push('exit') }, notification: { emit: () => calls.push('home') },
        objectPoolManager: { spawnImmediately: () => ({ active: false, setPosition() {},
            getChildByName: () => ({ getComponent: () => ({ resetSystem() {}, stopSystem() {} }) }) }), recycle() {} } };
    const View = extractClass('assets/script/game/gameView.ts', ['startEvacuation', 'cancelEvacuation', 'trackFirstLevelTutorialFinish'], {
        app, AppEventType: {}, BattleMode: { NORMAL: 'normal' }, BattlePauseReason: { VICTORY: 'victory' }, ParticleSystem2D: class {},
    });
    const view = Object.assign(new View(), { _evacuationCheck: null, _evacuationChargeSeconds: 3,
        _evacuationVersion: 0, _evacuationEffect: null, _evacuationFinishEffect: null, isBattleSettlementStarting: () => false,
        schedule() {}, unschedule() {}, invalidateBattleSettingRequest() {}, closeBattleSettingWindow() {},
        reportCloudSaveAfterSettlement: () => calls.push('cloud'), playEvacuationFinishEffect: () => calls.push('departure') });
    view.startEvacuation();
    clock.elapsedSeconds = 12.9; view._evacuationCheck();
    assert.deepEqual(calls, []);
    clock.elapsedSeconds = 13; view._evacuationCheck();
    assert.deepEqual(calls, [123, 'backpack', 'pause', 'clear', 'exit', 'cloud', 'departure']);
    assert.equal(app.combatData.isEvacuated, true);
    assert.equal(view._evacuationCheck, null);
});

test('v2招财猫只增加基础通关勾玉，不接触局内战利品', () => {
    /** 基础100勾玉独立结算，其他资源入口故意不提供。 */
    const grants = [];
    const app = { dataConfig: { getTable: () => ({ 1: { reward: [501], rewardNum: [100] } }) },
        combatData: { mapId: 1, battleBuffs: [20008], settledMapGoldReward: 0 }, userModel: { addGold: amount => grants.push(amount) },
        itemRuntimeData: { getItemRuntime: () => ({ itemType: 'currency', effectList: [{ effectKey: 'addGold', value: 1 }] }) } };
    const View = extractClass('assets/script/game/gameView.ts', ['grantMapReward'], { app });
    new View().grantMapReward();
    assert.deepEqual(grants, [200]);
});

test('五件套装备名称与背景不混入成长及功能说明，取消武器成就', () => {
    /** 全部正式装备的背景描述，属性和特性仍由独立字段负责。 */
    const equipment = readConfig('equipmentData');
    for (const row of Object.values(equipment)) {
        assert.ok(row.name.length > 0 && !/·|成长/.test(row.name), row.name);
        assert.ok(row.desc.length > 0 && !/成长|强化|属性|数值|技能|词条|品质|%|2\/4\/6/.test(row.desc), row.name);
    }
    assert.equal(equipment[40006], undefined);
    assert.equal(readConfig('taskData')[9003], undefined);
    assert.equal(readConfig('equipmentSetData')[17].setName, '阴司拘魂');
    assert.match(readConfig('equipmentSetData')[17].effectDesc[2], /^5件/);
});

test('已领取套装武器迁移为普通紫色符卷，保留强化、编号、位置且重复恢复不重复发放', () => {
    /** 配置读取故意抛错，恢复阶段不依赖尚未初始化的配置。 */
    const gear = new EquipmentData(() => { throw new Error('恢复阶段不应读取配置'); }, () => {}, () => { throw new Error('恢复阶段不应读取成长'); }, () => { throw new Error('恢复阶段不应评分'); });
    /** 一件库存和一件已穿戴武器，均保留原来的等级与编号。 */
    const saved = { version: 2, nextUid: 3, warehouse: [{ uid: 1, itemId: 40006, enhanceLevel: 20 }],
        heroes: { 1: [null, null, null, { uid: 2, itemId: 40006, enhanceLevel: 12 }, null, null] } };
    gear.restore(saved);
    assert.equal(saved.warehouse[0].itemId, 40006);
    assert.deepEqual(gear.snapshot().warehouse, [{ uid: 1, itemId: 30031, enhanceLevel: 20 }]);
    assert.deepEqual(gear.snapshot().heroes[1][3], { uid: 2, itemId: 30031, enhanceLevel: 12 });
    /** 再次加载同一快照不新增实例。 */
    const migrated = gear.snapshot();
    gear.restore(migrated);
    assert.deepEqual(gear.snapshot(), migrated);
    gear.restore({ warehouse: [40006], heroes: { 1: [0, 0, 0, 40006, 0, 0] } });
    assert.deepEqual(gear.snapshot(), { warehouse: [30031], heroes: { 1: [0, 0, 0, 30031, 0, 0] } });
});

test('Boss掉落拾完即可提前结束，排队奖励和未手拾宝箱未完成时继续等待', () => {
    /** 使用正式结束方法，保留流程版本、活动状态和重复完成保护。 */
    const calls = [];
    const registry = { hasPendingBossPickup: true, stopPickupAllDrops() { calls.push('stop'); } };
    const app = { combatData: { battleMode: 'normal', commonBattleHUD: { refreshBossSettlementCountdown() {} }, dropRegistrySystem: registry } };
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', [
        '_onBossDropPickupFinished', 'updateBossDeathSettlementDelay', 'finishBossDeathSettlementWait',
    ], { app, BattleMode: { ENDLESS: 'endless' }, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1 });
    const spawn = Object.assign(new Spawn(), { _isBossDeathSettlementActive: true, _isBossDeathSettlementReady: false,
        _remainingBossDropCount: 1, _bossDeathSettlementVersion: 2, _bossDeathSettlementRemainingTime: 8,
        _hasTriggeredBossDeathPickup: false });
    spawn._onBossDropPickupFinished();
    assert.equal(spawn._isBossDeathSettlementActive, true);
    spawn.updateBossDeathSettlementDelay(1);
    assert.equal(spawn._bossDeathSettlementRemainingTime, 7);
    /** 最后排队奖励或手拾宝箱完成后，下一次检查直接结束，不等第9秒。 */
    registry.hasPendingBossPickup = false;
    spawn.updateBossDeathSettlementDelay(.1);
    assert.equal(spawn._isBossDeathSettlementActive, false);
    assert.equal(spawn._isBossDeathSettlementReady, true);
    assert.deepEqual(calls, ['stop']);
    spawn._onBossDropPickupFinished();
    spawn.updateBossDeathSettlementDelay(10);
    assert.deepEqual(calls, ['stop']);
});

test('Boss无掉落下一帧即可结束，旧的结束回调不能结束新一轮', () => {
    /** 捕获正式跨帧回调，模拟回调执行前发生新一轮Boss死亡。 */
    const scheduled = [];
    const app = { combatData: { battleMode: 'normal', commonBattleHUD: { recordMainQuestBossKilled() {}, refreshBossSettlementCountdown() {} },
        dropRegistrySystem: { hasPendingBossPickup: false, stopPickupAllDrops() {} } } };
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['_onBossDead', 'finishBossDeathSettlementWait'],
        { app, BattleMode: { ENDLESS: 'endless' }, BOSS_DEATH_SETTLEMENT_DELAY: 10 });
    const spawn = Object.assign(new Spawn(), { _bossDeathSettlementVersion: 0, scheduleOnce: callback => scheduled.push(callback) });
    spawn._onBossDead(0);
    spawn._onBossDead(0);
    scheduled[0]();
    assert.equal(spawn._isBossDeathSettlementActive, true);
    scheduled[1]();
    assert.equal(spawn._isBossDeathSettlementActive, false);
    assert.equal(spawn._isBossDeathSettlementReady, true);
});

test('第9秒磁吸完成允许提前结束，旧磁吸回调不能结束新一轮', () => {
    /** 保留尚未完成的拾取状态，防止进入第9秒前提前结束。 */
    let finishPickup;
    let flushed = 0;
    const registry = { hasPendingBossPickup: true, stopPickupAllDrops() {},
        pickupAllDropsByHero: callback => { finishPickup = callback; }, finishBossMagnet: () => flushed++ };
    const app = { combatData: { battleMode: 'normal', commonBattleHUD: { refreshBossSettlementCountdown() {} }, dropRegistrySystem: registry } };
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['updateBossDeathSettlementDelay', 'finishBossDeathSettlementWait'],
        { app, BattleMode: { ENDLESS: 'endless' }, BOSS_DEATH_PICKUP_TRIGGER_REMAINING_TIME: 1 });
    const spawn = Object.assign(new Spawn(), { _isBossDeathSettlementActive: true, _remainingBossDropCount: 1,
        _bossDeathSettlementVersion: 1, _bossDeathSettlementRemainingTime: 10, _hasTriggeredBossDeathPickup: false });
    spawn.updateBossDeathSettlementDelay(9);
    finishPickup();
    assert.equal(spawn._isBossDeathSettlementActive, false);
    spawn.updateBossDeathSettlementDelay(1);
    assert.equal(flushed, 0);
    spawn._bossDeathSettlementVersion = 2;
    spawn._isBossDeathSettlementActive = true;
    finishPickup();
    assert.equal(spawn._isBossDeathSettlementActive, true);
});

test('Boss提前结束检查包含待生成、待落地和回收奖励，野生资源不会阻塞', () => {
    /** 直接使用正式来源筛选和未完成判断，不依赖引擎节点生成。 */
    const Registry = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['hasPendingBossPickup', 'isBossMagnetEligible']);
    const registry = Object.assign(new Registry(), { hasPendingBossBoxes: false, _activePickupCount: 0,
        _logicalRewards: new Map(), _reservedRewards: new Map(), _dropMap: new Map(), _pendingSpawnDrops: new Set(),
        isExpDrop: id => id === 502 || id === 504 });
    registry._dropMap.set(1, { source: 'map', itemId: 501 });
    registry._dropMap.set(2, { source: 'map', itemId: 502 });
    assert.equal(registry.hasPendingBossPickup, false);
    for (const pending of [registry._logicalRewards, registry._reservedRewards, registry._dropMap]) {
        pending.set(3, { source: 'monster', itemId: 502 });
        assert.equal(registry.hasPendingBossPickup, true);
        pending.delete(3);
    }
    registry._pendingSpawnDrops.add({ rewardPayload: { source: 'monster', itemId: 501 } });
    assert.equal(registry.hasPendingBossPickup, true);
    registry._pendingSpawnDrops.clear();
    registry.hasPendingBossBoxes = true;
    assert.equal(registry.hasPendingBossPickup, true);
    registry.hasPendingBossBoxes = false;
    registry._activePickupCount = 1;
    assert.equal(registry.hasPendingBossPickup, true);
});
