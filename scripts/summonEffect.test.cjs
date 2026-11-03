'use strict';
/** 测试与正式源码转译工具 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

/** 只隔离引擎动画和对象池，执行正式特效脚本。 */
function createEffect() {
    /** 动画完成事件与通知监听 */
    const animationListeners = new Map();
    const listeners = new Map();
    /** 播放、暂停、回收记录 */
    const events = [];
    /** 动画组件替身 */
    class Animation {
        static EventType = { FINISHED: 'finished' };
        on(name, callback, target) { animationListeners.set(name, () => callback.call(target)); }
        off(name) { animationListeners.delete(name); }
        play() { assert.equal(node.active, true, '播放召唤动画前必须激活出池节点'); events.push('play'); }
        stop() { events.push('stop'); }
        pause() { events.push('pause'); }
        resume() { events.push('resume'); }
    }
    /** 基类初始化边界 */
    class BaseWindow { initUI() {} }
    /** 正式模块导出及动画实例 */
    const container = { exports: {} };
    const animation = new Animation();
    /** 特效所在节点与战斗上下文 */
    const node = { active: false, getComponent: () => animation };
    const app = { commonModel: { gameStatus: true }, combatData: { worldRoot: { effectRoot: {} } },
        notification: {
            on(name, callback, target) { listeners.set(name, () => callback.call(target)); },
            off(name) { listeners.delete(name); },
        },
        objectPoolManager: {
            recycle(key, recycledNode) { assert.equal(key, 'summonEffect'); assert.equal(recycledNode, node); events.push('recycle'); node.active = false; effect.onDisable(); },
            async spawnAndInit(key, data, parent, position) {
                assert.equal(key, 'summonEffect');
                assert.equal(parent, app.combatData.worldRoot.effectRoot);
                node.worldPosition = position;
                effect.initUI(data);
                return node;
            },
        },
    };
    /** 转译正式源码 */
    const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname,
        '../assets/script/game/battle/ui/summonEffect.ts'), 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
    }).outputText;
    new Function('require', 'exports', 'module', compiled)(name => {
        if (name === 'cc') return { Animation, _decorator: { ccclass: () => Type => Type } };
        if (name.endsWith('/app')) return { default: app };
        if (name.endsWith('/appEventType')) return { AppEventType: { GAME_PAUSE: 'pause', GAME_START: 'start' } };
        if (name.endsWith('/baseWindow')) return { BaseWindow };
        if (name.endsWith('/battlePauseSystem')) return { BattlePauseReason: { NOVICE: 'novice' } };
        throw new Error('未声明的测试依赖: ' + name);
    }, container.exports, container);
    /** 正式特效组件 */
    const { SummonEffect } = container.exports;
    const effect = new SummonEffect();
    effect.node = node;
    return { SummonEffect, effect, node, app, events, listeners,
        finish: () => animationListeners.get('finished')() };
}

test('特效先播放，指定事件帧只召唤一次，动画结束自动回收', async () => {
    /** 当前特效与固定出生位置 */
    const state = createEffect();
    const position = { x: 40, y: 20, z: 0 };
    let summons = 0;
    await state.SummonEffect.play(position, async () => { summons++; });
    assert.deepEqual(state.events, ['play']);
    assert.equal(summons, 0);
    assert.equal(state.node.worldPosition, position);
    state.effect.summonStart();
    state.effect.summonStart();
    assert.equal(summons, 1);
    state.finish();
    assert.deepEqual(state.events, ['play', 'stop', 'recycle']);
    assert.equal(state.listeners.size, 0);
});

test('特效响应暂停恢复，回收后旧回调失效，再次出池可以召唤', async () => {
    /** 当前特效与两次出生的回调记录 */
    const state = createEffect();
    const summons = [];
    state.app.commonModel.gameStatus = false;
    await state.SummonEffect.play({}, async () => { summons.push('old'); });
    assert.deepEqual(state.events, ['play', 'pause']);
    state.listeners.get('start')();
    state.listeners.get('pause')();
    assert.deepEqual(state.events.slice(-2), ['resume', 'pause']);
    state.effect.onDisable();
    state.effect.summonStart();
    assert.deepEqual(summons, []);
    state.app.commonModel.gameStatus = true;
    await state.SummonEffect.play({}, async () => { summons.push('new'); });
    state.effect.summonStart();
    state.finish();
    assert.deepEqual(summons, ['new']);
});

test('动画遗漏召唤事件时明确报错，禁止在结束时补生成', async () => {
    /** 当前特效与召唤次数 */
    const state = createEffect();
    let summons = 0;
    await state.SummonEffect.play({}, async () => { summons++; });
    assert.throws(state.finish, /未触发 summonStart/);
    assert.equal(summons, 0);
    assert.ok(state.events.includes('recycle'));
});

test('特效正常回收后再次出池会重新激活并在事件帧召唤', async () => {
    /** 复用同一个节点验证连续两次完整召唤。 */
    const state = createEffect();
    /** 动画事件实际生成次数。 */
    let summons = 0;
    for (let index = 0; index < 2; index++) {
        await state.SummonEffect.play({}, async () => { summons++; });
        assert.equal(state.node.active, true);
        state.effect.summonStart();
        state.finish();
        assert.equal(state.node.active, false);
        assert.equal(state.listeners.size, 0);
    }
    assert.equal(summons, 2);
});

test('召唤资源绑定正确，动画单次播放且保留唯一summonStart事件', () => {
    /** 动画、预制体及资源标识 */
    const root = path.join(__dirname, '../assets/res/battle/battleCommon/commonEnemy');
    const clip = JSON.parse(fs.readFileSync(path.join(root, 'anim/rampageAnim_2.anim'), 'utf8'))[0];
    const meta = JSON.parse(fs.readFileSync(path.join(root, 'anim/rampageAnim_2.anim.meta'), 'utf8'));
    const prefab = JSON.parse(fs.readFileSync(path.join(root, 'prefab/rampage_2.prefab'), 'utf8'));
    const animation = prefab.find(value => value.__type__ === 'cc.Animation');
    assert.equal(clip.wrapMode, 1);
    assert.equal(animation._defaultClip.__uuid__, meta.uuid);
    assert.equal(clip._events.length, 1);
    assert.equal(clip._events[0].func, 'summonStart');
    assert.ok(clip._events[0].frame > 0 && clip._events[0].frame < clip._duration);
});
