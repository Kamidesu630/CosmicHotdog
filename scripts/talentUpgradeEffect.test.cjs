/** 自动化测试入口 */
const { test } = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 提取当前正式实现，替换引擎表现依赖 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 创建可观察播放、音效和回收过程的天赋窗口 */
function createWindow() {
    /** 已启动的进度条动画 */
    const tweens = new Map();
    /** 仅在特效尾效阶段执行的定时任务 */
    const scheduled = new Set();
    /** 已回收的特效节点 */
    const recycled = [];
    /** 特效挂载位置记录 */
    const spawned = [];
    /** 音效播放记录 */
    const sounds = [];
    /** 自动切换时的详情刷新与滚动记录 */
    const selections = [];
    /** 引擎动画类型标识 */
    class Animation {}
    Animation.EventType = { FINISHED: 'finished' };
    /** 引擎资源类型标识 */
    class Prefab {}
    /** 引擎粒子类型标识 */
    class ParticleSystem2D {}
    /** 最小缓动器，完成时执行正式回调 */
    const tween = target => {
        /** 当前缓动任务 */
        const task = {
            to(duration, values, options) { Object.assign(this, { duration, values, options }); return this; },
            call(callback) { this.complete = callback; return this; },
            start() { tweens.set(target, this); return this; },
        };
        return task;
    };
    /** 特效节点池及统一音频入口 */
    const app = {
        userModel: { talent: { level: 1, rows: [{}, {}, {}] } },
        globalObjectPoolManager: {
            spawnImmediately(key, parent) {
                /** 单次特效的模拟粒子 */
                const particle = { active: true, particleCount: 3, resetSystem() { this.resets = (this.resets || 0) + 1; }, stopSystem() { this.active = false; } };
                /** 单次特效的模拟动画 */
                const animation = { once(event, callback) { this.finished = callback; }, off() { this.finished = null; }, play() { this.played = true; } };
                /** 从池中取出的表现节点 */
                const node = { parent, active: false, setPosition() {}, setScale() {}, getComponent: () => animation, getComponentsInChildren: () => [particle] };
                spawned.push(node);
                return node;
            },
            recycle(key, node) { recycled.push(node); },
        },
        audioMgr: { playUpgradeEffectClip: () => sounds.push('sfx_upgrade_effect') },
    };
    /** 正式窗口的升级表现方法 */
    const Window = extractClass('assets/script/game/window/talentWindow.ts', [
        'playLineBarAnimation', 'finishUpgradeIcon', 'playUpgradeEffect', 'recycleUpgradeEffect', 'stopUpgradeEffects', 'onDisable',
    ], { app, Animation, Prefab, ParticleSystem2D, tween,
        Tween: { stopAllByTarget: target => tweens.delete(target) }, isValid: node => node.valid,
        TALENT_UPGRADE_EFFECT_POOL_KEY: 'talentUpgradeEffect' });
    /** 当前测试窗口 */
    const window = new Window();
    Object.assign(window, {
        node: { valid: true }, uiReady: Promise.resolve(true), _upgradeEffectVersion: 0,
        _lineBarAnimationDuration: 0.5,
        _pendingUpgradeLevels: new Set(), _unlockedColor: 'white',
        _items: Array.from({ length: 3 }, (_, index) => ({ index, bindingVersion: 1,
            iconBigSprite: { color: 'gray' }, icon: { color: 'gray' },
            line: { color: 'gray' },
            check: { active: false },
            iconBig: { name: `iconBig_${index + 1}` }, upgradeEffect: null, lineBar: {}, lineBarAnimating: false })),
        schedule: callback => scheduled.add(callback), unschedule: callback => scheduled.delete(callback),
        _selected: 0,
        refreshState: () => selections.push({ selected: window._selected }),
        centerSelected: duration => selections.push({ duration }),
    });
    return { window, tweens, scheduled, recycled, spawned, sounds, selections, app };
}

test('第二级先填充前一级连线，完成后特效与音效只在本次升级图标触发一次', async () => {
    /** 本次测试环境 */
    const state = createWindow();
    state.window.playLineBarAnimation(2, state.window._items[1]);
    assert.equal(state.spawned.length, 0);
    assert.equal(state.window._pendingUpgradeLevels.has(2), true);
    assert.equal(state.window._items[1].iconBigSprite.color, 'gray');
    assert.equal(state.window._items[1].icon.color, 'gray');
    assert.equal(state.window._items[1].line.color, 'gray');
    assert.equal(state.window._items[1].check.active, false);
    /** 前一级连接线的缓动任务 */
    const task = state.tweens.get(state.window._items[0].lineBar);
    assert.equal(task.duration, 0.5);
    assert.equal(task.options.easing, 'quadOut');
    task.complete();
    assert.equal(state.window._pendingUpgradeLevels.has(2), false);
    assert.equal(state.window._items[1].iconBigSprite.color, 'white');
    assert.equal(state.window._items[1].icon.color, 'white');
    assert.equal(state.window._items[1].line.color, 'white');
    assert.equal(state.window._items[1].check.active, true);
    await Promise.resolve();
    assert.equal(state.spawned.length, 1);
    assert.equal(state.spawned[0].parent, state.window._items[1].iconBig);
    assert.deepEqual(state.sounds, ['sfx_upgrade_effect']);
    assert.equal(state.window._items[0].upgradeEffect, null);
    assert.equal(state.window._items[1].upgradeEffect.particles[0].resets, 1);
});

test('第一级升级直接播放；主体结束后等待粒子停止发射并完全消散才回收', async () => {
    /** 本次测试环境 */
    const state = createWindow();
    /** 当前升级节点 */
    const item = state.window._items[0];
    state.window.playLineBarAnimation(1, item);
    await Promise.resolve();
    assert.equal(state.tweens.size, 0);
    /** 当前活跃特效 */
    const effect = item.upgradeEffect;
    assert.equal(state.scheduled.size, 0);
    effect.animation.finished();
    assert.equal(state.scheduled.size, 1);
    assert.deepEqual(state.selections, []);
    effect.particles[0].particleCount = 0;
    effect.checkRecycle();
    assert.equal(state.recycled.length, 0);
    assert.deepEqual(state.selections, []);
    effect.particles[0].active = false;
    effect.particles[0].particleCount = 1;
    effect.checkRecycle();
    assert.equal(state.recycled.length, 0);
    effect.particles[0].particleCount = 0;
    effect.checkRecycle();
    assert.deepEqual(state.recycled, [effect.node]);
    assert.equal(item.upgradeEffect, null);
    assert.equal(state.scheduled.size, 0);
    assert.equal(state.window._selected, 1);
    assert.deepEqual(state.selections, [{ selected: 1 }, { duration: 1.5 }]);
    state.window.recycleUpgradeEffect(item);
    assert.equal(state.recycled.length, 1);
});

test('后续档位在连线、主体和尾效全部结束后切换下一档', async () => {
    /** 本次测试环境 */
    const state = createWindow();
    state.app.userModel.talent.level = 2;
    state.window._selected = 1;
    state.window.playLineBarAnimation(2, state.window._items[1]);
    state.tweens.get(state.window._items[0].lineBar).complete();
    await Promise.resolve();
    /** 第二档升级特效 */
    const effect = state.window._items[1].upgradeEffect;
    effect.animation.finished();
    assert.deepEqual(state.selections, []);
    effect.particles[0].active = false;
    effect.particles[0].particleCount = 0;
    effect.checkRecycle();
    assert.deepEqual(state.selections, [{ selected: 2 }, { duration: 1.5 }]);
});

test('满级或较早升级的尾效结束时不触发档位切换', async () => {
    /** 本次测试环境 */
    const state = createWindow();
    state.app.userModel.talent.level = 3;
    state.window._selected = 2;
    for (const item of [state.window._items[0], state.window._items[2]]) {
        await state.window.playUpgradeEffect(item, item.bindingVersion, 0);
        /** 已结束的升级特效 */
        const effect = item.upgradeEffect;
        effect.animation.finished();
        effect.particles[0].active = false;
        effect.particles[0].particleCount = 0;
        effect.checkRecycle();
    }
    assert.equal(state.window._selected, 2);
    assert.deepEqual(state.selections, []);
});

test('等待资源期间换绑或关闭窗口，取消旧请求且不播放音效', async () => {
    /** 本次测试环境 */
    const state = createWindow();
    /** 当前升级节点 */
    const item = state.window._items[1];
    /** 模拟资源加载完成入口 */
    let resolveReady;
    state.window.uiReady = new Promise(resolve => { resolveReady = resolve; });
    /** 待完成的表现请求 */
    const pending = state.window.playUpgradeEffect(item, item.bindingVersion, 0);
    item.bindingVersion++;
    resolveReady(true);
    await pending;
    assert.equal(state.spawned.length, 0);
    /** 关闭之前发出的表现请求 */
    const closing = state.window.playUpgradeEffect(item, item.bindingVersion, 0);
    state.window.onDisable();
    await closing;
    assert.equal(state.spawned.length, 0);
    assert.equal(state.sounds.length, 0);
});

test('关闭时回收所有活跃特效，取消连线动画和尾效检查，重复清理不重复回收', async () => {
    /** 本次测试环境 */
    const state = createWindow();
    await state.window.playUpgradeEffect(state.window._items[0], 1, 0);
    await state.window.playUpgradeEffect(state.window._items[1], 1, 0);
    state.window._items[0].upgradeEffect.animation.finished();
    state.window.playLineBarAnimation(3, state.window._items[2]);
    state.window.onDisable();
    assert.equal(state.recycled.length, 2);
    assert.equal(state.tweens.size, 0);
    assert.equal(state.scheduled.size, 0);
    assert.ok(state.window._items.every(item => item.upgradeEffect === null));
    state.window.onDisable();
    assert.equal(state.recycled.length, 2);
    assert.deepEqual(state.selections, []);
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
