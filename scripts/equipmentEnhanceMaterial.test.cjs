/** 测试入口 */
const test = require('node:test');
/** 行为断言 */
const assert = require('node:assert/strict');
/** 正式源码与配置 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 提取正式用户与界面方法，避免依赖引擎启动 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 装备实例服务 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 强化规则整理器 */
const { EquipmentGrowthData } = loadSource('assets/script/cfg/equipmentGrowthData.ts');
/** 正式事件定义 */
const { AppEventType } = loadSource('assets/script/appEventType.ts');

/** 使用正式配置建立强化规则 */
async function createGrowth(overrides = {}) {
    /** 本次测试的配置读取入口 */
    const config = { ensureLoaded: async () => {}, getTable: name => Object.hasOwn(overrides, name) ? overrides[name] : readConfig(name) };
    /** 本次测试的配置整理器 */
    const growth = new EquipmentGrowthData(config);
    await growth.ensureInitialized();
    return growth;
}

/** 使用正式扣费、库存和装备逻辑建立独立用户 */
async function createUser(level = 5, itemId = 605) {
    /** 已提交的用户快照 */
    const saves = [];
    /** 已发布的事件 */
    const events = [];
    /** 已记录的强化任务 */
    const tasks = [];
    /** 强化依赖入口 */
    const app = {
        equipmentGrowthData: await createGrowth(),
        notification: { emit: event => events.push(event) },
        taskSystem: { recordTaskProgressByAdd: (...args) => tasks.push(args) },
    };
    /** 正式用户强化方法 */
    const User = extractClass('assets/script/model/userModel.ts', [
        'getEnhanceMaterialCount', 'getEquipmentEnhanceCosts', 'enhanceEquipment', 'cloneConsumableCounts',
    ], { app, AppEventType });
    /** 当前独立测试用户 */
    const user = new User();
    user._gold = 100000;
    user._consumableCounts = Object.assign(Object.create(null), { 20004: 10 });
    user.reportIaaItemChange = () => {};
    user.saveToLocalCache = () => saves.push({
        equipment: user.equipment.snapshot(), gold: user._gold, consumableCounts: { ...user._consumableCounts },
    });
    user.equipment = new EquipmentData(() => readConfig('equipmentData'), () => {
        user.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }, grade => app.equipmentGrowthData.getGrowth(grade), calculatePower);
    user.equipment.restore({ version: 2, nextUid: 2, warehouse: [{ uid: 1, itemId, enhanceLevel: level }], heroes: {} });
    return { user, app, saves, events, tasks };
}

test('按目标等级减五计算材料，四舍五入，门槛前不消耗；覆盖全套对照值', async () => {
    /** 正式材料规则 */
    const growth = await createGrowth();
    assert.deepEqual(growth.getEnhanceMaterialCosts(1), []);
    assert.deepEqual(growth.getEnhanceMaterialCosts(5), []);
    for (const [level, count] of [[6, 1], [7, 1], [8, 1], [10, 1], [15, 2], [20, 4], [25, 6], [30, 9], [40, 16], [50, 25], [60, 36]]) {
        assert.deepEqual(growth.getEnhanceMaterialCosts(level), [{ itemId: 20004, count }]);
    }
    assert.throws(() => growth.getEnhanceMaterialCosts(NaN), /目标等级非法/);
    assert.throws(() => growth.getEnhanceMaterialCosts(0), /目标等级非法/);
});

test('非法材料引用、错误类型、重复材料、缺失规则和非法系数在初始化时明确报错', async () => {
    /** 正式单条材料规则 */
    const rule = readConfig('equipmentEnhanceMaterialData')['1'];
    for (const table of [
        {}, { 1: { ...rule, itemId: 99999 } }, { 1: { ...rule, itemId: 20001 } },
        { 1: rule, 2: rule }, { 1: { ...rule, startLevel: 1 } },
        { 1: { ...rule, quadraticRate: -1 } }, { 1: { ...rule, linearRate: NaN } },
    ]) {
        await assert.rejects(createGrowth({ equipmentEnhanceMaterialData: table }), /强化材料规则/);
    }
});

test('金币和朱砂与装备等级仅保存一次；材料扣光后旧存档入口可正常恢复', async () => {
    /** 本次事务测试用户 */
    const { user, saves, events, tasks } = await createUser();
    user._consumableCounts[20004] = 1;
    /** 强化前预览的金币成本 */
    const goldCost = user.getEquipmentEnhanceCosts(1)[0].count;
    assert.equal(user.enhanceEquipment(1), 'SUCCESS');
    assert.equal(user.equipment.getInstance(1).enhanceLevel, 6);
    assert.equal(user._gold, 100000 - goldCost);
    assert.equal(user.getEnhanceMaterialCount(20004), 0);
    assert.equal(Object.hasOwn(user._consumableCounts, 20004), false);
    assert.equal(saves.length, 1);
    assert.equal(saves[0].equipment.warehouse[0].enhanceLevel, 6);
    assert.equal(saves[0].gold, user._gold);
    assert.deepEqual(saves[0].consumableCounts, {});
    assert.deepEqual(events, [AppEventType.UPDATE_HERO_PROFILE_EVENT, AppEventType.GAME_UPDATE_GOLD]);
    assert.deepEqual(tasks, [['equipEnhance', 'all', 1]]);
    /** 使用相同正式恢复入口的另一个用户 */
    const restored = (await createUser()).user;
    restored._consumableCounts = restored.cloneConsumableCounts(saves[0].consumableCounts);
    restored.equipment.restore(saves[0].equipment);
    assert.equal(restored.getEnhanceMaterialCount(20004), 0);
    assert.equal(restored.equipment.getInstance(1).enhanceLevel, 6);
    assert.deepEqual(restored.cloneConsumableCounts(undefined), Object.create(null));
});

test('金币不足、材料不足和满级均不扣费、不保存、不增加强化任务', async () => {
    for (const mode of ['gold', 'material', 'max']) {
        /** 当前失败场景 */
        const { user, saves, events, tasks } = await createUser(mode === 'max' ? 10 : 5);
        if (mode === 'gold') user._gold = 0;
        if (mode === 'material') delete user._consumableCounts[20004];
        /** 操作前的实例及库存快照 */
        const before = JSON.stringify([user.equipment.snapshot(), user._gold, user._consumableCounts]);
        assert.equal(user.enhanceEquipment(1), mode === 'max' ? 'MAX_LEVEL' : mode === 'gold' ? 'INSUFFICIENT_GOLD' : 'INSUFFICIENT_MATERIAL');
        assert.equal(JSON.stringify([user.equipment.snapshot(), user._gold, user._consumableCounts]), before);
        assert.equal(saves.length, 0);
        assert.deepEqual(events, []);
        assert.deepEqual(tasks, []);
    }
});

test('门槛前只扣金币，普通品质满级不会要求朱砂，免费金币配置仍扣材料', async () => {
    /** 普通品质四级的测试用户 */
    const { user } = await createUser(4, 601);
    delete user._consumableCounts[20004];
    assert.equal(user.getEquipmentEnhanceCosts(1).length, 1);
    assert.equal(user.enhanceEquipment(1), 'SUCCESS');
    assert.equal(user.getEquipmentEnhanceCosts(1), null);
    assert.equal(user.enhanceEquipment(1), 'MAX_LEVEL');
    /** 金币费用设为零但仍需材料的测试用户 */
    const free = (await createUser()).user;
    free.equipment._getGrowth = () => ({ maxLevel: 10, costBase: 0, costRate: 1 });
    assert.equal(free.enhanceEquipment(1), 'SUCCESS');
    assert.equal(free._gold, 100000);
    assert.equal(free.getEnhanceMaterialCount(20004), 9);
});

test('已穿戴装备同样扣除朱砂，快照保留角色槽位，材料费用不足时不能连点越级', async () => {
    /** 已穿戴装备的测试用户 */
    const { user, saves } = await createUser(7);
    user.equipment.equip(1, 1);
    saves.length = 0;
    user._consumableCounts[20004] = 1;
    assert.equal(user.enhanceEquipment(1), 'SUCCESS');
    assert.equal(user.equipment.getSlotInstances(1)[0].enhanceLevel, 8);
    assert.equal(saves[0].equipment.heroes['1'][0].enhanceLevel, 8);
    assert.equal(user.getEnhanceMaterialCount(20004), 0);
    /** 连续点击第二次强化前的金币余额 */
    const gold = user._gold;
    assert.equal(user.enhanceEquipment(1), 'INSUFFICIENT_MATERIAL');
    assert.equal(user.equipment.getSlotInstances(1)[0].enhanceLevel, 8);
    assert.equal(user._gold, gold);
    assert.equal(saves.length, 1);
});

test('保存异常完整回滚等级、金币和材料；保存后的通知异常不撤销已提交数据', async () => {
    /** 模拟存储失败的测试用户 */
    const { user, events, tasks } = await createUser();
    user._consumableCounts[20004] = 1;
    /** 提交前完整数据 */
    const before = JSON.stringify([user.equipment.snapshot(), user._gold, user._consumableCounts]);
    user.saveToLocalCache = () => { throw new Error('测试保存失败'); };
    assert.throws(() => user.enhanceEquipment(1), /测试保存失败/);
    assert.equal(JSON.stringify([user.equipment.snapshot(), user._gold, user._consumableCounts]), before);
    assert.deepEqual(events, []);
    assert.deepEqual(tasks, []);
    /** 模拟保存成功后界面通知异常 */
    const committed = await createUser();
    committed.app.notification.emit = () => { throw new Error('测试通知失败'); };
    assert.throws(() => committed.user.enhanceEquipment(1), /测试通知失败/);
    assert.equal(committed.saves.length, 1);
    assert.equal(committed.user.equipment.getInstance(1).enhanceLevel, 6);
    assert.equal(committed.user.getEnhanceMaterialCount(20004), 9);
    assert.equal(committed.user._gold, committed.saves[0].gold);
});

test('费用行随强化门槛扩容并复用，缺材料标红，满级隐藏费用与按钮', async () => {
    /** 本次界面测试用户 */
    const { user } = await createUser(4);
    /** 本次创建的费用行数量 */
    let clones = 0;
    /** 简单的费用模板节点，行为由正式刷新方法驱动 */
    function createConsume() {
        /** 图标组件 */
        const icon = { getComponent() { return this; } };
        /** 费用文本组件 */
        const label = { updateRenderData() {}, node: null };
        /** 费用节点 */
        const node = { active: false, getComponent: () => label, getChildByName: () => icon };
        label.node = node;
        return node;
    }
    /** 布局组件 */
    const layout = { active: true, addChild() {}, getComponent() { return this; }, updateLayout() {} };
    /** 强化按钮节点 */
    const button = { active: true, getComponent() { return this; } };
    /** 满级时整体隐藏的强化容器 */
    const intensify = { active: true, getChildByName: () => button };
    /** 固定按钮层级 */
    const buttonRoot = { getChildByName: () => intensify };
    /** 正式界面费用刷新方法 */
    const Detail = extractClass('assets/script/game/window/equipPopWindow.ts', ['refreshEnhanceCosts'], {
        app: { userModel: Object.assign(user, { gold: user._gold }) },
        instantiate: () => { clones++; return createConsume(); },
        Label: 'Label', Sprite: 'Sprite', Layout: 'Layout', Button: 'Button', Color: { WHITE: 'white', RED: 'red' },
    });
    /** 当前测试界面 */
    const detail = new Detail();
    Object.assign(detail, { _data: { uid: 1 }, _consumeContainer: layout, _consumeTemplate: {},
        _consumeLabels: [], _consumeFrames: new Map([[501, '金币图标'], [20004, '朱砂图标']]),
        views: { main_3: { getChildByName: () => buttonRoot } } });
    detail.refreshEnhanceCosts();
    assert.equal(clones, 1);
    assert.equal(user.enhanceEquipment(1), 'SUCCESS');
    delete user._consumableCounts[20004];
    detail.refreshEnhanceCosts();
    assert.equal(clones, 2);
    assert.equal(detail._consumeLabels[1].string, 'x1');
    assert.equal(detail._consumeLabels[1].color, 'red');
    assert.equal(detail._consumeLabels[1].node.getChildByName('icon').spriteFrame, '朱砂图标');
    user._consumableCounts[20004] = 100;
    detail.refreshEnhanceCosts();
    assert.equal(clones, 2);
    assert.equal(detail._consumeLabels[1].color, 'white');
    for (let level = 5; level < 10; level++) assert.equal(user.enhanceEquipment(1), 'SUCCESS');
    detail.refreshEnhanceCosts();
    assert.equal(layout.active, false);
    assert.equal(intensify.active, false);
    assert.equal(button.interactable, false);
    assert.ok(detail._consumeLabels.every(label => !label.node.active));
});
