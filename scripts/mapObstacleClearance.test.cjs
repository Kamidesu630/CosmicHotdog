/** 测试入口和数值断言 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 真实预制体及生产源码读取 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 无引擎模块及正式方法加载器 */
const { load, extractClass } = require('./phase0TestHelpers.cjs');
/** 地形源码目录 */
const directory = 'assets/script/game/battle/systems/mapGeneration/';
/** 正式地形类型、方案及坐标规则 */
const { ChunkType, createChunkGenerationProfile } = load(directory + 'chunkGenerationProfile.ts');
const rules = load(directory + 'worldGenerationRules.ts');

test('实际碰撞净空按包围盒计算，横向与斜向均以80为边界，森林保留内部密度', () => {
    /** 使用正式净空检查方法 */
    const Generator = extractClass(directory + 'chunkGenerator.ts', ['isColliderClearanceValid']);
    /** 当前候选障碍相对碰撞边界 */
    const bounds = { minX: -20, maxX: 20, minY: -20, maxY: 20 };
    /** 已放置障碍与本地边界规则 */
    const generator = Object.assign(new Generator(), {
        _obstacleClearance: 80, _useColliderSpacing: true,
        _config: { width: 2048, height: 2048, obstacleBoundary: { left: true, right: true, bottom: true, top: true } },
        _spawnedObstacleList: [{ bounds: { minX: -40, maxX: 40, minY: -30, maxY: 30 } }],
    });
    assert.equal(generator.isColliderClearanceValid(139.99, 0, bounds), false);
    assert.equal(generator.isColliderClearanceValid(140, 0, bounds), true);
    assert.equal(generator.isColliderClearanceValid(108, 114, bounds), true);
    assert.equal(generator.isColliderClearanceValid(107.99, 114, bounds), false);
    assert.equal(generator.isColliderClearanceValid(964, 0, bounds), true);
    assert.equal(generator.isColliderClearanceValid(964.01, 0, bounds), false);
    generator._useColliderSpacing = false;
    assert.equal(generator.isColliderClearanceValid(0, 0, bounds), true);
    assert.equal(generator.isColliderClearanceValid(964.01, 0, bounds), false);
});

test('非森林与相邻及斜角森林共享40单位边界留白，负坐标和出生空地规则一致', () => {
    /** 确认实际覆盖了森林交界分支 */
    let forestEdges = 0;
    for (const seed of [9527, 123456]) {
        for (let y = -12; y <= 12; y++) {
            for (let x = -12; x <= 12; x++) {
                /** 当前类型及正式边界规则 */
                const type = rules.getChunkType(rules.getChunkSeed(seed, x, y), x, y, -5, 3);
                const boundary = rules.getChunkObstacleBoundary(seed, x, y, -5, 3);
                if (type !== ChunkType.Forest) {
                    assert.deepEqual(boundary, { left: true, right: true, bottom: true, top: true });
                } else {
                    forestEdges++;
                    for (const [side, dx, dy] of [['left', -1, 0], ['right', 1, 0], ['bottom', 0, -1], ['top', 0, 1]]) {
                        /** 对应边邻近的三块地，含两端斜角 */
                        const neighbors = [-1, 0, 1].map(offset => ({ x: x + dx + (dy === 0 ? 0 : offset), y: y + dy + (dx === 0 ? 0 : offset) }));
                        assert.equal(boundary[side], neighbors.some(point => rules.getChunkType(
                            rules.getChunkSeed(seed, point.x, point.y), point.x, point.y, -5, 3,
                        ) !== ChunkType.Forest));
                    }
                }
            }
        }
    }
    assert.ok(forestEdges > 100);
});

/** 仅替代引擎坐标运算边界 */
class Vector {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
}
/** 真实生成器用于查找组件的类型标记 */
class BoxCollider {}
class Transform {}
/** 完整生产生成器编译结果 */
const compiled = ts.transpileModule(fs.readFileSync(directory + 'chunkGenerator.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
/** 正式生成器模块导出 */
const moduleContainer = { exports: {} };
new Function('require', 'exports', compiled)(name => name === 'cc'
    ? { BoxCollider2D: BoxCollider, UITransform: Transform, Vec2: Vector, Vec3: Vector }
    : load(path.join(directory, name + '.ts')), moduleContainer.exports);
/** 包含正式分帧生成和回收逻辑的生成器 */
const { ChunkGenerator } = moduleContainer.exports;

/** 从真实地图资源读取碰撞器尺寸与偏移 */
function readPrefab(map, name) {
    /** 预制体序列化资源 */
    const data = JSON.parse(fs.readFileSync(`assets/res/battle/map/${map}/prefab/${name}.prefab`, 'utf8'));
    return { name, colliders: data.filter(row => row.__type__ === 'cc.BoxCollider2D') };
}

/** 最小引擎节点，保留随机缩放、翻转及池节点原有位置 */
function createNode(prefab, parent) {
    /** 模拟对象池保留的旧位置，不能影响本次实际碰撞范围 */
    const node = { name: prefab.name, parent, position: new Vector(1234, -4321), scale: new Vector(1, 1, 1),
        get worldPosition() { return this.position; },
        setPosition(x, y, z) { Object.assign(this.position, { x, y, z }); },
        setScale(x, y, z) { Object.assign(this.scale, { x, y, z }); },
        getComponentsInChildren(type) { assert.equal(type, BoxCollider); return this.colliders; },
        getComponent(type) {
            assert.equal(type, Transform);
            return { convertToWorldSpaceAR: point => new Vector(
                this.position.x + point.x * this.scale.x, this.position.y + point.y * this.scale.y,
            ) };
        },
    };
    node.colliders = prefab.colliders.map(row => ({ node, size: row._size, offset: row._offset }));
    return node;
}

/** 按指定顺序生成相邻地块，碰撞登记、排布及连通性均执行生产代码 */
function generateWorld(map, seed, coordinates) {
    /** 当前地图使用的真实预制体集合 */
    const prefabSet = { poolKeyPrefix: map,
        treePrefabList: [1, 2].map(index => readPrefab(map, `tree_${index}`)),
        stonePrefabList: [1, 2, 3].map(index => readPrefab(map, `stone_${index}`)), grassPrefabList: [] };
    /** 池键对应的实际资源 */
    const prefabMap = new Map([...prefabSet.treePrefabList, ...prefabSet.stonePrefabList].map(prefab => [`${map}_${prefab.name}`, prefab]));
    /** 分块生成器及实际世界碰撞登记 */
    const generators = [];
    const obstacles = new Map();
    /** 节点挂载容器 */
    const entityRoot = {};
    const mapRoot = {};
    for (const { x, y } of coordinates) {
        /** 地块实际类型及连通区域 */
        const type = rules.getChunkType(rules.getChunkSeed(seed, x, y), x, y);
        const connections = rules.getChunkConnectionSet(seed, x, y);
        /** 正式生成器运行配置 */
        const generator = new ChunkGenerator(entityRoot, mapRoot, {
            width: rules.CHUNK_SIZE, height: rules.CHUNK_SIZE, connectivityCellSize: 64, connectivityClearance: 25,
            originX: x * rules.CHUNK_SIZE, originY: y * rules.CHUNK_SIZE, sourceKey: `${x},${y}`,
            reservedAreaList: rules.createConnectionReservedAreaList(connections),
            obstacleBoundary: rules.getChunkObstacleBoundary(seed, x, y),
            connectivityTargetList: [new Vector(-874, connections.left.center), new Vector(874, connections.right.center),
                new Vector(connections.bottom.center, -874), new Vector(connections.top.center, 874)],
            obstacleRegistry: {
                register: (id, points) => {
                    assert.equal(obstacles.has(id), false);
                    obstacles.set(id, { type, points, chunkX: x, chunkY: y });
                },
                unregister: id => assert.equal(obstacles.delete(id), true),
            },
            spawnPooledNode: (key, parent) => createNode(prefabMap.get(key), parent),
            recyclePooledNode() {}, onGeneratedNode() {}, onBeforeRecycleNode() {},
        });
        generator.beginGenerate(rules.getChunkSeed(seed, x, y), createChunkGenerationProfile(type, prefabSet));
        while (!generator.processGenerationItem()) {}
        generators.push(generator);
    }
    return { generators, obstacles };
}

test('真实树石碰撞边界跨地块保持80净空，加载顺序和回收重建不改变结果', () => {
    /** 同时覆盖原点、负坐标与地块角点的四乘四范围 */
    const coordinates = [];
    for (let y = -2; y < 2; y++) {
        for (let x = -2; x < 2; x++) coordinates.push({ x, y });
    }
    for (const map of ['map_1', 'map_2']) {
        for (const seed of [9527, 123456]) {
            /** 实际生成碰撞轮廓及其世界包围盒 */
            const world = generateWorld(map, seed, coordinates);
            const obstacles = [...world.obstacles.values()].map(record => ({ ...record,
                minX: Math.min(...record.points.map(point => point.x)), maxX: Math.max(...record.points.map(point => point.x)),
                minY: Math.min(...record.points.map(point => point.y)), maxY: Math.max(...record.points.map(point => point.y)),
            }));
            assert.ok(obstacles.length > 80);
            assert.ok(obstacles.some(record => record.type === ChunkType.Forest));
            for (let index = 0; index < obstacles.length; index++) {
                for (let other = 0; other < index; other++) {
                    /** 当前配对的两个障碍，森林内部不要求80净空 */
                    const first = obstacles[index];
                    const second = obstacles[other];
                    if (first.type === ChunkType.Forest && second.type === ChunkType.Forest) continue;
                    /** 实际登记碰撞盒之间的最短距离 */
                    const gapX = Math.max(0, first.minX - second.maxX, second.minX - first.maxX);
                    const gapY = Math.max(0, first.minY - second.maxY, second.minY - first.maxY);
                    assert.ok(Math.hypot(gapX, gapY) >= 80 - 1e-7, `${map}: (${first.chunkX},${first.chunkY}) 与 (${second.chunkX},${second.chunkY}) 净空不足`);
                }
            }
            /** 倒序加载同一批地块必须得到相同的实际碰撞轮廓 */
            const reversed = generateWorld(map, seed, [...coordinates].reverse());
            assert.deepEqual([...world.obstacles].sort(), [...reversed.obstacles].sort());
            for (const generator of reversed.generators) generator.clear();
            assert.equal(reversed.obstacles.size, 0);
            /** 对同一组生成器重新生成，验证池节点旧坐标与占用记录不会残留 */
            for (let index = 0; index < coordinates.length; index++) {
                /** 当前待回收和重建的地块 */
                const { x, y } = coordinates[index];
                const generator = world.generators[index];
                const type = rules.getChunkType(rules.getChunkSeed(seed, x, y), x, y);
                /** 用真实资源创建相同规则，复用现有生成器的池回调 */
                const prefabSet = { poolKeyPrefix: map, treePrefabList: [1, 2].map(value => readPrefab(map, `tree_${value}`)),
                    stonePrefabList: [1, 2, 3].map(value => readPrefab(map, `stone_${value}`)), grassPrefabList: [] };
                generator.beginGenerate(rules.getChunkSeed(seed, x, y), createChunkGenerationProfile(type, prefabSet));
                while (!generator.processGenerationItem()) {}
            }
            assert.deepEqual([...world.obstacles].sort(), [...generateWorld(map, seed, coordinates).obstacles].sort());
            for (const generator of world.generators) generator.clear();
            assert.equal(world.obstacles.size, 0);
        }
    }
});
