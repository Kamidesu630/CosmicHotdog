/** 测试运行器、断言及正式方法提取。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式虚拟列表和真实预制体测试环境。 */
const { cc, buildPrefab, VerticalVirtualList } = require('./virtualListTestHelpers.cjs');

/** 初始化正式选关列表，选择业务单独记录以隔离资源加载。 */
function createLevelContext(table, mapId, highestUnlocked) {
    /** 正式窗口中的关卡容器。 */
    const root = buildPrefab('assets/res/lobby/ui/battlePrepWindow/prefab/window/battlePrepWindow.prefab');
    const sceleLevel = root.getChildByName('sceleLevel');
    /** 本次业务选择记录。 */
    const selected = [];
    const app = { combatData: { mapId }, dataConfig: { getTable: () => table }, userModel: { getMapHighestUnlockedLevel: () => highestUnlocked }, audioMgr: { playClickClip() {} } };
    const Window = extractClass('assets/script/game/window/battlePrepWindow.ts', ['initLevelList', 'scrollSelectedLevelToCenter'], {
        ...cc, app, VerticalVirtualList, NORMAL_LEVEL_GRID_COLOR: 'normal',
    });
    const window = Object.assign(new Window(), {
        views: { sceleLevel }, _levelViews: new Map(),
        callbacks: [], scheduleOnce: cc.Component.prototype.scheduleOnce, flush: cc.Component.prototype.flush,
        bindClickEvent(node, callback) { node.click = callback; },
        selectLevel(id) { this._selectedMapId = id; selected.push(id); },
    });
    window.initLevelList();
    /** 可见格子按数据顺序排列。 */
    const visible = () => [...window._levelViews].filter(([node]) => node.active && node.parent.active)
        .sort(([left], [right]) => right.parent.position.y - left.parent.position.y || left.position.x - right.position.x);
    return { window, app, selected, visible };
}

test('地图大关、小关和组合编号配置完整，两份正式配置一致', () => {
    /** 正式地图配置及编号唯一性记录。 */
    const table = readConfig('mapData');
    const numbers = new Set();
    assert.equal(Object.keys(table).length, 201);
    assert.equal(table[0].bigLevel, 0);
    assert.equal(table[0].smallLevel, 0);
    assert.equal(table[0].physical, 0);
    for (const [id, row] of Object.entries(table)) {
        if (Number(id) === 0) continue;
        assert.equal(row.bigLevel, 1);
        assert.equal(row.smallLevel, Number(id));
        assert.equal(row.levelName, `${row.bigLevel}-${row.smallLevel}`);
        numbers.add(row.levelName);
    }
    assert.equal(numbers.size, 200);
    assert.deepEqual(table, JSON.parse(fs.readFileSync(path.join(__dirname, '../配置表_程序/gameConfig/mapData.json'), 'utf8')));
});

test('准备列表按大关筛选并按小关排序，显示小关且解锁仍使用唯一id', () => {
    /** 故意让唯一id与大关、小关不同，并让两个大关共享地图键。 */
    const table = {
        1: { bigLevel: 1, smallLevel: 1, mapKey: 'forest' },
        101: { bigLevel: 2, smallLevel: 2, mapKey: 'forest' },
        102: { bigLevel: 2, smallLevel: 1, mapKey: 'forest' },
        103: { bigLevel: 2, smallLevel: 3, mapKey: 'forest' },
    };
    /** 运行正式列表，验证排序、锁定与复用点击绑定。 */
    const { window, selected, visible } = createLevelContext(table, 102, 102);
    assert.deepEqual(visible().map(([, view]) => view.label.string), ['1', '2', '3']);
    assert.deepEqual(visible().map(([, view]) => view.lock.active), [false, false, true]);
    assert.equal(window._selectedMapId, 101);
    assert.equal(selected[0], 101);
    visible()[0][0].click();
    assert.equal(selected.at(-1), 102);
    visible()[2][0].click();
    assert.equal(selected.at(-1), 102);
});

test('功能锁定提示组合大关和小关，不使用唯一id或手写旧编号', () => {
    /** 捕获用户实际看到的提示。 */
    const tips = [];
    const table = { 101: { bigLevel: 2, smallLevel: 3, levelName: '旧编号' } };
    const app = { dataConfig: { getTable: () => table }, uiMgr: { showTopWindow: (event, message) => tips.push(message) } };
    const Window = extractClass('assets/script/game/window/startWindow.ts', ['showFeatureUnlockTip'], { app, AppEventType: { GAME_TIPS_WINDOW: 'tips' } });
    new Window().showFeatureUnlockTip(101);
    assert.deepEqual(tips, ['需要通关2-3解锁']);
});

test('教程结束后准备列表切回正式关卡，新玩家展示第1关，老玩家保留最高解锁且不列出第0关', () => {
    for (const highestUnlocked of [1, 20]) {
        /** 包含独立教程大关的真实运行配置 */
        const table = readConfig('mapData');
        /** 真实网格尺寸下仅创建可见行与缓冲行。 */
        const { window: prep, app, visible } = createLevelContext(table, 0, highestUnlocked);
        assert.equal(app.combatData.mapId, 1);
        assert.equal(prep._selectedMapId, highestUnlocked);
        assert.equal(prep._levelList._dataList.flat().length, 200);
        assert.equal(prep._levelViews.size, 25);
        assert.equal(visible().some(([, view]) => view.label.string === '0'), false);
        assert.equal(visible().find(([, view]) => view.mapId === highestUnlocked)[1].lock.active, false);
        assert.equal(visible().find(([, view]) => view.mapId === highestUnlocked + 1)[1].lock.active, true);
    }
});

test('二百关列表居中定位后反复跨屏滚动，选中状态与点击编号随数据复用', () => {
    /** 使用正式关卡表和布局，最高解锁关卡处于列表末段。 */
    const table = readConfig('mapData');
    const { window, visible } = createLevelContext(table, 1, 180);
    /** 接入正式选择方法，隔离掉落图片等资源加载。 */
    const app = { dataConfig: { getTable: () => table }, userModel: { useHeroId: 1, hasClearedMap: id => id < 180 },
        heroDataSystem: { getHeroPower: () => ({ totalPower: 80000 }) } };
    const Select = extractClass('assets/script/game/window/battlePrepWindow.ts', ['selectLevel'], { ...cc, app });
    window.selectLevel = Select.prototype.selectLevel;
    window.views.titleBg = { getChildByName: () => ({ getComponent: () => ({}) }) };
    window.views.combat = { getChildByName: () => ({ getComponent: () => ({}) }) };
    window.views.through = {};
    window.updatePhysicalCost = () => {};
    window.updateDropGrades = async () => {};
    /** 所有节点在滚动中保持原实例。 */
    const nodes = [...window._levelViews.keys()];
    const scroll = window.views.sceleLevel.getChildByName('levelList').getComponent(cc.ScrollView);
    const initialOffset = scroll.getScrollOffset().y;
    assert.ok(initialOffset > 0);
    assert.deepEqual(visible().filter(([, view]) => view.selected.active).map(([, view]) => view.mapId), [180]);
    for (const offset of [0, 1200, 0, initialOffset, initialOffset - 71.1, initialOffset]) {
        scroll.scrollToOffset(new cc.Vec2(0, offset));
        window.flush();
        assert.deepEqual([...window._levelViews.keys()], nodes);
        assert.ok(visible().filter(([, view]) => view.selected.active).every(([, view]) => view.mapId === 180));
        assert.equal(new Set(visible().map(([, view]) => view.mapId)).size, visible().length);
    }
    /** 复用后的点击读取当前编号；锁定格子不改变业务选择。 */
    visible().find(([, view]) => view.mapId === 179)[0].click();
    assert.equal(window._selectedMapId, 179);
    assert.deepEqual(visible().filter(([, view]) => view.selected.active).map(([, view]) => view.mapId), [179]);
    visible().find(([, view]) => view.mapId === 181)[0].click();
    assert.equal(window._selectedMapId, 179);
    scroll.scrollToOffset(new cc.Vec2(0, 0));
    window.flush();
    visible()[0][0].click();
    assert.equal(window._selectedMapId, 1);
    assert.deepEqual(visible().filter(([, view]) => view.selected.active).map(([, view]) => view.mapId), [1]);
});
