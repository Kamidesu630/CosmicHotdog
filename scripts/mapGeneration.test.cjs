/** 测试入口与行为断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 加载正式算法及初始化方法 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 现有地图种子派生算法 */
const { deriveSeed } = load('assets/script/game/battle/systems/mapGeneration/seededRandom.ts');
/** 正式出生安全区及地块尺寸 */
const { SPAWN_SAFE_RADIUS, CHUNK_SIZE, SPAWN_CHUNK_RANGE } = load('assets/script/game/battle/systems/mapGeneration/worldGenerationRules.ts');
/** 正式地形规则和类型 */
const rules = load('assets/script/game/battle/systems/mapGeneration/worldGenerationRules.ts');
const { ChunkType } = load('assets/script/game/battle/systems/mapGeneration/chunkGenerationProfile.ts');
/** 最小应用上下文 */
const app = { combatData: {}, battleSaveSystem: {} };
/** 世界坐标替身 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
    set(x, y, z) { Object.assign(this, { x, y, z }); }
}
/** 执行正式新局和续局初始化 */
const Init = extractClass('assets/script/game/battle/systems/mapInitSystems.ts', ['initWorldGenerationState'], {
    app, deriveSeed, SPAWN_SAFE_RADIUS, CHUNK_SIZE, SPAWN_CHUNK_RANGE,
});
/** 执行正式存档种子与坐标读取 */
const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['pendingWorldSeed', 'pendingHeroWorldPosition', 'pendingSpawnChunk']);

test('石头与树木及石头之间额外预留75，树木之间保留原间距', () => {
    /** 正式地形间距检查方法 */
    const Generator = extractClass('assets/script/game/battle/systems/mapGeneration/chunkGenerator.ts', ['isSpacingValid']);
    /** 当前地块间距检查状态 */
    const generator = Object.assign(new Generator(), { _stoneSpacingPadding: 75, _spawnedObstacleList: [] });
    /** 已生成树木，后续石头应额外留出75 */
    generator._spawnedObstacleList.push({ x: 0, y: 0, spawnRadius: 50, isStone: false });
    assert.equal(generator.isSpacingValid(204.99, 0, 80, true), false);
    assert.equal(generator.isSpacingValid(205, 0, 80, true), true);
    assert.equal(generator.isSpacingValid(99.99, 0, 50, false), false);
    assert.equal(generator.isSpacingValid(100, 0, 50, false), true);
    /** 交换生成顺序后，石头与树木的间距一致 */
    generator._spawnedObstacleList[0] = { x: 0, y: 0, spawnRadius: 80, isStone: true };
    assert.equal(generator.isSpacingValid(204.99, 0, 50, false), false);
    assert.equal(generator.isSpacingValid(205, 0, 50, false), true);
    /** 石头之间只增加一次75，斜向距离也使用相同标准 */
    assert.equal(generator.isSpacingValid(234.99, 0, 80, true), false);
    assert.equal(generator.isSpacingValid(141, 188, 80, true), true);
    /** 障碍缩放影响原占用半径，新增间距仍固定为75 */
    generator._spawnedObstacleList[0].spawnRadius = 100;
    assert.equal(generator.isSpacingValid(274.99, 0, 100, true), false);
    assert.equal(generator.isSpacingValid(275, 0, 100, true), true);
});

test('各关卡种子不同，同一关卡重复挑战地形种子稳定且出生点安全', () => {
    /** 当前配置全部关卡的种子 */
    const seeds = new Set();
    app.battleSaveSystem = { hasPendingResume: false };
    for (const mapId of Object.keys(readConfig('mapData'))) {
        app.combatData.mapId = Number(mapId);
        /** 当前关卡初始化载体 */
        const init = Object.assign(new Init(), { _heroSpawnPosition: new Vec3() });
        init.initWorldGenerationState();
        assert.ok(Math.hypot(init._heroSpawnPosition.x - app.combatData.spawnChunk.x * CHUNK_SIZE,
            init._heroSpawnPosition.y - app.combatData.spawnChunk.y * CHUNK_SIZE) <= SPAWN_SAFE_RADIUS * 0.7);
        assert.equal(Math.floor((init._heroSpawnPosition.x + CHUNK_SIZE / 2) / CHUNK_SIZE), app.combatData.spawnChunk.x);
        assert.equal(Math.floor((init._heroSpawnPosition.y + CHUNK_SIZE / 2) / CHUNK_SIZE), app.combatData.spawnChunk.y);
        assert.ok(Math.abs(app.combatData.spawnChunk.x) <= SPAWN_CHUNK_RANGE);
        assert.ok(Math.abs(app.combatData.spawnChunk.y) <= SPAWN_CHUNK_RANGE);
        seeds.add(app.combatData.worldSeed);
        /** 同一关卡重新挑战前的种子 */
        const seed = app.combatData.worldSeed;
        init.initWorldGenerationState();
        assert.equal(app.combatData.worldSeed, seed);
    }
    assert.equal(seeds.size, Object.keys(readConfig('mapData')).length);
});

test('同关卡重开独立抽取出生位置，继续游戏使用原坐标及种子', () => {
    /** 保留随机入口，在测试结束后恢复 */
    const originalRandom = Math.random;
    /** 两次新局的可复现随机序列 */
    const rolls = [0, 0, 0, 0.25, 0.99999, 0.99999, 0.5, 0.64];
    /** 正式初始化方法载体 */
    const init = Object.assign(new Init(), { _heroSpawnPosition: new Vec3() });
    app.battleSaveSystem = { hasPendingResume: false };
    app.combatData.mapId = 1;
    try {
        Math.random = () => rolls.shift();
        init.initWorldGenerationState();
        /** 第一局出生坐标 */
        const first = { ...init._heroSpawnPosition };
        assert.deepEqual(app.combatData.spawnChunk, { x: -SPAWN_CHUNK_RANGE, y: -SPAWN_CHUNK_RANGE });
        init.initWorldGenerationState();
        assert.deepEqual(app.combatData.spawnChunk, { x: SPAWN_CHUNK_RANGE, y: SPAWN_CHUNK_RANGE });
        assert.notDeepEqual({ ...init._heroSpawnPosition }, first);
        app.battleSaveSystem = Object.assign(new Save(), { _pendingSnapshot: JSON.parse(JSON.stringify({
            worldSeed: app.combatData.worldSeed, spawnChunk: { x: -8, y: 6 }, heroWorldPosition: { x: 9000, y: -5000, z: 0 },
        })) });
        app.battleSaveSystem.hasPendingResume = true;
        init.initWorldGenerationState();
        assert.deepEqual({ ...init._heroSpawnPosition }, { x: 9000, y: -5000, z: 0 });
        assert.equal(app.combatData.worldSeed, app.battleSaveSystem.pendingWorldSeed);
        assert.deepEqual(app.combatData.spawnChunk, { x: -8, y: 6 });
        assert.equal(rolls.length, 0);
    } finally {
        Math.random = originalRandom;
    }
});

test('旧存档沿用9527和原点，不切换为新关卡种子或随机出生', () => {
    /** 没有新增种子和坐标字段的旧局内存档 */
    const save = Object.assign(new Save(), { _pendingSnapshot: {}, hasPendingResume: true });
    app.battleSaveSystem = save;
    /** 模拟重用初始化对象，必须覆盖上次位置 */
    const init = Object.assign(new Init(), { _heroSpawnPosition: new Vec3(8000, 9000) });
    init.initWorldGenerationState();
    assert.equal(app.combatData.worldSeed, 9527);
    assert.deepEqual(app.combatData.spawnChunk, { x: 0, y: 0 });
    assert.deepEqual({ ...init._heroSpawnPosition }, { x: 0, y: 0, z: 0 });
    save._pendingSnapshot = null;
    assert.throws(() => save.pendingWorldSeed, /没有待恢复/);
});

test('宝箱选点使用独立随机，重新挑战同地块可得到不同位置', () => {
    /** 使用正式宝箱选点算法 */
    const Boxes = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['findSpawnPosition'], { app, Vec3, CHUNK_SIZE });
    /** 两次挑战的可复现随机数 */
    const rolls = [0.2, 0.3, 0.7, 0.8];
    /** 测试结束时恢复原随机入口 */
    const originalRandom = Math.random;
    app.combatData.playerCollisionSystem = { isWorldPositionWalkable: () => true };
    try {
        Math.random = () => rolls.shift();
        /** 第一次挑战的宝箱位置 */
        const first = new Boxes().findSpawnPosition({ x: 0, y: 0 });
        /** 第二次挑战的宝箱位置 */
        const second = new Boxes().findSpawnPosition({ x: 0, y: 0 });
        assert.notDeepEqual(first, second);
        assert.equal(rolls.length, 0);
    } finally {
        Math.random = originalRandom;
    }
});

test('远处出生地块强制为空地并保留安全圆，卸载重建后规则不变', () => {
    /** 记录正式地块加载传入生成器的配置 */
    const generated = [];
    /** 仅替换引擎生成边界，地块选择和安全区使用正式方法 */
    class Generator {
        constructor(entityRoot, mapRoot, config) { this.config = config; }
        beginGenerate(seed, type) { generated.push({ seed, type, config: this.config }); }
    }
    /** 正式地块加载方法 */
    const World = extractClass('assets/script/game/battle/systems/mapGeneration/chunkStreamingWorld.ts', ['loadChunk'], {
        ...rules, Vec2: Vec3, ChunkType, ChunkGenerator: Generator, createChunkGenerationProfile: type => type,
    });
    /** 出生点设在非原点地块，玩家当前位置不会改变它 */
    const world = Object.assign(new World(), {
        _worldSeed: 123456, _spawnChunkX: -8, _spawnChunkY: 6, _chunkInstanceIdSeed: 0,
        _loadedChunkMap: new Map(), _generationQueue: [],
        _config: { spawnPooledNode: () => ({ setPosition() {} }), showDebug: false },
    });
    world.loadChunk('-8,6', -8, 6);
    world.loadChunk('0,0', 0, 0);
    world.loadChunk('-8,6', -8, 6);
    assert.equal(generated[0].type, ChunkType.Open);
    assert.equal(generated[2].type, ChunkType.Open);
    assert.equal(generated[0].seed, generated[2].seed);
    assert.deepEqual(generated[0].config.reservedAreaList.filter(area => area.shape === 'circle'),
        [{ shape: 'circle', x: 0, y: 0, radius: SPAWN_SAFE_RADIUS }]);
    assert.equal(generated[1].config.reservedAreaList.some(area => area.shape === 'circle'), false);
});
