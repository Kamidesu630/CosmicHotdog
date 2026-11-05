'use strict';
/** 行为断言与测试入口。 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
/** 正式源码编译和文件读取。 */
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
/** 项目根目录。 */
const root = path.resolve(__dirname, '..');

/** 编译正式模块，仅替换引擎和应用依赖。 */
function loadSource(relative, dependencies = {}) {
    /** 编译后的正式源码。 */
    const code = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    /** 模块导出容器。 */
    const container = { exports: {} };
    new Function('require', 'exports', 'module', code)(name => {
        if (!Object.hasOwn(dependencies, name)) throw new Error(`测试缺少模块依赖: ${name}`);
        return dependencies[name];
    }, container.exports, container);
    return container.exports;
}

/** 引擎向量替身，仅供战斗数据初始化和重置。 */
class Vec3 {
    set() {}
}

/** 创建彼此隔离的战斗、装备与事件环境。 */
function createContext() {
    /** 使用正式静态配置。 */
    const tables = Object.fromEntries(['equipmentData', 'equipmentSetData', 'equipmentGrowthData', 'dropItemData', 'consumableData'].map(name => [
        name, JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8')),
    ]));
    /** 存档写入次数。 */
    let saves = 0;
    /** 正式装备服务。 */
    const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
    /** 局外装备仓库。 */
    const equipment = new EquipmentData(() => tables.equipmentData, () => saves++,
        grade => tables.equipmentGrowthData[grade],
        attributes => ({ totalPower: Object.values(attributes).reduce((sum, value) => sum + value, 0) }));
    /** 应用依赖替身。 */
    const app = {
        userModel: { equipment, useHeroId: 1, physical: 0, addPhysical(count) { this.physical += count; } },
        dataConfig: { getTable: name => tables[name] },
        commonModel: { gameStatus: true },
        notification: { emit() {} },
    };
    /** 正式战斗数据。 */
    const { CombatData } = loadSource('assets/script/model/combatData.ts', { cc: { Vec3 }, '../app': { default: app },
        '../appEventType': { AppEventType: { UPDATE_HERO_PROFILE_EVENT: 'profile' } },
        '../game/battle/systems/battleAutoPlay': { BattleAutoPlay: class { reset() {} } } });
    /** 正式暂停管理器。 */
    const pauseModule = loadSource('assets/script/game/battle/systems/battlePauseSystem.ts', {
        '../../../app': { default: app }, '../../../appEventType': { AppEventType: { GAME_START: 'start', GAME_PAUSE: 'pause' } },
    });
    /** 每场战斗在创建英雄前建立独立装备副本。 */
    const combat = new CombatData();
    combat.beginBattleEquipment();
    return { app, combat, equipment, saves: () => saves, ...pauseModule };
}

test('金币固定首格、消耗品叠加、装备逐件暂存且胜利前不入库', () => {
    /** 当前测试会话。 */
    const { combat, equipment, saves } = createContext();
    combat.addBattleBackpackItem(505, 2);
    combat.addBattleEquipment(601, 2);
    combat.addBattleBackpackItem(505, 3);
    assert.equal(equipment.getWarehouseInstances().length, 0);
    assert.equal(saves(), 0);
    assert.deepEqual(combat.getBattleBackpackItems().map(item => [item.itemId, item.count]), [[505, 5]]);
    assert.equal(combat.battleEquipment.getWarehouseInstances().filter(item => item.temporary).length, 2);
    combat.addBattleGoldGain(7);
    assert.deepEqual(combat.getBattleBackpackItems()[0], { itemId: 501, count: 7 });
    assert.equal(equipment.getItemPower({ itemId: 601, enhanceLevel: 1 }).totalPower > 0, true);
});

test('胜利只发放装备与体力一次，装备批量入库仅写一次存档', () => {
    /** 当前测试会话。 */
    const { combat, equipment, app, saves } = createContext();
    combat.addBattleEquipment(601, 30);
    combat.addBattleBackpackItem(505, 4);
    combat.settleBattleBackpack();
    combat.settleBattleBackpack();
    assert.equal(equipment.getWarehouseInstances().length, 30);
    assert.equal(new Set(equipment.getWarehouseInstances().map(item => item.uid)).size, 30);
    assert.equal(app.userModel.physical, 4);
    assert.equal(saves(), 1);
});

test('背包续关快照隔离，恢复后继续叠加，失败重置不发放', () => {
    /** 当前测试会话。 */
    const first = createContext();
    first.combat.addBattleEquipment(601, 1);
    first.combat.addBattleBackpackItem(505, 2);
    /** 序列化后的续关数据。 */
    const snapshot = JSON.parse(JSON.stringify(first.combat.getBattleBackpackSaveData()));
    /** 恢复的独立战斗会话。 */
    const resumed = createContext();
    resumed.combat.restoreBattleBackpack(snapshot);
    resumed.combat.addBattleBackpackItem(505, 3);
    assert.equal(snapshot[0].count, 2);
    assert.equal(resumed.combat.getBattleBackpackItems()[0].count, 5);
    resumed.combat.resetBattleRuntimeState();
    assert.deepEqual(resumed.combat.getBattleBackpackItems(), []);
    assert.equal(resumed.equipment.getWarehouseInstances().length, 0);
    assert.equal(resumed.app.userModel.physical, 0);
    assert.throws(() => resumed.combat.restoreBattleBackpack([{ itemId: 505, count: -1 }]));
    assert.throws(() => resumed.combat.restoreBattleBackpack([{ itemId: 505, count: 1 }, { itemId: 505, count: 1 }]));
});

test('关闭背包只移除自己的暂停来源，设置暂停仍保留', () => {
    /** 当前测试会话。 */
    const { app, BattlePauseSystem, BattlePauseReason } = createContext();
    /** 正式暂停状态管理器。 */
    const pause = new BattlePauseSystem();
    pause.pause(BattlePauseReason.SETTING);
    pause.pause(BattlePauseReason.BACKPACK);
    pause.resume(BattlePauseReason.BACKPACK);
    assert.equal(app.commonModel.gameStatus, false);
    assert.equal(pause.hasReason(BattlePauseReason.SETTING), true);
    pause.resume(BattlePauseReason.SETTING);
    assert.equal(app.commonModel.gameStatus, true);
});

test('旧续关存档中的经验和回血条目不进入背包及后续存档', () => {
    /** 当前测试会话。 */
    const { combat } = createContext();
    combat.restoreBattleBackpack([
        { itemId: 502, count: 12 },
        { itemId: 503, count: 3 },
        { itemId: 504, count: 4 },
        { itemId: 505, count: 2 },
        { itemId: 601, count: 1, enhanceLevel: 1 },
    ]);
    assert.deepEqual(combat.getBattleBackpackItems().map(item => item.itemId), [505]);
    assert.deepEqual(combat.getBattleBackpackSaveData().map(item => item.itemId), [505]);
    assert.equal(combat.battleEquipment.getWarehouseInstances().filter(item => item.temporary === true).length, 1);
});

/** 装备详情测试节点，固定子节点必须明确构造。 */
function detailNode(name, children = []) {
    /** 节点组件展示状态。 */
    const component = { string: '', interactable: true, spriteFrame: null, height: 36, updateLayout() {}, updateRenderData() {}, getComponent() { return this; } };
    /** 组件需要回溯所属节点，费用行沿用Label本身显示数量。 */
    const node = { name, active: true, children, component,
        getChildByName(childName) { return this.children.find(child => child.name === childName); },
        getComponent() { return component; },
        addChild(child) { this.children.push(child); },
    };
    component.node = node;
    return node;
}

/** 模拟引擎克隆时保留模板及子节点的显示状态 */
function cloneDetailNode(template) {
    /** 独立克隆节点，避免说明行共享子节点 */
    const node = detailNode(template.name, template.children.map(cloneDetailNode));
    node.active = template.active;
    return node;
}

/** 构造详情窗口固定节点和引擎替身，执行正式初始化与刷新代码。 */
function createDetailContext() {
    /** 隔离的战斗与仓库环境。 */
    const context = createContext();
    /** 应用与正式装备服务。 */
    const { app, equipment } = context;
    /** 装备品质成长配置。 */
    const growth = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig/equipmentGrowthData.json'), 'utf8'));
    app.equipmentGrowthData = { getGrowth: grade => growth[grade], getEnhanceMaterialCosts: () => [] };
    app.userModel.gold = 100000;
    app.userModel.getEquipmentEnhanceCosts = uid => {
        /** 此处白色装备详情只有金币费用，材料边界由独立测试覆盖。 */
        const count = equipment.getEnhanceCost(uid);
        return count === null ? null : [{ itemId: 501, count }];
    };
    app.loadResMgr = { loadAsset: async assetPath => assetPath };
    /** 详情注册的刷新事件数量。 */
    let listeners = 0;
    app.notification.on = () => listeners++;
    /** 窗口基类替身，不执行引擎动画。 */
    class CommonPopupWindow {
        constructor() { this.views = {}; this.node = {}; this.bindings = []; }
        spawnWindowBg() { return Promise.resolve(); }
        bindClickEvent(node, callback) { this.bindings.push({ node, callback }); }
    }
    /** 正式装备详情类。 */
    const { EquipPopWindow } = loadSource('assets/script/game/window/equipPopWindow.ts', {
        cc: { _decorator: { ccclass: () => target => target }, isValid: () => true,
            Color: class { constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); } },
            Label: { Overflow: { RESIZE_HEIGHT: 3 } },
            instantiate: cloneDetailNode },
        '../../app': { default: app }, '../../appEventType': { AppEventType: {} },
        './commonPopupWindow': { CommonPopupWindow }, '../common/itemIcon': { ItemIcon: class {} },
        './tipsPopUpWindow': { TipsPopUpConfirmType: { NORMAL: 0 } },
    });
    /** 装备详情实例。 */
    const window = new EquipPopWindow();
    window.views.main_1 = detailNode('main_1', [
        detailNode('stats', [detailNode('desc')]), detailNode('level', [detailNode('txt')]),
        detailNode('name', [detailNode('txt', [detailNode('bg', [detailNode('type')])]), detailNode('txt_1')]),
    ]);
    /** 从正式详情预制体构建属性和特性区，保留原节点名称与层级 */
    const detailPrefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/lobby/ui/equipWindow/prefab/window/equipPopWindow.prefab'), 'utf8'));
    /** 递归保留固定节点名称及层级 */
    const buildDetail = data => detailNode(data._name, data._children.map(ref => buildDetail(detailPrefab[ref.__id__])));
    window.views.main_2 = buildDetail(detailPrefab.find(row => row.__type__ === 'cc.Node' && row._name === 'main_2'));
    window.views.main_3 = detailNode('main_3', [
        detailNode('btnRoot', [
            detailNode('equip', [detailNode('btn_1'), detailNode('btn_2')]),
            detailNode('intensify', [detailNode('btn_1')]), detailNode('decompose', [detailNode('btn_1')]),
        ]), detailNode('layout', [detailNode('consume_1', [detailNode('icon')])]),
    ]);
    window.views.equip = window.views.main_3.getChildByName('btnRoot').getChildByName('equip');
    window.views.decomposeButton = window.views.main_3.getChildByName('btnRoot').getChildByName('decompose').getChildByName('btn_1');
    /** 不加载实际图片的物品图标。 */
    const icon = { initUI() {}, setData() {} };
    window.views.item = { getComponent: () => icon };
    return { ...context, window, listeners: () => listeners, equipment };
}

test('临时装备详情隐藏操作，只读展示属性和套装且不查询仓库实例', async () => {
    /** 当前详情测试环境。 */
    const { window, equipment, listeners, saves } = createDetailContext();
    for (const name of ['getInstance', 'getEnhancePreview', 'getEnhanceCost']) {
        equipment[name] = () => { throw new Error(`只读详情不应调用 ${name}`); };
    }
    await window.addListener({ item: { itemId: 601, enhanceLevel: 1 } });
    assert.equal(window.views.main_3.active, false);
    assert.equal(window.views.main_1.getChildByName('name').getChildByName('txt').component.string, '粗布巾');
    assert.equal(window._attributeRows.length, 1);
    assert.equal(window.bindings.length, 0);
    assert.equal(listeners(), 0);
    window.onEnhance();
    assert.equal(saves(), 0);
});

test('局外装备详情保留操作与角色刷新事件', async () => {
    /** 当前详情测试环境。 */
    const { window, equipment, listeners } = createDetailContext();
    /** 正式入库的装备。 */
    const item = equipment.addItem(601)[0];
    await window.addListener({ heroId: 1, uid: item.uid });
    assert.equal(window.views.main_3.active, true);
    assert.equal(window.bindings.length, 4);
    assert.equal(listeners(), 2);
    assert.deepEqual(equipment.getItemAttributes(item), equipment.getAttributes(item.uid));
});

test('复用图标点击读取当前装备，消耗品不打开详情且加载中不重复创建', async () => {
    /** 当前隔离应用环境。 */
    const { app } = createContext();
    /** 本次打开详情的数据记录。 */
    const opened = [];
    /** 控制资源加载完成时机。 */
    let finishOpen;
    app.audioMgr = { playClickClip() {} };
    app.uiMgr = { showWindow(eventName, data) {
        opened.push(data);
        return new Promise(resolve => { finishOpen = resolve; });
    } };
    /** 最小窗口基类。 */
    class CommonPopupWindow { constructor() { this.views = {}; } }
    /** 正式临时背包类。 */
    const { BackpackPopWindow } = loadSource('assets/script/game/window/backpackPopWindow.ts', {
        cc: { _decorator: { ccclass: () => target => target } },
        '../../app': { default: app }, '../../appEventType': { AppEventType: {} },
        './commonPopupWindow': { CommonPopupWindow }, '../common/itemIcon': {},
        '../battle/systems/battlePauseSystem': {},
    });
    /** 当前背包实例和复用图标节点。 */
    const window = new BackpackPopWindow();
    const iconNode = {};
    window._itemDataMap.set(iconNode, { itemId: 501, count: 8 });
    window.onItemClick(iconNode);
    assert.equal(opened.length, 0);
    window._itemDataMap.set(iconNode, { itemId: 601, count: 1, enhanceLevel: 1 });
    window._itemDataMap.set(iconNode, { itemId: 602, count: 1, enhanceLevel: 1 });
    window.onItemClick(iconNode);
    window.onItemClick(iconNode);
    assert.deepEqual(opened, [{ item: { itemId: 602, enhanceLevel: 1 } }]);
    finishOpen();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(window._openingDetails, false);
});

test('局外背包汇总仓库与所有角色穿戴装备，保留独立编号且快照不改存档', () => {
    /** 隔离的正式装备服务。 */
    const { equipment } = createContext();
    /** 三件同类型装备，每件独立编号。 */
    const added = equipment.addItem(601, 3);
    equipment.equip(1, added[0].uid);
    equipment.equip(2, added[1].uid);
    /** 全部拥有装备快照。 */
    const items = equipment.getAllInstances();
    assert.equal(equipment.getWarehouseInstances().length, 1);
    assert.equal(items.length, 3);
    assert.deepEqual(new Set(items.map(item => item.uid)), new Set(added.map(item => item.uid)));
    items[0].enhanceLevel = 99;
    assert.equal(equipment.getAllInstances()[0].enhanceLevel, 1);
});

test('局外背包详情只隐藏equip容器，保留强化和费用', async () => {
    /** 当前详情环境。 */
    const { window, equipment, listeners } = createDetailContext();
    /** 已穿戴到其他角色的真实装备。 */
    const item = equipment.addItem(601)[0];
    equipment.equip(2, item.uid);
    await window.addListener({ heroId: 1, uid: item.uid, hideEquip: true });
    assert.equal(window.views.equip.active, false);
    assert.equal(window.views.main_3.active, true);
    assert.equal(window.bindings.length, 2);
    assert.equal(window.bindings[0].node, window.views.decomposeButton);
    assert.equal(window.bindings[1].node, window.views.main_3.getChildByName('btnRoot').getChildByName('intensify').getChildByName('btn_1'));
    assert.equal(window._consumeLabels[0].string, `x${equipment.getEnhanceCost(item.uid)}`);
    assert.equal(listeners(), 2);
    window.refresh();
    assert.equal(window.views.equip.active, false);
});

test('局外背包显示装备表和消耗品表的实际库存，包含普通消耗品与角色碎片', async () => {
    /** 隔离的正式库存与应用。 */
    const { app, equipment } = createContext();
    /** 本次装备详情打开参数。 */
    const opened = [];
    app.userModel.useHeroId = 1;
    app.userModel.gold = 999;
    app.userModel.physical = 30;
    app.userModel.heroList = [
        { heroId: 1, fragmentCount: 12 },
        { heroId: 2, fragmentCount: 0 },
        { heroId: 3, fragmentCount: 3 },
    ];
    app.heroRuntimeData = {
        getHeroRuntime: heroId => ({ fragmentItemId: { 1: 20001, 2: 20002, 3: 505 }[heroId] }),
    };
    /** 真实消耗品库存汇总方法，包含非碎片物品 */
    const { extractClass } = require('./phase0TestHelpers.cjs');
    /** 仅隔离用户模型初始化，不替换实际库存读取逻辑 */
    const Inventory = extractClass('assets/script/model/userModel.ts', ['getConsumableItems'], { app });
    /** 用于窗口读取的实际库存数据 */
    const inventory = new Inventory();
    inventory.heroList = app.userModel.heroList;
    inventory._consumableCounts = { 20003: 4, 501: 500 };
    app.userModel.getConsumableItems = () => inventory.getConsumableItems();
    app.audioMgr = { playClickClip() {} };
    app.uiMgr = { hideItemDesc() {}, showWindow: async (eventName, data) => { opened.push(data); } };
    /** 最小窗口基类，销毁时不触发战斗事件。 */
    class CommonPopupWindow { constructor() { this.views = {}; } onDestroy() {} }
    /** 正式背包窗口类。 */
    const { BackpackPopWindow } = loadSource('assets/script/game/window/backpackPopWindow.ts', {
        cc: { _decorator: { ccclass: () => target => target } },
        '../../app': { default: app }, '../../appEventType': { AppEventType: {} },
        './commonPopupWindow': { CommonPopupWindow }, '../common/itemIcon': {},
        '../battle/systems/battlePauseSystem': {},
    });
    /** 一件仓库装备和一件其他角色穿戴装备。 */
    const added = equipment.addItem(601, 2);
    equipment.equip(2, added[0].uid);
    /** 当前局外窗口。 */
    const window = new BackpackPopWindow();
    window._isHome = true;
    window._columnCount = 5;
    /** 虚拟列表接收的当前行数据。 */
    let rows;
    window._list = { setDataList(value) { rows = value; } };
    window.refreshItems();
    assert.equal(rows.flat().length, 4);
    assert.deepEqual(new Set(rows.flat().filter(item => item.uid !== undefined).map(item => item.uid)), new Set(added.map(item => item.uid)));
    assert.deepEqual(rows.flat().find(item => item.itemId === 20001), { itemId: 20001, count: 12 });
    assert.deepEqual(rows.flat().find(item => item.itemId === 20003), { itemId: 20003, count: 4 });
    assert.equal(rows.flat().some(item => item.itemId >= 500 && item.itemId < 600), false);
    assert.equal(rows.flat().some(item => item.itemId === 20002), false);
    /** 当前装备图标。 */
    const iconNode = {};
    window._itemDataMap.set(iconNode, rows[0][0]);
    window.onItemClick(iconNode);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(opened, [{ heroId: 1, uid: rows[0][0].uid, hideEquip: true }]);
    window._itemDataMap.set(iconNode, rows.flat().find(item => item.itemId === 20001));
    window.onItemClick(iconNode);
    assert.equal(opened.length, 1);
    equipment.enhance(added[0].uid, 999999, () => {});
    app.userModel.heroList[0].fragmentCount = 7;
    app.userModel.heroList[1].fragmentCount = 5;
    window.refreshItems();
    assert.equal(rows.flat().find(item => item.uid === added[0].uid).enhanceLevel, 2);
    assert.equal(rows.flat().find(item => item.itemId === 20001).count, 7);
    assert.deepEqual(rows.flat().find(item => item.itemId === 20002), { itemId: 20002, count: 5 });
    assert.equal(app.userModel.heroList[0].fragmentCount, 7);
    window.onDestroy();
    assert.equal(app.commonModel.gameStatus, true);
});


/** 检查套装配置关联、穿戴计件和详情行复用，避免把持有数量当成穿戴数量。 */
test('武器详情复用特性区显示星标及富文本，仍保留基础属性与穿戴操作', async () => {
    /** 正式详情窗口与装备服务 */
    const { app, window, equipment } = createDetailContext();
    /** 当前配置中的独立武器 */
    const table = app.dataConfig.getTable('equipmentData');
    /** 武器配置编号 */
    const itemId = Number(Object.keys(table).find(id => table[id].itemType === 'weapon'));
    assert.equal(table[itemId].setKey, '');
    /** 入库后的武器实例 */
    const item = equipment.addItem(itemId)[0];
    await window.addListener({ heroId: 1, uid: item.uid });
    assert.equal(window._setContainer.active, true);
    assert.equal(window._setLabels.length, 0);
    assert.equal(window._setContainer.getChildByName('stats_1').getChildByName('txt').active, false);
    assert.equal(window._setContainer.getChildByName('stats_1').getChildByName('txt_1').active, true);
    assert.equal(window._setContainer.getChildByName('stats_1').getChildByName('icon').active, true);
    assert.ok(window._setContainer.getChildByName('title').getChildByName('txt').component.string.includes('武器特性'));
    assert.ok(window._setContainer.getChildByName('stats_1').getChildByName('txt_1').component.string.includes(table[itemId].weaponFeatureDesc[0]));
    assert.equal(window._setContainer.getChildByName('stats_1').getChildByName('icon').component.spriteFrame, 'img2/img_equipEnhance_star/spriteFrame');
    assert.ok(window._attributeRows.length > 0);
    assert.equal(window.views.equip.active, true);
    window.refresh();
});

test('套装按同品质实际穿戴数量激活二四五件，项链护符分别计件且刷新复用效果行', async () => {
    /** 正式装备服务和详情窗口。 */
    const { app, window, equipment } = createDetailContext();
    /** 白色山野套装五个部位，项链护符占用两个独立槽位。 */
    const table = app.dataConfig.getTable('equipmentData');
    /** 按部位寻找同套装装备，避免依赖配置编号顺序。 */
    const itemIds = ['head', 'clothing', 'legs', 'necklace', 'amulet'].map(type =>
        Number(Object.keys(table).find(id => table[id].itemType === type && table[id].setKey === 'travelerWhite')));
    /** 实际入库但尚未穿戴的五件装备。 */
    const items = itemIds.map(id => equipment.addItem(id)[0]);
    await window.addListener({ heroId: 1, uid: items[0].uid });
    /** 正式配置的三段套装描述。 */
    const set = Object.values(app.dataConfig.getTable('equipmentSetData')).find(row => row.setKey === 'travelerWhite');
    assert.deepEqual(window._setLabels.map(label => label.string), set.effectDesc);
    /** 返回每行是否显示激活颜色。 */
    const active = () => window._setLabels.map(label => label.color.r === 0 && label.color.g === 224 && label.color.b === 255);
    assert.deepEqual(active(), [false, false, false]);
    /** 保存效果行引用，后续刷新不能重复克隆。 */
    const labels = [...window._setLabels];
    for (let i = 0; i < items.length; i++) {
        equipment.equip(1, items[i].uid);
        window.refresh();
        assert.deepEqual(active(), [i + 1 >= 2, i + 1 >= 4, i + 1 >= 5]);
        assert.ok(window._setContainer.getChildByName('title').getChildByName('txt').getComponent().string.includes(`（${i + 1}/5）`));
    }
    assert.deepEqual(window._setLabels, labels);
    equipment.unequip(1, items[4].uid);
    window.refresh();
    assert.deepEqual(active(), [true, true, false]);
    /** 同系列不同品质不能凑成本品质五件套。 */
    const greenId = Number(Object.keys(table).find(id => table[id].itemType === 'amulet' && table[id].setKey === 'travelerGreen'));
    equipment.equip(1, equipment.addItem(greenId)[0].uid);
    window.refresh();
    assert.deepEqual(active(), [true, true, false]);
    /** 其他角色穿戴不应计入当前浏览角色。 */
    equipment.equip(2, items[4].uid);
    window.refresh();
    assert.deepEqual(active(), [true, true, false]);
});

test('十把武器按说明拆分stats_1，绿色强化独立一行，刷新复用且保留富文本样式', async () => {
    /** 逐件验证实际武器数据，局内入口不读取仓库 */
    const table = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig/equipmentData.json'), 'utf8'));
    for (const [id, row] of Object.entries(table)) {
        if (row.itemType === 'weapon') {
            /** 当前只读弹窗及实际装备数据服务 */
            const { window, equipment } = createDetailContext();
            equipment.getInstance = () => { throw new Error('只读详情不应查询仓库'); };
            await window.addListener({ item: { itemId: Number(id), enhanceLevel: 1 } });
            /** 每条说明对应的实际节点与富文本 */
            const features = window._setContainer.children.filter(node => node.name === 'stats_1' && node.active);
            /** 配置说明顺序与展示行保持一致 */
            const descriptions = row.weaponFeatureDesc;
            assert.ok(Array.isArray(descriptions));
            assert.equal(features.length, row.grade === 2 ? 2 : 1);
            assert.equal(features.length, descriptions.length);
            for (const [index, feature] of features.entries()) {
                /** 当前行的真实展示内容 */
                const text = feature.getChildByName('txt_1').component.string;
                assert.ok(text.startsWith('<b><outline color=#000000 width=2><color=#FFFFFF>'));
                assert.ok(text.includes(descriptions[index]));
                assert.equal(feature.getChildByName('txt').active, false);
                assert.equal(feature.getChildByName('txt_1').active, true);
                assert.equal(feature.getChildByName('icon').active, true);
                assert.equal(feature.getChildByName('icon').component.spriteFrame, 'img2/img_equipEnhance_star/spriteFrame');
            }
            assert.match(features[0].getChildByName('txt_1').component.string, /<color=#FF9900>.+<\/color>词条/);
            assert.equal(features[0].getChildByName('txt_1').component.string.includes('20%'), false);
            if (row.grade === 2) assert.ok(features[1].getChildByName('txt_1').component.string.includes('20%'));
            assert.equal(window.views.main_3.active, false);
            assert.equal(window.views.equip.active, false);
            assert.equal(window._setContainer.getChildByName('stats_1').getChildByName('icon').component.spriteFrame, 'img2/img_equipEnhance_star/spriteFrame');
            window.refresh();
            window.refresh();
            assert.deepEqual(window._setContainer.children.filter(node => node.name === 'stats_1' && node.active), features);
            assert.deepEqual(window._weaponFeatureRows, features);
            assert.equal(window._setLabels.length, 0);
        }
    }
});

test('新增多条武器强化说明时逐条克隆stats_1，不把多种说明挤在同一行', async () => {
    /** 使用真实绿色武器及可编辑的配置缓存 */
    const { app, window } = createDetailContext();
    /** 本次详情的静态配置 */
    const row = app.dataConfig.getTable('equipmentData')[30011];
    row.weaponFeatureDesc.push('额外强化说明\n同一说明内的换行内容');
    await window.addListener({ item: { itemId: 30011, enhanceLevel: 1 } });
    assert.equal(window._weaponFeatureRows.length, 3);
    assert.equal(window._weaponFeatureRows[2].name, 'stats_1');
    assert.ok(window._weaponFeatureRows[2].getChildByName('txt_1').component.string.includes('额外强化说明\n同一说明内的换行内容'));
    assert.notEqual(window._weaponFeatureRows[0], window._weaponFeatureRows[1]);
    assert.notEqual(window._weaponFeatureRows[1], window._weaponFeatureRows[2]);
});


