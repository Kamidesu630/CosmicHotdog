/** 关键音效在密集技能播放期间的行为回归 */
const { test } = require('node:test');
/** 断言工具 */
const assert = require('node:assert/strict');
/** 源码读取工具 */
const fs = require('node:fs');
/** 项目路径工具 */
const path = require('node:path');
/** 项目锁定的编译器 */
const ts = require('typescript');

/** 模拟引擎优先淘汰单次音效的声道策略，加载真实音频管理器 */
function createAudioEnvironment() {
    /** 当前占用声道的播放器 */
    const voices = [];
    /** 等待底层加载的播放操作 */
    const pending = [];
    /** 模拟声道分配，保留少量声道便于复现饱和 */
    function allocate(voice) {
        if (voices.length >= 4) {
            /** 优先淘汰的单次音效索引 */
            const index = voices.findIndex(item => item.oneShot);
            voices.splice(index < 0 ? 0 : index, 1)[0].stop();
        }
        voices.push(voice);
    }
    /** 具备独立结束事件的音源节点 */
    class AudioNode {
        constructor(name) { this.name = name; this.events = new Map(); }
        addComponent() { throw new Error('必须使用编辑器绑定的音源'); }
        on(event, callback, target) { this.events.set(event, callback.bind(target)); }
        off(event) { this.events.delete(event); }
        emit(event, source) { this.events.get(event)(source); }
    }
    /** 模拟普通播放器与单次音效的不同播放通道 */
    class AudioSource {
        static EventType = { ENDED: 'ended' };
        constructor() { this.playing = false; this.starts = 0; this.volume = 1; }
        play() {
            this.starts++;
            pending.push(() => { this.playing = true; allocate(this); });
        }
        stop() {
            this.playing = false;
            /** 当前声道索引 */
            const index = voices.indexOf(this);
            if (index >= 0) voices.splice(index, 1);
        }
        finish() { this.stop(); this.node.emit(AudioSource.EventType.ENDED, this); }
        playOneShot() { allocate({ oneShot: true, stop() {} }); }
    }
    /** 转译后的真实音频管理器 */
    const compiled = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../assets/script/framework/manager/audioMgr.ts'), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    /** 当前测试模块导出 */
    const container = { exports: {} };
    /** 当前测试应用状态 */
    const app = { userModel: { isMusic: true, isSound: true } };
    new Function('require', 'exports', compiled)(name => {
        if (name === 'cc') return {
            _decorator: { ccclass: () => Type => Type, property: () => () => {} },
            AudioClip: class {}, AudioSource, Component: class {}, Node: AudioNode,
            math: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) },
        };
        if (name === '../../app') return { default: app };
        if (name === '../../appEventType') return { AppEventType: {} };
        throw new Error(`音频测试未声明依赖: ${name}`);
    }, container.exports);
    /** 真实音频管理器实例 */
    const manager = new container.exports.AudioMgr();
    manager.node = new AudioNode('音频管理器');
    manager.audioSource2 = new AudioSource();
    manager.audioSource3 = new AudioSource();
    manager.audioSource3.node = manager.node;
    manager.onLoad();
    for (const name of ['waringClip', 'defeatClip', 'victoryClip', 'sunriseVictoryClip', 'enemyRampageClip', 'bossLaughClip', 'defeatClip2']) {
        manager[name] = { name };
    }
    return { manager, app, voices, flush() { pending.splice(0).forEach(start => start()); } };
}

test('技能音效填满声道后，警告完整播放并在结束后接续结算', () => {
    /** 当前音频环境 */
    const env = createAudioEnvironment();
    // 先用技能占满声道，再插入关键提示并持续追加技能音效。
    for (let i = 0; i < 4; i++) env.manager.playEffect({ name: '技能释放' });
    env.manager.playWaringClip();
    env.manager.playWaringClip();
    env.manager.playVictoryClip();
    env.flush();
    // 直接验证最终播放入口，避免随机错峰定时器影响声道饱和测试。
    for (let i = 0; i < 100; i++) env.manager.playEffect({ name: '技能命中' });
    /** 编辑器绑定的关键音源 */
    const source = env.manager.audioSource3;
    assert.equal(source.playing, true);
    assert.equal(source.clip, env.manager.waringClip);
    assert.equal(source.starts, 1);
    assert.equal(env.voices.length, 4);
    source.finish();
    env.flush();
    assert.equal(source.starts, 2);
    assert.equal(source.clip, env.manager.victoryClip);
    for (let i = 0; i < 20; i++) env.manager.playEffect({ name: '技能命中' });
    assert.equal(source.playing, true);
    source.finish();
    assert.equal(env.manager.currentCriticalEffect, null);
});

test('关闭音效停止关键音效，重新开启后可以再次播放并保持原音量', () => {
    /** 当前音频环境 */
    const env = createAudioEnvironment();
    env.manager.playDefeatClip();
    env.flush();
    /** 当前失败结算音源 */
    const source = env.manager.audioSource3;
    assert.equal(source.volume, 0.25);
    env.manager.reduceVolume(0.8);
    assert.ok(Math.abs(source.volume - 0.64) < 1e-10);
    env.app.userModel.isSound = false;
    env.manager.onEffectSwitchChanged();
    assert.equal(source.playing, false);
    env.manager.playDefeatClip();
    assert.equal(source.starts, 1);
    env.app.userModel.isSound = true;
    env.manager.onEffectSwitchChanged();
    env.manager.playDefeatClip();
    env.flush();
    assert.equal(source.playing, true);
    assert.equal(source.starts, 2);
});

test('关键资源缺失直接报错，不静默跳过', () => {
    /** 当前音频环境 */
    const env = createAudioEnvironment();
    env.manager.waringClip = null;
    assert.throws(() => env.manager.playWaringClip(), /关键音效资源未配置或尚未加载/);
});

test('任务警告、昼夜提示与结算各入口均受到保护', () => {
    /** 当前待验证入口 */
    for (const method of ['playWaringClip', 'playDefeatClip', 'playVictoryClip', 'playSunriseVictoryClip', 'playEnemyRampageClip', 'playBossLaughClip', 'playDefeatClip2']) {
        /** 当前入口的独立测试环境 */
        const env = createAudioEnvironment();
        env.manager[method]();
        env.flush();
        for (let i = 0; i < 20; i++) env.manager.playEffect({ name: '技能' });
        /** 当前入口对应的受保护音源 */
        const source = env.manager.audioSource3;
        assert.equal(source.playing, true, method);
    }
});

test('共享节点的其他音源结束不推进关键音效，关闭音效清空排队提示', () => {
    /** 当前音频环境 */
    const env = createAudioEnvironment();
    env.manager.playWaringClip();
    env.manager.playVictoryClip();
    env.manager.playVictoryClip();
    env.flush();
    env.manager.node.emit('ended', env.manager.audioSource2);
    assert.equal(env.manager.audioSource3.clip, env.manager.waringClip);
    assert.equal(env.manager.criticalEffectQueue.length, 1);
    env.app.userModel.isSound = false;
    env.manager.onEffectSwitchChanged();
    assert.equal(env.manager.criticalEffectQueue.length, 0);
    assert.equal(env.manager.currentCriticalEffect, null);
    assert.equal(env.manager.audioSource3.playing, false);
});
