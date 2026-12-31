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
function createAudioEnvironment(browser = {}) {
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
    /** 模拟编辑器绑定的音源节点 */
    class AudioNode {
        constructor(name) { this.name = name; }
        /** 音源共用节点的结束事件，仅移除指定方法及接收对象。 */
        listeners = [];
        on(type, fn, target) { this.listeners.push({ type, fn, target }); }
        off(type, fn, target) {
            this.listeners = this.listeners.filter(e => e.type !== type || e.fn !== fn || e.target !== target);
        }
        ended(source) {
            for (const e of this.listeners) if (e.type === 'ended') e.fn.call(e.target, source);
        }
        addComponent() { throw new Error('必须使用编辑器绑定的音源'); }
    }
    /** 模拟普通播放器与单次音效的不同播放通道 */
    class AudioSource {
        static EventType = { ENDED: 'ended' };
        constructor() { this.playing = false; this.starts = 0; this.volume = 1; this.version = 0; }
        play() {
            this.stop();
            this.starts++;
            /** 当前加载播放请求的版本，停止后取消旧请求 */
            const version = this.version;
            pending.push(() => {
                if (version !== this.version) return;
                this.playing = true;
                allocate(this);
            });
        }
        stop() {
            this.version++;
            this.playing = false;
            /** 当前声道索引 */
            const index = voices.indexOf(this);
            if (index >= 0) voices.splice(index, 1);
        }
        pause() { this.stop(); }
        finish() { this.stop(); if (this.node) this.node.ended(this); }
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
    new Function('require', 'exports', 'navigator', compiled)(name => {
        if (name === 'cc') return {
            _decorator: { ccclass: () => Type => Type, property: () => () => {} },
            AudioClip: class {}, AudioSource, Component: class {}, Node: AudioNode,
            math: { clamp: (value, min, max) => Math.min(max, Math.max(min, value)) },
        };
        if (name === '../../app') return { default: app };
        if (name === '../../appEventType') return { AppEventType: {} };
        throw new Error(`音频测试未声明依赖: ${name}`);
    }, container.exports, browser);
    /** 真实音频管理器实例 */
    const manager = new container.exports.AudioMgr();
    manager.node = new AudioNode('音频管理器');
    manager.audioSource = new AudioSource();
    manager.audioSource.node = manager.node;
    manager.audioSource2 = new AudioSource();
    manager.audioSource3 = new AudioSource();
    manager.reloadSource = new AudioSource();
    manager.audioSource3.node = manager.node;
    manager.onLoad();
    for (const name of ['waringClip', 'defeatClip', 'victoryClip', 'sunriseVictoryClip', 'enemyRampageClip', 'bossLaughClip', 'defeatClip2']) {
        manager[name] = { name, getDuration: () => 0.4 };
    }
    return { manager, app, voices, flush() { pending.splice(0).forEach(start => start()); } };
}

test('警告和换弹分轨，受击与技能密集时不被首领覆盖，静音后不补播', () => {
    /** 同时触发的两路提示。 */
    const env = createAudioEnvironment(), manager = env.manager;
    manager.reloadStartClip = { name: '开始' };
    manager.reloadReadyClip = { name: '完成' };
    manager.playWaringClip();
    manager.playReloadStart();
    manager.playBossLaughClip();
    env.flush();
    for (let i = 0; i < 100; i++) manager.playEffect({ name: '技能' });
    assert.equal(manager.audioSource3.clip, manager.waringClip);
    assert.ok(manager.audioSource3.playing && manager.reloadSource.playing);
    manager.reduceVolume(0.3);
    assert.equal(manager.reloadSource.volume, 0.09);
    manager.stopReloadCue();
    assert.equal(manager.reloadSource.playing, false);
    manager.playReloadReady();
    env.app.userModel.isSound = false;
    manager.onEffectSwitchChanged();
    env.flush();
    assert.equal(manager.reloadSource.playing, false);
    manager.playReloadStart();
    assert.equal(manager.reloadSource.starts, 2);
});

test('普通伤害、暴击和弹丸命中只占一个短窗口，互不叠加', () => {
    /** 同一弹丸关联的三条音频路径。 */
    const { manager, voices } = createAudioEnvironment();
    manager.enemyCriticalHitClip = {};
    manager.enemyHurtClip = {};
    manager.hero1AttackHitClip = {};
    manager.playEnemyCriticalHitClip();
    manager.playEnemyHurtClip();
    manager.playHero1AttackHitClip();
    assert.equal(voices.length, 1);
    manager.nextImpactMs = 0;
    manager.playHero1AttackHitClip();
    assert.equal(voices.length, 2);
});

test('恢复常规战斗循环取消Boss入场监听和暂停切换，静音时更新目标且恢复后不回Boss音乐', () => {
    for (const enabled of [true, false]) {
        /** 真实音频管理器和编辑器绑定音源的模拟实例。 */
        const env = createAudioEnvironment(), manager = env.manager;
        manager.battleBgmClip = { name: '常规战斗循环' };
        manager.bossBattleBgmClip = { name: 'Boss战循环' };
        manager.bossBattleIntroClip = { name: 'Boss入场', getDuration: () => 5 };
        manager.playBossBattleAudio();
        env.flush();
        assert.equal(manager.node.listeners.length, 1);
        manager.pauseBgAudio();
        assert.equal(manager._isBgAudioPausedByGame, true);
        manager._isMusicEnabled = enabled;
        manager.playBattleLoopAudio();
        env.flush();
        assert.equal(manager.node.listeners.length, 0);
        assert.equal(manager._introPending, false);
        manager.node.ended(manager.audioSource);
        assert.equal(manager._isBgAudioPausedByGame, false);
        assert.equal(manager._targetBgmClip, manager.battleBgmClip);
        assert.equal(manager.audioSource.playing, enabled);
        manager._isMusicEnabled = true;
        manager.resumeTargetBgm();
        env.flush();
        assert.equal(manager.audioSource.clip, manager.battleBgmClip);
        assert.equal(manager.audioSource.loop, true);
        assert.equal(manager.audioSource.playing, true);
    }
});

test('技能音效填满声道后，关键音效受保护且新提示立即替换旧提示', () => {
    /** 当前音频环境 */
    const env = createAudioEnvironment();
    // 先用技能占满声道，再插入关键提示并持续追加技能音效。
    for (let i = 0; i < 4; i++) env.manager.playEffect({ name: '技能释放' });
    env.manager.playWaringClip();
    env.manager.playWaringClip();
    env.flush();
    // 直接验证最终播放入口，避免随机错峰定时器影响声道饱和测试。
    for (let i = 0; i < 100; i++) env.manager.playEffect({ name: '技能命中' });
    /** 编辑器绑定的关键音源 */
    const source = env.manager.audioSource3;
    assert.equal(source.playing, true);
    assert.equal(source.clip, env.manager.waringClip);
    assert.equal(source.starts, 2);
    assert.equal(env.voices.length, 4);
    env.manager.playVictoryClip();
    assert.equal(source.clip, env.manager.victoryClip);
    assert.equal(source.playing, false);
    env.flush();
    assert.equal(source.starts, 3);
    assert.equal(source.clip, env.manager.victoryClip);
    for (let i = 0; i < 20; i++) env.manager.playEffect({ name: '技能命中' });
    assert.equal(source.playing, true);
    source.finish();
    assert.equal(source.playing, false);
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

test('同一关键音效连续调用时按正常播放行为重新开始', () => {
    /** 当前音频环境 */
    const env = createAudioEnvironment();
    env.manager.playWaringClip();
    env.flush();
    env.manager.playVictoryClip();
    env.manager.playVictoryClip();
    env.flush();
    assert.equal(env.manager.audioSource3.clip, env.manager.victoryClip);
    assert.equal(env.manager.audioSource3.starts, 3);
    env.app.userModel.isSound = false;
    env.manager.onEffectSwitchChanged();
    assert.equal(env.manager.audioSource3.playing, false);
});

test('死亡后快速放弃时失败结算立即替换死亡音效，结束后不补播', () => {
    /** 当前待验证的底层加载时机 */
    for (const finishLoading of [false, true]) {
        /** 当前死亡结算测试环境 */
        const env = createAudioEnvironment();
        env.manager.playDefeatClip2();
        if (finishLoading) env.flush();
        env.manager.playDefeatClip();
        assert.equal(env.manager.audioSource3.clip, env.manager.defeatClip);
        assert.equal(env.manager.audioSource3.starts, 2);
        env.flush();
        assert.equal(env.manager.audioSource3.playing, true);
        assert.equal(env.voices.length, 1);
        env.manager.audioSource3.finish();
        env.flush();
        assert.equal(env.manager.audioSource3.starts, 2);
        assert.equal(env.voices.length, 0);
    }
});

test('三套前奏等实际开声结束，只衔接一次，忽略其他音源及暂停期间的时间流逝', () => {
    for (const [play, intro, loop] of [
        ['playStartAudioThenBgm', 'startAudioClip', 'startBgmClip'],
        ['playBattleAudio', 'battleIntroClip', 'battleBgmClip'],
        ['playBossBattleAudio', 'bossBattleIntroClip', 'bossBattleBgmClip'],
    ]) {
        /** 每组使用独立的音源和延迟播放队列。 */
        const env = createAudioEnvironment(), m = env.manager, source = m.audioSource;
        m[intro] = { name: intro };
        m[loop] = { name: loop };
        m[play]();
        assert.equal(source.playing, false);
        assert.equal(source.clip, m[intro]);
        env.flush();
        m.audioSource3.finish();
        assert.equal(source.loop, false);
        assert.equal(source.starts, 1);
        m.pauseBgAudio();
        assert.equal(source.playing, false);
        m.resumeBgAudio();
        env.flush();
        assert.equal(source.clip, m[intro]);
        source.finish();
        env.flush();
        assert.equal(source.clip, m[loop]);
        assert.equal(source.playing, true);
        assert.equal(source.loop, true);
        m.node.ended(source);
        assert.equal(source.starts, 3);
        m[play]();
        m.stopBgAudio();
        env.flush();
        assert.equal(source.playing, false);
        assert.equal(m.node.listeners.length, 0);
    }
});

test('浏览器首触前不积压短音，首触后照常播放，过期反馈不补播', () => {
    /** 浏览器使用的持续激活标志。 */
    const userActivation = { hasBeenActive: false };
    /** 无法自动播放的首次进入场景。 */
    const env = createAudioEnvironment({ userActivation }), m = env.manager;
    m.cityRifleClip = { name: '击发' };
    m.reloadStartClip = { name: '换弹' };
    for (let i = 0; i < 54; i++) m.playCityShot('rifle');
    m.playReloadStart();
    m.playWaringClip();
    env.flush();
    assert.equal(env.voices.length, 0);
    userActivation.hasBeenActive = true;
    m.playCityShot('rifle');
    m.playReloadStart();
    env.flush();
    assert.equal(env.voices.length, 2);
    assert.equal(m.reloadSource.playing, true);
});

test('首次触摸打开设置时前奏仍在等播放，继续之前不出声', () => {
    /** 首次触摸前播放器尚未完成启动。 */
    const env = createAudioEnvironment(), m = env.manager;
    m.battleIntroClip = { name: '开场' };
    m.battleBgmClip = { name: '循环' };
    m.playBattleAudio();
    m.pauseBgAudio();
    env.flush();
    assert.equal(m.audioSource.playing, false);
    m.resumeBgAudio();
    env.flush();
    assert.equal(m.audioSource.playing, true);
    assert.equal(m.audioSource.clip, m.battleIntroClip);
    m.audioSource.finish();
    env.flush();
    assert.equal(m.audioSource.clip, m.battleBgmClip);
});

test('静音进入设置后重新开启音乐，关闭设置才进入循环且不重播前奏', () => {
    /** 使用真实开关回调模拟两次打开设置。 */
    const env = createAudioEnvironment(), m = env.manager;
    m.battleIntroClip = { name: '开场' };
    m.battleBgmClip = { name: '循环' };
    m.playBattleAudio();
    env.flush();
    m.pauseBgAudio();
    env.app.userModel.isMusic = false;
    m.onMusicSwitchChanged();
    m.resumeBgAudio();
    m.pauseBgAudio();
    env.app.userModel.isMusic = true;
    m.onMusicSwitchChanged();
    env.flush();
    assert.equal(m.audioSource.playing, false);
    assert.equal(m.audioSource.starts, 1);
    m.resumeBgAudio();
    env.flush();
    assert.equal(m.audioSource.clip, m.battleBgmClip);
    assert.equal(m.audioSource.loop, true);
    assert.equal(m.audioSource.starts, 2);
});

test('设置窗口关闭只在普通继续时恢复，切场停止，结算不恢复', () => {
    /** 只抽取正式窗口回调，观察其对音频管理器的调用。 */
    const { extractClass } = require('./phase0TestHelpers.cjs');
    for (const state of ['继续', '切场', '结算']) {
        /** 暂停来源与音乐操作记录。 */
        const calls = [], app = {
            combatData: { battlePauseSystem: { hasReason: reason => reason === state } },
            audioMgr: { stopBgAudio: () => calls.push('停止'), resumeBgAudio: () => calls.push('恢复') },
        };
        /** 局内设置关闭时的正式处理函数。 */
        const View = extractClass('assets/script/game/gameView.ts', ['onBattleSettingWindowClosed'],
            { app, BattlePauseReason: { FLOW: '切场' } }, true);
        /** 当前模拟场景。 */
        const view = new View();
        view.isBattleSettlementStarting = () => state === '结算';
        view.onBattleSettingWindowClosed();
        assert.deepEqual(calls, state === '继续' ? ['恢复'] : state === '切场' ? ['停止'] : []);
    }
});
