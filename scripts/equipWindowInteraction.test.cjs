/** 验证装备界面的真实节点路径、筛选排序和菜单触摸交互 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');
/** 共享引擎替身与正式虚拟列表。 */
const { cc, buildPrefab, VerticalVirtualList } = require('./virtualListTestHelpers.cjs');

/** 项目根目录 */
const root = path.resolve(__dirname, '..');
/** 使用真实预制体的节点与文字构建交互测试环境 */
function createContext() {
    /** 节点统一使用共享引擎替身。 */
    const { Node } = cc;
    /** 界面基类，保存实际绑定的点击回调 */
    class BaseWindow extends cc.Component {
        /** 预注册节点表 */
        views = {};
        bindClickEvent(node, handler) { node.click = handler.bind(this); }
        onDestroy() {}
    }
    /** 仓库数据刻意打乱，含同部位不同品质和等级 */
    const warehouse = [
        { uid: 1, itemId: 1, enhanceLevel: 4 },
        { uid: 2, itemId: 2, enhanceLevel: 2 },
        { uid: 3, itemId: 3, enhanceLevel: 3 },
        { uid: 4, itemId: 4, enhanceLevel: 1 },
        { uid: 5, itemId: 5, enhanceLevel: 5 },
        { uid: 6, itemId: 6, enhanceLevel: 6 },
        { uid: 7, itemId: 7, enhanceLevel: 7 },
    ];
    /** 当前配置覆盖六种部位 */
    const rows = {
        1: { itemType: 'weapon', grade: 2 }, 2: { itemType: 'head', grade: 3 },
        3: { itemType: 'head', grade: 1 }, 4: { itemType: 'amulet', grade: 1 },
        5: { itemType: 'clothing', grade: 2 }, 6: { itemType: 'legs', grade: 4 },
        7: { itemType: 'necklace', grade: 5 },
    };
    /** 接收全局触摸的画布 */
    const canvas = new Node('Canvas');
    /** 当前角色的进阶星级 */
    let starLevel = 2;
    /** 当前测试应用依赖 */
    const app = {
        uiMgr: { hideItemDesc() {} },
        audioMgr: { playClickClip() {} },
        userModel: { useHeroId: 1, equipment: {
            getWarehouseInstances: () => warehouse.map(item => ({ ...item })),
            getRow: id => rows[id], getSlotInstances: () => [],
        } },
        heroRuntimeData: { getHeroRuntime: id => ({ name: `角色${id}` }) },
        heroDataSystem: {
            getHeroPower: () => ({ totalPower: 15 }),
            getHeroData: () => ({ outGameLevel: starLevel }),
            getHeroPreviewAttributes: () => ({ health: 10, attack: 5, powerAttributes: {} }),
        },
        combatPowerWeightData: { calculate: () => ({ totalPower: 15 }) },
    };
    /** 正式脚本的运行依赖 */
    const dependencies = {
        cc: { ...cc, instantiate: cc.instantiate,
            director: { getScene: () => ({ getComponentInChildren: () => ({ node: canvas }) }) } },
        '../../framework/base/baseWindow': { BaseWindow }, '../../app': { default: app },
        '../../appEventType': {}, '../common/itemIcon': {}, '../../cfg/heroStarGrowthData': { HERO_MAX_STAR: 5 },
        '../battle/systems/battlePauseSystem': { BattlePauseReason: { BACKPACK: 'backpack' } },
        '../../framework/base/verticalVirtualList': { VerticalVirtualList },
    };
    /** 转译后的正式装备界面模块 */
    const module = { exports: {} };
    /** 使用项目锁定的 TypeScript 转译脚本 */
    const source = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/game/window/equipWindow.ts'), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    new Function('require', 'module', 'exports', source)(name => {
        assert.ok(name in dependencies, `测试依赖未声明：${name}`);
        return dependencies[name];
    }, module, module.exports);
    /** 正式窗口实例 */
    const window = new module.exports.EquipWindow();
    window.node = buildPrefab('assets/res/lobby/ui/equipWindow/prefab/window/equipWindow.prefab');
    for (const name of ['name', 'mainContent_2', 'combat', 'mainContent_1']) {
        window.views[name] = window.node.getChildByName(name);
    }
    for (const name of ['heal', 'attack']) window.views[name] = window.views.mainContent_1.getChildByName(name);
    window.views.warehouse = window.views.mainContent_2.getChildByName('warehouse');
    window._content = window.views.warehouse.getChildByName('view').getChildByName('warehouseContent');
    window._content.children.length = 0;
    window._itemTemplate = buildPrefab('assets/res/common/prefab/itemIcon.prefab');
    window._content.addChild(window._itemTemplate);
    window.createView = node => ({ node, uid: 0, itemId: 0, itemIcon: { setData() {}, showEmpty() {} } });
    window.initializeWarehouseList();
    window.initializeWarehouseControls();
    /** 获取当前展示的实例顺序 */
    const visible = () => window._content.children.filter(row => row.active).sort((left, right) => right.position.y - left.position.y)
        .flatMap(row => row.children.filter(node => node.active).map(node => window._itemViews.get(node).uid));
    /** 分类按钮容器 */
    const filters = window.views.mainContent_2.getChildByName('title').getChildByName('layout');
    return { window, app, warehouse, visible, filters, canvas, Node, setStars: value => { starLevel = value; } };
}

test('全部、武器、防具、饰品筛选互斥，保留节点并正确隐藏多余条目', () => {
    /** 当前窗口与类别按钮 */
    const { window, filters, visible, warehouse } = createContext();
    window.refreshWarehouse();
    assert.deepEqual(visible(), [3, 2, 5, 6, 1, 7, 4]);
    filters.getChildByName('type_2').click();
    assert.deepEqual(visible(), [1]);
    filters.getChildByName('type_3').click();
    assert.deepEqual(visible(), [3, 2, 5, 6]);
    filters.getChildByName('type_4').click();
    assert.deepEqual(visible(), [7, 4]);
    assert.deepEqual(window._filterImages.map(node => node.active), [false, false, false, true]);
    assert.equal(window._itemViews.size, 30);
    assert.deepEqual(warehouse.map(item => item.uid), [1, 2, 3, 4, 5, 6, 7]);
    warehouse.length = 0;
    window.refreshWarehouse();
    assert.deepEqual(visible(), []);
});

test('等级、品级和默认排序支持升降序，选定后更新文字并收起', () => {
    /** 当前窗口和可见装备 */
    const { window, visible } = createContext();
    /** 选定排序选项 */
    const choose = mode => window._sortList.getChildByName(`type_${mode}`).click();
    choose(1);
    assert.deepEqual(visible(), [4, 2, 3, 1, 5, 6, 7]);
    choose(1);
    assert.deepEqual(visible(), [7, 6, 5, 1, 3, 2, 4]);
    choose(2);
    assert.deepEqual(visible(), [3, 4, 1, 5, 2, 6, 7]);
    choose(2);
    assert.deepEqual(visible(), [7, 6, 2, 1, 5, 3, 4]);
    choose(3);
    assert.deepEqual(visible(), [3, 2, 5, 6, 1, 7, 4]);
    choose(3);
    assert.deepEqual(visible(), [2, 3, 5, 6, 1, 7, 4]);
    assert.equal(window._sortLabel.string, window._sortList.getChildByName('type_3').getChildByName('btn').getChildByName('txt').getComponent(cc.Label).string);
    assert.equal(window._sortList.active, false);
    assert.equal(window._sortArrow.scale.x, 1);
    assert.equal(window._sortArrow.scale.y, 1);
});

test('菜单外触摸收起且继续传播，内部触摸与冒泡不会错误开关，销毁释放监听', () => {
    /** 当前窗口及画布捕获事件 */
    const { window, canvas, Node } = createContext();
    /** 排序主按钮触摸 */
    const touch = { target: window._sortButton };
    window.onSortButtonTouch(touch);
    assert.equal(window._sortList.active, true);
    assert.equal(window._sortArrow.scale.x, 1);
    assert.equal(window._sortArrow.scale.y, -1);
    assert.equal(canvas.events.size, 1);
    /** 列表内选项触摸 */
    const inside = { target: window._sortList.getChildByName('type_1') };
    canvas.events.get(Node.EventType.TOUCH_START)(inside);
    assert.equal(window._sortList.active, true);
    inside.target.click();
    window.onSortButtonTouch(inside);
    assert.equal(window._sortList.active, false);
    window.onSortButtonTouch(touch);
    /** 菜单外触摸保持原传播状态 */
    const outside = { target: window.views.name, propagationStopped: false };
    canvas.events.get(Node.EventType.TOUCH_START)(outside);
    assert.equal(window._sortList.active, false);
    assert.equal(outside.propagationStopped, false);
    assert.equal(canvas.events.size, 0);
    window.onSortButtonTouch(touch);
    window.onDestroy();
    assert.equal(canvas.events.size, 0);
});

test('创建五颗星星，切换角色和进阶刷新时同步名称及亮星数', () => {
    /** 当前窗口及进阶数据控制 */
    const { window, setStars } = createContext();
    window._heroId = 1;
    window.refresh();
    assert.equal(window._heroName.string, '角色1');
    assert.deepEqual(window._starImages.map(node => node.active), [true, true, false, false, false]);
    setStars(5);
    window._heroId = 2;
    window.refresh();
    assert.equal(window._heroName.string, '角色2');
    assert.deepEqual(window._starImages.map(node => node.active), [true, true, true, true, true]);
    assert.equal(window.views.name.getChildByName('layout').children.length, 5);
});

test('上千装备滚动到末尾仍复用固定节点，筛选缩减和清空后没有空白滞留', () => {
    /** 使用正式仓库刷新与虚拟列表算法。 */
    const { window, warehouse, visible, filters } = createContext();
    warehouse.splice(0, warehouse.length, ...Array.from({ length: 1201 }, (_, index) => ({ uid: index + 1, itemId: index % 7 + 1, enhanceLevel: index % 20 + 1 })));
    window.refreshWarehouse();
    /** 初始节点池在后续滚动中保持不变。 */
    const nodes = [...window._itemViews.keys()];
    const scroll = window.views.warehouse.getComponent(cc.ScrollView);
    const maxOffset = window._content.getComponent(cc.UITransform).height - scroll.view.getComponent(cc.UITransform).height;
    scroll.scrollToOffset(new cc.Vec2(0, maxOffset));
    window.flush();
    assert.equal(visible().length, 25);
    assert.equal(new Set(visible()).size, visible().length);
    assert.deepEqual([...window._itemViews.keys()], nodes);
    /** 改变排序再反向逐行滚动，检查全量重绑后的索引映射。 */
    window._sortAscending = false;
    window.refreshWarehouse();
    for (let step = 1; step <= 8; step++) {
        scroll.scrollToOffset(new cc.Vec2(0, Math.max(0, maxOffset - step * 100)));
        window.flush();
        assert.equal(new Set(visible()).size, visible().length);
    }
    filters.getChildByName('type_2').click();
    assert.equal(scroll.getScrollOffset().y, 0);
    assert.ok(visible().every(uid => warehouse[uid - 1].itemId === 1));
    warehouse.splice(0, warehouse.length, { uid: 8001, itemId: 1, enhanceLevel: 1 });
    window.refreshWarehouse();
    assert.deepEqual(visible(), [8001]);
    warehouse.length = 0;
    window.refreshWarehouse();
    assert.deepEqual(visible(), []);
    assert.equal(scroll.getScrollOffset().y, 0);
    assert.deepEqual([...window._itemViews.keys()], nodes);
});

test('局内道具保持前排顺序，复用后点击身份在道具与装备之间正确切换', () => {
    /** 使用同一仓库脚本切换到局内数据入口。 */
    const { window, app, warehouse } = createContext();
    app.combatData = { battleEquipment: app.userModel.equipment, getBattleConsumableItems: () => [{ itemId: 501, count: 9 }, { itemId: 20006, count: 2 }] };
    window._isBattle = true;
    window.refreshWarehouse();
    /** 节点按行和列排序后检查点击使用的当前身份。 */
    const views = () => window._content.children.filter(row => row.active).sort((left, right) => right.position.y - left.position.y)
        .flatMap(row => row.children.filter(node => node.active).map(node => window._itemViews.get(node)));
    assert.deepEqual(views().slice(0, 2).map(view => [view.uid, view.itemId]), [[0, 501], [0, 20006]]);
    assert.deepEqual(views().slice(2).map(view => view.uid), [3, 2, 5, 6, 1, 7, 4]);
    app.combatData.getBattleConsumableItems = () => [];
    window.refreshWarehouse();
    assert.equal(views()[0].uid, 3);
    assert.equal(views()[0].itemId, 0);
    warehouse.length = 0;
    app.combatData.getBattleConsumableItems = () => [{ itemId: 20006, count: 1 }];
    window.refreshWarehouse();
    assert.equal(views()[0].uid, 0);
    assert.equal(views()[0].itemId, 20006);
});
