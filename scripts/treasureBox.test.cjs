/** Node 测试入口与断言工具 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 正式源码加载与真实方法提取工具 */
const { load, extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式宝箱奖励算法 */
const { TreasureBoxRewardData, rollTreasureWeight } = load('assets/script/game/battle/systems/treasureBoxRewardData.ts');

/** 构建用于概率边界测试的正式奖励数据 */
function createRewardData(group = { rewardIds: [501, 1, 2], rewardWeights: [60, 30, 10], rewardNum: [30, 1, 1], equipmentQualityWeights: [65, 25, 10, 4, 1] }, boxWeights = 5) {
    /** 各品质装备测试配置 */
    const equipment = Object.fromEntries([1, 2, 3, 4, 5].map(grade => [String(100 + grade), { grade }]));
    return new TreasureBoxRewardData({ boxWeights, dropGroupId: 1 }, { '1': group }, equipment, id => assert.equal(id, 501));
}

test('宝箱概率使用百分比，0不生成、100必生成，5%的边界正确', () => {
    /** 当前关卡奖励数据 */
    const data = createRewardData();
    assert.equal(data.shouldSpawn(() => 0.04999), true);
    assert.equal(data.shouldSpawn(() => 0.05), false);
    assert.equal(createRewardData(undefined, 0).shouldSpawn(() => 0), false);
    assert.equal(createRewardData(undefined, 100).shouldSpawn(() => 0.99999), true);
    assert.throws(() => createRewardData(undefined, 101), /概率/);
});

test('奖励类型按相对权重抽取，装备再次抽品质和同品质装备', () => {
    /** 当前关卡奖励数据 */
    const data = createRewardData();
    assert.deepEqual(data.rollReward(() => 0.59), [{ kind: 'item', itemId: 501, count: 30 }]);
    assert.deepEqual(data.rollReward(() => 0.6), [{ kind: 'entry', count: 1 }]);
    /** 两层抽奖与装备候选抽取的固定随机序列 */
    const rolls = [0.9, 0.99999, 0];
    assert.deepEqual(data.rollReward(() => rolls.shift()), [{ kind: 'equipment', equipmentId: 105 }]);
    assert.equal(rollTreasureWeight([0, 10, 0, 90], () => 0), 1);
    assert.equal(rollTreasureWeight([0, 10, 0, 90], () => 0.1), 3);
});

test('第五关必出装备复用正式品质配置，并随机选择同品质装备', () => {
    /** 正式第五关地图、奖励组与装备配置 */
    const map = readConfig('mapData')[5];
    const equipment = readConfig('equipmentData');
    const data = new TreasureBoxRewardData(map, readConfig('globalDropData'), equipment, () => {});
    /** 分别覆盖灰色、绿色及同品质不同装备的随机边界 */
    const rewards = [];
    for (const [qualityRoll, itemRoll, grade] of [[0, 0, 1], [0.99499, 0.99999, 1], [0.99999, 0, 2]]) {
        /** 每件装备先抽品质再抽具体装备 */
        const rolls = [qualityRoll, itemRoll];
        /** 正式装备抽取结果 */
        const reward = data.rollEquipmentReward(() => rolls.shift());
        assert.equal(reward.kind, 'equipment');
        assert.equal(equipment[reward.equipmentId].grade, grade);
        assert.notEqual(equipment[reward.equipmentId].systemOnly, true);
        assert.equal(rolls.length, 0);
        rewards.push(reward);
    }
    assert.notEqual(rewards[0].equipmentId, rewards[1].equipmentId);
});

test('装备数量为2时，每件重新抽品质和装备，金币数量直接保留', () => {
    /** 同一次开箱抽两件装备的正式配置 */
    const data = createRewardData({ rewardIds: [501, 1, 2], rewardWeights: [60, 30, 10], rewardNum: [30, 2, 2], equipmentQualityWeights: [65, 25, 10, 4, 1] });
    assert.deepEqual(data.rollReward(() => 0), [{ kind: 'item', itemId: 501, count: 30 }]);
    assert.deepEqual(data.rollReward(() => 0.7), [{ kind: 'entry', count: 2 }]);
    /** 类型只抽一次，两件装备使用各自的品质与装备随机数 */
    const rolls = [0.95, 0, 0, 0.99999, 0];
    assert.deepEqual(data.rollReward(() => rolls.shift()), [{ kind: 'equipment', equipmentId: 101 }, { kind: 'equipment', equipmentId: 105 }]);
    assert.equal(rolls.length, 0);
});

test('Boss 宝箱排除词条后按剩余相对权重抽取，普通宝箱仍可抽词条', () => {
    /** 金币、词条和装备的原始权重为60、30和10 */
    const data = createRewardData();
    assert.deepEqual(data.rollReward(() => 0.6), [{ kind: 'entry', count: 1 }]);
    assert.deepEqual(data.rollReward(() => 0.6, false, true), [{ kind: 'item', itemId: 501, count: 30 }]);
    assert.deepEqual(data.rollReward(() => 6 / 7 - 0.00001, false, true), [{ kind: 'item', itemId: 501, count: 30 }]);
    /** 剩余70权重中装备占10，抽中后仍独立抽品质和装备 */
    const rolls = [6 / 7, 0, 0];
    assert.deepEqual(data.rollReward(() => rolls.shift(), false, true), [{ kind: 'equipment', equipmentId: 101 }]);
    assert.equal(rolls.length, 0);
    /** 仅含词条的错误 Boss 奖励池应显式报错 */
    const entryOnly = createRewardData({ rewardIds: [1], rewardWeights: [100], rewardNum: [1], equipmentQualityWeights: [] });
    assert.throws(() => entryOnly.rollReward(() => 0, false, true), /bossRewardWeights/);
});

test('起始宝箱仅在金币和词条之间按原权重随机，数量沿用配置', () => {
    /** 同时包含装备、经验和宝箱奖励的配置 */
    const data = new TreasureBoxRewardData({ boxWeights: 0, dropGroupId: 1 }, { '1': {
        rewardIds: [501, 1, 2, 502, 506], rewardWeights: [60, 30, 1000, 1000, 1000],
        rewardNum: [80, 2, 1, 1, 1], equipmentQualityWeights: [1, 0, 0, 0, 0],
    } }, { '101': { grade: 1 } }, () => {});
    assert.deepEqual(data.rollReward(() => 0, true), [{ kind: 'item', itemId: 501, count: 80 }]);
    assert.deepEqual(data.rollReward(() => 0.66666, true), [{ kind: 'item', itemId: 501, count: 80 }]);
    assert.deepEqual(data.rollReward(() => 2 / 3, true), [{ kind: 'entry', count: 2 }]);
    assert.deepEqual(data.rollReward(() => 0.99999, true), [{ kind: 'entry', count: 2 }]);
    assert.deepEqual(data.rollReward(() => 0.99999), [{ kind: 'item', itemId: 506, count: 1 }]);
});

test('奖励数量缺失、长度不一致、零或小数均显式报错', () => {
    for (const rewardNum of [undefined, [], [0], [1.5], [-1], [2147483648]]) {
        assert.throws(() => createRewardData({ rewardIds: [1], rewardWeights: [1], rewardNum, equipmentQualityWeights: [] }), /奖励数量/);
    }
});

test('错误奖励配置显式报错，预留编号只能以零权重占位', () => {
    assert.throws(() => createRewardData({ rewardIds: [5], rewardWeights: [1], rewardNum: [1], equipmentQualityWeights: [] }), /预留奖励/);
    assert.throws(() => createRewardData({ rewardIds: [1], rewardWeights: [0], rewardNum: [1], equipmentQualityWeights: [] }), /权重/);
    assert.throws(() => createRewardData({ rewardIds: [1], rewardWeights: [1, 1], rewardNum: [1], equipmentQualityWeights: [] }), /数量/);
    assert.throws(() => createRewardData({ rewardIds: [2], rewardWeights: [1], rewardNum: [1], equipmentQualityWeights: [1] }), /一到五/);
    assert.deepEqual(createRewardData({ rewardIds: [1, 3], rewardWeights: [100, 0], rewardNum: [1, 1], equipmentQualityWeights: [] }).rollReward(() => 0.9), [{ kind: 'entry', count: 1 }]);
});

test('正式关卡配置均可构建宝箱奖励，引用物品和装备有效', () => {
    /** 运行时配置表 */
    const maps = readConfig('mapData');
    const groups = readConfig('globalDropData');
    const items = { ...readConfig('dropItemData'), ...readConfig('consumableData') };
    const equipment = readConfig('equipmentData');
    for (const map of Object.values(maps)) {
        /** 当前关卡经过完整校验的奖励数据 */
        const data = new TreasureBoxRewardData(map, groups, equipment, id => assert.ok(items[String(id)]));
        assert.equal(data.boxWeights, map.bigLevel === 0 ? 0 : 20);
        assert.equal(data.getEquipmentIds().length > 0, true);
        /** 均匀覆盖正式奖励池的随机区间，Boss 宝箱不产生词条或空奖励 */
        for (let sample = 0; sample < 100; sample++) {
            /** 本次抽样的 Boss 宝箱奖励 */
            const rewards = data.rollReward(() => (sample + 0.5) / 100, false, true);
            assert.ok(rewards.length > 0);
            assert.ok(rewards.every(reward => reward.kind !== 'entry'));
        }
    }
});

/** 宝箱系统方法测试所需的最小应用依赖 */
const app = {
    gameRulesConfig: readConfig('gameRules')[1],
    combatData: { worldRoot: { entityRoot: {} }, battleSpatialHashSystem: { register() {}, unregister() {} } },
    objectPoolManager: {}, notification: { emit() {} },
    taskSystem: { recordTaskProgressByAdd() {} },
};
/** 测试用坐标类型 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    static squaredDistance(a, b) { return (a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2; }
}
/** 正式宝箱系统中负责地块与拾取的真实方法 */
const BoxMethods = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['onChunkGenerated', 'onChunkUnloading', 'pickupBox', 'unregisterBox', 'tryPickupNearby', 'spawnBox', 'removeChunkBox', 'spawnByGm', 'addExtraBoxRecord'], {
    BattleMode: { NORMAL: 'normal' },
    app, Vec3, TREASURE_BOX_POOL_KEY: 'treasureBox', BattleSpatialHashChannel: { TREASURE_BOX: 'treasureBox' }, AppEventType: { TRIGGER_REWARD_THREE_EVENT: 'entryReward' },
});

/** 准备地块生命周期验证载体 */
function createBoxSystem(shouldSpawn = true) {
    /** 正式方法载体与抽取次数 */
    const system = new BoxMethods();
    const calls = { rolls: 0, pickups: 0, entries: 0, spawns: 0 };
    Object.assign(system, {
        _startingChunkKey: '0,0',
        _chunkRollMap: new Map(), _openedChunkSet: new Set(), _boxByChunkInstance: new Map(), _runtimeByBox: new Map(), _candidateBoxes: [], _nextBoxId: 1,
        _extraBoxMap: new Map(), _extraBoxesByChunk: new Map(), _activeExtraBoxIds: new Set(), _nextExtraBoxId: 1, _targetLootByBoxId: new Map(),
        _rewardData: { shouldSpawn() { calls.rolls++; return shouldSpawn; }, rollReward() { return [{ kind: 'entry', count: 1 }]; } },
        findSpawnPosition() { return new Vec3(0, 0, 0); },
    });
    app.notification.emit = () => calls.entries++;
    app.objectPoolManager.spawnImmediately = (key, parent, data) => {
        calls.spawns++;
        /** 模拟地面组件，业务回调使用正式系统方法 */
        const box = { pickup() { calls.pickups++; this.opened = data.onPickup(this); }, recycleSelf() { data.onRecycle(this); } };
        return { box };
    };
    app.objectPoolManager.getCachedScript = node => node.box;
    return { system, calls };
}

test('同局地块重载不重复抽概率，已开启地块不再生成宝箱', () => {
    /** 当前地块测试系统 */
    const { system, calls } = createBoxSystem();
    system.onChunkGenerated({ x: 1, y: 0 }, 1);
    system.onChunkUnloading(1);
    system.onChunkGenerated({ x: 1, y: 0 }, 2);
    assert.equal(calls.rolls, 1);
    assert.equal(calls.spawns, 2);
    /** 当前宝箱和动画完成回调 */
    const box = system._boxByChunkInstance.get(2).values().next().value;
    const finished = system.pickupBox(box);
    assert.equal(calls.entries, 0);
    box.recycleSelf();
    finished();
    assert.equal(calls.entries, 1);
    system.onChunkGenerated({ x: 1, y: 0 }, 3);
    assert.equal(calls.spawns, 2);
    assert.equal(system._runtimeByBox.size, 0);
});

test('起始地块跳过零概率固定生成一个宝箱，重载保留且开启后不再生成', () => {
    /** 地块概率为零的新局 */
    const { system, calls } = createBoxSystem(false);
    system.onChunkGenerated({ x: 0, y: 0 }, 1);
    assert.equal(calls.rolls, 0);
    assert.equal(calls.spawns, 1);
    assert.equal(system._boxByChunkInstance.get(1).size, 1);
    system.onChunkUnloading(1);
    system.onChunkGenerated({ x: 0, y: 0 }, 2);
    assert.equal(calls.rolls, 0);
    assert.equal(calls.spawns, 2);
    /** 记录固定宝箱、同地块追加宝箱和其他地块的奖励池选择 */
    const rewardModes = [];
    system._rewardData.rollReward = (random, isStartingBox) => {
        rewardModes.push(isStartingBox);
        return [{ kind: 'entry', count: 1 }];
    };
    system.pickupBox(system._boxByChunkInstance.get(2).values().next().value)();
    system.onChunkUnloading(2);
    system.onChunkGenerated({ x: 0, y: 0 }, 3);
    assert.equal(calls.spawns, 2);
    system.addExtraBoxRecord({ boxId: 1, chunkKey: '0,0', position: { x: 10, y: 0, z: 0 }, opened: false });
    system.pickupBox(system.spawnBox('0,0', 3, new Vec3(10, 0), 1))();
    system.pickupBox(system.spawnBox('1,0', 4, new Vec3(100, 0)))();
    assert.deepEqual(rewardModes, [true, false, false]);
});

test('词条数量为2时，开箱完成后向现有选择队列通知两次', () => {
    /** 词条奖励数量为两次的宝箱 */
    const { system, calls } = createBoxSystem();
    system._rewardData.rollReward = () => [{ kind: 'entry', count: 2 }];
    system.onChunkGenerated({ x: 0, y: 0 }, 1);
    const finished = system.pickupBox(system._boxByChunkInstance.get(1).values().next().value);
    assert.equal(calls.entries, 0);
    finished();
    assert.equal(calls.entries, 2);
});

test('只有 Boss 死亡掉落的宝箱启用排除词条，精英掉落仍用普通池', () => {
    /** 含两种怪物掉落宝箱的系统 */
    const { system } = createBoxSystem();
    /** 记录实际传给奖励算法的宝箱类型 */
    const modes = [];
    system._pendingBossBoxRewards = 0;
    system._rewardData.rollReward = (random, isStartingBox, isBossBox) => {
        modes.push([isStartingBox, isBossBox]);
        return [];
    };
    system.addExtraBoxRecord({ boxId: 1, chunkKey: '0,0', position: { x: 0, y: 0, z: 0 }, opened: false, isBossDrop: true });
    system.addExtraBoxRecord({ boxId: 2, chunkKey: '0,0', position: { x: 0, y: 0, z: 0 }, opened: false, isBossDrop: false });
    system.pickupBox(system.spawnBox('0,0', 1, new Vec3(), 1));
    system.pickupBox(system.spawnBox('0,0', 1, new Vec3(), 2));
    assert.deepEqual(modes, [[false, true], [false, false]]);
});

test('非原点出生地块必出限定奖励宝箱，原点恢复普通概率', () => {
    /** 零概率地图中，本局出生地块位于远处 */
    const { system, calls } = createBoxSystem(false);
    system._startingChunkKey = '-8,6';
    system.onChunkGenerated({ x: 0, y: 0 }, 1);
    assert.equal(calls.spawns, 0);
    system.onChunkGenerated({ x: -8, y: 6 }, 2);
    assert.equal(calls.spawns, 1);
    assert.equal(calls.rolls, 1);
    system._rewardData.rollReward = (random, isStartingBox) => {
        assert.equal(isStartingBox, true);
        return [{ kind: 'entry', count: 1 }];
    };
    system.pickupBox(system._boxByChunkInstance.get(2).values().next().value)();
    system.onChunkUnloading(2);
    system.onChunkGenerated({ x: -8, y: 6 }, 3);
    assert.equal(calls.spawns, 1);
});

test('未抽中宝箱的地块重载后不会再次抽取，近身拾取边界为配置的75', () => {
    /** 未命中宝箱概率的地块 */
    const absent = createBoxSystem(false);
    absent.system.onChunkGenerated({ x: 1, y: 0 }, 1);
    absent.system.onChunkGenerated({ x: 1, y: 0 }, 2);
    assert.equal(absent.calls.rolls, 1);
    assert.equal(absent.calls.spawns, 0);
    /** 可以拾取宝箱的地块 */
    const present = createBoxSystem();
    present.system.onChunkGenerated({ x: 0, y: 0 }, 1);
    app.combatData.battleSpatialHashSystem.queryWorldBounds = (channel, minX, minY, maxX, maxY, output) => {
        output.length = 0;
        output.push(...present.system._runtimeByBox.values());
    };
    present.system.tryPickupNearby(new Vec3(75.1, 0));
    assert.equal(present.calls.pickups, 0);
    present.system.tryPickupNearby(new Vec3(75, 0));
    assert.equal(present.calls.pickups, 1);
});

test('GM当前每个地块追加一个宝箱，后续新地块跳过概率，重复追加全部可卸载', () => {
    /** 原配置不会生成宝箱的战斗 */
    const { system, calls } = createBoxSystem(false);
    system._streamingWorld = {
        completePendingGenerationByGm() {},
        forEachLoadedChunk(callback) { callback({ x: 0, y: 0 }, 1); callback({ x: 1, y: 0 }, 2); },
    };
    system.onChunkGenerated({ x: 0, y: 0 }, 1);
    assert.equal(calls.rolls, 0);
    system.spawnByGm();
    assert.equal(calls.spawns, 3);
    system.onChunkGenerated({ x: 2, y: 0 }, 3);
    assert.equal(calls.spawns, 4);
    assert.equal(calls.rolls, 0);
    system.spawnByGm();
    assert.equal(calls.spawns, 6);
    assert.equal(system._boxByChunkInstance.get(1).size, 3);
    system.onChunkUnloading(1);
    assert.equal(system._boxByChunkInstance.has(1), false);
    assert.equal(system._runtimeByBox.size, 3);
    system._isShutdown = true;
    assert.throws(() => system.spawnByGm(), /战斗已关闭/);
    /** 重新开局使用原概率，不继承GM状态 */
    const fresh = createBoxSystem(false);
    fresh.system.onChunkGenerated({ x: 1, y: 0 }, 1);
    assert.equal(fresh.calls.spawns, 0);
});

test('GM宝箱按钮触发刷新后关闭窗口，预制体只在layout_6中注册唯一按钮名', () => {
    /** 实际按钮响应方法 */
    const GmMethods = extractClass('assets/script/game/window/gmWindow.ts', ['onClickSpawnTreasureBoxes'], { app });
    const gm = new GmMethods();
    /** 调用顺序必须先生成，再关闭并恢复战斗 */
    const calls = [];
    app.combatData.dropRegistrySystem = { spawnTreasureBoxesByGm() { calls.push('spawn'); } };
    gm.closeGmWindow = () => calls.push('close');
    gm.onClickSpawnTreasureBoxes();
    assert.deepEqual(calls, ['spawn', 'close']);
    /** 读取真实GM预制体，确保按钮位于正确分组 */
    const fs = require('node:fs');
    const path = require('node:path');
    const prefab = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/resources/prefab/window/gmWindow.prefab'), 'utf8'));
    const buttons = prefab.filter(item => item._name === 'btn_spawnTreasureBoxes');
    assert.equal(buttons.length, 1);
    assert.equal(prefab[buttons[0]._parent.__id__]._name, 'layout_6');
});

/** 使用正式装备掉落拾取方法进行发放时机测试 */
const RegistryMethods = extractClass('assets/script/game/battle/systems/dropRegistrySystem.ts', ['pickupDrop'], { app, AppEventType: { HERO_PICKUP_ITEM_EVENT: 'pickupItem' } });
test('装备只在拾取飞行完成后入库，结束后完成掉落回收', () => {
    /** 当前装备拾取调用次数 */
    const calls = { grants: 0, finished: 0, recycled: 0 };
    const registry = new RegistryMethods();
    registry._activePickupCount = 0;
    registry.unregisterDrop = () => {};
    registry.finishDropPickup = () => calls.finished++;
    app.userModel = { equipment: { addItem(id, count) { assert.equal(id, 101); assert.equal(count, 1); calls.grants++; return [{ uid: 1, itemId: id, enhanceLevel: 1 }]; } } };
    app.combatData.addBattleEquipment = (id, count) => app.userModel.equipment.addItem(id, count);
    app.combatData.commonBattleHUD = { showEquipmentPickupNotice(items) { assert.equal(items[0].itemId, 101); } };
    /** 模拟飞行结束事件 */
    let apply;
    let finish;
    const runtime = { dropId: 1, count: 1, dropItem: { equipmentItemId: 101, playPickupAnimation(hero, pickupCallback, finishedCallback) { apply = pickupCallback; finish = finishedCallback; }, recycleSelf() { calls.recycled++; } } };
    registry.pickupDrop(runtime, {});
    assert.equal(calls.grants, 0);
    apply();
    finish();
    assert.deepEqual(calls, { grants: 1, finished: 1, recycled: 1 });
});

test('开箱切换图片并使用0.3秒缓动，复用时恢复关闭状态', () => {
    app.audioMgr = { playTreasureBoxClip() {} };
    /** 缓动参数与完成事件缓存 */
    const calls = { stopped: 0, paused: 0, finished: 0 };
    const Tween = { stopAllByTarget() { calls.stopped++; }, pauseAllByTarget() { calls.paused++; }, resumeAllByTarget() {} };
    /** 测试中仅记录真实方法提交给引擎的动画参数 */
    const animation = { to(duration, properties, options) { Object.assign(calls, { duration, properties, options }); return this; }, call(callback) { calls.callback = callback; return this; }, start() {} };
    const AnimationMethods = extractClass('assets/script/game/battle/common/treasureBox.ts', ['resetClosedState', 'playOpenAnimation', 'onGamePause', 'onGameStart'], {
        app, Tween, tween: () => animation, BOX_OPEN_DURATION: 0.3, AppEventType: { GAME_PAUSE: 'pause', GAME_START: 'start' },
    });
    /** 当前宝箱表现与节点缩放 */
    const instance = new AnimationMethods();
    Object.assign(instance, { views: { img_1: { active: false }, img_2: { active: true } }, _closedScale: new Vec3(1, 1, 1), _openedScale: new Vec3(), node: { setScale(value) { this.scale = value; } } });
    app.notification.on = () => {};
    app.notification.off = () => {};
    app.commonModel = { gameStatus: false };
    instance.resetClosedState();
    assert.equal(instance.views.img_1.active, true);
    assert.equal(instance.views.img_2.active, false);
    assert.equal(instance.node.scale.x, 1);
    instance.playOpenAnimation(() => calls.finished++);
    assert.equal(instance.views.img_1.active, false);
    assert.equal(instance.views.img_2.active, true);
    assert.equal(calls.duration, 0.3);
    assert.equal(calls.options.easing, 'backInOut');
    assert.equal(calls.properties.scale.x, 0);
    assert.equal(calls.paused, 1);
    assert.equal(calls.finished, 0);
    calls.callback();
    assert.equal(calls.finished, 1);
    instance.resetClosedState();
    assert.equal(instance.node.scale.x, 1);
    assert.equal(instance.views.img_2.active, false);
});

test('地形完成后通知一次，卸载宽限期结束后才回收宝箱', () => {
    /** 流送世界实际回调方法 */
    const WorldMethods = extractClass('assets/script/game/battle/systems/mapGeneration/chunkStreamingWorld.ts', ['processGenerationItem', 'processUnloadItem'], { getChunkKey: (x, y) => `${x},${y}` });
    const world = new WorldMethods();
    /** 模拟跨帧地形生成与回收过程 */
    const calls = { generated: 0, unloading: 0, generationItems: 0, clearItems: 0 };
    const chunk = { coordinate: { x: 0, y: 0 }, instanceId: 7, unloadRemainingTime: 3, unloadStarted: false, generator: { processGenerationItem() { return ++calls.generationItems === 2; }, processClearItem() { return ++calls.clearItems === 2; } } };
    Object.assign(world, { _generationQueue: [chunk], _unloadQueue: [chunk], _unloadingChunkMap: new Map([['0,0', chunk]]), _requiredChunkMap: new Map(), _config: { onChunkGenerated() { calls.generated++; }, onChunkUnloading(id) { assert.equal(id, 7); calls.unloading++; }, recyclePooledNode() {} } });
    world.processGenerationItem();
    assert.equal(calls.generated, 0);
    world.processGenerationItem();
    assert.equal(calls.generated, 1);
    assert.equal(chunk.generationComplete, true);
    assert.equal(world.processUnloadItem(), false);
    assert.equal(calls.unloading, 0);
    chunk.unloadRemainingTime = 0;
    world.processUnloadItem();
    world.processUnloadItem();
    assert.equal(calls.unloading, 1);
    assert.equal(world._unloadQueue.length, 0);
});

test('宝箱奖励生成使用普通散落参数与光柱，异步退出后回收掉落', async () => {
    /** 真实奖励掉落生成方法 */
    const RewardMethods = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['spawnRewardDrop'], { app, Vec3, TREASURE_EQUIPMENT_DROP_POOL_KEY: 'treasureEquipmentDrop', getDropItemPoolKey: () => 'dropItem' });
    Vec3.prototype.clone = function () { return new Vec3(this.x, this.y, this.z); };
    const system = new RewardMethods();
    system._equipmentSpriteMap = new Map([[101, 'icon']]);
    system._isShutdown = false;
    /** 掉落请求与异步完成入口 */
    let generatedData;
    let resolveSpawn;
    let recycled = 0;
    app.objectPoolManager.spawnAndInit = (key, data) => { assert.equal(key, 'treasureEquipmentDrop'); generatedData = data; return new Promise(resolve => { resolveSpawn = resolve; }); };
    app.objectPoolManager.getCachedScript = () => ({ recycleSelf() { recycled++; } });
    const task = system.spawnRewardDrop({ kind: 'equipment', equipmentId: 101 }, new Vec3(10, 20));
    /** 光效由正式掉落组件按物品类型统一决定 */
    const Drop = extractClass('assets/script/game/battle/common/dropItem.ts', ['initDropAppearance'], { TREASURE_EQUIPMENT_DROP_POOL_KEY: 'treasureEquipmentDrop' });
    /** 隔离图片节点，验证装备奖励实际开启光效 */
    const drop = Object.assign(new Drop(), { ensureItemSprite: () => ({}), resetChildLocalPosition() {} });
    drop.initDropAppearance(generatedData);
    assert.equal(drop._showGoldLine, true);
    assert.equal(generatedData.isBossDrop, false);
    assert.equal(generatedData.autoRecycleDelaySec, 0);
    assert.equal(generatedData.countsTowardGlobalActiveLimit, false);
    assert.equal(generatedData.equipmentReward.spriteFrame, 'icon');
    /** 随机散落距离应与普通怪物的28至98一致 */
    const distance = Math.sqrt(Vec3.squaredDistance(generatedData.spawnWorldPosition, generatedData.targetWorldPosition));
    assert.ok(distance >= 28 && distance <= 98);
    system._isShutdown = true;
    resolveSpawn({ isValid: true });
    await task;
    assert.equal(recycled, 1);
});

test('金币30作为一个带数量的地面掉落生成，拾取结束时结算30次', async () => {
    /** 真实金币掉落与拾取入口 */
    const RewardMethods = extractClass('assets/script/game/battle/systems/treasureBoxSystem.ts', ['spawnRewardDrop'], { app, Vec3, getDropItemPoolKey: () => 'dropItem' });
    const system = new RewardMethods();
    system._isShutdown = false;
    /** 出生参数与金币效果调用次数 */
    let data;
    let apply;
    let grants = 0;
    app.itemRuntimeData = { getItemRuntime() { return { key: 'gold', itemType: 'currency' }; } };
    app.objectPoolManager.spawnAndInit = async (key, initData) => { assert.equal(key, 'dropItem'); data = initData; return { isValid: true }; };
    await system.spawnRewardDrop({ kind: 'item', itemId: 501, count: 30 }, new Vec3());
    assert.equal(data.count, 30);
    const registry = new RegistryMethods();
    Object.assign(registry, { _activePickupCount: 0, _heroWorldPosition: new Vec3(), unregisterDrop() {}, isExpDrop() { return false; }, finishDropPickup() {} });
    app.notification.emit = () => {};
    app.taskSystem = { recordTaskProgressByAdd(type, key, count) { assert.equal(count, 30); } };
    app.combatData.unitRegistrySystem = { getUnitWorldPositionByNode() {} };
    app.combatData.battleItemSystem = { applyItemRuntime(row, target, multiplier, count) { assert.equal(row.key, 'gold'); grants += count; } };
    registry.pickupDrop({ dropId: 1, itemId: data.itemId, count: data.count, experienceMultiplier: 1, dropItem: { equipmentItemId: 0, isSpecialHealDrop: false, playPickupAnimation(hero, callback) { apply = callback; } } }, {});
    assert.equal(grants, 30);
    apply();
    assert.equal(grants, 30);
});
