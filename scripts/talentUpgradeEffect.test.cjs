/** 自动化测试入口 */
const { test } = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 提取当前正式实现，替换引擎表现依赖 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 对新图层的音效、动画和连点保护执行正式方法 */
function createWindow() {
    /** 模拟三档天赋 */
    const talent = { level: 0, rows: [{ level: 1 }, { level: 2 }, { level: 3 }] };
    /** 购买、音效及动画记录 */
    const state = { purchases: [], sounds: 0, target: null, warnings: [] };
    /** 真实方法依赖 */
    const app = {
        userModel: { talent, evolveTalent(level) {
            state.purchases.push(level);
            if (state.poor) return 'insufficientGold';
            talent.level = level;
            return 'success';
        } },
        uiMgr: { showTopWindow(event, message) { state.warnings.push(message); } },
        audioMgr: { playUpgradeEffectClip() { state.sounds++; } },
        notification: { emit() { state.window.focusNext(); } },
    };
    /** 捕获缓动和完成回调 */
    const tween = target => {
        state.target = target;
        return { to() { return this; }, call(callback) { state.finish = callback; return this; }, start() {} };
    };
    /** 提取商业代码中的选择与扣费逻辑 */
    const Window = extractClass('assets/script/game/window/talentWindow.ts', ['evolve', 'focusNext', 'nextOf'],
        { app, tween, TILES: [21, 25, 29], AppEventType: {} });
    /** 当前层级测试替身 */
    const layers = Array.from({ length: 31 }, () => ({ scale: { clone: () => ({ multiplyScalar() {} }) } }));
    state.window = Object.assign(new Window(), {
        _page: { layers }, _start: 0, _busy: false, _tracks: new Map([['attack', [talent.rows[0], talent.rows[2]]]]),
        select(row) { this._selected = row; },
    });
    state.window.focusNext();
    return Object.assign(state, { talent, layers });
}

test('使用本次升级图标和音效，连点不重复购买，动画后可进化下一档', () => {
    /** 界面状态 */
    const state = createWindow();
    /** 测试窗口 */
    const window = state.window;
    window.evolve(window._selected);
    assert.equal(state.target, state.layers[22]);
    assert.equal(state.sounds, 1);
    assert.equal(window._selected.level, 2);
    window.evolve(window._selected);
    assert.deepEqual(state.purchases, [1]);
    state.finish();
    window.evolve(window._selected);
    assert.equal(state.target, state.layers[26]);
    assert.deepEqual(state.purchases, [1, 2]);
    assert.equal(state.sounds, 2);
});

test('金币不足不播放动画且允许重新购买', () => {
    /** 界面状态 */
    const state = createWindow();
    state.poor = true;
    state.window.evolve(state.window._selected);
    assert.deepEqual(state.warnings, ['勾玉不足']);
    assert.equal(state.target, null);
    assert.equal(state.sounds, 0);
    state.poor = false;
    state.window.evolve(state.window._selected);
    assert.equal(state.sounds, 1);
});

test('跨属性选择仅预览，越级与满级不扣费', () => {
    /** 界面状态 */
    const state = createWindow();
    state.window.evolve(state.talent.rows[2]);
    assert.equal(state.window._selected.level, 3);
    state.window.evolve(state.window._selected);
    assert.deepEqual(state.purchases, []);
    state.talent.level = 3;
    state.window.focusNext();
    state.window.evolve(state.window._selected);
    assert.equal(state.window._selected.level, 3);
    assert.deepEqual(state.purchases, []);
});

test('分类列表逐项定位尚未购买的属性，满级后保留最后一档', () => {
    /** 界面状态 */
    const state = createWindow();
    assert.equal(state.window.nextOf('attack').level, 1);
    state.talent.level = 1;
    assert.equal(state.window.nextOf('attack').level, 3);
    state.talent.level = 3;
    assert.equal(state.window.nextOf('attack').level, 3);
});
test('升级音效使用现有音量与音效开关，不绕过音频管理器', () => {
    /** 正式音效入口 */
    const Audio = extractClass('assets/script/framework/manager/audioMgr.ts', ['playUpgradeEffectClip', 'playEffect']);
    /** 音效调用记录 */
    const calls = [];
    /** 当前音效服务 */
    const audio = new Audio();
    Object.assign(audio, { _isEffectEnabled: true, userVolume01: 0.4, audioSource2: { playOneShot: (clip, volume) => calls.push({ clip, volume }) } });
    /** 音频管理器持有的固定音效资源 */
    const clip = { name: 'sfx_upgrade_effect' };
    audio.upgradeEffectClip = clip;
    audio.playUpgradeEffectClip();
    assert.deepEqual(calls, [{ clip, volume: 0.4 }]);
    audio._isEffectEnabled = false;
    audio.playUpgradeEffectClip();
    audio._isEffectEnabled = true;
    audio.userVolume01 = 0;
    audio.playUpgradeEffectClip();
    assert.equal(calls.length, 1);
});

