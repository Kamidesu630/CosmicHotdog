/** 使用真实背包预制体验证标签、排序和外部触摸交互 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const ts = require('typescript');

/** 项目根目录 */
const root = path.resolve(__dirname, '..');
/** 当前背包预制体 */
const prefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/lobby/ui/backpackWindow/prefab/window/backpackPopWindow.prefab'), 'utf8'));

/** 构建真实节点层级与正式窗口逻辑的测试环境 */
function createContext(home = true) {
    /** 最小节点替身，固定节点缺失时直接报错 */
    class Node {
        static EventType = { TOUCH_START: 'start', TOUCH_END: 'end' };
        /** 子节点列表 */
        children = [];
        /** 注册的事件监听 */
        events = new Map();
        /** 当前缩放 */
        scale = { x: 1, y: 1, z: 1 };
        constructor(name) { this.name = name; }
        getChildByName(name) { return this.children.find(child => child.name === name); }
        getComponent() { return this.component; }
        setScale(x, y, z) { this.scale = { x, y, z }; }
        on(type, handler, target) { this.events.set(type, event => handler.call(target, event)); }
        off(type) { this.events.delete(type); }
        isChildOf(ancestor) {
            for (let parent = this.parent; parent; parent = parent.parent) {
                if (parent === ancestor) return true;
            }
            return false;
        }
    }
    /** 还原本次改动涉及的非嵌套节点及排序文字 */
    function build(index) {
        /** 序列化节点 */
        const data = prefab[index];
        /** 测试节点 */
        const node = new Node(data._name);
        node.scale = { ...data._lscale };
        for (const child of data._children) {
            if (prefab[child.__id__]._children === undefined) continue;
            /** 当前子节点 */
            const childNode = build(child.__id__);
            childNode.parent = node;
            node.children.push(childNode);
        }
        for (const component of data._components) {
            if (prefab[component.__id__].__type__ === 'cc.Label') node.component = { string: prefab[component.__id__]._string };
        }
        return node;
    }
    /** 窗口基类替身，保存实际点击回调 */
    class CommonPopupWindow {
        /** 预注册节点表 */
        views = {};
        bindClickEvent(node, handler) { node.click = handler.bind(this); }
        onDestroy() {}
    }
    /** 测试装备覆盖六种部位及同部位不同品质 */
    const equipment = [
        { uid: 1, itemId: 1, enhanceLevel: 4 }, { uid: 2, itemId: 2, enhanceLevel: 2 },
        { uid: 3, itemId: 3, enhanceLevel: 3 }, { uid: 4, itemId: 4, enhanceLevel: 1 },
        { uid: 5, itemId: 5, enhanceLevel: 5 }, { uid: 6, itemId: 6, enhanceLevel: 6 },
        { uid: 7, itemId: 7, enhanceLevel: 7 },
    ];
    /** 对应装备配置 */
    const rows = {
        1: { itemType: 'weapon', grade: 2 }, 2: { itemType: 'head', grade: 3 },
        3: { itemType: 'head', grade: 1 }, 4: { itemType: 'amulet', grade: 1 },
        5: { itemType: 'clothing', grade: 2 }, 6: { itemType: 'legs', grade: 4 },
        7: { itemType: 'necklace', grade: 5 },
    };
    /** 局内外道具 */
    const consumables = [{ itemId: 20004, count: 5 }, { itemId: 20005, count: 2 }];
    /** 画布触摸节点 */
    const canvas = new Node('Canvas');
    /** 战斗暂停恢复次数 */
    let resumed = 0;
    /** 正式脚本所需应用依赖 */
    const app = {
        audioMgr: { playClickClip() {} }, uiMgr: { hideItemDesc() {} },
        userModel: { equipment: { getAllInstances: () => equipment, getRow: id => rows[id] }, getConsumableItems: () => consumables },
        combatData: { getBattleBackpackItems: () => [{ itemId: 501, count: 100 }, ...equipment, ...consumables] },
    };
    /** 明确声明脚本依赖，未知依赖直接报错 */
    const dependencies = {
        cc: { _decorator: { ccclass: () => value => value }, Node, director: { getScene: () => ({ getComponentInChildren: () => ({ node: canvas }) }) } },
        '../../app': { default: app }, '../../appEventType': { AppEventType: {} },
        '../../model/userModel': { TREASURE_MAP_ITEM_ID: 20006 },
        './tipsPopUpWindow': { TipsPopUpConfirmType: { NORMAL: 0 } },
        './commonPopupWindow': { CommonPopupWindow }, '../common/itemIcon': {}, './comWindowBg': {},
        '../battle/systems/battlePauseSystem': { BattlePauseReason: { BACKPACK: 'backpack' } },
    };
    /** 正式背包模块导出 */
    const module = { exports: {} };
    /** 使用项目锁定的工具链转译 */
    const source = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/game/window/backpackPopWindow.ts'), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    new Function('require', 'module', 'exports', source)(name => {
        assert.ok(name in dependencies, `未声明的测试依赖：${name}`);
        return dependencies[name];
    }, module, module.exports);
    /** 正式窗口实例 */
    const window = new module.exports.BackpackPopWindow();
    window.node = build(1);
    window.views.windowBg = window.node.getChildByName('windowBg');
    window.views.main = window.node.getChildByName('main');
    window.views.backpack = window.views.main.getChildByName('backpack');
    window.views.backpack.component = { scrollToTop() {} };
    window._isHome = home;
    window._pauseSystem = { resume: () => resumed++ };
    window._columnCount = 3;
    window._list = { setDataList: rows => { window.visibleRows = rows; } };
    window.initializeBackpackControls();
    window.refreshItems();
    return { window, equipment, consumables, canvas, Node, visible: () => window.visibleRows.flat().map(item => item.itemId), resumed: () => resumed };
}

test('五类标签正确筛选，选中点亮并放大，取消后恢复', () => {
    /** 当前测试窗口 */
    const { window, visible, equipment } = createContext();
    assert.deepEqual(visible(), [20004, 20005, 3, 2, 5, 6, 1, 7, 4]);
    /** 各分类预期结果 */
    const expected = [[20004, 20005, 3, 2, 5, 6, 1, 7, 4], [1], [3, 2, 5, 6], [7, 4], [20004, 20005]];
    for (let index = 0; index < 5; index++) {
        window._filterTags[index].click();
        assert.deepEqual(visible(), expected[index]);
        assert.deepEqual(window._filterImages.map(node => node.active), [0, 1, 2, 3, 4].map(value => value === index));
        assert.deepEqual(window._filterTags.map(node => node.scale.x), [0, 1, 2, 3, 4].map(value => value === index ? 1.2 : 1));
    }
    assert.deepEqual(equipment.map(item => item.uid), [1, 2, 3, 4, 5, 6, 7]);
});

test('三种排序遵循各自优先级及道具位置，清空库存后列表清空', () => {
    /** 当前局内测试窗口 */
    const { window, visible, equipment, consumables } = createContext(false);
    assert.equal(window._sortLabel.string, '默认');
    /** 通过实际选项回调切换模式 */
    const choose = mode => {
        /** 通过预制体文字定位用户实际点击的选项，避免编号映射错误 */
        const option = window._sortList.children.find(node => node.getChildByName('btn').getChildByName('txt').component.string === ['等级', '品级', '默认'][mode - 1]);
        option.click();
        assert.equal(window._sortLabel.string, ['等级', '品级', '默认'][mode - 1]);
    };
    choose(1);
    assert.deepEqual(visible(), [501, 20004, 20005, 4, 2, 3, 1, 5, 6, 7]);
    choose(1);
    assert.deepEqual(visible(), [7, 6, 5, 1, 3, 2, 4, 501, 20004, 20005]);
    choose(2);
    assert.deepEqual(visible(), [3, 4, 1, 5, 2, 6, 7, 501, 20004, 20005]);
    choose(2);
    assert.deepEqual(visible(), [7, 6, 2, 1, 5, 3, 4, 501, 20004, 20005]);
    choose(3);
    assert.deepEqual(visible(), [501, 20004, 20005, 3, 2, 5, 6, 1, 7, 4]);
    choose(3);
    assert.deepEqual(visible(), [2, 3, 5, 6, 1, 7, 4, 501, 20004, 20005]);
    assert.equal(window._sortList.active, false);
    assert.equal(window._sortLabel.string, '默认');
    window._isHome = true;
    equipment.length = 0;
    consumables.length = 0;
    window.refreshItems();
    assert.deepEqual(visible(), []);
});

test('选项冒泡不重开菜单，外部触摸关闭，销毁移除监听并恢复局内暂停', () => {
    /** 当前窗口及画布 */
    const { window, canvas, resumed } = createContext(false);
    window.onSortButtonTouch({ target: window._sortButton });
    assert.equal(window._sortList.active, true);
    assert.equal(window._sortArrow.scale.x, 1);
    assert.equal(window._sortArrow.scale.y, -1);
    window._sortList.getChildByName('type_1').click();
    window.onSortButtonTouch({ target: window._sortList.getChildByName('type_1') });
    assert.equal(window._sortList.active, false);
    assert.equal(window._sortArrow.scale.y, 1);
    assert.equal(canvas.events.size, 0);
    window.setSortExpanded(true);
    canvas.events.get('start')({ target: window.views.main });
    assert.equal(window._sortList.active, false);
    window.setSortExpanded(true);
    window.onDestroy();
    assert.equal(canvas.events.size, 0);
    assert.equal(resumed(), 1);
});
