'use strict';
/** 测试入口、断言、源码读取及项目锁定的编译器 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
/** 正式方法提取器和无引擎模块加载器 */
const { extractClass, load, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式词条枚举和源码路径 */
const types = load('assets/script/game/battle/ui/EntrySelect/entrySelectTypes.ts');
const directory = 'assets/script/game/battle/ui/EntrySelect/';
/** 卡牌使用正式显隐、展示重置和回收方法 */
const Card = extractClass(directory + 'entrySelectCard.ts', ['setRecommended', 'prepareDisplay', 'resetForRecycle'], { Animation: class {} });
/** 界面基础类替身，仅隔离引擎依赖 */
class BaseWindow {
    constructor() { this.views = {}; }
}
/** 窗口模块明确依赖，排序方法和常量使用完整正式源码 */
const dependencies = {
    cc: { _decorator: { ccclass: () => value => value },
        Node: { EventType: { TOUCH_START: 'touch-start', TOUCH_MOVE: 'touch-move', TOUCH_END: 'touch-end' } } },
    '../../../../framework/base/baseWindow': { BaseWindow },
    '../../../../app': { default: {} },
    '../../../entity/hero/heroController': {},
    '../../../entity/hero/heroStats': {},
    './entrySelectCandidateService': {},
    '../../../../framework/manager/sdkMgr': {},
    './entrySelectTypes': types,
};
/** 正式窗口源码和转译后的模块 */
const source = fs.readFileSync(path.resolve(__dirname, '..', directory + 'entrySelectWindow.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true,
} }).outputText;
const container = { exports: {} };
new Function('require', 'module', 'exports', compiled)(name => {
    assert.ok(Object.hasOwn(dependencies, name), `未声明的推荐测试依赖: ${name}`);
    return dependencies[name];
}, container, container.exports);
/** 正式窗口类及当前武器配置 */
const Window = container.exports.EntrySelectWindow;
const weapons = Object.values(readConfig('optionData')).filter(row => row.optionType === 'weapon' && row.level === 1);

/** 构造指定展示等级的武器候选 */
function weapon(entryId, nextLevel = 1, isAdvance = false) {
    return { nextLevel, weaponEntryRuntime: { entryId: isAdvance ? entryId + 9000 : entryId,
        isAdvance, sourceWeaponEntryId: isAdvance ? entryId : 0 } };
}

/** 构造指定属性候选，等级不参与推荐 */
function stats(key, nextLevel = 1) {
    return { nextLevel, entryRuntime: { key } };
}

/** 使用正式卡牌显隐方法，初始状态故意保留旧标签以检查刷新 */
function card() {
    /** 推荐标签动画播放状态 */
    const animation = { isPlaying: false, play() { this.isPlaying = true; }, stop() { this.isPlaying = false; } };
    /** 固定层级 entry/tag 中的推荐标签 */
    const tag = { active: true, getComponent() { return animation; } };
    return Object.assign(new Card(), { views: { entry: { getChildByName(name) {
        assert.equal(name, 'tag');
        return tag;
    } } }, _displayVersion: 0 });
}

/** 按真实窗口模式配置候选，再运行正式推荐逻辑 */
function display(mode, candidates) {
    /** 本轮窗口及对应候选字段 */
    const window = new Window();
    window.model = mode;
    window._statsEntryCandidateList = mode === types.entryWindowModel.stats ? candidates : [];
    window._weaponEntryCandidateList = [types.entryWindowModel.weapon, types.entryWindowModel.advanceWeapon].includes(mode) ? candidates : [];
    window._mixedEntryCandidateList = candidates;
    window._displayedCardRuntimeList = candidates.map(() => ({ card: card() }));
    window.refreshRecommendation();
    return window;
}

/** 读取当前标签显隐状态 */
function tags(window) {
    return window._displayedCardRuntimeList.map(runtime => runtime.card.views.entry.getChildByName('tag').active);
}

test('全部十种武器按指定顺序比较，高等级始终优先，进化沿用来源顺序', () => {
    /** 已确认的武器优先顺序及正式窗口 */
    const order = [1001, 1009, 1010, 1005, 1003, 1007, 1002, 1006, 1011, 1008];
    const window = new Window();
    assert.deepEqual(weapons.map(row => row.optionId).sort(), [...order].sort());
    for (const [index, entryId] of order.entries()) {
        assert.equal(window.getWeaponRecommendationValue(weapon(entryId)),
            window.getWeaponRecommendationValue(weapon(entryId, 1, true)));
        for (const lowerId of order.slice(index + 1)) {
            assert.ok(window.getWeaponRecommendationValue(weapon(entryId, 2)) > window.getWeaponRecommendationValue(weapon(lowerId, 2)));
        }
        assert.ok(window.getWeaponRecommendationValue(weapon(entryId, 2)) > window.getWeaponRecommendationValue(weapon(1001, 1)));
        assert.ok(window.getWeaponRecommendationValue(weapon(entryId)) > window.getStatsRecommendationValue(stats('attack', 6)));
    }
    assert.throws(() => window.getWeaponRecommendationValue(weapon(9999)), /武器未配置推荐顺序/);
});

test('属性忽略等级，功能性属性并列且排在回血后面', () => {
    /** 已确认的属性顺序及正式窗口 */
    const order = ['attack', 'critRate', 'moveSpeed', 'cooldownReduce', 'skillRange', 'duration', 'damageReduction', 'healthRegen'];
    const window = new Window();
    for (const [index, key] of order.entries()) {
        assert.equal(window.getStatsRecommendationValue(stats(key, 1)), window.getStatsRecommendationValue(stats(key, 6)));
        for (const lowerKey of order.slice(index + 1).concat(['expGain', 'pickupRange'])) {
            assert.ok(window.getStatsRecommendationValue(stats(key, 1)) > window.getStatsRecommendationValue(stats(lowerKey, 6)));
        }
    }
    assert.equal(window.getStatsRecommendationValue(stats('expGain')), window.getStatsRecommendationValue(stats('pickupRange')));
});

test('属性、武器、进化及混合模式均只显示一个标签，同级同类保留靠前卡牌', () => {
    assert.deepEqual(tags(display(types.entryWindowModel.stats, [stats('critRate', 6), stats('attack'), stats('moveSpeed')])), [false, true, false]);
    assert.deepEqual(tags(display(types.entryWindowModel.stats, [stats('expGain'), stats('pickupRange')])), [true, false]);
    for (const mode of [types.entryWindowModel.weapon, types.entryWindowModel.advanceWeapon]) {
        assert.deepEqual(tags(display(mode, [weapon(1001), weapon(1008, 2), weapon(1009)])), [false, true, false]);
        assert.deepEqual(tags(display(mode, [weapon(1001), weapon(1001)])), [true, false]);
    }
    /** 两属性一武器及两武器一属性，均保证武器优先 */
    for (const candidates of [
        [{ type: 1, statsEntryCandidate: stats('attack', 6) }, { type: 2, weaponEntryCandidate: weapon(1008) }, { type: 1, statsEntryCandidate: stats('critRate', 6) }],
        [{ type: 2, weaponEntryCandidate: weapon(1001) }, { type: 2, weaponEntryCandidate: weapon(1008, 2) }, { type: 1, statsEntryCandidate: stats('attack', 6) }],
    ]) {
        assert.deepEqual(tags(display(types.entryWindowModel.mixing, candidates)), [false, true, false]);
    }
});

test('刷新重新比较，卡牌回收和重新展示清除旧标签，彩词条不参与当前排序', () => {
    /** 本轮属性窗口及复用的旧推荐卡牌 */
    const window = display(types.entryWindowModel.stats, [stats('attack'), stats('critRate'), stats('moveSpeed')]);
    window._statsEntryCandidateList = [stats('pickupRange'), stats('healthRegen'), stats('attack')];
    window.refreshRecommendation();
    assert.deepEqual(tags(window), [false, false, true]);
    /** 上一轮推荐卡牌，继续验证回收与重新展示 */
    const reusedCard = window._displayedCardRuntimeList[2].card;
    reusedCard.resetForRecycle();
    assert.equal(reusedCard.views.entry.getChildByName('tag').active, false);
    assert.equal(reusedCard.views.entry.getChildByName('tag').getComponent().isPlaying, false);
    assert.equal(reusedCard._clickHandler, null);
    reusedCard.setRecommended(true);
    assert.equal(reusedCard.views.entry.getChildByName('tag').getComponent().isPlaying, true);
    reusedCard.prepareDisplay(() => true);
    assert.equal(reusedCard.views.entry.getChildByName('tag').active, false);
    assert.equal(reusedCard.views.entry.getChildByName('tag').getComponent().isPlaying, false);
    assert.deepEqual(tags(display(types.entryWindowModel.colorAffix, [{ type: 3 }, { type: 3 }])), [false, false]);
    assert.deepEqual(tags(display(types.entryWindowModel.mixing, [{ type: 3 }, { type: 1, statsEntryCandidate: stats('pickupRange') }])), [false, true]);
});

test('三个实际卡牌预制体均提供唯一的推荐标签节点', () => {
    for (const name of ['entrySelectStats', 'entrySelectWeapon', 'entrySelectWeaponAdv']) {
        /** 当前预制体序列化数据及推荐节点 */
        const prefab = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/battle/battleCommon/prefab/common', name + '.prefab'), 'utf8'));
        const nodes = prefab.filter(item => item.__type__ === 'cc.Node' && item._name === 'tag');
        assert.equal(nodes.length, 1, name);
        assert.equal(prefab[nodes[0]._parent.__id__]._name, 'entry');
        /** 推荐根节点的动画组件 */
        const animation = nodes[0]._components.map(ref => prefab[ref.__id__]).find(item => item.__type__ === 'cc.Animation');
        assert.ok(animation._defaultClip.__uuid__);
        assert.equal(animation.playOnLoad, false);
    }
});

/** 构造可控时钟，只替换引擎定时、节点与动画接口 */
function idleHintWindow() {
    /** 当前窗口、定时任务及触摸监听 */
    const window = new Window();
    const timers = new Map();
    const listeners = [];
    /** 当前时刻、动画播放次数与停止次数 */
    let now = 0;
    let plays = 0;
    let stops = 0;
    window.views.btn_2 = {
        scale: 1,
        setScale(x, y, z) { assert.equal(x, y); assert.equal(y, z); this.scale = x; },
        getComponent() { return window._takeAllHintAnimation; },
        getChildByName(name) { assert.equal(name, 'touch'); return window._takeAllHintTouch; },
    };
    window._takeAllHintTouch = { active: false };
    window._takeAllHintAnimation = {
        stop() { stops++; },
        play() { plays++; window.views.btn_2.scale = 1.25; },
    };
    window.node = { on(event, callback, target, capture) { listeners.push({ event, callback, target, capture }); } };
    window.bindClickEvent = () => {};
    window.refreshActionButtonState = () => window.resetTakeAllIdleHint();
    window._statsEntryCandidateList = [stats('attack')];
    window.scheduleOnce = (callback, delay) => timers.set(callback, now + delay);
    window.unschedule = callback => timers.delete(callback);
    return { window, timers, listeners, get plays() { return plays; }, get stops() { return stops; },
        advance(seconds) {
            now += seconds;
            for (const [callback, due] of timers) {
                if (due <= now) { timers.delete(callback); callback.call(window); }
            }
        } };
}

test('无操作满三秒只播放一次，触摸后停止动画、恢复缩放并从零计时', () => {
    /** 正式提示逻辑及可控时钟 */
    const state = idleHintWindow();
    state.window.bindActionButtons();
    assert.equal(state.listeners.length, 3);
    assert.ok(state.listeners.every(listener => listener.capture === true));
    state.advance(2.9);
    assert.equal(state.plays, 0);
    state.advance(0.1);
    assert.equal(state.plays, 1);
    assert.equal(state.window._takeAllHintTouch.active, true);
    state.advance(10);
    assert.equal(state.plays, 1);
    state.listeners[0].callback.call(state.window);
    assert.equal(state.window.views.btn_2.scale, 1);
    assert.equal(state.window._takeAllHintTouch.active, false);
    state.advance(2);
    state.listeners[1].callback.call(state.window);
    state.advance(2);
    assert.equal(state.plays, 1);
    state.advance(1);
    assert.equal(state.plays, 2);
});

test('选择或刷新期间取消提示，恢复可选后重新等待三秒，关闭清除定时', () => {
    /** 已经触发提示的窗口 */
    const state = idleHintWindow();
    state.window.resetTakeAllIdleHint();
    state.advance(3);
    state.window._isProcessing = true;
    state.window.refreshActionButtonState();
    assert.equal(state.timers.size, 0);
    assert.equal(state.window.views.btn_2.scale, 1);
    assert.equal(state.window._takeAllHintTouch.active, false);
    state.advance(10);
    assert.equal(state.plays, 1);
    state.window._isProcessing = false;
    state.window.refreshActionButtonState();
    state.advance(2.9);
    assert.equal(state.plays, 1);
    state.advance(0.1);
    assert.equal(state.plays, 2);
    state.window.stopTakeAllIdleHint();
    assert.equal(state.timers.size, 0);
    assert.equal(state.window.views.btn_2.scale, 1);
    assert.equal(state.window._takeAllHintTouch.active, false);
    state.window._statsEntryCandidateList = [];
    state.window.resetTakeAllIdleHint();
    assert.equal(state.timers.size, 0);
});

test('全领按钮预制体提供默认动画及初始隐藏的手势节点', () => {
    /** 实际窗口预制体、按钮和动画组件 */
    const prefab = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/battle/battleCommon/prefab/window/entrySelectWindow.prefab'), 'utf8'));
    const button = prefab.find(item => item.__type__ === 'cc.Node' && item._name === 'btn_2');
    const animation = button._components.map(ref => prefab[ref.__id__]).find(item => item.__type__ === 'cc.Animation');
    const touch = button._children.map(ref => prefab[ref.__id__]).find(item => item._name === 'touch');
    assert.equal(touch._active, false);
    assert.equal(animation.playOnLoad, false);
    assert.equal(animation._defaultClip.__uuid__, animation._clips[0].__uuid__);
    assert.equal(button._lscale.x, 1);
});
