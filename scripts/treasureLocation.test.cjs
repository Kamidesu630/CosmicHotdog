/** 测试框架与断言 */
const test = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 正式源码读取 */
const fs = require('node:fs');
/** 路径工具 */
const path = require('node:path');
/** 项目锁定的转译器 */
const ts = require('typescript');
/** 正式纯数据模块与方法提取工具 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式精度算法与参数校验 */
const data = load('assets/script/game/battle/systems/treasureLocationData.ts');
/** 与正式宝图配置一致的完整精度档 */
const profile = readConfig('consumableData')['20006'];

/** 装载完整系统源码，以受控应用边界验证状态流转 */
function createContext() {
    /** 已成功开始的提示请求 */
    const requests = [];
    /** 系统读取的战斗环境 */
    const app = { commonModel: { gameStatus: true }, combatData: {
        battleTimeSystem: { elapsedSeconds: 0 }, isBattleTransitionPlaying: false,
        heroData: { node: { worldPosition: { x: 0, y: 0 } } },
        commonBattleHUD: { stopTreasureLocation() {}, async showTreasureLocation(request) {
            if (!request.isCurrent()) return false;
            requests.push(request);
            return true;
        } },
    } };
    /** 直接执行正式宝箱搜索与有效性方法 */
    const Box = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['findLocationTargets', 'isLocationTargetAvailable']);
    /** 包含已卸载地块记录的实际搜索宿主 */
    const boxes = Object.assign(new Box(), { locationRevision: 0,
        _chunkRollMap: new Map(), _openedChunkSet: new Set(), _extraBoxMap: new Map() });
    /** 搜索实际执行次数 */
    let queries = 0;
    /** 保留正式查询算法，仅记录调用次数 */
    const find = boxes.findLocationTargets.bind(boxes);
    boxes.findLocationTargets = (...args) => { queries++; return find(...args); };
    /** 转译后的完整正式系统 */
    const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../assets/script/game/battle/systems/treasureLocationSystem.ts'), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    /** 明确声明的模块边界 */
    const dependencies = { '../../../app': { default: app }, './treasureLocationData': data };
    /** 模块导出 */
    const module = { exports: {} };
    new Function('require', 'module', 'exports', source)(name => {
        assert.ok(Object.hasOwn(dependencies, name), `未知依赖：${name}`);
        return dependencies[name];
    }, module, module.exports);
    /** 完整正式定位系统 */
    const system = new module.exports.TreasureLocationSystem(boxes);
    return { app, boxes, requests, system, queries: () => queries };
}

/** 等待异步加载与冷却确认完成 */
const flush = () => new Promise(resolve => setImmediate(resolve));

test('加载期间持续移动及无关宝箱变化不取消提示，同批沿用触发坐标且不重复查询', async () => {
    /** 正式定位系统及查询计数 */
    const { app, boxes, system, queries } = createContext();
    /** 正式界面的播放入口 */
    const HUD = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', ['showTreasureLocation', 'stopTreasureLocation'], { app });
    /** 实际播放收到的位置快照与目标 */
    const played = [];
    /** 各目标独立的动画组件边界 */
    const createIndicator = () => ({ node: { active: false },
        play(request, target) { this.node.active = true; played.push({ x: request.playerX, y: request.playerY, target }); },
        stop() { this.node.active = false; },
    });
    /** 等待模拟资源加载完成 */
    let finishLoad;
    /** 首次实例加载任务 */
    const loading = new Promise(resolve => { finishLoad = resolve; });
    /** 首次创建的提示实例 */
    const first = createIndicator();
    /** 正式界面逻辑配合受控加载边界 */
    app.combatData.commonBattleHUD = Object.assign(new HUD(), {
        node: { isValid: true }, _treasureLocationTask: loading, _treasureLocations: [first],
        addTreasureLocation() { this._treasureLocations.push(createIndicator()); },
    });
    for (let index = 1; index <= 3; index++) boxes._chunkRollMap.set(`${index},0`, { x: index * 1000, y: 0 });
    /** 满级技能配置 */
    const skill = readConfig('treasureHunt')['6'];
    system.setSource('skill:108', { ...skill, cooldown: skill.cooldown[0], periodic: true });
    app.combatData.heroData.node.worldPosition.x = 100;
    app.combatData.battleTimeSystem.elapsedSeconds = 5;
    system.tick();
    app.combatData.heroData.node.worldPosition.x = 500;
    app.combatData.heroData.node.worldPosition.y = 200;
    boxes._chunkRollMap.set('9,9', { x: 20000, y: 20000 });
    boxes.locationRevision++;
    finishLoad(first);
    await flush();
    assert.equal(played.length, 3);
    assert.deepEqual(played.map(value => [value.x, value.y]), [[100, 0], [100, 0], [100, 0]]);
    assert.deepEqual(played.map(value => value.target.distanceSquared), [900 ** 2, 1900 ** 2, 2900 ** 2]);
    assert.equal(queries(), 2);
    assert.equal(app.combatData.commonBattleHUD._treasureLocations.every(indicator => indicator.node.active), true);
});

test('寻龙诀每七秒定位，空目标消耗周期，移动和新增宝箱不提前触发', async () => {
    /** 正式周期定位环境 */
    const { app, boxes, system, requests, queries } = createContext();
    /** 一级技能的真实参数 */
    const skill = readConfig('treasureHunt')['1'];
    system.setSource('skill:108', { ...skill, cooldown: skill.cooldown[0], periodic: true });
    app.combatData.battleTimeSystem.elapsedSeconds = 6.99;
    system.tick();
    assert.equal(queries(), 0);
    app.combatData.battleTimeSystem.elapsedSeconds = 7;
    system.tick();
    assert.equal(queries(), 1);
    assert.equal(system.getSaveData().sources[0].remaining, 7);
    boxes._chunkRollMap.set('0,0', { x: 6000, y: 0 });
    boxes.locationRevision++;
    app.combatData.heroData.node.worldPosition.x = 100;
    app.combatData.battleTimeSystem.elapsedSeconds = 13.99;
    system.tick();
    assert.equal(queries(), 1);
    app.combatData.battleTimeSystem.elapsedSeconds = 14;
    system.tick();
    await flush();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].targets[0].x, 6000);
    app.combatData.battleTimeSystem.elapsedSeconds = 21;
    system.tick();
    await flush();
    assert.equal(requests.length, 2);
});

test('寻龙诀升级保留计时，扩大范围、缩短后续周期并增加最近宝箱数量', async () => {
    /** 正式定位环境 */
    const { app, boxes, system, requests } = createContext();
    /** 四级正式配置 */
    const skills = readConfig('treasureHunt');
    for (let level = 1; level <= 4; level++) {
        /** 当前等级的完整定位档 */
        const skill = skills[level];
        system.setSource('skill:108', { ...skill, cooldown: skill.cooldown[0], periodic: true });
        assert.equal(system.getSaveData().sources[0].remaining, 7);
    }
    boxes._chunkRollMap.set('0,0', { x: 8100, y: 0 });
    boxes._chunkRollMap.set('1,0', { x: 8000, y: 0 });
    boxes._chunkRollMap.set('2,0', { x: 7000, y: 0 });
    boxes._chunkRollMap.set('3,0', { x: 7500, y: 0 });
    app.combatData.battleTimeSystem.elapsedSeconds = 7;
    system.tick();
    await flush();
    assert.deepEqual(requests[0].targets.map(target => target.x), [7000, 7500]);
    assert.equal(requests[0].profile.maxBgScaleX, 0.7);
    assert.equal(system.getSaveData().sources[0].remaining, 5);
    system.setSource('skill:108', { ...skills[5], cooldown: skills[5].cooldown[0], periodic: true });
    app.combatData.battleTimeSystem.elapsedSeconds = 12;
    system.tick();
    await flush();
    assert.deepEqual(requests[1].targets.map(target => target.x), [7000, 7500, 8000]);
    boxes._chunkRollMap.set('4,0', { x: 11000, y: 0 });
    system.setSource('skill:108', { ...skills[6], cooldown: skills[6].cooldown[0], periodic: true });
    assert.equal(system.getSaveData().sources[0].profile.maxDistance, 12000);
});

test('精度随距离与弧线宽度连续变化，缩放0.3时偏差接近零', () => {
    data.validateTreasureLocationProfile(profile);
    /** 最近距离的精度 */
    const near = data.evaluateTreasureLocation(1000, profile);
    assert.equal(near.bgScaleX, 0.3);
    assert.ok(near.maxErrorDeg < 1);
    /** 上一个采样点的精度 */
    let previous = near;
    for (let distance = 1100; distance <= 5000; distance += 100) {
        /** 当前采样点 */
        const current = data.evaluateTreasureLocation(distance, profile);
        assert.ok(current.bgScaleX > previous.bgScaleX);
        assert.ok(current.maxErrorDeg > previous.maxErrorDeg);
        previous = current;
    }
    assert.equal(previous.bgScaleX, 1);
    assert.equal(previous.maxErrorDeg, 20);
    assert.throws(() => data.validateTreasureLocationProfile({ ...profile, maxDistance: 1000 }), /配置非法/);
    assert.throws(() => data.validateTreasureLocationProfile({ ...profile, maxTargets: 1.5 }), /配置非法/);
    assert.throws(() => data.validateTreasureLocationProfile({ ...profile, cooldown: Number.NaN }), /有限数值/);
});

test('查询覆盖已卸载地块，排除已开启、空地块与范围外目标，按距离截断', () => {
    /** 正式搜索环境 */
    const { boxes } = createContext();
    boxes._chunkRollMap.set('0,0', { x: 5000, y: 0 });
    boxes._chunkRollMap.set('1,0', { x: 5100, y: 0 });
    boxes._chunkRollMap.set('2,0', null);
    boxes._chunkRollMap.set('3,0', { x: 1, y: 0 });
    boxes._openedChunkSet.add('3,0');
    boxes._extraBoxMap.set(1, { chunkKey: '9,9', boxId: 1, position: { x: 300, y: 0 }, opened: false });
    boxes._extraBoxMap.set(2, { chunkKey: '9,9', boxId: 2, position: { x: 2, y: 0 }, opened: true });
    /** 复用候选缓存 */
    const targets = [];
    boxes.findLocationTargets(0, 0, 5000, 2, targets);
    assert.deepEqual(targets.map(target => target.x), [300, 5000]);
    boxes.findLocationTargets(0, 0, 5000, 1, targets);
    assert.equal(targets.length, 1);
    assert.equal(targets[0].extraBoxId, 1);
    boxes._extraBoxMap.get(1).opened = true;
    assert.equal(boxes.isLocationTargetAvailable(targets[0]), false);
});

test('开局3秒后无目标保持就绪，原地不重复遍历，接近目标当次移动立即提示', async () => {
    /** 正式系统环境 */
    const { app, boxes, system, requests, queries } = createContext();
    boxes._chunkRollMap.set('0,0', { x: 6000, y: 0 });
    system.setSource('item:20006', profile);
    app.combatData.battleTimeSystem.elapsedSeconds = 2.99;
    system.tick();
    assert.equal(queries(), 0);
    app.combatData.battleTimeSystem.elapsedSeconds = 3;
    system.tick();
    assert.equal(queries(), 1);
    assert.equal(requests.length, 0);
    system.tick();
    assert.equal(queries(), 1);
    app.combatData.heroData.node.worldPosition.x = 1000;
    system.tick();
    await flush();
    assert.equal(requests.length, 1);
    assert.equal(system.getSaveData().sources[0].remaining, 10);
    app.combatData.heroData.node.worldPosition.x = 1100;
    app.combatData.battleTimeSystem.elapsedSeconds = 12.99;
    system.tick();
    await flush();
    assert.equal(requests.length, 1);
    app.combatData.battleTimeSystem.elapsedSeconds = 13;
    system.tick();
    await flush();
    assert.equal(requests.length, 2);
});

test('就绪时新宝箱记录触发查询，暂停不触发，退出或移除来源取消加载中的请求', async () => {
    /** 正式系统环境 */
    const { app, boxes, system, requests } = createContext();
    system.setSource('skill:108', profile);
    app.combatData.battleTimeSystem.elapsedSeconds = 3;
    system.tick();
    boxes._chunkRollMap.set('0,0', { x: 100, y: 0 });
    boxes.locationRevision++;
    app.commonModel.gameStatus = false;
    system.tick();
    assert.equal(requests.length, 0);
    app.commonModel.gameStatus = true;
    /** 模拟加载跨帧后才确认请求有效性 */
    let resolveLoad;
    app.combatData.commonBattleHUD.showTreasureLocation = request => new Promise(resolve => {
        resolveLoad = () => resolve(request.isCurrent());
    });
    system.tick();
    system.removeSource('skill:108');
    resolveLoad();
    await flush();
    assert.equal(system.getSaveData().sources.length, 0);
    system.setSource('skill:108', profile);
    app.combatData.battleTimeSystem.elapsedSeconds = 6;
    system.tick();
    system.shutdown();
    resolveLoad();
    await flush();
    assert.equal(system.getSaveData().sources.length, 0);
});

test('无目标时按最近距离剪枝，持续移动也不逐帧遍历全部记录', async () => {
    /** 正式系统环境 */
    const { app, boxes, system, queries, requests } = createContext();
    boxes._chunkRollMap.set('10,0', { x: 10000, y: 0 });
    system.setSource('item:20006', profile);
    app.combatData.battleTimeSystem.elapsedSeconds = 3;
    system.tick();
    for (let x = 1; x < 5000; x += 10) {
        app.combatData.heroData.node.worldPosition.x = x;
        system.tick();
    }
    assert.equal(queries(), 1);
    app.combatData.heroData.node.worldPosition.x = 5000;
    system.tick();
    await flush();
    assert.equal(requests.length, 1);
});

test('多来源共用一次提示，范围外精度不借用，读档保留本局配置与剩余冷却', async () => {
    /** 正式系统环境 */
    const { app, boxes, system, requests } = createContext();
    boxes._chunkRollMap.set('0,0', { x: 3000, y: 0 });
    system.setSource('far', { ...profile, minBgScaleX: 1, maxBgScaleX: 1.5 });
    system.setSource('near', { ...profile, nearDistance: 100, maxDistance: 2000, minBgScaleX: 0.1, cooldown: 2 });
    app.combatData.battleTimeSystem.elapsedSeconds = 3;
    system.tick();
    await flush();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].profile.minBgScaleX, 1);
    assert.equal(system.getSaveData().sources.find(source => source.key === 'near').remaining, 0);
    system.mapToken = 'old-map-token';
    app.combatData.battleTimeSystem.elapsedSeconds = 7;
    /** 保存的本局配置与冷却 */
    const snapshot = system.getSaveData();
    /** 新建续局系统 */
    const restored = createContext();
    restored.system.restore(snapshot);
    restored.app.combatData.battleTimeSystem.elapsedSeconds = 7;
    restored.system.rebaseRestoredTime(7);
    assert.deepEqual(restored.system.getSaveData(), snapshot);
});

test('宝图重复使用正常扣库存但不叠加批次，保存失败回滚，旧局不消费新批次', () => {
    /** 用户方法直接使用正式实现 */
    const User = extractClass('assets/script/model/userModel.ts', ['useTreasureMap', 'acknowledgeTreasureMap'], {
        TREASURE_MAP_ITEM_ID: 20006, app: { notification: { emit() {} } }, AppEventType: {},
    });
    /** 受控用户库存与持久化边界 */
    const user = Object.assign(new User(), { _consumableCounts: { 20006: 3 }, _pendingTreasureMapToken: '', saveToLocalCache() {} });
    assert.equal(user.useTreasureMap(), true);
    /** 首次使用后待生效的批次 */
    const token = user._pendingTreasureMapToken;
    user.useTreasureMap();
    assert.equal(user._consumableCounts[20006], 1);
    assert.equal(user._pendingTreasureMapToken, token);
    user.acknowledgeTreasureMap('another-battle');
    assert.equal(user._pendingTreasureMapToken, token);
    user.saveToLocalCache = () => { throw new Error('保存失败'); };
    assert.throws(() => user.useTreasureMap(), /保存失败/);
    assert.equal(user._consumableCounts[20006], 1);
    assert.equal(user._pendingTreasureMapToken, token);
    user.saveToLocalCache = () => {};
    user.acknowledgeTreasureMap(token);
    user.useTreasureMap();
    assert.notEqual(user._pendingTreasureMapToken, token);
    user.acknowledgeTreasureMap(token);
    assert.notEqual(user._pendingTreasureMapToken, '');
});

test('横竖屏四边与角落按射线贴边，旋转后的弧线与图标均留在安全区', () => {
    /** 使用正式投影边界算法 */
    const Indicator = extractClass('assets/script/game/battle/ui/battleCommon/treasureLocationIndicator.ts', ['calculateEdge'], { UITransform: class {} });
    for (const [width, height] of [[750, 1334], [1334, 750], [640, 960]]) {
        for (const degrees of [0, 45, 90, 135, 180, 225, 270, 315]) {
            /** 当前屏幕容器 */
            const container = { width, height, anchorX: 0.5, anchorY: 0.5 };
            /** 动画根节点的原始非等比缩放 */
            const rootScale = { x: 0.9, y: 1.1 };
            /** 被测表现宿主 */
            const indicator = Object.assign(new Indicator(), {
                node: { parent: { getComponent: () => container }, setPosition() {} },
                _bg: { position: { x: 0, y: -20 }, scale: { x: 1.5, y: 1 }, getComponent: () => ({ width: 289, height: 139, anchorX: 0.5, anchorY: 1 }) },
                _icon: { position: { x: 0, y: -20 }, scale: { x: 1, y: 1 }, getComponent: () => ({ width: 100, height: 100 }) },
                _rootScale: rootScale, _safeMargin: 24,
                _edge: { set(x, y) { this.x = x; this.y = y; } }, _center: { set() {} },
            });
            /** 方向弧度 */
            const angle = degrees * Math.PI / 180;
            /** 当前资源旋转 */
            const rotation = angle - Math.PI / 2;
            indicator.calculateEdge(angle, rotation);
            assert.ok(Number.isFinite(indicator._edge.x) && Number.isFinite(indicator._edge.y));
            assert.ok(Math.abs(indicator._edge.x * Math.sin(angle) - indicator._edge.y * Math.cos(angle)) < 1e-8);
            for (let corner = 0; corner < 4; corner++) {
                /** 最终弧线角点横坐标 */
                const x = ((corner & 1) - 0.5) * 289 * 1.5 * rootScale.x;
                /** 最终弧线角点纵坐标 */
                const y = (-20 + ((corner >> 1) - 1) * 139) * rootScale.y;
                /** 世界投影后的角点横坐标 */
                const finalX = indicator._edge.x + x * Math.cos(rotation) - y * Math.sin(rotation);
                /** 世界投影后的角点纵坐标 */
                const finalY = indicator._edge.y + x * Math.sin(rotation) + y * Math.cos(rotation);
                assert.ok(finalX >= -width / 2 + 24 - 1e-8 && finalX <= width / 2 - 24 + 1e-8);
                assert.ok(finalY >= -height / 2 + 24 - 1e-8 && finalY <= height / 2 - 24 + 1e-8);
            }
        }
    }
});

test('背景宽度在开始前固定，只有root并行动画，透明度时间轴合计1.5秒', () => {
    /** Tween 构建记录 */
    const animations = [];
    /** 保留正式Tween调用结构的记录器 */
    const tween = target => {
        /** 当前缓动链 */
        const chain = { target, duration: 0, changes: [],
            to(seconds, values) { this.duration += seconds; this.changes.push(values); return this; },
            delay(seconds) { this.duration += seconds; return this; },
            parallel(...children) { this.children = children; return this; }, call() { return this; }, start() { return this; },
        };
        animations.push(chain);
        return chain;
    };
    /** 测试用复用向量 */
    const vector = () => ({ x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); }, clone() { return { ...this }; } });
    /** 相机转换边界，保留方向但不引入画布缩放 */
    const camera = { convertToUINode(source, _node, output) { output.set(source.x, source.y, 0); } };
    /** 玩家已离开触发位置，动画仍应使用请求中的位置快照 */
    const app = { combatData: { heroData: { node: { worldPosition: { x: 1000, y: 500, z: 0 }, getChildByName: () => ({ getComponent: () => camera }) } } } };
    /** 正式动画方法 */
    const Indicator = extractClass('assets/script/game/battle/ui/battleCommon/treasureLocationIndicator.ts', ['playTarget'], {
        app, Camera: class {}, UITransform: class {}, tween, evaluateTreasureLocation: data.evaluateTreasureLocation,
    });
    /** 动画与背景节点 */
    const indicator = Object.assign(new Indicator(), {
        _data: { profile, targets: [{ x: 1000, y: 0 }], playerX: 0, playerY: 0, isCurrent: () => true },
        node: { active: false }, _root: { setRotationFromEuler() {}, setPosition() {}, setScale() {} },
        _bg: { position: { y: -20 }, getComponent: () => ({ width: 289, height: 139 }), setScale(x, y, z) { this.scale = { x, y, z }; } },
        _icon: { setRotationFromEuler() {} }, _opacity: { opacity: 255 },
        _rootScale: { clone: () => ({ x: 1, y: 1, z: 1 }) }, _bgScale: { y: 0.9, z: 1 }, _iconAngle: 0,
        _world: vector(), _playerUi: vector(), _targetUi: vector(), _edge: vector(), _center: vector(),
        _moveDuration: 0.5, _holdDuration: 0.25, _breatheDuration: 0.25, _fadeDuration: 0.5,
        calculateEdge() {},
    });
    indicator.playTarget(indicator._data.targets[0]);
    assert.equal(indicator._playerUi.x, 0);
    assert.equal(indicator._playerUi.y, 0);
    assert.deepEqual(indicator._bg.scale, { x: 0.3, y: 0.9, z: 1 });
    assert.equal(animations.some(animation => animation.target === indicator._bg), false);
    /** root 的并行位移和缩放 */
    const rootAnimation = animations.find(animation => animation.children !== undefined);
    assert.deepEqual(rootAnimation.children.map(child => child.duration), [0.5, 0.5]);
    assert.equal(animations.find(animation => animation.target === indicator._opacity).duration, 1.5);
});

test('同批三个宝箱立即同时播放，后续触发复用实例并停止多余提示', async () => {
    /** 当前战斗状态 */
    const app = { commonModel: { gameStatus: true } };
    /** 直接执行正式界面的批量播放与停止逻辑 */
    const HUD = extractClass('assets/script/game/battle/ui/battleCommon/battleCommon.ts', ['showTreasureLocation', 'stopTreasureLocation'], { app });
    /** 记录各实例收到的目标 */
    const played = [];
    /** 模拟独立提示节点，播放时立即激活 */
    const createIndicator = () => ({ node: { active: false },
        play(_data, target) { this.node.active = true; played.push(target); },
        stop() { this.node.active = false; },
    });
    /** 首次加载完成的实例 */
    const first = createIndicator();
    /** 保留正式实例复用集合 */
    const hud = Object.assign(new HUD(), {
        node: { isValid: true }, _treasureLocations: [first], _treasureLocationTask: Promise.resolve(first),
        addTreasureLocation() { this._treasureLocations.push(createIndicator()); },
    });
    /** 同一批三个不同方位的目标 */
    const request = { profile, targets: [{ x: 1000, y: 0 }, { x: 0, y: 2000 }, { x: -3000, y: 0 }],
        playerX: 0, playerY: 0, isCurrent: () => true };
    assert.equal(await hud.showTreasureLocation(request), true);
    assert.deepEqual(played, request.targets);
    assert.equal(hud._treasureLocations.filter(indicator => indicator.node.active).length, 3);
    /** 保存本批实例，下一批应全部复用 */
    const instances = hud._treasureLocations.slice();
    await hud.showTreasureLocation(request);
    assert.deepEqual(hud._treasureLocations, instances);
    await hud.showTreasureLocation({ ...request, targets: request.targets.slice(0, 1) });
    assert.deepEqual(hud._treasureLocations.map(indicator => indicator.node.active), [true, false, false]);
    hud.stopTreasureLocation();
    assert.equal(hud._treasureLocations.some(indicator => indicator.node.active), false);
});
