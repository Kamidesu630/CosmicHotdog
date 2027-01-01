'use strict';
/** 测试、断言以及正式方法提取入口。 */
const test = require('node:test'), assert = require('node:assert/strict');
/** 配置加载器转译与本地资源文件边界。 */
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const { extractClass, load, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式波次整理和倍率解析，不复制关卡加载逻辑。 */
const { buildClusterWaveEntries, buildEcologyCounts } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
const { readEnemySpawnScaling, validateEnemySpawnScaling } = load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
/** 新无尽正式规则，续局验证不再读取有限旧表。 */
const { endlessModeRules } = load('assets/script/game/battle/systems/spawn/endlessModeRules.ts');
const BattleMode = { NORMAL: 0, ENDLESS: 1 };
const LocalCacheModule = { BATTLE: 'battle' };

test('首关新局自动移动手动支援，旧档双自动，四组合读取互相独立', () => {
    /** 真实读取逻辑及待恢复快照。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['cityControls'], {});
    const save = new Save();
    save._pendingSnapshot = null;
    assert.deepEqual(save.cityControls, {move:true, support:false});
    save._pendingSnapshot = {};
    assert.deepEqual(save.cityControls, {move:true, support:true});
    for (const move of [false,true]) for (const support of [false,true]) {
        save._pendingSnapshot = {cityControls:{move,support}};
        assert.deepEqual(save.cityControls, {move,support});
    }
});

test('首关预览选人不写大厅，存档优先，旧档和教程不追加被动', () => {
    /** 账号仍持有原装备。 */
    const app = { combatData: { mapId: 1, battleMode: BattleMode.NORMAL }, userModel: { useHeroId: 1 } };
    /** 模拟预览入口并使用正式存档读取方法。 */
    const window = { location: { search: '?cityHero=marine' } };
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['useCityRifle', 'cityHeroId'],
        { app, BattleMode, window, PREVIEW: true, URLSearchParams });
    const save = new Save();
    for (const [name, id] of [['marine', 2], ['airborne', 1]]) {
        save._pendingSnapshot = null;
        window.location.search = '?cityHero=' + name;
        assert.equal(save.cityHeroId, id);
        save._pendingSnapshot = JSON.parse(JSON.stringify({useCityRifle: true, cityHeroId: save.cityHeroId}));
        window.location.search = id === 1 ? '?cityHero=marine' : '?cityHero=airborne';
        assert.equal(save.cityHeroId, id);
    }
    assert.equal(app.userModel.useHeroId, 1);
    for (const snapshot of [{}, {useCityRifle:true}, {useCityRifle:true, cityHeroId:99}]) {
        save._pendingSnapshot = snapshot;
        assert.equal(save.cityHeroId, 0);
    }
    save._pendingSnapshot = null;
    window.location.search = '';
    app.userModel.useHeroId = 2;
    assert.equal(save.cityHeroId, 2);
    app.developmentAccess = true;
    window.location.search = '?cityHero=airborne';
    assert.equal(save.cityHeroId, 2);
    save._pendingSnapshot = {useCityRifle:true, cityHeroId:1};
    assert.equal(save.cityHeroId, 1);
    save._pendingSnapshot = null;
    for (const mapId of [0, 2]) {
        app.combatData.mapId = mapId;
        assert.equal(save.cityHeroId, 0);
    }
});

test('首关步枪仅用于普通新局及有标记的续局，旧存档和其他模式保持原武器', () => {
    /** 只模拟进入关卡时已经确定的模式与关卡号。 */
    const app = { combatData: { mapId: 1, battleMode: BattleMode.NORMAL } };
    /** 使用正式续局判定，不依靠装备编号猜测存档类型。 */
    /** 预览参数仅影响普通首关新局。 */
    const window = { location: { search: '?cityWeapon=shotgun' } };
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['useCityRifle', 'cityWeapon'],
        { app, BattleMode, window, PREVIEW: true, URLSearchParams });
    const save = new Save();
    save._pendingSnapshot = null;
    assert.equal(save.useCityRifle, true);
    assert.equal(save.cityWeapon, 'shotgun');
    window.location.search = '?cityWeapon=smg';
    assert.equal(save.cityWeapon, 'smg');
    window.location.search = '?cityWeapon=hmg';
    assert.equal(save.cityWeapon, 'hmg');
    save._pendingSnapshot = { initialWeaponLoadout: { entryId: 1006, skillDamageBonusPercent: 20 } };
    assert.equal(save.useCityRifle, false);
    save._pendingSnapshot = { useCityRifle: true };
    assert.equal(save.useCityRifle, true);
    assert.equal(save.cityWeapon, 'rifle');
    window.location.search = '';
    save._pendingSnapshot.cityShotgun = true;
    assert.equal(save.cityWeapon, 'shotgun');
    save._pendingSnapshot = { useCityRifle: true, cityWeapon: 'smg' };
    assert.equal(save.cityWeapon, 'smg');
    window.location.search = '?cityWeapon=shotgun';
    save._pendingSnapshot = { useCityRifle: true, cityWeapon: 'hmg' };
    assert.equal(save.cityWeapon, 'hmg');
    for (const mapId of [0, 2]) {
        app.combatData.mapId = mapId;
        assert.equal(save.useCityRifle, false);
        assert.equal(save.cityWeapon, 'rifle');
    }
    app.combatData.mapId = 1;
    app.combatData.battleMode = BattleMode.ENDLESS;
    assert.equal(save.useCityRifle, false);
    assert.equal(save.cityWeapon, 'rifle');
});

/** 执行真实DataConfig本地分包分支，仅替代引擎资源下载接口。 */
function createLocalConfig() {
    /** 本次实际请求的本地表与可切换的第五关资源失败状态。 */
    const requested = [], state = { failWave: false };
    const cocos = { sys: { platform: 'web', Platform: { BYTEDANCE_MINI_GAME: 'douyin' } }, JsonAsset: class {},
        assetManager: { loadBundle(name, done) {
            assert.equal(name, 'gameConfig');
            done(null, { load(tableName, type, callback) {
                requested.push(tableName);
                if (tableName === 'spawnWaveData5' && state.failWave) {
                    callback(new Error('本地第五关波次加载失败'));
                } else {
                    /** 源文件允许UTF-8 BOM，JsonAsset测试边界仅移除编码标记。 */
                    const content = fs.readFileSync(path.resolve(__dirname, '../assets/res/gameConfig', `${tableName}.json`), 'utf8').replace(/^\uFEFF/, '');
                    callback(null, { json: JSON.parse(content) });
                }
            } });
        } },
    };
    const source = fs.readFileSync(path.resolve(__dirname, '../assets/script/cfg/dataConfig.ts'), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
    const module = { exports: {} };
    new Function('require', 'module', 'exports', compiled)(name => {
        if (name === 'cc') return cocos;
        if (name === 'cc/env') return { BUILD: false, HTML5: true, PREVIEW: true };
        throw new Error(`本地读档测试出现未声明依赖：${name}`);
    }, module, module.exports);
    return { config: new module.exports.DataConfig(), requested, state };
}

/** 创建仅加载启动表、尚未加载第五关波次的冷启动上下文。 */
function createColdStart(options = {}) {
    /** 模拟本地存档、警告和资源加载事件。 */
    const values = new Map(), warnings = [], events = [], loadedWaves = new Set(['spawnWaveData0']);
    const app = { combatData: { mapId: 1, battleMode: BattleMode.NORMAL }, userModel: { useHeroId: 1 } };
    const maps = readConfig('mapData');
    const waveName = maps[5].spawnWave;
    /** 只有正式按需加载完成后才允许访问关卡波次。 */
    app.dataConfig = {
        async ensureLoaded() { events.push('startup'); },
        async ensureSpawnWaveLoaded(name) {
            events.push(`load:${name}`);
            if (options.loadError) throw new Error('波次网络加载失败');
            if (options.wait) await options.wait;
            loadedWaves.add(name);
            events.push(`ready:${name}`);
        },
        getTable(name) {
            if (/^spawnWaveData\d+$/.test(name) && !loadedWaves.has(name)) {
                throw new Error(`[DataConfig] 配置分组不存在: section=${name}`);
            }
            return readConfig(name);
        },
    };
    /** 英雄及词条运行时边界，空构筑仍走完整正式存档校验。 */
    app.heroRuntimeData = { async ensureInitialized() {}, getHeroRuntime() {} };
    app.entryRuntimeData = { async ensureInitialized() {} };
    app.weaponEntryRuntimeData = { async ensureInitialized() {} };
    app.colorAffixRuntimeData = { async ensureInitialized() {} };
    const Stage = extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
        'initUI', 'addListener', 'getCurrentStageRuntime', 'buildSpawnRuntime', 'buildWaveRuntime',
        'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime', 'sortNumber',
        'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
        'assertSameArrayLength', 'parseRequiredPositiveNumber', 'applyMonsterEcology', 'applyPhaseBudget',
        'buildEndlessRuntime', 'prepareEndlessWave', 'buildLegacyEndlessWave', 'buildEndlessAssessment',
    ], { app, BattleMode, endlessModeRules, ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30, readEnemySpawnScaling, buildClusterWaveEntries, buildEcologyCounts });
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', [
        'hasUsableSave', 'prepareResume', 'checkCitySave', 'getSaveText', 'readSnapshot', 'clearSave', 'getCacheKey', 'validateSnapshot', 'validateEnemyState', 'migrateCombatValues', 'ensureSnapshotConfig',
        'validateEndlessWaveState', 'migrateEndlessWavePopulation', 'validateEndlessIndependentSchedule',
    ], { app, BattleMode, LocalCacheModule, EnemySpawnData: Stage, validateEnemySpawnScaling, endlessModeRules, console: { warn: (...args) => warnings.push(args) } });
    /** 使用当前正式表第一波的类型，避免重排波次后测试快照失效。 */
    const waveRow = readConfig(options.mode === BattleMode.ENDLESS ? 'endlessData' : waveName)[1];
    const snapshot = { version: 8, combatValueScale: 10, battleMode: options.mode === undefined ? BattleMode.NORMAL : options.mode,
        mapId: 5, heroId: 1, wave: 1, isBossWave: waveRow.bossWave === true, battleElapsedSeconds: 100, battleRemainTime: 380,
        heroHp: 5000, heroLevel: 1, heroExperience: 0, totalBattleExperience: 0, battleGoldGain: 0,
        rewardedAdCount: 0, affixRerollRemainCount: 0, affixAdRerollRemainCount: 0, takeAllAdRemainCount: 0,
        entryList: [], weaponList: [], colorAffixId: 0 };
    if (snapshot.battleMode === BattleMode.ENDLESS) {
        snapshot.endlessRulesVersion = 2;
        snapshot.bosses = { entries: [], spawnCounts: [], endlessWave: { spawnedCounts: [0], elites: [] } };
    }
    const key = snapshot.battleMode === BattleMode.NORMAL ? 'battle_save' : 'endless_battle_save';
    values.set(key, snapshot);
    const cache = { getString: (module, name) => values.has(name) ? JSON.stringify(values.get(name)) : '', has: (module, name) => values.has(name), getObject: (module, name) => structuredClone(values.get(name)),
        setObject: (module, name, value) => values.set(name, structuredClone(value)),
        remove(module, name) { events.push(`delete:${name}`); values.delete(name); } };
    const save = Object.assign(new Save(), { _localCacheMgr: cache, _isEnabled: true, _saveVersion: 8,
        _normalCacheKey: 'battle_save', _endlessCacheKey: 'endless_battle_save', _pendingSnapshot: null, _resumedRewardedAdCount: 0 });
    return { app, save, snapshot, key, waveName, values, warnings, events, loadedWaves };
}

test('冷启动直接检查第五关续局时先加载波次，不误删有效存档', async () => {
    const state = createColdStart();
    assert.equal(state.loadedWaves.has(state.waveName), false);
    assert.equal(await state.save.hasUsableSave(), true, state.warnings.map(row => String(row[1])).join('\n'));
    assert.equal(state.loadedWaves.has(state.waveName), true);
    assert.equal(state.values.has(state.key), true);
    assert.equal(state.warnings.length, 0);
});

test('无尽续局恢复原存档昼夜地图，不按恢复当天重选', async () => {
    for (const mapId of [1, 2]) {
        /** 原存档地图与主页当前选择相反，恢复应以存档为准。 */
        const state = createColdStart({ mode: BattleMode.ENDLESS });
        state.snapshot.mapId = mapId;
        state.app.combatData.mapId = mapId === 1 ? 2 : 1;
        state.app.userModel.dailySign = { today: new Date(2026, 10, mapId === 1 ? 14 : 15).getTime() };
        await state.save.prepareResume(BattleMode.ENDLESS);
        assert.equal(state.app.combatData.mapId, mapId);
        assert.equal(state.save._pendingSnapshot.mapId, mapId);
    }
});

test('复活次数存档接受合法进度及旧版缺省值，拒绝负数与非整数', async () => {
    /** 使用正式存档校验边界。 */
    const state = createColdStart();
    await state.save.ensureSnapshotConfig(state.snapshot, BattleMode.NORMAL);
    await state.save.validateSnapshot(state.snapshot, BattleMode.NORMAL);
    state.snapshot.reviveCount = 2;
    state.snapshot.reviveCoinUseCount = 1;
    await state.save.validateSnapshot(state.snapshot, BattleMode.NORMAL);
    for (const key of ['reviveCount', 'reviveCoinUseCount']) {
        for (const value of [-1, 0.5, NaN]) {
            /** 单项损坏不得被视为次数尚未使用。 */
            const snapshot = { ...state.snapshot, [key]: value };
            await assert.rejects(state.save.validateSnapshot(snapshot, BattleMode.NORMAL), /复活次数非法/);
        }
    }
});

test('精英独立队列存档校验接受合法进度，拒绝非法冷却、来源和重复批次', async () => {
    /** 使用真实关卡配置和正式存档校验器。 */
    const state = createColdStart();
    state.snapshot.mapId = 20;
    /** 当前已进入主表末轮，前置精英可以处于排队或存活状态。 */
    const rows = readConfig('spawnWaveData20');
    state.snapshot.wave = Math.max(...Object.keys(rows).map(Number));
    state.snapshot.isBossWave = false;
    /** 与正式加载器一致的精英抽样结果。 */
    const ecology = readConfig('monsterEcologyData')[20];
    /** 第一批精英波及确定性生成编号。 */
    const wave = Number(Object.keys(rows).find(key => rows[key].advanceTimeout === 0 && !rows[key].bossWave));
    /** 正式精英种子。 */
    let seed = (Math.imul(20, 65537) + wave) >>> 0;
    seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) >>> 0;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    /** 合法主表精英快照。 */
    const entry = { enemyId: ecology.eliteIds[Math.floor(seed / 4294967296 * ecology.eliteIds.length)], wave, entryIndex: 0,
        position: { x: 0, y: 0, z: 0 }, hp: 100, baseMultiplier: 1, hatred: true, skipBossDeathSettlement: false };
    /** 可往返的队列与冷却。 */
    const schedule = { waves: [{ wave, spawnedCounts: [1] }], entries: [entry], lastWave: wave, cooldownRemaining: 25 };
    state.snapshot.bosses = { entries: [], spawnCounts: [], eliteSchedule: schedule };
    await state.save.ensureSnapshotConfig(state.snapshot, BattleMode.NORMAL);
    await state.save.validateSnapshot(state.snapshot, BattleMode.NORMAL);
    for (const mutate of [
        value => { value.cooldownRemaining = 46; },
        value => { value.waves.push(structuredClone(value.waves[0])); },
        value => { value.entries[0].entryIndex = 1; },
        value => { value.entries.push(structuredClone(value.entries[0])); },
        value => { value.waves[0].spawnedCounts[0] = 2; },
    ]) {
        /** 每次只破坏一项协议约束。 */
        const changed = structuredClone(schedule);
        mutate(changed);
        state.snapshot.bosses.eliteSchedule = changed;
        await assert.rejects(state.save.validateSnapshot(state.snapshot, BattleMode.NORMAL), /精英/);
    }
});

test('未经过续局检查直接恢复第五关，也会等待目标波次就绪', async () => {
    /** 暂停下载以复现菜单点击后跨帧等待。 */
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    const state = createColdStart({ wait });
    const pending = state.save.prepareResume();
    await Promise.resolve();
    assert.equal(state.save._pendingSnapshot, null);
    assert.equal(state.loadedWaves.has(state.waveName), false);
    assert.equal(state.values.has(state.key), true);
    release();
    await pending;
    assert.equal(state.save._pendingSnapshot.mapId, 5);
    assert.equal(state.app.combatData.mapId, 5);
    assert.equal(state.loadedWaves.has(state.waveName), true);
    assert.equal(state.values.has(state.key), true);
    assert.equal(state.warnings.length, 0);
});

test('检查和恢复遇到波次下载失败均明确报错、保留存档，之后可重试', async () => {
    for (const method of ['hasUsableSave', 'prepareResume']) {
        /** 下载错误不能进入损坏存档删除分支。 */
        const options = { loadError: true };
        const state = createColdStart(options);
        await assert.rejects(state.save[method](), /波次网络加载失败/);
        assert.equal(state.values.has(state.key), true);
        assert.equal(state.events.some(value => value.startsWith('delete:')), false);
        assert.equal(state.warnings.length, 0);
        assert.equal(state.save._pendingSnapshot, null);
        options.loadError = false;
        if (method === 'hasUsableSave') assert.equal(await state.save.hasUsableSave(), true);
        else await state.save.prepareResume();
        assert.equal(state.values.has(state.key), true);
    }
});

test('启动配置未就绪或加载失败时不删除存档', async () => {
    for (const method of ['hasUsableSave', 'prepareResume']) {
        const state = createColdStart();
        state.app.dataConfig.ensureLoaded = async () => { throw new Error('启动配置加载失败'); };
        await assert.rejects(state.save[method](), /启动配置加载失败/);
        assert.equal(state.values.has(state.key), true);
        assert.equal(state.warnings.length, 0);
    }
});

test('真正非法的地图或波次仍按原规则删除，不掩盖存档损坏', async () => {
    for (const changes of [{ mapId: 9999 }, { wave: 9999 }, { isBossWave: readConfig('spawnWaveData5')[1].bossWave !== true }]) {
        const state = createColdStart();
        Object.assign(state.snapshot, changes);
        assert.equal(await state.save.hasUsableSave(), false);
        assert.equal(state.values.has(state.key), false);
        assert.equal(state.warnings.length, 1);
    }
});

test('新无尽使用启动配置生成波次，不请求普通关卡波次', async () => {
    const state = createColdStart({ mode: BattleMode.ENDLESS });
    assert.equal(await state.save.hasUsableSave(BattleMode.ENDLESS), true);
    assert.equal(state.events.some(value => value.startsWith('load:')), false);
    assert.equal(state.values.has(state.key), true);
});

test('旧无尽规则存档明确记录不兼容，普通关卡存档不受影响', async () => {
    /** 没有新规则标记的旧无尽快照。 */
    const state = createColdStart({ mode: BattleMode.ENDLESS });
    delete state.snapshot.endlessRulesVersion;
    assert.equal(await state.save.hasUsableSave(BattleMode.ENDLESS), false);
    assert.match(String(state.warnings[0][1]), /旧无尽存档/);
    assert.equal(await createColdStart().save.hasUsableSave(), true);
});

test('新无尽直接恢复第一千波，首领出生前和拾取阶段均不依赖历史波次', async () => {
    /** 使用真实高波次模板验证完整存档检查入口。 */
    const maps = readConfig('mapData');
    const eliteIds = endlessModeRules.getEliteOrder(maps, readConfig('monsterEcologyData'));
    const wave = endlessModeRules.buildWave(1000, maps, eliteIds);
    for (const picking of [false, true]) {
        /** 生成前快照或已经死亡的首领快照。 */
        const state = createColdStart({ mode: BattleMode.ENDLESS });
        state.snapshot.wave = 1000;
        state.snapshot.endlessRulesVersion = 3;
        state.snapshot.bosses.endlessWave.eliteIds = wave.enemySpawnList.filter(entry => eliteIds.includes(entry.enemyId)).map(entry => entry.enemyId);
        state.snapshot.isBossWave = true;
        state.snapshot.bosses.endlessWave.spawnedCounts = wave.enemySpawnList.map(() => 0);
        /** 首领位于混合波的最后一个条目。 */
        const bossIndex = wave.enemySpawnList.length - 1;
        state.snapshot.bosses.spawnCounts = [{ wave: 1000, entryIndex: bossIndex, count: picking ? 1 : 0 }];
        if (picking) {
            state.snapshot.bosses.endlessWave.spawnedCounts[bossIndex] = 1;
            state.snapshot.bosses.settlement = { remainingSeconds: 3, ready: false };
        }
        assert.equal(await state.save.hasUsableSave(BattleMode.ENDLESS), true, state.warnings.map(row => String(row[1])).join('\n'));
        await state.save.prepareResume(BattleMode.ENDLESS);
        assert.equal(state.save._pendingSnapshot.wave, 1000);
        assert.equal(state.events.some(value => value.startsWith('load:')), false);
    }
});

test('新版迁移旧无尽人口与精英名单，保留精英及Boss生死进度、血量与拾取阶段，不重复迁移', async () => {
    /** 真实物种顺序用于构建旧版人口模板。 */
    const maps = readConfig('mapData'), units = readConfig('unitData');
    const eliteIds = endlessModeRules.getEliteOrder(maps, readConfig('monsterEcologyData'));
    for (const wave of [6, 15, 95, 10, 20]) {
        /** 旧版已经完整生成的当前波。 */
        const state = createColdStart({ mode: BattleMode.ENDLESS });
        const previous = endlessModeRules.buildWave(wave, maps, eliteIds,
            { legacyPopulation: true, eliteIds: endlessModeRules.getLegacyEliteIds(wave, eliteIds) });
        const current = endlessModeRules.buildWave(wave, maps, eliteIds,
            { eliteIds: endlessModeRules.getLegacyEliteIds(wave, eliteIds) });
        state.snapshot.wave = wave;
        state.snapshot.isBossWave = previous.bossWave;
        state.snapshot.endlessRulesVersion = 1;
        state.snapshot.battleGoldGain = 777;
        state.snapshot.bosses.endlessWave.spawnedCounts = previous.enemySpawnList.map(entry => entry.count);
        /** 存活目标保留旧生成强度、世界坐标和血量。 */
        const target = (entry, index) => ({ enemyId: entry.enemyId, wave, entryIndex: index,
            hp: 123, baseMultiplier: 0.9, hatred: true, skipBossDeathSettlement: false, position: { x: 7, y: 8, z: 0 } });
        for (let index = 0; index < previous.enemySpawnList.length; index++) {
            /** 精英组合仅保存最后一只，其余精英已死亡。 */
            const entry = previous.enemySpawnList[index];
            if (units[String(entry.enemyId)].unitType === 'elites' && index === previous.enemySpawnList.length - 1) {
                state.snapshot.bosses.endlessWave.elites.push(target(entry, index));
            }
            if (units[String(entry.enemyId)].unitType === 'boss') {
                state.snapshot.bosses.spawnCounts.push({ wave, entryIndex: index, count: 1 });
                if (wave === 10) state.snapshot.bosses.entries.push(target(entry, index));
                else state.snapshot.bosses.settlement = { remainingSeconds: 3, ready: false };
            }
        }
        assert.equal(await state.save.hasUsableSave(BattleMode.ENDLESS), true, state.warnings.map(row => String(row[1])).join('\n'));
        /** 迁移结果应一次性持久化，下一次直接用新规则验证。 */
        const migrated = state.values.get(state.key);
        assert.equal(migrated.endlessRulesVersion, 3);
        assert.equal(migrated.battleGoldGain, 777);
        assert.equal(migrated.bosses.endlessWave.spawnedCounts.length, current.enemySpawnList.length);
        for (let index = 0; index < current.enemySpawnList.length; index++) {
            const entry = current.enemySpawnList[index];
            assert.equal(migrated.bosses.endlessWave.spawnedCounts[index], units[String(entry.enemyId)].unitType === 'enemy' ? 0 : entry.count);
        }
        for (const entry of [...migrated.bosses.endlessWave.elites, ...migrated.bosses.entries]) {
            assert.equal(current.enemySpawnList[entry.entryIndex].enemyId, entry.enemyId);
            assert.equal(entry.hp, 123);
            assert.deepEqual(entry.position, { x: 7, y: 8, z: 0 });
        }
        if (wave === 20) assert.deepEqual(migrated.bosses.settlement, { remainingSeconds: 3, ready: false });
        await state.save.prepareResume(BattleMode.ENDLESS);
        assert.deepEqual(state.save._pendingSnapshot.bosses, migrated.bosses);
        assert.equal(state.warnings.length, 0);
    }
});

test('规则版本二保留当前旧精英名单升级到三，新版缺失或非法名单不能被重抽覆盖', async () => {
    /** 旧二十五波只有一只精英，新波规则有三只，升级不重刷已死亡目标。 */
    const state = createColdStart({ mode: BattleMode.ENDLESS });
    const maps = readConfig('mapData'), pool = endlessModeRules.getEliteOrder(maps, readConfig('monsterEcologyData'));
    const ids = endlessModeRules.getLegacyEliteIds(25, pool);
    const previous = endlessModeRules.buildWave(25, maps, pool, { eliteIds: ids });
    state.snapshot.wave = 25;
    state.snapshot.isBossWave = false;
    state.snapshot.bosses.endlessWave.spawnedCounts = previous.enemySpawnList.map(entry => entry.count);
    assert.equal(await state.save.hasUsableSave(BattleMode.ENDLESS), true);
    const migrated = state.values.get(state.key);
    assert.equal(migrated.endlessRulesVersion, 3);
    assert.deepEqual(migrated.bosses.endlessWave.eliteIds, ids);
    assert.equal(migrated.bosses.endlessWave.elites.length, 0);
    /** 新版只能使用保存名单，不允许缺失后重新抽取。 */
    for (const invalid of [undefined, [301], [99999]]) {
        const broken = structuredClone(migrated);
        broken.bosses.endlessWave.eliteIds = invalid;
        await assert.rejects(state.save.validateSnapshot(broken, BattleMode.ENDLESS), /精英名单/);
    }
});

test('新无尽存档接受超满级属性、武器与角色等级，普通模式仍拒绝超满级词条', async () => {
    /** 正式运行时整理器用于验证突破等级，而非测试替身伪造等级。 */
    const { EntryRuntimeData } = load('assets/script/cfg/entryRuntimeData.ts');
    const { WeaponEntryRuntimeData } = load('assets/script/cfg/weaponEntryRuntimeData.ts');
    const config = { ensureLoaded: async () => {}, getTable: readConfig };
    const effects = { ensureInitialized: async () => {}, effectRuntimeMap: new Map(Object.entries(readConfig('effectData'))
        .map(([id, row]) => [Number(id), { effectId: Number(id), ...row }])) };
    const entries = new EntryRuntimeData(config, effects), weapons = new WeaponEntryRuntimeData(config);
    await entries.ensureInitialized();
    await weapons.ensureInitialized();
    for (const mode of [BattleMode.ENDLESS, BattleMode.NORMAL]) {
        /** 相同的超满级构筑只有无尽模式可以恢复。 */
        const state = createColdStart({ mode });
        state.app.entryRuntimeData = entries;
        state.app.weaponEntryRuntimeData = weapons;
        state.snapshot.entryList = [{ entryId: 101, level: 70, slotIndex: 1 }];
        state.snapshot.weaponList = [{ entryId: 1001, level: 30, slotIndex: 1 }];
        state.snapshot.heroLevel = 101;
        assert.equal(await state.save.hasUsableSave(mode), mode === BattleMode.ENDLESS,
            state.warnings.map(row => String(row[1])).join('\n'));
        if (mode === BattleMode.ENDLESS) {
            await state.save.prepareResume(mode);
            assert.equal(state.save._pendingSnapshot.entryList[0].level, 70);
            assert.equal(state.save._pendingSnapshot.weaponList[0].level, 30);
        }
    }
});

test('本地端冷启动真实配置缓存后可检查并恢复第五关，不访问网络或误删存档', async () => {
    /** 真实本地DataConfig启动只加载教程波次。 */
    const local = createLocalConfig();
    await local.config.init();
    assert.equal(local.requested.includes('spawnWaveData5'), false);
    assert.equal(local.requested.filter(name => /^spawnWaveData\d+$/.test(name)).length, 1);
    const saved = createColdStart();
    saved.app.dataConfig = local.config;
    assert.equal(await saved.save.hasUsableSave(), true);
    assert.equal(local.requested.filter(name => name === 'spawnWaveData5').length, 1);
    await saved.save.prepareResume();
    assert.equal(local.requested.filter(name => name === 'spawnWaveData5').length, 1);
    assert.equal(saved.save._pendingSnapshot.mapId, 5);
    assert.equal(saved.values.has(saved.key), true);
    assert.equal(saved.warnings.length, 0);
});

test('本地端波次资源失败不删局内存档，资源恢复后可直接重试续局', async () => {
    const local = createLocalConfig();
    await local.config.init();
    const saved = createColdStart();
    saved.app.dataConfig = local.config;
    local.state.failWave = true;
    await assert.rejects(saved.save.hasUsableSave(), /本地第五关波次加载失败/);
    assert.equal(saved.values.has(saved.key), true);
    assert.equal(saved.warnings.length, 0);
    local.state.failWave = false;
    await saved.save.prepareResume();
    assert.equal(saved.save._pendingSnapshot.mapId, 5);
    assert.equal(saved.values.has(saved.key), true);
});


test('新版独立考核存档允许第三波同时保存第五和第十波考核，启动和续局不删除', async () => {
    /** 普通波落后于已触发考核的真实新版快照。 */
    const state = createColdStart({ mode: BattleMode.ENDLESS });
    const maps = readConfig('mapData');
    const units = readConfig('unitData');
    const order = endlessModeRules.getEliteOrder(maps, readConfig('monsterEcologyData'));
    /** 主波缓存仍只保存第三波模板。 */
    const normal = endlessModeRules.buildWave(3, maps, order);
    const assessments = [5, 10].map(wave => {
        /** 独立考核只包含精英和首领。 */
        const source = endlessModeRules.buildWave(wave, maps, order);
        const entries = source.enemySpawnList.filter(entry => units[entry.enemyId].unitType !== 'enemy');
        return { wave, eliteIds: entries.filter(entry => units[entry.enemyId].unitType === 'elites').map(entry => entry.enemyId),
            spawnedCounts: entries.map(() => 0) };
    });
    Object.assign(state.snapshot, { wave: 3, isBossWave: false, endlessRulesVersion: 4 });
    Object.assign(state.snapshot.bosses, {
        endlessWave: { eliteIds: [], spawnedCounts: normal.enemySpawnList.map(() => 0), elites: [] },
        endlessSchedule: { elapsedSeconds: 300, lastWave: 10, completedBossWave: 0, completedWave: 2, assessments },
        spawnCounts: [{ wave: 10, entryIndex: 1, count: 0 }],
    });
    assert.equal(await state.save.hasUsableSave(BattleMode.ENDLESS), true, state.warnings.map(row => String(row[1])).join('\n'));
    await state.save.prepareResume(BattleMode.ENDLESS);
    assert.equal(state.save._pendingSnapshot.bosses.endlessSchedule.elapsedSeconds, 300);
    assert.deepEqual(state.save._pendingSnapshot.bosses.endlessSchedule.assessments.map(entry => entry.wave), [5, 10]);
    /** 新版不能缺失独立调度，否则必须明确拒绝。 */
    delete state.snapshot.bosses.endlessSchedule;
    assert.equal(await state.save.hasUsableSave(BattleMode.ENDLESS), false);
    assert.match(String(state.warnings.at(-1)[1]), /缺少独立考核调度/);
});
