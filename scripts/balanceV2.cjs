'use strict';
/** 文件、路径和断言入口。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 项目正式纯模块加载器。 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 已有角色、天赋、装备与技能快照模型，命中与覆盖仍为显式假设。 */
const { player, output, builds } = require('./balanceV1.cjs');
/** 正式生态、出生倍率、宝箱和商店计算。 */
const { buildClusterWaveEntries, buildEcologyCounts } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
const { readEnemySpawnScaling } = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
const { TreasureBoxRewardData } = load('assets/script/game/battle/systems/treasureBoxRewardData.ts');
const { DailyShopData } = load('assets/script/model/dailyShopData.ts');
const { EquipmentData } = load('assets/script/model/equipmentData.ts');
const { buildCombatPowerWeights, calculateCombatPower } = load('assets/script/model/combatPowerCalculator.ts');
const { getEnemyJadeReward } = load('assets/script/model/balanceProgression.ts');
/** 正式当前护甲减伤公式，冻结的旧版伤害夹具不参与此处验算。 */
const IncomingDamage = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['calculateTakenDamage'], {}, true);
/** 配置缓存与正式刷怪依赖。 */
const cache = new Map();
const table = name => { if (!cache.has(name)) cache.set(name, readConfig(name)); return cache.get(name); };
const app = { dataConfig: { getTable: table }, combatData: { battleMode: 'normal' } };
const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
    'buildSpawnRuntime', 'buildWaveRuntime', 'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime',
    'sortNumber', 'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
    'assertSameArrayLength', 'parseRequiredPositiveNumber', 'applyMonsterEcology', 'applyPhaseBudget',
], { app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30, readEnemySpawnScaling, buildClusterWaveEntries, buildEcologyCounts });
/** 可复现伪随机入口，不替换生产随机数。 */
function rng(seed) { let state = seed >>> 0; return () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 4294967296; }; }
/** 正式刷怪加载结果，含集群总预算。 */
function stage(id) {
    const loader = Object.assign(new Stage(), { _mapId: id, _battleMode: 'normal' });
    loader.buildSpawnRuntime();
    return loader._currentStageRuntime;
}
/** 无套装散件为正常基线，避免将签到套当通关门槛。 */
function progression(id) {
    if (id <= 10) return { name: '零养成', star: 0, talent: 0, upgrade: 0, grade: 1, enhance: 1, fullGear: false };
    const grade = id <= 30 ? 1 : id <= 60 ? 2 : id <= 120 ? 3 : 4;
    const enhance = id <= 20 ? 5 : id <= 30 ? 5 : id <= 40 ? 5 : id <= 60 ? 10 : id <= 80 ? 8 : id <= 120 ? 15 : id <= 150 ? 10 : 20;
    return { name: '正常散件', star: Math.min(2, Math.floor(id / 70)), talent: Math.min(75, Math.floor(id / 2)),
        upgrade: Math.min(5, Math.floor(id / 20)), grade, enhance, fullGear: true };
}
/** 汇总关卡预算、经验、实际勾玉规则和可达等级。 */
function summarizeStage(id) {
    const runtime = stage(id);
    const map = table('mapData')[id];
    const counts = { ordinary: 0, elite: 0, boss: 0 };
    const phases = Array(10).fill(0);
    const demand = Array(10).fill(0);
    let experience = 0;
    for (const wave of runtime.waveList) for (const entry of wave.enemySpawnList) {
        const unit = table('unitData')[entry.enemyId];
        assert.ok(unit, `怪物引用缺失 ${entry.enemyId}`);
        const count = entry.count;
        counts[unit.unitType === 'boss' ? 'boss' : unit.unitType === 'elites' ? 'elite' : 'ordinary'] += count;
        for (let index = 0; index < count; index++) {
            const at = wave.startTime + (wave.duration > 0 ? index * wave.duration / count : 0);
            const phase = Math.min(9, Math.floor(at / runtime.plannedDuration * 10));
            const half = at >= runtime.plannedDuration / 2 ? (unit.unitType === 'boss' ? runtime.secondHalfBossScaling : runtime.secondHalfScaling) : { health: 1, armor: 1, experience: 1 };
            phases[phase]++;
            if (unit.unitType === 'enemy') {
                demand[phase] += unit.health * wave.baseMultiplier * half.health * (1 + unit.armor * wave.baseMultiplier * half.armor / 1000);
                experience += table('dropItemData')[502].effectValue[0] * unit.experienceDropMultiplier * half.experience * .7;
            }
        }
    }
    let level = 1;
    let remaining = experience;
    while (level < 100 && remaining >= table('expData')[level].needExp) remaining -= table('expData')[level++].needExp;
    assert.deepEqual(map.reward, [501], `通关混入非勾玉 ${id}`);
    return { id, seconds: runtime.plannedDuration, daytime: map.daytime, multiplier: map.globalMultiplier, counts, phases,
        expectedKills: Math.round(counts.ordinary * .7), expectedLevel: level, clearJade: map.rewardNum[0],
        guaranteedEnemyJade: counts.elite * getEnemyJadeReward(id, false) + counts.boss * getEnemyJadeReward(id, true),
        enemyBoxes: counts.elite + counts.boss, lastPhaseEhpPerSecond: demand[9] / (runtime.plannedDuration / 10) };
}
/** 调用正式宝箱抽样，统计奖励类型、品质及每件装备出现次数。 */
function probability(id, samples) {
    const map = table('mapData')[id];
    const rewards = new TreasureBoxRewardData(map, table('globalDropData'), table('equipmentData'), itemId => {
        assert.ok(table('dropItemData')[itemId] !== undefined || table('consumableData')[itemId] !== undefined, `奖励引用缺失${itemId}`);
    });
    const random = rng(20261026 + id);
    const kinds = { jade: 0, entry: 0, consumable: 0, equipment: 0, fragment: 0 };
    const qualities = [0, 0, 0, 0, 0];
    const items = {};
    for (let draw = 0; draw < samples; draw++) {
        const result = rewards.rollReward(random);
        assert.equal(result.length, 1);
        const item = result[0];
        if (item.kind === 'equipment') {
            kinds.equipment++; qualities[table('equipmentData')[item.equipmentId].grade - 1]++;
            items[item.equipmentId] = (items[item.equipmentId] === undefined ? 0 : items[item.equipmentId]) + 1;
            assert.notEqual(table('equipmentData')[item.equipmentId].systemOnly, true);
        } else if (item.kind === 'entry') kinds.entry++;
        else kinds[item.itemId === 501 ? 'jade' : item.itemId === 20007 ? 'fragment' : 'consumable']++;
    }
    return { id, samples, kinds, qualities, items, rates: Object.fromEntries(Object.entries(kinds).map(([key, value]) => [key, value / samples])) };
}
/** 正式商城完整刷新统计，不用独立槽位公式冒充实际去重池结果。 */
function shopProbability(id, samples) {
    const random = rng(20261026 + id);
    const original = Math.random;
    const counts = { purple: 0, orange: 0, equipment: 0 };
    const qualities = [0, 0, 0, 0, 0];
    const shop = new DailyShopData(table, () => {}, () => 1e9, () => {});
    Math.random = random;
    try {
        shop.ensureToday();
        for (let draw = 0; draw < samples; draw++) {
            const slots = shop.rollSlots();
            const items = slots.map(slot => table('shopGoodsPoolData')[slot.goodsId].itemId);
            assert.equal(items.length, 12);
            const grades = items.map(itemId => table('equipmentData')[itemId] === undefined ? 0 : table('equipmentData')[itemId].grade);
            if (grades.includes(4)) counts.purple++;
            if (grades.includes(5)) counts.orange++;
            for (let index = 0; index < items.length; index++) {
                if (index < 4) assert.ok(grades[index] > 0, '装备专用槽出现非装备');
                if (index >= 8) {
                    assert.equal(grades[index], 0, '道具专用槽出现装备');
                    assert.notEqual(table('consumableData')[items[index]].itemType, 'fragment', '道具专用槽出现碎片');
                }
                if (grades[index] > 0) { counts.equipment++; qualities[grades[index] - 1]++; }
            }
        }
    } finally { Math.random = original; }
    return { id, samples, counts, qualities, purpleRefreshRate: counts.purple / samples, orangeRefreshRate: counts.orange / samples,
        purpleMeanRefreshes: counts.purple === 0 ? null : samples / counts.purple,
        orangeMeanRefreshes: counts.orange === 0 ? null : samples / counts.orange };
}
/** 六部位齐备长尾：每次真实开箱记录品质、重复部位与套装重复。 */
function collection(id, samples) {
    const random = rng(6261026 + id);
    const reward = new TreasureBoxRewardData(table('mapData')[id], table('globalDropData'), table('equipmentData'), () => {});
    const needed = [];
    let duplicates = 0;
    let totalEquipment = 0;
    for (let trial = 0; trial < samples; trial++) {
        const parts = new Set();
        const sets = new Map();
        let boxes = 0;
        while (parts.size < 6 && boxes < 10000) {
            boxes++;
            const result = reward.rollReward(random)[0];
            if (result.kind !== 'equipment') continue;
            const row = table('equipmentData')[result.equipmentId];
            totalEquipment++;
            if (parts.has(row.itemType)) duplicates++;
            parts.add(row.itemType);
            sets.set(row.setKey, (sets.has(row.setKey) ? sets.get(row.setKey) : 0) + 1);
        }
        needed.push(boxes);
    }
    needed.sort((a, b) => a - b);
    return { id, samples, meanBoxesForSixParts: needed.reduce((sum, value) => sum + value, 0) / samples,
        median: needed[Math.floor(samples * .5)], p90: needed[Math.floor(samples * .9)], p99: needed[Math.floor(samples * .99)],
        duplicatePartRate: duplicates / totalEquipment };
}
/** 体力按真实时段、自然封顶与广告入账模拟，区别首次满体力和持续收支。 */
function stamina(games, ads) {
    /** 正式基础规则、统一关卡消耗和每日补给上限。 */
    const rules = table('gameRules')[1];
    const cost = table('mapData')[1].physical;
    assert.ok(Object.entries(table('mapData')).filter(([id]) => Number(id) > 0).every(([, row]) => row.physical === cost), '关卡体力消耗不一致');
    assert.ok(Number.isSafeInteger(ads) && ads >= 0 && ads <= rules.physicalAdDailyLimit, '模拟广告超过每日上限');
    /** 与真实存档使用同一秒级时间尺度，隔离全局时间和UI。 */
    let nowSecond = Math.floor(Date.UTC(2026, 9, 27) / 1000);
    const start = nowSecond;
    const clock = { now: () => nowSecond * 1000 };
    const app = { gameRulesConfig: rules, notification: { emit() {} }, userModel: null };
    /** 恢复、入场和补给执行正式方法，只隔离存储与界面通知。 */
    const User = extractClass('assets/script/model/userModel.ts', ['tryConsumePhysical', 'addPhysical'], { app, Date: clock, AppEventType: {} }, true);
    const user = Object.assign(new User(), { _physical: { physical: rules.maxStamina, maxPhysical: rules.maxStamina, time: 0 },
        saveToLocalCache() {}, reportIaaItemChange() {} });
    Object.defineProperty(user, 'physical', { get: () => user._physical, set: value => { user._physical = { ...value }; } });
    app.userModel = user;
    const Physical = extractClass('assets/script/game/common/physcialUpdate.ts', ['refreshPhysicalDisplay'], { app, Date: clock }, true);
    const updater = Object.assign(new Physical(), { updatePhysicalText() {}, updatePhysicalTimeText() {} });
    /** 每日分三次登录并分配补给；实际广告余额允许超过自然恢复上限。 */
    const slots = [8 * 3600, 12 * 3600, 19 * 3600];
    let entered = 0;
    let overflow = 0;
    const days = [];
    const adsUsed = [];
    for (let day = 0; day < 30; day++) {
        /** 当日入场与已用补给次数，按本地日重置。 */
        const before = entered;
        let usedAds = 0;
        for (let visit = 0; visit < 3; visit++) {
            nowSecond = start + day * 86400 + slots[visit];
            /** 正式恢复在满体力时停止，记录本次离线恢复被上限截断的数量。 */
            const possible = user.physical.physical < rules.maxStamina && user.physical.time > 0
                ? Math.floor((nowSecond - user.physical.time) / rules.staminaRecoveryInterval) : 0;
            overflow += Math.max(0, possible - Math.max(0, rules.maxStamina - user.physical.physical));
            updater.refreshPhysicalDisplay();
            /** 本次登录的目标局数与累计可用补给次数。 */
            const target = Math.floor(games * (visit + 1) / 3) - Math.floor(games * visit / 3);
            const quota = Math.floor(ads * (visit + 1) / 3);
            for (let index = 0; index < target; index++) {
                if (user.physical.physical < cost && usedAds < quota) {
                    user.addPhysical(rules.physicalAdReward, '模拟广告补给');
                    usedAds++;
                }
                if (!user.tryConsumePhysical(cost)) break;
                entered++;
            }
            while (usedAds < quota) {
                user.addPhysical(rules.physicalAdReward, '模拟广告补给');
                usedAds++;
            }
        }
        days.push(entered - before);
        adsUsed.push(usedAds);
    }
    return { requestedGames: games, adsPerDay: ads, days, meanAfterFirstWeek: days.slice(7).reduce((sum, n) => sum + n, 0) / 23,
        adsUsed, theoreticalNaturalPerDay: 86400 / rules.staminaRecoveryInterval,
        naturalGamesPerDay: 86400 / rules.staminaRecoveryInterval / cost, costPerGame: cost,
        maximumStoredGames: rules.maxStamina / cost, overflow,
        assumptions: [`8/12/19点分次登录，正式恢复和扣费方法；每次补给${rules.physicalAdReward}体力，允许余额超过${rules.maxStamina}。`,
            '首日库存与首次教程免体力不作为长期日均局数来源。'] };
}
/** 校验专属成长边界与逐级真实属性/展示分增量。 */
function equipmentReport() {
    const weights = buildCombatPowerWeights(table('combatPowerWeightData'));
    const gear = new EquipmentData(() => table('equipmentData'), () => {}, grade => ({ ...table('equipmentGrowthData')[grade], grade }),
        attrs => calculateCombatPower(attrs, weights));
    const special = [];
    const stagnant = [];
    for (const [id, row] of Object.entries(table('equipmentData'))) {
        const max = table('equipmentGrowthData')[row.grade].maxLevel;
        let minimum = Infinity;
        for (let level = 1; level < max; level++) {
            const difference = gear.getItemPower({ itemId: Number(id), enhanceLevel: level + 1 }).totalPower - gear.getItemPower({ itemId: Number(id), enhanceLevel: level }).totalPower;
            minimum = Math.min(minimum, difference);
        }
        if (minimum < 10) stagnant.push({ itemId: Number(id), minimumUpgradePower: minimum });
        if (row.systemOnly) {
            const start = gear.getItemAttributes({ itemId: Number(id), enhanceLevel: 1 });
            const end = gear.getItemAttributes({ itemId: Number(id), enhanceLevel: max });
            special.push({ id: Number(id), part: row.itemType, start, end, minimumUpgradePower: minimum });
            assert.equal(row.grade, 2);
            assert.ok(Math.abs(row.growthRates[0] - (1 + 4 * .06)) < 1e-8);
            assert.ok(Math.abs(row.growthRates[0] + (max - 1) * row.growthRates[1] - 1.7) < .011);
        }
    }
    return { special, stagnant };
}

/** 账号经济仿真：全部推进成功是假设，只检验供给与消费，不输出胜率。 */
function economy(stages, gamesPerDay, signSet, samples = 500) {
    /** 不同随机账号共用已校验的宝箱池。 */
    const pools = new Map(stages.map(row => [row.id, new TreasureBoxRewardData(table('mapData')[row.id], table('globalDropData'), table('equipmentData'), () => {})]));
    const targets = { 20: 1, 40: 2, 50: 2, 80: 3, 100: 3, 150: 4, 200: 4 };
    const results = Object.fromEntries(Object.keys(targets).map(id => [id, { complete: 0, minGradeTotal: 0, jade: 0, materials: 0, star: 0, talent: 0, spent: 0, equipmentCount: 0, duplicates: 0 }]));
    const weights = buildCombatPowerWeights(table('combatPowerWeightData'));
    const gear = new EquipmentData(() => table('equipmentData'), () => {}, grade => ({ ...table('equipmentGrowthData')[grade], grade }), attrs => calculateCombatPower(attrs, weights));
    for (let trial = 0; trial < samples; trial++) {
        /** 每个账号独立种子，保证多个经济情景可逐账号比较。 */
        const random = rng(20261026 + trial * 65537);
        const slots = new Map();
        /** 高品质新品先在仓库强化，超过当前装备后再替换。 */
        const candidates = new Map();
        const fragments = [0, 0];
        let jade = 300;
        let materials = 0;
        let star = 0;
        let talent = 0;
        let spent = 0;
        let received = 0;
        let duplicates = 0;
        let kills = 0;
        /** 不把展示评价分当作装备真实属性收益。 */
        const scoreCache = new Map();
        const score = item => {
            const key = `${item.itemId}:${item.enhanceLevel}`;
            if (!scoreCache.has(key)) scoreCache.set(key, gear.getItemPower(item).attributePower);
            return scoreCache.get(key);
        };
        const addEquipment = id => {
            const row = table('equipmentData')[id];
            const previous = slots.get(row.itemType);
            const item = { itemId: Number(id), enhanceLevel: row.initEnhanceLevel };
            received++;
            if (previous !== undefined) duplicates++;
            if (previous === undefined || score(item) > score(previous)) slots.set(row.itemType, item);
            else {
                const candidate = candidates.get(row.itemType);
                const cap = table('equipmentGrowthData')[row.grade].maxLevel;
                const potential = score({ ...item, enhanceLevel: cap });
                if (potential > score(previous) && (candidate === undefined || potential > score({ ...candidate,
                    enhanceLevel: table('equipmentGrowthData')[table('equipmentData')[candidate.itemId].grade].maxLevel }))) candidates.set(row.itemType, item);
            }
        };
        /** 奖励同生产模型按类型分派；未花费的道具不折算为金币。 */
        const grant = (id, count) => {
            if (id === 501) jade += count;
            else if (table('equipmentData')[id] !== undefined) for (let index = 0; index < count; index++) addEquipment(id);
            else if (id === 20004) materials += count;
            else if (id === 20001 || id === 20002) fragments[id - 20001] += count;
            else if (id === 20007) for (let index = 0; index < count; index++) fragments[Math.floor(random() * 2)]++;
        };
        /** 商店复用正式抽样与购买，广告情景每天最多五次整店刷新。 */
        const shop = new DailyShopData(table, () => {}, () => jade, (id, count, price) => { jade -= price; spent += price; grant(id, count); });
        shop.buildConfig();
        addEquipment(30001);
        for (const stage of stages) {
            /** 每日/每周满活跃是假设，另列实际任务可达性，不把随机片等同指定片。 */
            if ((stage.id - 1) % gamesPerDay === 0) {
                const day = Math.floor((stage.id - 1) / gamesPerDay) + 1;
                for (const row of Object.values(table('taskActivityRewardData')).filter(row => row.activityType === 'daily' || day % 7 === 0)) {
                    row.rewardIds.forEach((id, index) => grant(id, row.rewardCounts[index]));
                }
                if (day <= 7) {
                    const sign = table('dailySignData')[day];
                    if (signSet || ![4, 5, 6].includes(day)) grant(sign.rewardIds, sign.rewardCounts);
                }
                /** 只隔离随机数入口，购买检查及扣费调用正式类。 */
                const originalRandom = Math.random;
                Math.random = random;
                try {
                    for (let refresh = 0; refresh < (gamesPerDay === 16 ? 6 : 1); refresh++) {
                        shop._state = { day: new Date(new Date().setHours(0, 0, 0, 0)).getTime(), configVersion: 3, refreshCount: refresh, slots: shop.rollSlots() };
                        for (const offer of shop.getOffers()) {
                            const row = table('equipmentData')[offer.itemId];
                            const previous = row === undefined ? undefined : slots.get(row.itemType);
                            const pending = row === undefined ? undefined : candidates.get(row.itemType);
                            const potential = row === undefined ? 0 : score({ itemId: offer.itemId, enhanceLevel: table('equipmentGrowthData')[row.grade].maxLevel });
                            const useful = row === undefined ? offer.itemId === 20004 && materials < 30
                                : previous === undefined || (potential > score({ ...previous, enhanceLevel: table('equipmentGrowthData')[table('equipmentData')[previous.itemId].grade].maxLevel })
                                    && (pending === undefined || potential > score({ ...pending, enhanceLevel: table('equipmentGrowthData')[table('equipmentData')[pending.itemId].grade].maxLevel })));
                            if (useful && jade >= offer.price * 3) shop.buy(offer.slotId, shop.revision);
                        }
                    }
                } finally { Math.random = originalRandom; }
            }
            jade += stage.clearJade + stage.guaranteedEnemyJade;
            if (stage.id === 5) addEquipment(601);
            /** 每局额外探索两箱是显式输入，同时统计只战斗/偏探索情景的箱数需求。 */
            for (let box = 0; box < stage.enemyBoxes + 2; box++) {
                const reward = pools.get(stage.id).rollReward(random)[0];
                if (reward.kind === 'equipment') addEquipment(reward.equipmentId);
                else if (reward.kind === 'item') grant(reward.itemId, reward.count);
            }
            if (signSet) {
                /** 项链按累计击杀，拘魂令按实际通关第30关，不能把通关次数当击杀门槛。 */
                const threshold = table('taskData')[9001].value;
                if (kills < threshold && kills + stage.expectedKills >= threshold) addEquipment(40004);
                if (stage.id === Number(table('taskData')[9002].target)) addEquipment(40005);
            }
            kills += stage.expectedKills;
            /** 保留三分之一金币用于装备/材料，天赋按真实价格逐级购买。 */
            while (talent < 100 && jade > table('talentData')[talent + 1].price * 3) {
                const price = table('talentData')[talent + 1].price;
                if (!Number.isFinite(price)) throw new Error('天赋价格字段未覆盖');
                jade -= price; spent += price; talent++;
            }
            while (star < 5 && fragments[0] >= table('heroStarGrowthData')[100101 + star].fragmentCost) {
                fragments[0] -= table('heroStarGrowthData')[100101 + star].fragmentCost; star++;
            }
            /** 装备成长只在真实金币和朱砂足够时发生；没有虚构资源补足。 */
            for (const item of [...candidates.values(), ...slots.values()]) {
                const growth = table('equipmentGrowthData')[table('equipmentData')[item.itemId].grade];
                const materialRule = table('equipmentEnhanceMaterialData')[1];
                if (item.enhanceLevel >= growth.maxLevel) continue;
                const gold = Math.ceil(growth.costBase * growth.costRate ** (item.enhanceLevel - 1));
                const n = item.enhanceLevel + 1 - materialRule.startLevel + 1;
                const material = n > 0 ? Math.max(1, Math.round(materialRule.quadraticRate * n * n + materialRule.linearRate * n)) : 0;
                if (jade >= gold && materials >= material) { jade -= gold; materials -= material; item.enhanceLevel++; spent += gold; }
            }
            for (const [part, item] of candidates) if (score(item) > score(slots.get(part))) {
                slots.set(part, item); candidates.delete(part);
            }
            if (Object.hasOwn(targets, stage.id)) {
                const output = results[stage.id];
                const grades = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'].map(part => slots.has(part) ? table('equipmentData')[slots.get(part).itemId].grade : 0);
                if (grades.every(grade => grade >= targets[stage.id])) output.complete++;
                output.minGradeTotal += Math.min(...grades); output.jade += jade; output.materials += materials; output.star += star;
                output.talent += talent; output.spent += spent; output.equipmentCount += received; output.duplicates += duplicates;
            }
        }
    }
    return { gamesPerDay, signSet, samples, assumptions: ['推进均成功；每局额外探索2箱；活跃全部领满；每日商店普通玩家1轮/广告玩家6轮，只买属性更强装备及朱砂；不计分解和金币广告。',
        '只按真实价格消费，不用展示评价分推断战斗强度；特殊紫装品质不代表普通紫装的初始属性。'],
        milestones: Object.entries(results).map(([id, row]) => ({ id: Number(id), allPartsAtTargetQuality: row.complete / samples,
            meanMinimumGrade: row.minGradeTotal / samples, meanRemainingJade: row.jade / samples, meanMaterials: row.materials / samples,
            meanStar: row.star / samples, meanTalent: row.talent / samples, meanSpent: row.spent / samples,
            meanEquipment: row.equipmentCount / samples, meanDuplicateParts: row.duplicates / samples })) };
}
/** 主执行：报告只从正式运行数据读取，所有输出可用同一种子重复生成。 */
function run(samples = 100000) {
    const stages = Object.keys(table('mapData')).map(id => summarizeStage(Number(id)));
    const milestones = [1, 10, 20, 30, 40, 50, 80, 100, 150, 200].filter(id => table('mapData')[id] !== undefined);
    const combat = [];
    for (const id of milestones) for (const tier of [
        ...(id > 10 ? [{ name: '零养成', star: 0, talent: 0, upgrade: 0, grade: 1, enhance: 1, fullGear: false }] : []),
        progression(id), { ...progression(id), name: '额外广告强化', talent: Math.min(100, progression(id).talent + 20), star: Math.min(5, progression(id).star + 1) }]) {
        const data = player(tier, builds[1]);
        const map = table('mapData')[id];
        const boss = table('unitData')[301];
        const damage = output(data, builds[1], boss.armor * map.globalMultiplier, true);
        /** 半场后单次接触伤害压力；不把所有攻击必中当作真实胜率。 */
        const incoming = Object.assign(new IncomingDamage(), { armor: data.state.get('armor'), armorConstant: 1000, damageReductionPercent: data.state.get('damageReduction') });
        combat.push({ id, tier: tier.name, attack: data.state.get('attack'), hp: data.state.get('maxHp'), armor: data.state.get('armor'),
            singleDps: damage.single, bossSeconds: boss.health * map.globalMultiplier / damage.single,
            lateCrowdDps: output(data, builds[1], 0, false).crowd, expectedLevel: stages[id - 1].expectedLevel,
            buildBudget: builds[1].weapons.length * builds[1].level + builds[1].attack + builds[1].crit + builds[1].cooldown,
            lateContactDamage: Math.max(10, incoming.calculateTakenDamage(table('unitData')[101].attack * map.globalMultiplier * 1.5)),
            enemySkillStress: Object.values(table('enemySkillData')).flatMap(skill => Object.values(table(skill.table)))
                .filter(skill => typeof skill.damage === 'number').map(skill => ({ skillId: skill.skillId,
                    reaction: skill.reaction, cooldown: skill.cooldown,
                    oneHitDamage: Math.max(10, incoming.calculateTakenDamage(skill.damage * map.globalMultiplier * 1.5)),
                    assumption: '单次命中护甲减伤，不含多弹重叠、狂暴及走位；各施法参数保留在敌技完整清单。' })),
            assumption: '常规四武器4级，命中率70%，短局未必有足够等级，仅为成型输出对照' });
    }
    const report = { seed: 20261026, stages, combat, equipment: equipmentReport(),
        economy: [economy(stages, 12, false), economy(stages, 12, true), economy(stages, 16, false), economy(stages, 16, true)],
        boxes: [1, 5, 20, 100, 200].filter(id => table('mapData')[id] !== undefined).map(id => probability(id, samples)),
        shops: [1, 5, 100, 200].filter(id => table('mapData')[id] !== undefined).map(id => shopProbability(id, Math.min(samples, 30000))),
        collection: [5, 100, 200].filter(id => table('mapData')[id] !== undefined).map(id => collection(id, 5000)),
        stamina: [stamina(12, 0), stamina(16, 3)],
        killMilestones: { firstStageFiftyRuns: stages[0].expectedKills * 50,
            progression30: stages.slice(0, 30).reduce((sum, row) => sum + row.expectedKills, 0),
            progression40: stages.slice(0, 40).reduce((sum, row) => sum + row.expectedKills, 0),
            progression50: stages.slice(0, 50).reduce((sum, row) => sum + row.expectedKills, 0) },
        skills: Object.entries(table('skillData')).map(([id, row]) => ({ id: Number(id), ...row,
            levels: Object.values(table(row.table)).filter(level => level.skillId === Number(id)) })),
        enemies: Object.entries(table('enemySkillData')).map(([id, row]) => ({ id: Number(id), ...row,
            levels: Object.values(table(row.table)).filter(level => level.skillId === Number(id)) })),
        sideQuests: { config: table('questData'), obelisk: table('buildingData')[1099],
            implemented: ['repairObelisk', 'killElite'], missing: ['buildTower', 'findInsurance'],
            assumptions: ['方尖碑半径150、占领5秒、任务期限60秒；保留现有离圈进度语义。',
                '建塔配置存在但随机任务调度未接入；保险目标缺少配置与运行流程，不能用数值表替代功能。'] },
        summonContribution: { attack: table('unitData')[901].attack, health: table('unitData')[901].health,
            intervals: [30, 20, 20], counts: [1, 1, 2], lifetime: 20,
            assumption: '按召唤物现有攻击间隔与存活时间计算理论占空比；寻路、死亡与Boss护甲会降低实际输出。' },
        limitations: ['命中、目标覆盖、70%击杀拾取为假设；空间走位/弹幕叠加尚需引擎试玩。',
            '零养成短局不能使用成型Build输出充当实际DPS。', '展示战力与实际伤害分开，不将展示补偿作为战斗属性。'] };
    const destination = path.resolve(__dirname, '../outputs/balance-v2/model.json');
    fs.writeFileSync(destination, JSON.stringify(report, null, 2) + '\n', 'utf8');
    console.table(report.combat.map(row => ({ id: row.id, tier: row.tier, attack: row.attack, hp: row.hp, bossSeconds: Math.round(row.bossSeconds) })));
    console.log(JSON.stringify({ stamina: report.stamina, killMilestones: report.killMilestones, gearUpgradeFailures: report.equipment.stagnant.length, shops: report.shops.map(({ qualities, counts, ...row }) => row) }, null, 2));
    return report;
}
if (require.main === module) run();
module.exports = { run, table, stage, summarizeStage, probability, shopProbability, stamina, progression, rng };
