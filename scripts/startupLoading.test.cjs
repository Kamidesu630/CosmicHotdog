/** 测试入口、断言、源码读取及项目锁定编译器 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 正式对象池方法提取入口 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 转译正式模块，只替换引擎和网络接口 */
function loadModule(relative, cocos, requestType) {
    /** 模块源码和导出容器 */
    const source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
    const container = { exports: {} };
    /** 转译后的模块代码 */
    const compiled = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    new Function('require', 'module', 'exports', 'XMLHttpRequest', compiled)(name => {
        if (name === 'cc') return cocos;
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

test('全量配置保持十五路并发，同一CDN地址改表后下次初始化立即生效', async () => {
    /** 内存缓存、请求计数与可更新远程表 */
    const storage = createStorage();
    const requested = [];
    let active = 0;
    let peak = 0;
    let mapContent = '{"0":{"name":"旧配置"}}';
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
                this.responseText = this.url.endsWith('/mapData.json') ? mapContent : '{}';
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
    assert.equal(requested.filter(url => /\/spawnWaveData\d+\.json$/.test(url)).length, 201);
    assert.equal(config.getTable('mapData')['0'].name, '旧配置');
    assert.equal(storage.reads.filter(key => key.includes('__module__')).length, 1);
    assert.equal(storage.writes.filter(key => key.includes('__module__')).length, 1);
    /** 模拟下一次启动，同版本目录中只有地图表发生变化 */
    const firstUrls = [...requested];
    requested.length = 0;
    storage.writes.length = 0;
    mapContent = '{"0":{"name":"新配置"}}';
    const next = new DataConfig();
    next.configure(cache);
    await next.init();
    assert.deepEqual(new Set(requested), new Set(firstUrls));
    assert.equal(next.getTable('mapData')['0'].name, '新配置');
    assert.equal(storage.writes.length, 2);
    /** 配置不变时继续全量检查，避免重复落盘 */
    storage.writes.length = 0;
    requested.length = 0;
    const unchanged = new DataConfig();
    unchanged.configure(cache);
    await unchanged.init();
    assert.equal(requested.length, firstUrls.length);
    assert.equal(storage.writes.length, 0);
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
