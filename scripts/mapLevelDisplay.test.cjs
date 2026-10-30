/** 测试运行器、断言及正式方法提取。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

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
    /** 模拟固定层级组件，仅隔离Cocos节点创建。 */
    function makeLevel() {
        const children = { txt: { getComponent: () => label }, grid: { getComponent: () => grid }, lock: {}, scele: {} };
        const label = {};
        const grid = {};
        return { active: true, label, children, getChildByName: name => children[name] };
    }
    /** 模板、实际列表和节点绑定记录。 */
    const template = makeLevel();
    const levels = [];
    const bound = [];
    const selected = [];
    const content = { getChildByName: () => template, addChild: node => levels.push(node) };
    const app = { combatData: { mapId: 102 }, dataConfig: { getTable: () => table }, userModel: { getMapHighestUnlockedLevel: () => 102 } };
    const Window = extractClass('assets/script/game/window/battlePrepWindow.ts', ['initLevelList'], {
        app, instantiate: makeLevel, Label: 'Label', Sprite: 'Sprite', NORMAL_LEVEL_GRID_COLOR: 'normal',
    });
    const window = Object.assign(new Window(), {
        views: { sceleLevel: { getChildByName: () => ({ getChildByName: () => ({ getChildByName: () => content }) }) } },
        bindClickEvent: (node, callback) => bound.push({ node, callback }),
        selectLevel: (id, node) => selected.push({ id, node }),
        scrollSelectedLevelToCenter() {},
    });
    window.initLevelList();
    assert.deepEqual(levels.map(node => node.label.string), ['1', '2', '3']);
    assert.deepEqual(levels.map(node => node.children.lock.active), [false, false, true]);
    assert.equal(window._selectedMapId, 101);
    assert.equal(selected[0].id, 101);
    assert.equal(bound.length, 2);
    bound[0].callback();
    assert.equal(selected.at(-1).id, 102);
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
        /** 本次创建的正式关卡条目 */
        const levels = [];
        function makeLevel() {
            /** 固定模板的显示子节点 */
            const label = {};
            const children = { txt: { getComponent: () => label }, grid: { getComponent: () => ({}) }, lock: {}, scele: {} };
            return { label, children, getChildByName: name => children[name] };
        }
        /** 准备列表模板与内容容器 */
        const content = { getChildByName: makeLevel, addChild: node => levels.push(node) };
        const app = { combatData: { mapId: 0 }, dataConfig: { getTable: () => table },
            userModel: { getMapHighestUnlockedLevel: () => highestUnlocked } };
        const Prep = extractClass('assets/script/game/window/battlePrepWindow.ts', ['initLevelList'], {
            app, instantiate: makeLevel, Label: 'Label', Sprite: 'Sprite', NORMAL_LEVEL_GRID_COLOR: 'normal',
        });
        const prep = Object.assign(new Prep(), {
            views: { sceleLevel: { getChildByName: () => ({ getChildByName: () => ({ getChildByName: () => content }) }) } },
            bindClickEvent() {}, selectLevel() {}, scrollSelectedLevelToCenter() {},
        });
        prep.initLevelList();
        assert.equal(app.combatData.mapId, 1);
        assert.equal(prep._selectedMapId, highestUnlocked);
        assert.equal(levels.length, 200);
        assert.equal(levels[0].label.string, '1');
        assert.equal(levels.some(node => node.label.string === '0'), false);
        assert.equal(levels[highestUnlocked - 1].children.lock.active, false);
        assert.equal(levels[highestUnlocked].children.lock.active, true);
    }
});
