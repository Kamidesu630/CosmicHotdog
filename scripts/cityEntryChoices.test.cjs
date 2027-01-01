'use strict';
/** 测试运行器与严格断言。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 读取正式源码，窗口与英雄只替换引擎边界。 */
const { load, extractClass } = require('./phase0TestHelpers.cjs');
/** 城市局会话和规则。 */
const { CityEntrySession } = load('assets/script/game/battle/ui/EntrySelect/cityEntrySession.ts');
const { CITY_ENTRY_RULES } = load('assets/script/game/battle/ui/EntrySelect/cityEntryPool.ts');

/** 每局独占一次全领入口，续局使用新会话。 */
const commits = new WeakMap();
/** 仅数据层测试模拟已通过的授权，窗口测试另行验证真实签发条件。 */
function takeAll(session, revision) {
    if (!commits.has(session)) commits.set(session, session.bindTakeAll());
    return commits.get(session)(revision);
}

/** 与持久化相同的序列化边界。 */
function resume(session, level) {
    /** 独立存档。 */
    const saved = JSON.parse(JSON.stringify(session.snapshot()));
    return CityEntrySession.restore(saved.hero, saved.weapon, level, saved);
}

test('双角色四枪全领到100，连续升级、逐轮续局与重复请求均不多得或断档', () => {
    for (const hero of [1, 2]) for (const weapon of Object.keys(CITY_ENTRY_RULES.weapons)) {
        /** 单局，以及独立统计的已取得等级。 */
        let session = new CityEntrySession(hero, weapon);
        const levels = new Map();
        assert.deepEqual(takeAll(session, 0), []);
        assert.equal(session.reroll(0), false);
        session.onLevelUp(120);
        /** 已提交的轮次，最后若只剩两组可抽，可能多于三十四轮。 */
        let round = 0;
        for (; session.total < 100; round++) {
            assert.ok(round < 100);
            /** 保存并恢复当前手牌。 */
            const saved = session.snapshot();
            session = resume(session, 120);
            session.onLevelUp(120);
            session.onLevelUp(2);
            assert.deepEqual(session.snapshot(), saved);
            /** 本轮按剩余容量截短，避免展示不能同时取得的牌。 */
            const { choices, pending, rounds, total } = saved;
            assert.equal(rounds, round);
            assert.equal(total, [...levels.values()].reduce((sum, rank) => sum + rank, 0));
            assert.equal(pending, 100 - total);
            assert.ok(choices.length > 0 && choices.length <= Math.min(3, 100 - total));
            if (total < 90) assert.equal(choices.length, 3);
            assert.equal(new Set(choices).size, choices.length);
            assert.ok(!(choices.includes('SG-06') && choices.includes('SG-07')));
            if (choices.includes('AR-04')) assert.ok(levels.has('AR-03'));
            assert.deepEqual(takeAll(session, round + 1), []);
            assert.deepEqual(takeAll(session, round), choices);
            assert.deepEqual(takeAll(session, round), []);
            for (const id of choices) {
                levels.set(id, (levels.get(id) || 0) + 1);
                assert.ok(levels.get(id) <= 5);
            }
            assert.deepEqual(new Map(session.snapshot().levels), levels);
            assert.ok(!(levels.has('SG-06') && levels.has('SG-07')));
        }
        session = resume(session, 120);
        session.onLevelUp(121);
        assert.equal(session.total, 100);
        assert.equal(session.snapshot().rounds, round);
        assert.equal(session.snapshot().pending, 0);
        assert.deepEqual(session.draw(), []);
        assert.deepEqual(takeAll(session, session.revision), []);
        assert.equal(session.reroll(session.revision), false);
    }
});

test('刷新只更换当前牌，原有强化不变，同一升级可在读档后单选并继续升级', () => {
    /** 先用原单选，再全选和刷新。 */
    let session = new CityEntrySession(1, 'rifle');
    session.onLevelUp(4);
    assert.ok(session.choose(session.draw()[0]));
    assert.equal(takeAll(session, 1).length, 3);
    /** 保留首次刷新前的全部状态。 */
    const before = session.snapshot();
    assert.equal(session.reroll(1), false);
    assert.equal(session.reroll(3), false);
    assert.equal(session.reroll(2), true);
    assert.ok(session.draw().every(id => !before.choices.includes(id)));
    assert.deepEqual(session.snapshot(), { ...before, rerollsUsed: 1, choices: session.draw() });
    session = resume(session, 4);
    assert.equal(session.rerollsLeft, 0);
    assert.equal(session.revision, 3);
    assert.equal(session.reroll(3), false);
    assert.equal(session.choose(session.draw()[0], 2), false);
    assert.ok(session.choose(session.draw()[0], 3));
    assert.equal(session.snapshot().pending, 0);
    session.onLevelUp(5);
    assert.equal(session.snapshot().pending, 1);
    assert.equal(session.snapshot().rounds, 3);
    assert.equal(session.total, 5);
    assert.equal(new CityEntrySession(1, 'rifle').rerollsLeft, 1);
});

test('剩两组时不可换牌不扣免费次数，短手全领只消耗一次机会', () => {
    /** 十九组已满级，只余两个合法候选。 */
    const ids = new CityEntrySession(1, 'smg').candidates();
    const session = CityEntrySession.restore(1, 'smg', 98, {
        version: 10, hero: 1, weapon: 'smg', startLevel: 1, rounds: 95, total: 95,
        pending: 2, rerollsUsed: 0, choices: ids.slice(19), levels: ids.slice(0, 19).map(id => [id, 5]),
    });
    /** 不可换时手牌和队列保持不变。 */
    const before = session.snapshot();
    assert.equal(session.reroll(95), false);
    assert.deepEqual(session.snapshot(), before);
    assert.deepEqual(takeAll(session, 95), before.choices);
    assert.equal(session.snapshot().pending, 1);
    assert.equal(resume(session, 98).snapshot().rounds, 96);
});

test('互斥、伪造等级、队列与刷新次数均拒绝，整手校验失败不得提交前两项', () => {
    /** 构造合法的三张手牌。 */
    const session = new CityEntrySession(2, 'shotgun');
    session.onLevelUp(3);
    assert.equal(takeAll(session, 0).length, 3);
    /** 本局已领三张，剩一次选择。 */
    const saved = session.snapshot();
    for (const patch of [
        { rounds: -1 }, { rounds: 0 }, { rounds: 1.5 }, { rounds: 2 }, { rounds: undefined },
        { total: 2 }, { total: 4 }, { pending: 0 }, { pending: 2 },
        { rerollsUsed: -1 }, { rerollsUsed: 2 }, { rerollsUsed: 0.5 }, { rerollsUsed: undefined },
        { choices: ['SG-06', 'SG-07', 'common-01'] }, { choices: ['common-01'] },
        { levels: [['common-01', 2], ['common-02', 1]] },
        { levels: [['SG-06', 1], ['SG-07', 1], ['common-03', 1]] },
    ]) assert.throws(() => CityEntrySession.restore(2, 'shotgun', 3, { ...saved, ...patch }), JSON.stringify(patch));
    // 故障注入仅限测试：模拟提交之前最后一项失效。
    session.offered = new Set(['common-01', 'common-02', 'MG-01']);
    /** 失败前快照。 */
    const before = session.snapshot();
    assert.deepEqual(takeAll(session, 1), []);
    assert.deepEqual(session.snapshot(), before);
});

/** 真实暂停系统、英雄及窗口方法，替代节点绘制并记录引擎副作用。 */
function battle(dev, authorizeTakeAll, beforeFrame = false) {
    /** 固定首手覆盖生命、弹匣和支援。 */
    const session = CityEntrySession.restore(1, 'shotgun', 3, {
        version: 10, hero: 1, weapon: 'shotgun', startLevel: 1, rounds: 0, total: 0,
        pending: 2, rerollsUsed: 0, choices: ['common-01', 'SG-02', 'airstrike-01'], levels: [],
    });
    /** 记录触发生命和弹匣刷新的时点。 */
    const effects = [];
    /** 游戏运行环境。 */
    const data = { useCityRifle: true, isBattleFlowActive: true, cityEntries: session, gameOverReason: 0, heroData: {} };
    const app = { combatData: data, commonModel: { gameStatus: true }, battleSaveSystem: { hasPendingResume: false },
        notification: { emit() {}, on() {} }, audioMgr: { playUpgradeEffectClip() { effects.push('确认'); } } };
    /** 模拟构建标记和游戏常量。 */
    const deps = { app, DEV: dev, AppEventType: {}, GameOverReason: { NONE: 0 }, BattlePauseReason: { CITY_ENTRY: 'cityEntry' } };
    /** 从正式源码加载，不执行引擎装饰器。 */
    const Pause = extractClass('assets/script/game/battle/systems/battlePauseSystem.ts',
        ['pause', 'resume', 'isPaused', 'hasOnlyReason', '_emitPauseState'], deps);
    const Stats = extractClass('assets/script/game/entity/hero/heroStats.ts',
        ['selectCityEntry', 'canSelectCityEntry', 'refreshCityEntry', 'cityEntryState'], deps, true);
    const Window = extractClass('assets/script/game/battle/ui/EntrySelect/cityEntryWindow.ts',
        ['ready', 'queue', 'lateUpdate', 'pick', 'hideHand', 'finishHand', 'reroll', 'requestTakeAll',
            'canAct', 'onDisable', 'addListener'], deps);
    /** 本局暂停与英雄实例。 */
    const pause = data.battlePauseSystem = Object.assign(new Pause(), { _pauseReasonSet: new Set() });
    const stats = data.heroData.stats = Object.assign(new Stats(), {
        currentHp: 100, onCurrentHealthChanged() { effects.push('生命' + session.total); },
        getHeroWeapon: () => ({ magazine: { refreshCityCapacity() { effects.push('弹匣' + session.total); } } }),
    });
    /** 每次换牌产生新面板，与实际节点生命周期一致。 */
    const win = Object.assign(new Window(), {
        enabledInHierarchy: true, unlockAt: 0,
        showHand() {
            this.hideHand();
            this.dirty = false;
            this.panel = { activeInHierarchy: true, destroy() {}, getChildByName: () => ({ active: true }) };
        },
    });
    win.addListener({ settingBusy: () => !!data.settingBusy, authorizeTakeAll });
    if (!beforeFrame) {
        win.lateUpdate();
        assert.ok(pause.hasOnlyReason('cityEntry'));
    }
    return { win, data, session, stats, effects, pause, app };
}

test('开发环境可连续全领，先提交整手再刷新效果，拦截连点并只在队列清空时释放暂停', async () => {
    /** 开发环境无需调用授权。 */
    const { win, session, effects, pause, stats } = battle(true, () => assert.fail());
    assert.equal(await win.requestTakeAll(0), true);
    assert.deepEqual(effects, ['生命3', '弹匣3', '确认']);
    assert.equal(stats.currentHp, 100);
    assert.equal(session.airstrikeCount, 5);
    assert.equal(stats.cityEntryState.revision, 1);
    assert.equal(session.snapshot().pending, 1);
    assert.ok(pause.hasOnlyReason('cityEntry'));
    assert.equal(await win.requestTakeAll(1), false);
    win.unlockAt = 0;
    assert.equal(await win.requestTakeAll(0), false);
    assert.equal(await win.requestTakeAll(1), true);
    assert.equal(session.total, 6);
    assert.equal(pause.isPaused(), false);
    assert.equal(win.enabled, false);
    assert.equal(await win.requestTakeAll(2), false);
});

test('正式环境缺失授权、取消、非布尔成功及重复请求均不得直接发放', async () => {
    for (const authorize of [undefined, async () => false, async () => 1]) {
        /** 每种失败独立开局。 */
        const { win, session } = battle(false, authorize);
        assert.equal(await win.requestTakeAll(0), false);
        assert.equal(session.total, 0);
        assert.throws(() => session.bindTakeAll(), /已绑定/);
    }
    /** 延迟授权，刷新后先成功新请求，再返回过期结果。 */
    const callbacks = [];
    const { win, session, stats, effects } = battle(false, () => new Promise(resolve => callbacks.push(resolve)));
    const first = win.requestTakeAll(0);
    assert.equal(await win.requestTakeAll(0), false);
    assert.equal(callbacks.length, 1);
    assert.equal(win.reroll(0), true);
    assert.deepEqual(effects, []);
    win.unlockAt = 0;
    assert.equal(win.reroll(0), false);
    assert.equal(await win.requestTakeAll(0), false);
    assert.equal(stats.selectCityEntry(session.draw()[0], 0, session), false);
    /** 新手牌的有效授权。 */
    const next = win.requestTakeAll(1);
    callbacks[1](true);
    assert.equal(await next, true);
    callbacks[0](true);
    assert.equal(await first, false);
    assert.equal(session.total, 3);
    win.unlockAt = 0;
    win.pick(session.draw()[0], 2);
    assert.equal(session.total, 4);
    assert.equal(session.snapshot().rounds, 2);
});

test('授权期间单选、暂停恢复、设置、窗口停用、存档重入及重开均使旧回调失效', async () => {
    for (const action of ['单选', '暂停', '设置', '停用', '续局', '重开', '保存', '死亡']) {
        /** 记录延迟回调，操作后才确认成功。 */
        let complete;
        const { win, session, pause, data, app, stats } = battle(false, () => new Promise(resolve => { complete = resolve; }));
        const request = win.requestTakeAll(0);
        switch (action) {
            case '单选': win.pick(session.draw()[0], 0); break;
            case '暂停':
                pause.pause('setting');
                assert.equal(win.reroll(0), false);
                win.lateUpdate();
                pause.resume('setting');
                win.lateUpdate();
                break;
            case '设置':
                data.settingBusy = true;
                win.lateUpdate();
                data.settingBusy = false;
                win.lateUpdate();
                break;
            case '停用': win.onDisable(); win.lateUpdate(); break;
            case '续局': data.cityEntries = resume(session, 3); break;
            case '重开':
                data.cityEntries = new CityEntrySession(1, 'shotgun');
                data.cityEntries.onLevelUp(3);
                break;
            case '保存': app.battleSaveSystem.hasPendingResume = true; break;
            case '死亡': stats.currentHp = 0; break;
        }
        win.unlockAt = 0;
        /** 回调前新旧会话应保持各自状态。 */
        const before = data.cityEntries.snapshot();
        complete(true);
        assert.equal(await request, false, action);
        assert.equal(session.total, action === '单选' ? 1 : 0, action);
        assert.deepEqual(data.cityEntries.snapshot(), before);
    }
});

test('升级通知与首帧之间旧入口已选完，窗口不能再暂停或展示空手', () => {
    /** 窗口已收到队列通知，首帧尚未取得暂停。 */
    const { win, stats, session, pause } = battle(true, undefined, true);
    assert.ok(stats.selectCityEntry(session.draw()[0], 0));
    assert.ok(stats.selectCityEntry(session.draw()[0], 1));
    assert.equal(session.snapshot().pending, 0);
    win.lateUpdate();
    assert.equal(pause.isPaused(), false);
    assert.equal(win.enabled, false);
    assert.ok(!win.panel);
});

test('只剩霰弹互斥对和一张通用牌时，刷新换向且保留合法短手', () => {
    /** 留下两个互斥方向及同一通用项。 */
    const full = new CityEntrySession(1, 'shotgun').candidates()
        .filter(id => !['SG-06', 'SG-07', 'common-01'].includes(id));
    const session = CityEntrySession.restore(1, 'shotgun', 98, {
        version: 10, hero: 1, weapon: 'shotgun', startLevel: 1, rounds: 95, total: 95,
        pending: 2, rerollsUsed: 0, choices: ['SG-06', 'common-01'], levels: full.map(id => [id, 5]),
    });
    assert.ok(session.reroll(95));
    assert.deepEqual(session.draw(), ['SG-07', 'common-01']);
    assert.equal(session.choose('common-01', 95), false);
    assert.deepEqual(takeAll(session, 96), ['SG-07', 'common-01']);
    assert.equal(session.level('SG-06'), 0);
    assert.equal(session.level('SG-07'), 1);
    assert.ok(!resume(session, 98).draw().includes('SG-06'));
});

test('开发窗口连续请求全领100次，到达实际获得上限后拒绝余下请求且保持运行', async () => {
    /** 先一次性入队全部可用升级。 */
    const { win, session, pause } = battle(true);
    session.onLevelUp(101);
    /** 统计成功轮次及获得量。 */
    let rounds = 0;
    let total = 0;
    for (let i = 0; i < 100; i++) {
        /** 用当前手牌数推导本次应当取得的等级。 */
        const size = session.draw().length;
        win.unlockAt = 0;
        assert.equal(await win.requestTakeAll(session.revision), total < 100);
        if (size) rounds++;
        total += size;
        assert.equal(session.total, total);
        assert.equal(session.snapshot().rounds, rounds);
    }
    assert.equal(total, 100);
    assert.equal(session.snapshot().pending, 0);
    assert.equal(pause.isPaused(), false);
});

test('授权异步异常后不发牌、不锁死，允许本手重试', async t => {
    /** 隔离预期异常日志。 */
    const warning = t.mock.method(console, 'warn', () => {});
    /** 第一次失败后再正常完成。 */
    let attempts = 0;
    const { win, session } = battle(false, async () => {
        if (++attempts === 1) throw new Error('模拟激励视频不可用');
        return true;
    });
    /** 失败不改变手牌或次数。 */
    const before = session.snapshot();
    assert.equal(await win.requestTakeAll(0), false);
    assert.deepEqual(session.snapshot(), before);
    assert.equal(warning.mock.callCount(), 1);
    assert.equal(await win.requestTakeAll(0), true);
    assert.equal(session.total, 3);
});
