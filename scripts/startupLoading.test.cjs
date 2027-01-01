/** 测试入口、断言、源码读取及项目锁定编译器 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 正式对象池方法提取入口 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 转译正式模块，只替换引擎和网络接口 */
function loadModule(relative, cocos, requestType, dependencies = {}) {
    /** 模块源码和导出容器 */
    let source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
    /** 远端用例明确指定远端分支，不依赖工程当前的本地调试开关。 */
    if (relative === 'assets/script/cfg/dataConfig.ts' && requestType !== undefined) {
        source = source.replace(/const USE_LOCAL_GAME_CONFIG = (?:true|false);/, 'const USE_LOCAL_GAME_CONFIG = false;');
    }
    const container = { exports: {} };
    /** 转译后的模块代码 */
    const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    new Function('require', 'module', 'exports', 'XMLHttpRequest', compiled)(name => {
        if (name === 'cc') return cocos;
        if (Object.hasOwn(dependencies, name)) return dependencies[name];
        throw new Error(`启动加载测试出现未声明依赖：${name}`);
    }, container, container.exports, requestType);
    return container.exports;
}

/** 内存存储记录真实缓存管理器的读写次数 */
function createStorage() {
    /** 存储内容与读写记录 */
    const values = new Map();
    const reads = [];
    const writes = [];
    return {
        values, reads, writes,
        getItem(key) { reads.push(key); return values.has(key) ? values.get(key) : null; },
        setItem(key, value) { writes.push(key); values.set(key, value); },
        removeItem(key) { values.delete(key); },
    };
}

test('新用户立即并行准备四个入场分包，老用户和直玩不额外加载教程包', async () => {
    for (const [isActive, hasCompletedTutorial, expected] of [
        [false, false, ['common', 'map_1', 'battleCommon', 'tutorial']],
        [false, true, ['common']],
        [true, false, ['common']],
    ]) {
        /** 分包调用顺序、加载界面放行回调与未完成的分包任务 */
        const calls = [];
        let releaseLoading;
        let releaseBundles;
        const pendingBundles = new Promise(resolve => { releaseBundles = resolve; });
        /** 只替换平台能力，执行正式启动方法 */
        const app = {
            initBeforeAgree() {}, init() {}, initRuntimeData: async () => { calls.push('运行时'); },
            directPlayMgr: { isActive, prepareMapConfig() {} },
            userModel: { hasCompletedTutorial, highestClearedMapId: 0, normalizeShopUpgradeLevelsByConfig() {}, migrateBalanceV2Rewards() {} },
            loadResMgr: { loadBundle: name => { calls.push(name); return pendingBundles; } },
            timeMgr: { tick() {} },
            dataConfig: { init: async () => { calls.push('配置'); } },
            uiMgr: {
                waitLoadingGameWindowReady: () => new Promise(resolve => { releaseLoading = resolve; }),
                setLoadingGameWindowDescription() {}, completeLoadingGameWindow() {},
            },
            iaaMgr: { synchronizeCloudSaveOnStartup: async () => {} },
            taskSystem: { refreshAfterCloudSaveLoaded() {} },
            heroDataSystem: { initializeDefaultWeapons() {} },
        };
        /** 关闭测试中的正常计时输出 */
        const Boot = extractClass('assets/script/appBoot.ts', ['initOnce'], { app, AudioMgr: class {}, console: { log() {}, warn() {}, error() {} } });
        const boot = Object.assign(new Boot(), { schedule() {}, node: { getComponent: () => ({ initSettingControl() {} }) }, initInteract: async () => {} });
        const task = boot.initOnce();
        assert.deepEqual(calls, expected);
        releaseLoading();
        await task;
        assert.deepEqual(calls.slice(expected.length), ['配置', '运行时']);
        releaseBundles();
        await pendingBundles;
    }
});

test('战斗后台同时启动装备页、详情与三选一预热，完成后再预热词条和结算窗口', async () => {
    /** 使用事件名称区分各窗口，等待两个优先窗口的可控任务 */
    const events = Object.fromEntries([
        'GAME_EQUIP_WINDOW', 'GAME_EQUIP_POP_WINDOW', 'GAME_REWARD_THREE_WINDOW', 'GAME_OVER_WINDOW',
        'GAME_VICTORY_WINDOW', 'GAME_VICTORY_TRANSITION_WINDOW', 'GAME_SETTING_WINDOW', 'GAME_HELP_WINDOW',
    ].map(name => [name, name]));
    const calls = [];
    const progress = [];
    let releaseBackpack;
    let releaseReward;
    const backpackTask = new Promise(resolve => { releaseBackpack = resolve; });
    const rewardTask = new Promise(resolve => { releaseReward = resolve; });
    /** 只记录资源请求，不提供创建窗口能力，防止预热触发业务逻辑 */
    const app = {
        uiMgr: { preloadWindowPrefab: event => {
            calls.push(event);
            if (event === events.GAME_EQUIP_WINDOW) return backpackTask;
            if (event === events.GAME_REWARD_THREE_WINDOW) return rewardTask;
            return Promise.resolve();
        } },
        loadResMgr: { loadAsset: async icon => { calls.push(icon); } },
        entryRuntimeData: { entryRuntimeList: [{ levelList: [{ bundle: 'common', icon: 'icon/test' }] }] },
        weaponEntryRuntimeData: { weaponEntryRuntimeList: [] },
        colorAffixRuntimeData: { runtimeList: [] },
    };
    const { BattleWindowWarmupSystem } = loadModule('assets/script/game/globalSystem/battleWindowWarmupSystem.ts', {
        _decorator: { ccclass: () => target => target }, Component: class {}, SpriteFrame: class {},
    }, undefined, { '../../app': { default: app }, '../../appEventType': { AppEventType: events } });
    const task = new BattleWindowWarmupSystem().preloadBeforeBattle((done, total) => progress.push([done, total]));
    assert.deepEqual(calls, [events.GAME_EQUIP_WINDOW, events.GAME_EQUIP_POP_WINDOW, events.GAME_REWARD_THREE_WINDOW]);
    releaseReward();
    await Promise.resolve();
    assert.equal(calls.length, 3);
    releaseBackpack();
    await task;
    assert.equal(calls[3], 'icon/test/spriteFrame');
    assert.equal(calls[4], events.GAME_OVER_WINDOW);
    assert.deepEqual(progress.at(-1), [9, 9]);
});

test('启动基础配置保持十五路并发，常规波次不阻塞启动且下次启动检查新配置', async () => {
    /** 内存缓存、请求计数与可更新远程表 */
    const storage = createStorage();
    const requested = [];
    let active = 0;
    let peak = 0;
    let mapContent = '{"0":{"name":"旧配置"}}';
    /** 同一个远端地址可直接更新移动倍率，无需更换客户端代码。 */
    let rulesContent = '{"1":{"wolfPlayerSpeedMultiplier":1.25}}';
    /** 可控异步请求，确保测到实际同时发出的请求数量 */
    class Request {
        open(method, url) { this.url = url; }
        setRequestHeader() {}
        send() {
            active++;
            peak = Math.max(peak, active);
            requested.push(this.url);
            queueMicrotask(() => {
                active--;
                this.status = 200;
                this.responseText = this.url.endsWith('/mapData.json') ? mapContent
                    : this.url.endsWith('/gameRules.json') ? rulesContent
                        : this.url.endsWith('/spawnWaveData0.json') ? '{"1":{"startTime":0}}' : '{}';
                this.onload();
            });
        }
    }
    /** 正式配置缓存与本地缓存模块 */
    const cocos = { sys: { platform: 'douyin', Platform: { BYTEDANCE_MINI_GAME: 'douyin' }, localStorage: storage } };
    const { LocalCacheMgr } = loadModule('assets/script/framework/manager/localCacheMgr.ts', cocos);
    const { DataConfig } = loadModule('assets/script/cfg/dataConfig.ts', cocos, Request);
    const cache = new LocalCacheMgr();
    const config = new DataConfig();
    config.configure(cache);
    await Promise.all([config.init(), config.init()]);
    assert.equal(peak, 15);
    assert.equal(new Set(requested).size, requested.length);
    assert.equal(requested.filter(url => /\/spawnWaveData\d+\.json$/.test(url)).length, 1);
    assert.equal(config.getTable('mapData')['0'].name, '旧配置');
    assert.equal(config.getTable('gameRules')[1].wolfPlayerSpeedMultiplier, 1.25);
    assert.equal(storage.reads.filter(key => key.includes('__module__')).length, 1);
    assert.equal(storage.writes.filter(key => key.includes('__module__')).length, 1);
    /** 模拟下一次启动，同版本目录中的地图与移动倍率发生变化。 */
    const firstUrls = [...requested];
    requested.length = 0;
    storage.writes.length = 0;
    mapContent = '{"0":{"name":"新配置"}}';
    rulesContent = '{"1":{"wolfPlayerSpeedMultiplier":1.6}}';
    const next = new DataConfig();
    next.configure(cache);
    await next.init();
    assert.deepEqual(new Set(requested), new Set(firstUrls));
    assert.equal(next.getTable('mapData')['0'].name, '新配置');
    assert.equal(next.getTable('gameRules')[1].wolfPlayerSpeedMultiplier, 1.6);
    assert.equal(storage.writes.length, 3);
    /** 配置不变时继续全量检查，避免重复落盘 */
    storage.writes.length = 0;
    requested.length = 0;
    const unchanged = new DataConfig();
    unchanged.configure(cache);
    await unchanged.init();
    assert.equal(requested.length, firstUrls.length);
    assert.equal(storage.writes.length, 0);
});

test('关卡波次按需加载并复用并发任务，新启动更新缓存，网络异常显式处理并允许重试', async context => {
    /** 内存存储、波次请求记录及可切换远程响应 */
    const storage = createStorage();
    const requested = [];
    let response = '{"1":{"startTime":10}}';
    let status = 200;
    /** 可控波次下载接口 */
    class Request {
        open(method, url) { this.url = url; }
        setRequestHeader() {}
        send() {
            requested.push(this.url);
            queueMicrotask(() => {
                this.status = /spawnWaveData[1-9]/.test(this.url) ? status : 200;
                this.responseText = /spawnWaveData[1-9]/.test(this.url) ? response
                    : this.url.endsWith('/spawnWaveData0.json') ? '{"1":{"startTime":0}}' : '{}';
                this.onload();
            });
        }
    }
    /** 真实配置与缓存管理器 */
    const cocos = { sys: { platform: 'web', Platform: { BYTEDANCE_MINI_GAME: 'douyin' }, localStorage: storage } };
    const { LocalCacheMgr } = loadModule('assets/script/framework/manager/localCacheMgr.ts', cocos);
    const { DataConfig } = loadModule('assets/script/cfg/dataConfig.ts', cocos, Request);
    const cache = new LocalCacheMgr();
    const config = new DataConfig();
    config.configure(cache);
    await config.init();
    assert.throws(() => config.getTable('spawnWaveData200'), /配置分组不存在/);
    await Promise.all([config.ensureSpawnWaveLoaded('spawnWaveData200'), config.ensureSpawnWaveLoaded('spawnWaveData200')]);
    await config.ensureSpawnWaveLoaded('spawnWaveData200');
    assert.equal(requested.filter(url => url.endsWith('/spawnWaveData200.json')).length, 1);
    assert.equal(config.getTable('spawnWaveData200')['1'].startTime, 10);
    /** 下一次启动必须读取远程更新，不能永远使用旧波次 */
    const next = new DataConfig();
    next.configure(cache);
    response = '{"1":{"startTime":20}}';
    await next.ensureSpawnWaveLoaded('spawnWaveData200');
    assert.equal(next.getTable('spawnWaveData200')['1'].startTime, 20);
    /** 记录异常告警，确认缓存回退没有静默吞错 */
    const warnings = [];
    context.mock.method(console, 'warn', message => warnings.push(message));
    const offline = new DataConfig();
    offline.configure(cache);
    status = 503;
    await offline.ensureSpawnWaveLoaded('spawnWaveData200');
    assert.equal(offline.getTable('spawnWaveData200')['1'].startTime, 20);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /spawnWaveData200.*status=503/);
    await assert.rejects(offline.ensureSpawnWaveLoaded('spawnWaveData199'), /无有效缓存.*spawnWaveData199/);
    assert.throws(() => offline.getTable('spawnWaveData199'), /配置分组不存在/);
    status = 200;
    response = '非法JSON';
    await assert.rejects(offline.ensureSpawnWaveLoaded('spawnWaveData199'), /JSON/);
    response = '{"1":{"startTime":30}}';
    await offline.ensureSpawnWaveLoaded('spawnWaveData199');
    assert.equal(offline.getTable('spawnWaveData199')['1'].startTime, 30);
    await assert.rejects(offline.ensureSpawnWaveLoaded('../非法路径'), /波次表名非法/);
});

test('主页逐张预下载关卡波次，入场复用任务，暂停后补齐且修复丢失和损坏配置', async context => {
    /** 真实缓存存储、下载记录及可切换的网络状态 */
    const storage = createStorage();
    const requested = [];
    const failures = new Set();
    /** 当前是否允许后台继续及首张波次的受控响应 */
    let idle = true;
    let finishFirst;
    /** 同一张波次被多个关卡引用，后台必须去重 */
    const maps = { 1: { spawnWave: 'spawnWaveData1' }, 2: { spawnWave: 'spawnWaveData2' },
        3: { spawnWave: 'spawnWaveData3' }, 4: { spawnWave: 'spawnWaveData2' } };
    class Request {
        open(method, url) { this.url = url; }
        setRequestHeader() {}
        send() {
            /** 当前请求的表名 */
            const name = this.url.split('/').at(-1).replace('.json', '');
            requested.push(name);
            /** 仅替代网络，解析、校验、并发合并和持久化均执行正式代码 */
            const finish = () => {
                if (failures.has(name)) { this.ontimeout(); return; }
                this.status = 200;
                this.responseText = name === 'mapData' ? JSON.stringify(maps)
                    : /^spawnWaveData/.test(name) ? '{"1":{"startTime":0}}' : '{}';
                this.onload();
            };
            if (name === 'spawnWaveData1' && finishFirst === undefined) finishFirst = finish;
            else queueMicrotask(finish);
        }
    }
    /** 正式配置管理器和缓存管理器 */
    const cocos = { sys: { platform: 'web', Platform: { BYTEDANCE_MINI_GAME: 'douyin' }, localStorage: storage } };
    const { LocalCacheMgr } = loadModule('assets/script/framework/manager/localCacheMgr.ts', cocos);
    const { DataConfig } = loadModule('assets/script/cfg/dataConfig.ts', cocos, Request);
    const cache = new LocalCacheMgr();
    const config = new DataConfig();
    config.configure(cache);
    await config.init();
    requested.length = 0;
    /** 记录损坏缓存与后台超时，验证异常不会被静默忽略 */
    const warnings = [];
    context.mock.method(console, 'warn', message => warnings.push(message));
    const warmup = config.preloadSpawnWaveTables(() => idle);
    while (finishFirst === undefined) await Promise.resolve();
    const entering = config.ensureSpawnWaveLoaded('spawnWaveData1');
    idle = false;
    finishFirst();
    assert.equal(await warmup, false);
    await entering;
    assert.deepEqual(requested, ['spawnWaveData1']);
    idle = true;
    failures.add('spawnWaveData2');
    assert.equal(await config.preloadSpawnWaveTables(() => idle), false);
    assert.deepEqual(requested, ['spawnWaveData1', ...Array(5).fill('spawnWaveData2'), 'spawnWaveData3']);
    assert.match(warnings[0], /正在重试.*spawnWaveData2.*超时/);
    assert.equal(warnings.filter(message => /正在重试.*spawnWaveData2/.test(message)).length, 4);
    assert.match(warnings[4], /后台关卡波次下载失败.*spawnWaveData2.*超时/);
    failures.clear();
    assert.equal(await config.preloadSpawnWaveTables(() => idle), true);
    assert.equal(requested.filter(name => name === 'spawnWaveData2').length, 6);
    /** 模拟内存表和持久缓存同时损坏，入场必须重新下载有效配置 */
    config._tableMap.spawnWaveData2 = {};
    cache.setString('remoteConfig', 'content:spawnWaveData2', '[]');
    await config.ensureSpawnWaveLoaded('spawnWaveData2');
    assert.deepEqual(config.getTable('spawnWaveData2'), { 1: { startTime: 0 } });
    assert.equal(requested.filter(name => name === 'spawnWaveData2').length, 7);
    /** 模拟配置丢失，失败不留下锁住的任务，网络恢复后可再次下载 */
    delete config._tableMap.spawnWaveData3;
    cache.remove('remoteConfig', 'content:spawnWaveData3');
    failures.add('spawnWaveData3');
    await assert.rejects(config.ensureSpawnWaveLoaded('spawnWaveData3'), /无有效缓存.*超时/);
    failures.clear();
    await config.ensureSpawnWaveLoaded('spawnWaveData3');
    assert.equal(config._spawnWaveLoadingTaskMap.size, 0);
    assert.equal(requested.filter(name => name === 'spawnWaveData3').length, 7);
});

test('首关未通关不预下载，主页窗口和技能预热结束后才补齐波次，回主页可重试', async () => {
    /** 手动推进主页调度，验证任务真实先后顺序 */
    const scheduled = [];
    const calls = [];
    /** 首关通关标记及可暂停的技能资源预热 */
    let cleared = false;
    let finishSkills;
    const app = {
        userModel: { hasClearedMap(id) { assert.equal(id, 1); return cleared; } },
        combatData: { isBattleFlowActive: false },
        loadResMgr: { async loadAsset() { calls.push('背景'); } },
        uiMgr: { async preloadWindowPrefab() { calls.push('窗口'); } },
        skillRuntimeData: { ensureInitialized() { calls.push('技能'); return new Promise(resolve => { finishSkills = resolve; }); } },
        dataConfig: { async preloadSpawnWaveTables(shouldContinue) { calls.push('波次'); return shouldContinue(); } },
    };
    /** 保留正式组件字段、队列和状态切换，只替代引擎 */
    const { HomeWindowWarmupSystem } = loadModule('assets/script/game/globalSystem/homeWindowWarmupSystem.ts', {
        _decorator: { ccclass: () => target => target }, Component: class {}, Prefab: class {},
    }, undefined, { '../../app': { default: app }, '../../appEventType': { AppEventType: new Proxy({}, { get: (target, name) => name }) } });
    const system = new HomeWindowWarmupSystem();
    system.scheduleOnce = callback => scheduled.push(callback);
    system.startWarmup();
    while (calls.at(-1) !== '技能') {
        /** 每次调度产生的异步任务 */
        const task = scheduled.shift()();
        if (calls.at(-1) === '技能') { finishSkills(); await task; }
        else await task;
    }
    assert.equal(calls.includes('波次'), false);
    assert.equal(system._isWarmingUp, false);
    cleared = true;
    app.combatData.isBattleFlowActive = true;
    system.startWarmup();
    await scheduled.shift()();
    assert.equal(calls.includes('波次'), false);
    app.combatData.isBattleFlowActive = false;
    system.startWarmup();
    await scheduled.shift()();
    assert.equal(calls.at(-1), '波次');
    assert.equal(system._hasWarmedSpawnWaveTables, true);
    system.startWarmup();
    assert.equal(scheduled.length, 0);
});

test('加载页长时间初始化只更新进度，不按页面停留时间转圈，快速重开取消旧隐藏', () => {
    /** 加载页安排的任务与进度更新记录。 */
    const scheduled = new Map();
    const calls = [];
    const app = { uiMgr: { showLoading: (...args) => calls.push(['显示', ...args]), hideLoading: () => calls.push(['隐藏']) } };
    const Loading = extractClass('assets/script/game/window/loadingGameWindow.ts', [
        'startFakeProgress', 'updateFakeProgress', 'completeAndHide', 'onDisable',
    ], { app }, true);
    const loading = Object.assign(new Loading(), {
        _fakeProgressSpeed: 0.15, _fakeProgressMax: 0.75,
        schedule() {}, scheduleOnce: (callback, delay) => scheduled.set(callback, delay),
        unschedule: callback => scheduled.delete(callback), updateProgressByRatio() {}, setDescription() {}, hideSelf() {},
    });
    loading.startFakeProgress();
    loading.updateFakeProgress(10);
    assert.equal(loading._progressValue, 0.75);
    assert.equal(scheduled.size, 0);
    assert.equal(calls.length, 0);
    loading.completeAndHide();
    assert.equal(loading._progressValue, 1);
    assert.equal(scheduled.get(loading.hideSelf), 0.12);
    loading.startFakeProgress();
    assert.equal(scheduled.has(loading.hideSelf), false);
    loading.completeAndHide();
    loading.onDisable();
    assert.deepEqual(calls, []);
});

test('已缓存分包不转圈，快速下载取消延迟，实际分包等待超时才显示并在结束后释放', async () => {
    for (const state of ['cached', 'fast', 'slow', 'failed']) {
        /** 使用虚拟计时器验证真实延迟逻辑，不等待实际墙钟时间。 */
        const timers = new Map(), node = { active: false };
        let now = 0, timerId = 0, finish, fail, requests = 0;
        const app = { loadResMgr: { loadBundle() {
            requests++;
            return new Promise((resolve, reject) => { finish = resolve; fail = reject; });
        } } };
        const UI = extractClass('assets/script/framework/manager/uiMgr.ts',
            ['preloadMissingBundlesIfNeed', 'showLoading', 'hideLoading'], {
                app, Date: { now: () => now },
                setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, at: now + delay }); return id; },
                clearTimeout(id) { timers.delete(id); },
            }, true);
        const ui = Object.assign(new UI(), { _loadingRefCount: 0, _loadingShowTimer: null, _loadingHideTimer: null,
            _loadingShowDelayMs: 2000, _loadingMinShowMs: 300, normalizeBundleNameList: names => names,
            isBundleLoaded: () => state === 'cached', getLoadingNode: () => node, updateLoadingText() {} });
        /** 仅执行已经到期的定时任务，模拟下载耗时。 */
        const advance = milliseconds => {
            now += milliseconds;
            for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.callback(); }
        };
        const loading = ui.preloadMissingBundlesIfNeed(['remote']);
        assert.equal(node.active, false);
        if (state === 'cached') {
            await loading;
            assert.equal(requests, 0);
            assert.equal(timers.size, 0);
        } else if (state === 'fast') {
            advance(1000);
            finish();
            await loading;
            advance(10000);
            assert.equal(node.active, false);
            assert.equal(timers.size, 0);
        } else {
            advance(2000);
            assert.equal(node.active, true);
            if (state === 'failed') {
                fail(new Error('分包下载失败'));
                await assert.rejects(loading, /分包下载失败/);
            } else {
                finish();
                await loading;
            }
            advance(300);
            assert.equal(node.active, false);
            assert.equal(ui._loadingRefCount, 0);
        }
    }
});

test('关卡波次与世界资源并行加载，地图和计时界面必须等待波次就绪', async () => {
    /** 尚未完成的两类加载任务及调用顺序 */
    let finishWorld;
    let finishWave;
    let waveReady = false;
    const calls = [];
    /** 受控世界节点，只替换本测试涉及的引擎接口 */
    const world = { setPosition() {}, getComponent: () => ({ updateAlignment() {} }), getChildByName: () => ({ setWorldPosition() {} }),
        addComponent: () => ({ initUI() { assert.equal(waveReady, true); calls.push('地图'); }, async waitUntilReady() {} }) };
    /** 正式入场方法所需的最小应用环境 */
    const app = {
        battleSaveSystem: { canStartCityBattle: () => true, useCityRifle: true, cityControls: {}, createCityEntries: () => null, hasPendingResume: false, consumeResumedRewardedAdCount: () => 0 },
        userModel: { pendingBattleBuffs: [], consumePendingBattleBuffs() {} },
        combatData: { mapId: 1, autoPlay: { setEnabled() {} }, battleMode: '普通', battlePauseSystem: { resetToRunning() {} }, beginBattleEquipment() {}, initializeAffixRerollRemainCount() {}, initializeEntrySelectAdRemainCount() {} },
        directPlayMgr: { isActive: false },
        gameRulesConfig: { defaultAffixRerollCount: 1, refreshCount: 1, rerollCount: 1 },
        skillRuntimeData: { async ensureInitialized() {} },
        dataConfig: { getTable: () => ({ 1: { spawnWave: 'spawnWaveData1' } }), ensureSpawnWaveLoaded(name) {
            assert.equal(name, 'spawnWaveData1');
            calls.push('波次请求');
            return new Promise(resolve => { finishWave = () => { waveReady = true; resolve(); }; });
        } },
        loadResMgr: { loadAsset() { calls.push('世界请求'); return new Promise(resolve => { finishWorld = () => resolve(world); }); } },
        uiMgr: { setLoadingGameWindowDescription() {}, async showView() { assert.equal(waveReady, true); calls.push('界面'); } },
        sdkMgr: { trackLevelEnter() {}, trackTutorialStart() {} },
    };
    /** 提取正式入场实现，保留完整依赖等待顺序 */
    const View = extractClass('assets/script/game/gameView.ts', ['enterCurrentBattle', 'trackFirstLevelTutorialStart'], {
        app, Prefab: class {}, Widget: class {}, MapInitSystems: class {}, instantiate: value => value,
        AppEventType: {}, BattleMode: { NORMAL: '普通' },
    });
    const view = Object.assign(new View(), { node: { addChild() {} } });
    const task = view.enterCurrentBattle();
    await Promise.resolve();
    assert.deepEqual(calls, ['世界请求', '波次请求']);
    finishWorld();
    await Promise.resolve();
    assert.equal(calls.length, 2);
    finishWave();
    await task;
    assert.deepEqual(calls, ['世界请求', '波次请求', '地图', '界面', '界面']);
});

test('批量缓存兼容单条写入、模块清理和禁用，存储异常直接抛出', () => {
    /** 正式缓存实例和记录存储 */
    const storage = createStorage();
    const { LocalCacheMgr } = loadModule('assets/script/framework/manager/localCacheMgr.ts', { sys: { localStorage: storage } });
    const cache = new LocalCacheMgr();
    cache.setString('config', 'old', '旧值');
    cache.setStrings('config', [{ cacheKey: 'old', value: '新值' }, { cacheKey: 'new', value: '新增' }]);
    assert.equal(cache.getString('config', 'old'), '新值');
    cache.clearModule('config');
    assert.equal(storage.values.size, 0);
    cache.disableModule('config');
    cache.setStrings('config', [{ cacheKey: 'disabled', value: '不写入' }]);
    assert.equal(storage.values.size, 0);
    cache.enableModule('config');
    storage.setItem = () => { throw new Error('存储空间不足'); };
    assert.throws(() => cache.setStrings('config', [{ cacheKey: 'new', value: '内容' }]), /存储空间不足/);
});

/** 正式加载期预热方法，不执行引擎组件生命周期 */
const Warmup = extractClass('assets/script/framework/manager/objectPoolManager.ts', ['waitForRegisteredPoolWarmup', 'waitForAllRegisteredPoolWarmup']);

test('加载期一次完成全部预热，不跨帧等待，并明确暴露失败', async () => {
    /** 模拟四百六十个待创建节点及调度状态 */
    let count = 0;
    const warmup = Object.assign(new Warmup(), {
        _configMap: new Map([['terrain', { maxCount: 1000, warmCount: 460 }]]),
        _warmQueue: Array.from({ length: 460 }, () => () => { count++; }),
        _ensurePool: () => ({}),
        _getTotalNodeCount: () => count,
        _waitNextFrame: () => { throw new Error('加载期不应等待下一帧'); },
        _isBlockingWarmupRunning: false,
    });
    /** 进度回调必须最终达到完整目标 */
    const progress = [];
    const task = warmup.waitForRegisteredPoolWarmup(['terrain'], (done, total) => progress.push([done, total]));
    assert.equal(count, 460);
    await task;
    assert.deepEqual(progress.at(-1), [460, 460]);
    assert.equal(warmup._isBlockingWarmupRunning, false);
    count = 0;
    await assert.rejects(warmup.waitForRegisteredPoolWarmup(['terrain'], () => {}), /预热队列已经为空/);
    assert.equal(warmup._isBlockingWarmupRunning, false);
    warmup._warmQueue.push(() => { throw new Error('实例化失败'); });
    await assert.rejects(warmup.waitForRegisteredPoolWarmup(['terrain'], () => {}), /实例化失败/);
    assert.equal(warmup._isBlockingWarmupRunning, false);
});

test('入场前完成初始九宫格，当前地块优先且完成回调不重复', () => {
    /** 正式初始地块生成方法及坐标键规则 */
    const World = extractClass('assets/script/game/battle/systems/mapGeneration/chunkStreamingWorld.ts', [
        'completeCurrentChunkGenerationDuringLoading', 'completeInitialChunkGenerationDuringLoading', 'processGenerationItem',
    ], { getChunkKey: (x, y) => `${x},${y}` });
    /** 九宫格实例及各地块完成记录 */
    const instances = [];
    const completed = [];
    for (let y = -1; y <= 1; y++) {
        for (let x = -1; x <= 1; x++) {
            /** 每个地块独立推进三次才完成 */
            let remaining = 3;
            instances.push({ coordinate: { x, y }, instanceId: `${x},${y}`, generationComplete: false,
                generator: { processGenerationItem: () => --remaining === 0 } });
        }
    }
    /** 初始世界，队列顺序刻意不以当前地块开头 */
    const world = Object.assign(new World(), {
        _currentChunkX: 0, _currentChunkY: 0,
        _loadedChunkMap: new Map(instances.map(instance => [instance.instanceId, instance])),
        _generationQueue: [...instances],
        _config: { onChunkGenerated: (coordinate, id) => completed.push(id) },
    });
    world.completeInitialChunkGenerationDuringLoading();
    assert.equal(completed[0], '0,0');
    assert.equal(new Set(completed).size, 9);
    assert.equal(completed.length, 9);
    assert.ok(instances.every(instance => instance.generationComplete));
    assert.equal(world._generationQueue.length, 0);
});

test('入场最终预热包含地形之后新注册的怪物与技能池', async () => {
    /** 各对象池实例数及完整预热载体 */
    const counts = new Map([['terrain', 2], ['enemy', 0], ['skill', 0]]);
    const warmup = Object.assign(new Warmup(), {
        _configMap: new Map(Array.from(counts.keys(), key => [key, { warmCount: 2, maxCount: 10 }])),
        _warmQueue: [() => counts.set('enemy', 2), () => counts.set('skill', 2)],
        _ensurePool: () => ({}),
        _getTotalNodeCount: key => counts.get(key),
        _isBlockingWarmupRunning: false,
    });
    /** 最终进度必须覆盖所有已注册对象池 */
    let progress;
    await warmup.waitForAllRegisteredPoolWarmup((done, total) => { progress = [done, total]; });
    assert.deepEqual(progress, [6, 6]);
    assert.equal(warmup._warmQueue.length, 0);
});
