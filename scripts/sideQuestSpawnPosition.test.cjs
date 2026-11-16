'use strict';
/** 原生行为断言与正式源码提取 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

/** 模拟引擎坐标，仅保留生成方法所需操作 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    clone() { return new Vec3(this.x, this.y, this.z); }
}

/** 构造正式地块查询，地形类型作为确定性生成的边界输入 */
function createWorld(chunks) {
    /** 地块种类及生成状态 */
    const types = new Map(chunks.map(value => [`${value.x},${value.y}`, value.type]));
    const World = extractClass('assets/script/game/battle/systems/mapGeneration/chunkStreamingWorld.ts', ['findNearestOpenChunkWorldPosition'], {
        Vec3, CHUNK_SIZE: 2048, ChunkType: { Open: 'open' }, getChunkSeed: () => 123,
        getChunkType: (seed, x, y) => types.get(`${x},${y}`),
    });
    return Object.assign(new World(), { _config: { openChunksOnly: false }, _worldSeed: 123, _spawnChunkX: 0, _spawnChunkY: 0,
        _loadedChunkMap: new Map(chunks.map(value => [`${value.x},${value.y}`,
            { coordinate: { x: value.x, y: value.y }, generationComplete: value.ready }])) });
}

test('支线查询最近的已完成空地，排除更近的森林、未生成地块和卸载地块', () => {
    /** 玩家身处森林，左侧空地尚未完成，右侧空地可以生成 */
    const world = createWorld([{ x: 0, y: 0, type: 'forest', ready: true },
        { x: -1, y: 0, type: 'open', ready: false }, { x: 1, y: 0, type: 'open', ready: true },
        { x: 0, y: 2, type: 'open', ready: true }]);
    assert.deepEqual(world.findNearestOpenChunkWorldPosition(new Vec3(-200, 0, 9)), new Vec3(2048, 0, 9));
    world._loadedChunkMap.get('-1,0').generationComplete = true;
    assert.deepEqual(world.findNearestOpenChunkWorldPosition(new Vec3(-200, 0)), new Vec3(-2048, 0));
    world._loadedChunkMap.delete('-1,0');
    assert.deepEqual(world.findNearestOpenChunkWorldPosition(new Vec3(-200, 0)), new Vec3(2048, 0));
});

test('玩家当前位于空地时选当前地块，所有空地未就绪时等待而不使用森林', () => {
    /** 当前空地与相邻空地 */
    const world = createWorld([{ x: 0, y: 0, type: 'open', ready: true }, { x: 1, y: 0, type: 'open', ready: true }]);
    assert.deepEqual(world.findNearestOpenChunkWorldPosition(new Vec3(950, 0)), new Vec3(0, 0));
    for (const chunk of world._loadedChunkMap.values()) chunk.generationComplete = false;
    assert.equal(world.findNearestOpenChunkWorldPosition(new Vec3()), null);
});

test('Boss范围内空地被排除，允许中心在圈内但边缘有圈外位置的最近空地', () => {
    /** 当前空地和相邻空地，整个任务区域需要留在出生圈之外 */
    const world = createWorld([{ x: 0, y: 0, type: 'open', ready: true }, { x: 1, y: 0, type: 'open', ready: true },
        { x: 2, y: 0, type: 'open', ready: true }]);
    assert.deepEqual(world.findNearestOpenChunkWorldPosition(new Vec3(), 2500, 150), new Vec3(2048, 0));
    assert.deepEqual(world.findNearestOpenChunkWorldPosition(new Vec3(), 3200, 525), new Vec3(4096, 0));
    assert.equal(world.findNearestOpenChunkWorldPosition(new Vec3(), 10000, 525), null);
});

test('共享支线选点等待地块完成，避开障碍并为500范围士兵群预留地块边界', async () => {
    /** 当前地块就绪状态和碰撞检查记录 */
    let ready = false;
    let checks = 0;
    const app = { combatData: { heroData: { node: { worldPosition: new Vec3(2000, -4000) } },
        enemySpawnSystems: { getOuterCircleRadius: () => 800 },
        chunkStreamingWorld: { findNearestOpenChunkWorldPosition: () => ready ? new Vec3(4096, -4096) : null },
        playerCollisionSystem: { isWorldPositionWalkable(position, radius) { assert.equal(radius, 25); return ++checks > 2; } } } };
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['findSideQuestSpawnPosition'], { app, Vec3, CHUNK_SIZE: 2048 });
    const panel = Object.assign(new Panel(), { scheduleOnce(callback, delay) { assert.equal(delay, 0.1); ready = true; callback(); } });
    const position = await panel.findSideQuestSpawnPosition(525, () => true);
    assert.equal(checks, 3);
    assert(Math.abs(position.x - 4096) + 525 <= 1024);
    assert(Math.abs(position.y + 4096) + 525 <= 1024);
    assert.equal(await panel.findSideQuestSpawnPosition(525, () => false), null);
});

test('方尖碑使用最近空地选点，恢复时保留原始位置，完全不调用Boss出生点', async () => {
    /** 指示器与无障碍位置记录 */
    const nodes = [];
    const probes = [];
    const row = readConfig('buildingData')['1099'];
    const app = { dataConfig: { getTable: readConfig }, loadResMgr: { loadBundle: async () => {}, loadAsset: async () => ({}) },
        combatData: { enemySpawnSystems: { waitUntilReady: async () => {}, getOuterCircleRadius: () => 800, getObeliskSecondWaveClusters: () => 0 },
            heroData: { node: { worldPosition: new Vec3() } }, worldRoot: { mapLightRoot: {} },
            chunkStreamingWorld: { findNearestOpenChunkWorldPosition: () => new Vec3(2048, 0) },
            playerCollisionSystem: { isWorldPositionWalkable(position) { probes.push(position); return true; } },
            commonBattleHUD: { showTargetIndicator: async () => {} } } };
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['findSideQuestSpawnPosition', 'spawnObelisk'], {
        app, Vec3, CHUNK_SIZE: 2048, Prefab: class {}, BuildingController: class {}, OBELISK_INDICATOR_ICON_PATH: 'obelisk',
        instantiate() {
            /** 建筑节点只替换引擎创建边界，生成与读档执行正式方法 */
            const controller = { capturePoint: { isFinished: false }, initUI() {} };
            const node = { setWorldPosition(position) { this.worldPosition = position; }, addComponent: () => controller };
            controller.node = node;
            nodes.push(node);
            return node;
        },
    });
    const panel = Object.assign(new Panel(), { _obelisks: new Map(), _restoreObelisks: new Map(), _disposed: false });
    await panel.spawnObelisk({ instanceId: 1 }, () => true);
    assert(Math.abs(nodes[0].worldPosition.x - 2048) + Number(row.ring) <= 1024);
    assert(Math.abs(nodes[0].worldPosition.y) + Number(row.ring) <= 1024);
    assert.equal(probes.length, 1);
    panel._restoreObelisks.set(2, { position: { x: -6000, y: 7000, z: 0 }, captureSeconds: 10, repairWaveStage: 1 });
    await panel.spawnObelisk({ instanceId: 2 }, () => true);
    assert.deepEqual(nodes[1].worldPosition, new Vec3(-6000, 7000));
    assert.equal(probes.length, 1);
});

test('支线实际选点剔除圈内候选，并为整个任务区域保留Boss范围外余量', async () => {
    /** 先取圈内边缘，再取圈外边缘，验证没有仅检查地块中心 */
    const samples = [0, 0, 1, 1];
    const random = Object.create(Math);
    random.random = () => samples.shift();
    let collisionChecks = 0;
    const app = { combatData: { heroData: { node: { worldPosition: new Vec3() } },
        enemySpawnSystems: { getOuterCircleRadius(isBoss) { assert.equal(isBoss, true); return 1800; } },
        chunkStreamingWorld: { findNearestOpenChunkWorldPosition(position, minDistance, margin) {
            assert.equal(minDistance, 2325);
            assert.equal(margin, 525);
            return new Vec3(2048, 0);
        } }, playerCollisionSystem: { isWorldPositionWalkable() { collisionChecks++; return true; } } } };
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/battleQuestPanel.ts', ['findSideQuestSpawnPosition'],
        { app, Vec3, CHUNK_SIZE: 2048, Math: random });
    const position = await new Panel().findSideQuestSpawnPosition(525, () => true);
    assert(Math.hypot(position.x, position.y) - 525 > 1800);
    assert.equal(collisionChecks, 1);
    assert.equal(samples.length, 0);
});
