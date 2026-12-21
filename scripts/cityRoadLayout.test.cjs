/** 验证程序化路面与建筑排布。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const { extractClass, load, readConfig } = require('./phase0TestHelpers.cjs');

/** 正式城市布局及现有地块尺寸。 */
const { CityRoadLayout, CITY_TILE_SIZE } = load('assets/script/game/battle/systems/mapGeneration/cityRoadLayout.ts');
const { CHUNK_SIZE } = load('assets/script/game/battle/systems/mapGeneration/worldGenerationRules.ts');

test('跨区回收再生成时，复用的直道、路口和房屋重新显示', () => {
    const Sprite = { SizeMode: { CUSTOM: 0 } };
    const BoxCollider2D = Symbol('BoxCollider2D');
    const UITransform = Symbol('UITransform');
    const Generator = extractClass('assets/script/game/battle/systems/mapGeneration/cityChunkGenerator.ts',
        ['processGenerationItem', 'processClearItem'], { Sprite, BoxCollider2D, UITransform });
    const pool = new Map();
    const visible = new Set();
    for (const prefab of ['road_1', 'road_2', 'architecture_2']) {
        const collider = { enabled: false };
        const sprite = { enabled: true };
        const size = { setContentSize(width, height) { Object.assign(this, { width, height }); } };
        pool.set('pcg_map_3_' + prefab, {
            active: true,
            getComponent(component) {
                assert.equal(component, BoxCollider2D);
                return collider;
            },
            getChildByName(name) {
                assert.equal(name, 'img');
                return { getComponent: component => component === Sprite ? sprite : size };
            },
            setPosition(x, y, z) { this.position = { x, y, z }; },
            setScale(x, y, z) { this.scale = { x, y, z }; },
        });
    }
    const runChunk = (origin, angle, length) => Object.assign(new Generator(), {
        _next: 0, _nodes: [], _poolPrefix: 'pcg_map_3', _root: { position: origin }, _overlayLayer: {},
        _visuals: [
            { prefab: 'road_1', x: 50, y: 25, angle, width: CITY_TILE_SIZE, height: length },
            { prefab: 'road_2', x: 100, y: 0, angle: 0, width: CITY_TILE_SIZE, height: CITY_TILE_SIZE },
            { prefab: 'architecture_2', x: 80, y: 0, angle: 0, mirrorX: true },
        ],
        _spawn(key) {
            const node = pool.get(key);
            pool.delete(key);
            return node;
        },
        _recycle(key, node) {
            node.active = false;
            pool.set(key, node);
        },
        _register(node) {
            assert.equal(node.active, true, '从池中取到的贴图节点必须先激活再登记');
            visible.add(node);
        },
        _unregister(node) { assert.equal(visible.delete(node), true); },
    });
    const previous = runChunk({ x: 0, y: 0 }, 90, 1149);
    while (!previous.processGenerationItem()) {}
    const straight = previous._nodes[0].node;
    while (!previous.processClearItem()) {}
    assert.equal(visible.size, 0);
    assert.equal(straight.active, false);

    const next = runChunk({ x: CHUNK_SIZE, y: -CHUNK_SIZE }, 0, 842);
    while (!next.processGenerationItem()) {}
    assert.equal(visible.size, 3);
    assert.equal(next._nodes[0].node, straight);
    assert.equal(straight.angle, 0);
    assert.deepEqual(straight.position, { x: CHUNK_SIZE + 50, y: -CHUNK_SIZE + 25, z: 0 });
    const size = straight.getChildByName('img').getComponent(UITransform);
    assert.equal(size.height, 842);
});

test('1-1 的道路和地基共用 2048 方格，直道与十字路口在方格边缘拼接', () => {
    assert.equal(readConfig('mapData')['1'].bundle, 'map_3');
    assert.equal(readConfig('mapData')['0'].bundle, 'map_1');
    assert.equal(CITY_TILE_SIZE, 2048);
    assert.equal(CITY_TILE_SIZE, CHUNK_SIZE);
    const roads = new CityRoadLayout(12345);
    const resumed = new CityRoadLayout(12345);
    const other = new CityRoadLayout(54321);
    let generatesDifferently = false;
    for (let y = -5; y <= 5; y++) {
        for (let x = -5; x <= 5; x++) {
            const visuals = roads.visuals(x, y);
            assert.deepEqual(visuals, resumed.visuals(x, y));
            generatesDifferently ||= JSON.stringify(visuals) !== JSON.stringify(other.visuals(x, y));

            const vertical = roads.hasVerticalRoad(x);
            const horizontal = roads.hasHorizontalRoad(y);
            if (vertical || horizontal) {
                assert.deepEqual(visuals, [{
                    prefab: vertical && horizontal ? 'road_2' : 'road_1',
                    x: 0, y: 0, angle: vertical ? 0 : 90, width: 2048, height: 2048,
                }]);
            } else {
                assert.equal(visuals.length, 4);
                assert.ok(visuals.every(visual => visual.prefab.startsWith('architecture_')));
            }
            if (horizontal) {
                const seam = (x + 0.5) * CHUNK_SIZE;
                assert.equal(roads.travelFraction(seam - 20, y * CHUNK_SIZE + 270, seam + 20, y * CHUNK_SIZE + 270, 45), 1);
            }
            if (vertical) {
                const seam = (y + 0.5) * CHUNK_SIZE;
                assert.equal(roads.travelFraction(x * CHUNK_SIZE + 270, seam - 20, x * CHUNK_SIZE + 270, seam + 20, 45), 1);
            }
            const junction = roads.junction(x, y);
            const junctionTile = roads.visuals(junction.x / CHUNK_SIZE, junction.y / CHUNK_SIZE);
            assert.equal(junctionTile[0].prefab, 'road_2');
        }
    }
    assert.equal(generatesDifferently, true);
});

test('四栋原尺寸建筑分排在街坊四角，避开道路且不重叠', () => {
    const roads = new CityRoadLayout(12345);
    const prefabSizes = new Map([1, 2, 3].map(index => {
        const name = 'architecture_' + index;
        const prefab = JSON.parse(readFileSync(path.resolve(__dirname,
            '../assets/res/battle/map/map_3/prefab/' + name + '.prefab'), 'utf8'));
        const image = prefab.find(node => node._name === 'img');
        const transform = image._components.map(ref => prefab[ref.__id__])
            .find(component => component.__type__ === 'cc.UITransform');
        return [name, [transform._contentSize.width * image._lscale.x,
            transform._contentSize.height * image._lscale.y]];
    }));
    const orientations = new Set();
    const varieties = new Set();
    for (let cy = -10; cy <= 10; cy++) {
        for (let cx = -10; cx <= 10; cx++) {
            if (roads.hasVerticalRoad(cx) || roads.hasHorizontalRoad(cy)) continue;
            const buildings = roads.visuals(cx, cy);
            assert.equal(buildings.length, 4);
            const quadrants = new Set();
            for (const building of buildings) {
                orientations.add(building.mirrorX);
                varieties.add(building.prefab);
                assert.deepEqual([building.width, building.height], prefabSizes.get(building.prefab));
                assert.equal(Math.abs(building.x) + building.width / 2, CHUNK_SIZE - 408 - 12);
                assert.equal(Math.abs(building.y) + building.height / 2, CHUNK_SIZE - 408 - 12);
                assert.ok(Math.abs(building.x) > building.width / 2);
                assert.ok(Math.abs(building.y) > building.height / 2);
                quadrants.add([Math.sign(building.x), Math.sign(building.y)].join(','));
                assert.equal(roads.isWalkable(cx * CHUNK_SIZE + building.x, cy * CHUNK_SIZE + building.y, 0), false);
            }
            assert.equal(quadrants.size, 4);
        }
    }
    assert.deepEqual(orientations, new Set([true, false]));
    assert.deepEqual(varieties, new Set(prefabSizes.keys()));
});

test('车辆路面、马路牙子和人行道连通，角色到地基边缘停止', () => {
    const roads = new CityRoadLayout(648);
    const junction = roads.junction(0, 0);
    const y = junction.y + 1000;
    const result = {};
    assert.equal(roads.travelFraction(junction.x, y, junction.x + 335, y, 25), 1);
    assert.equal(roads.isWalkable(junction.x + 215, y, 25), true);
    assert.equal(roads.isWalkable(junction.x + 325, y, 25), true);
    assert.equal(roads.isWalkable(junction.x + 350, y, 0), true);
    assert.equal(roads.isWalkable(junction.x + 370, y, 0), false);
    assert.equal(roads.isWalkable(junction.x + 600, y, 25), false);
    roads.constrainMovement(junction.x, y, junction.x + 440, y + 230, 25, result);
    assert.ok(Math.abs(result.x - junction.x - 335) < 0.002);
    assert.equal(result.y, y + 230);
    assert.equal(roads.isWalkable(result.x, result.y, 25), true);
    assert.ok(roads.travelFraction(junction.x, y, junction.x + 2 * CHUNK_SIZE, y, 25) < 1);
    roads.snapToWalkable(junction.x + 500, y, 25, result);
    assert.equal(result.y, y);
    assert.ok(Math.abs(result.x - junction.x - 335) < 0.002);
    assert.equal(roads.isWalkable(result.x, result.y, 25), true);
});

test('路口人行道的四个斜角可通行，地基交界保留碰撞半径和贴边滑动', () => {
    const roads = new CityRoadLayout(648);
    const junction = roads.junction(-1, 2);
    for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
            assert.equal(roads.isWalkable(junction.x + sx * 380, junction.y + sy * 380, 25), true);
            assert.equal(roads.isWalkable(junction.x + sx * 392, junction.y + sy * 392, 25), false);
            assert.equal(roads.isWalkable(junction.x + sx * 367, junction.y + sy * 367, 45), true);
            assert.equal(roads.isWalkable(junction.x + sx * 375, junction.y + sy * 375, 45), false);
            const result = {};
            roads.constrainMovement(junction.x, junction.y + sy * 350,
                junction.x + sx * 550, junction.y + sy * 390, 25, result);
            const x = Math.abs(result.x - junction.x);
            const y = Math.abs(result.y - junction.y);
            assert.ok(x > 400 && y < 380);
            assert.ok(Math.abs(x + y - (804 - Math.SQRT2 * 25)) < 0.002);
            assert.equal(roads.isWalkable(result.x, result.y, 25), true);
        }
    }
});

test('怪物沿相连车道和十字路口追击，能从斜角出发也能追到斜角', () => {
    const roads = new CityRoadLayout(1997);
    const starts = [-2, 0, 2].flatMap(x => [-2, 0, 2].flatMap(y => {
        const center = roads.junction(x, y);
        return [
            { x: center.x + 900, y: center.y + 280 },
            { x: center.x - 280, y: center.y - 900 },
            { x: center.x + 365, y: center.y + 365 },
        ];
    }));
    for (const start of starts) {
        for (const goal of starts) {
            const current = { ...start };
            const turn = {};
            let hasWaypoint = false;
            for (let step = 0; step < 240 && Math.hypot(goal.x - current.x, goal.y - current.y) > 1e-6; step++) {
                if (roads.travelFraction(current.x, current.y, goal.x, goal.y, 45) === 1) {
                    Object.assign(turn, goal);
                    hasWaypoint = false;
                } else if (!hasWaypoint || Math.hypot(turn.x - current.x, turn.y - current.y) < 1) {
                    roads.nextWaypoint(current.x, current.y, goal.x, goal.y, 45, turn);
                    hasWaypoint = true;
                }
                const remain = Math.hypot(turn.x - current.x, turn.y - current.y);
                assert.ok(remain > 0, JSON.stringify({ start, goal, current, turn }));
                const portion = Math.min(1, 97 / remain);
                roads.constrainMovement(current.x, current.y,
                    current.x + (turn.x - current.x) * portion, current.y + (turn.y - current.y) * portion, 45, current);
                assert.ok(roads.isWalkable(current.x, current.y, 45));
            }
            assert.ok(Math.hypot(goal.x - current.x, goal.y - current.y) <= 1e-6, JSON.stringify({ start, goal, current }));
        }
    }
});
