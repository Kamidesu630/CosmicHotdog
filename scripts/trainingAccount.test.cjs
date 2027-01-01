'use strict';
/** 正式模块转译与隔离断言。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
/** 固定使用测试前缀，读写永不访问引擎存储。 */
const key = 'fixture:user:snapshot', pending = 'fixture:user:trainingPending';
const first = { nodeId: 'fire.001', expectedRev: 0, quotedPrice: 130 };
/** 编译一次正式源码，按设备分别注入应用服务。 */
function compile(file) {
    /** 本地项目编译输出。 */
    const code = ts.transpileModule(fs.readFileSync('assets/script/' + file + '.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    return new Function('require', 'exports', code + '\nreturn exports;');
}
const account = compile('model/userModel'), cacheModule = compile('framework/manager/localCacheMgr');
const cloudModule = compile('framework/manager/iaaMgr');
/** 每台样机使用独立存储，可在引擎存储边界注入故障。 */
function device(store = new Map()) {
    /** 保存事件、统计和云请求，不进行网络调用。 */
    const events = [], logs = [], uploads = [];
    const io = { getItem: k => store.has(k) ? store.get(k) : null,
        setItem: (k, value) => store.set(k, value), removeItem: k => store.delete(k) };
    const local = cacheModule(() => ({ sys: { localStorage: io } }), {});
    const cache = new local.LocalCacheMgr();
    cache.init('fixture');
    const app = { dataConfig: { getTable: readConfig }, notification: { emit: name => events.push(name) },
        iaaMgr: { async reportItemChangeLog(...args) { logs.push(args); }, async reportCloudSave() { uploads.push(true); } } };
    const { UserModel } = account(name => {
        if (name === '../app') return { default: app };
        if (name.endsWith('/localCacheMgr')) return local;
        if (name.endsWith('/appEventType')) return { AppEventType: { GAME_UPDATE_GOLD: 'gold' } };
        return loadSource(path.posix.normalize('assets/script/model/' + name + '.ts'));
    }, {});
    const user = new UserModel();
    /** 启动与直玩退出均使用真实加载方法。 */
    function open() { cache.prepareGameSave(); user.loadFromLocalCache(cache); return user.trainingSource; }
    /** 先用正式默认快照建档，再附加旧字段与未知字段。 */
    function seed(gold = 500, extra = {}) {
        cache.prepareGameSave();
        const data = user.createDefaultCacheSnapshot();
        data.extra = { old: [1,2,3] };
        Object.assign(data.progress, { gold, talentLevel: 7, clearedMapIdList: [1,2], legacy: ['保留'], ...extra });
        cache.setObject('user', 'snapshot', data);
        return open();
    }
    return { store, user, cache, app, events, logs, uploads, io, seed, open, local, data: () => JSON.parse(store.get(key)) };
}

test('正式主键只写一次，全字段保留，旧天赋独立，重启拒绝重复报价', async () => {
    /** 精确余额与写入计数。 */
    const d = device(), source = d.seed(130), old = d.data();
    let writes = 0;
    d.io.setItem = (k,v) => { if (k === key) writes++; d.store.set(k,v); };
    assert.equal(source.read().rev, 0);
    const results = await Promise.all([source.buy(first), source.buy(first), source.buy({ ...first, nodeId: 'guard.001' })]);
    assert.deepEqual(results.map(x => x.status), ['success','stale','stale']);
    assert.equal(writes, 1);
    assert.deepEqual(d.events, ['gold']);
    assert.equal(d.logs.length, 1);
    assert.equal(d.uploads.length, 1);
    assert.equal(d.user.gold, 0);
    Object.assign(old.progress, { gold: 0, training: { v: 1, catalog: 1, rev: 1, owned: ['fire.001'] } });
    assert.deepEqual(d.data(), old);
    const other = device(d.store), reopened = other.open();
    assert.deepEqual(reopened.read(), results[0].snapshot);
    assert.equal((await reopened.buy(first)).status, 'stale');
    other.user.saveToLocalCache();
    assert.deepEqual(other.data().extra, old.extra);
    assert.deepEqual(other.data().progress.legacy, old.progress.legacy);
    assert.equal(other.data().progress.talentLevel, 7);
    assert.equal(other.events.length, 0);
});

test('差一、锁定、非法及过期请求零写入', async () => {
    /** 各拒绝原因均不改变主键。 */
    for (const [gold, quote, expected, maps] of [
        [129, first, 'insufficient'], [500, first, 'locked', [1]],
        [500, { ...first, nodeId: 'mobility.001' }, 'locked'], [500, { ...first, nodeId: 'fire.002' }, 'locked'],
        [500, { ...first, expectedRev: 1 }, 'stale'], [500, { ...first, quotedPrice: 129 }, 'stale'],
        [500, { ...first, nodeId: 'xxx' }, 'failed'], [500, null, 'failed'],
    ]) {
        const d = device(), source = d.seed(gold, maps ? { clearedMapIdList: maps } : {}), before = new Map(d.store);
        assert.equal((await source.buy(quote)).status, expected);
        assert.deepEqual(d.store, before);
        assert.equal(d.events.length + d.logs.length + d.uploads.length, 0);
    }
});

test('真实统一金币消费、发奖、保存与训练连续交错', async () => {
    /** 购买前同步消费，购买后立刻发奖。 */
    const d = device(), source = d.seed(200);
    d.user.consumeGold(71, '样例');
    assert.equal((await source.buy(first)).status, 'insufficient');
    d.user.addGold(1, '样例');
    const result = source.buy(first);
    d.user.addGold(200, '样例');
    assert.equal((await result).snapshot.gold, 0);
    assert.equal(source.read().gold, 200);
    assert.equal((await source.buy({ nodeId: 'guard.001', expectedRev: 1, quotedPrice: 150 })).status, 'success');
    assert.equal(device(d.store).open().read().gold, 50);
});

test('全百点按旧顺序实扣，满级无第101笔', async () => {
    /** 按原表顺序遍历所有节点。 */
    const d = device(), source = d.seed(744452);
    for (const point of Object.values(source.catalog.tracks).flat().sort((a,b) => a.sourceLevel - b.sourceLevel)) {
        assert.equal((await source.buy({ nodeId: point.id, quotedPrice: point.sourcePrice, expectedRev: point.sourceLevel - 1 })).status, 'success');
    }
    assert.equal(source.read().full, true);
    assert.equal(source.read().gold, 0);
    assert.equal((await source.buy(first)).status, 'stale');
    assert.equal(d.events.length, 100);
    assert.deepEqual(device(d.store).open().read(), source.read());
});

test('缺缓存、禁用、非法版本和损坏历史均拒绝，不删除原档', async () => {
    /** 未挂载和直玩禁用两种情形。 */
    const empty = device();
    await assert.rejects(empty.user.trainingSource.buy(first));
    const source = empty.seed(), before = new Map(empty.store);
    empty.cache.disableModule('user');
    await assert.rejects(source.buy(first));
    assert.deepEqual(empty.store, before);
    for (const training of [null, {}, { v: 2, catalog: 1, rev: 0, owned: [] },
        ...[['fire.002'], ['guard.001','guard.001'], ['mobility.001'], ['?']].map(owned => ({ v:1, catalog:1, rev:owned.length, owned }))]) {
        const d = device(), account = d.seed(500, { training }), raw = d.store.get(key);
        assert.throws(() => account.read());
        await assert.rejects(account.buy(first));
        assert.throws(() => d.user.exportCacheSnapshot());
        assert.equal(d.store.get(key), raw);
    }
});

test('写前失败、静默丢弃、主键写后抛错与索引异常，以读回为准', async () => {
    /** 每次仅注入一个故障。 */
    for (const fault of ['before', 'drop', 'after', 'index', 'journal']) {
        const d = device(), source = d.seed(), committed = fault === 'after' || fault === 'index';
        if (fault === 'index') d.store.set('fixture:user:__module__:user', '[]');
        let written = false;
        d.io.setItem = (k,v) => {
            if (fault === 'journal' && k === pending) throw Error(fault);
            if (k === key && fault === 'before') throw Error(fault);
            if (k === key && fault === 'drop') return;
            if (fault === 'index' && written && k.includes('__module__')) throw Error(fault);
            d.store.set(k,v);
            if (k === key) written = true;
            if (k === key && fault === 'after') throw Error(fault);
        };
        assert.equal((await source.buy(first)).status, committed ? 'success' : 'failed');
        assert.equal(d.events.length, Number(committed));
        assert.equal(d.logs.length, Number(committed));
        assert.equal(d.store.has(pending), false);
        assert.equal(device(d.store).open().read().gold, committed ? 370 : 500);
    }
});

test('写后不可读或部分写入冻结，重开只接受完整旧档或新档', async () => {
    /** 故障发生后禁止普通保存、云导出和重试。 */
    for (const fault of ['old','new','partial','broken']) {
        const d = device(), source = d.seed(), old = d.store.get(key);
        let blocked = false;
        const read = d.io.getItem;
        d.io.getItem = k => {
            if (blocked && k === key) throw Error('故障读回');
            return read(k);
        };
        d.io.setItem = (k,v) => {
            if (k !== key) return d.store.set(k,v);
            blocked = fault === 'new' || fault === 'old';
            if (fault === 'new') d.store.set(k,v);
            if (fault === 'partial') {
                const data = JSON.parse(old);
                data.progress.gold = 370;
                d.store.set(k, JSON.stringify(data));
            }
            if (fault === 'broken') d.store.set(k, '{');
        };
        await assert.rejects(source.buy(first));
        const frozen = new Map(d.store);
        assert.ok(frozen.has(pending));
        await assert.rejects(source.buy(first));
        assert.throws(() => d.user.consumeGold(1,'样例'));
        assert.throws(() => d.user.saveToLocalCache());
        assert.throws(() => d.user.exportCacheSnapshot());
        assert.deepEqual(d.store, frozen);
        assert.equal(d.events.length, 0);
        const restart = device(d.store);
        if (!blocked) {
            assert.throws(() => restart.open());
            assert.deepEqual(d.store, frozen);
        } else {
            const recovered = restart.open();
            assert.equal(recovered.read().gold, fault === 'new' ? 370 : 500);
            if (fault === 'new') assert.equal((await recovered.buy(first)).status, 'stale');
            assert.equal(restart.events.length, 0);
            assert.equal(d.store.has(pending), false);
        }
    }
});

test('训练档缺独立批次标记时阻止清理，旧实例不能撤销交易', async () => {
    /** 双实例复用同一隔离存储。 */
    const d = device(), source = d.seed(), stale = device(d.store);
    stale.open();
    d.store.set(key, JSON.stringify(d.data(), null, 2));
    assert.equal((await source.buy(first)).status, 'success');
    assert.throws(() => stale.user.saveToLocalCache());
    d.cache.setString('battle','mock','保留');
    d.store.delete('fixture:saveControl:epoch');
    const old = new Map(d.store);
    assert.throws(() => device(d.store).open(), /批次/);
    assert.deepEqual(d.store, old);
});

test('发布时可查新余额，监听器抛错和用新报价重入不产生第二笔', async () => {
    /** 模拟监听器发起下一点购买。 */
    const d = device(), source = d.seed();
    let nested;
    d.app.notification.emit = () => {
        const s = source.read();
        nested = source.buy({ nodeId: 'guard.001', expectedRev: s.rev, quotedPrice: s.price });
        throw Error('隔离监听异常');
    };
    assert.equal((await source.buy(first)).status,'success');
    await assert.rejects(nested, /重入/);
    assert.equal(source.read().rev, 1);
    assert.equal(d.logs.length, 1);
});

test('正式云同步分支拒绝过期恢复、未知版本及本地覆盖分叉，不清战斗档', async () => {
    /** 仅运行正式同步决策，上传出口替换为计数。 */
    const d = device(), source = d.seed(), snapshot = d.user.exportCacheSnapshot();
    const { IaaMgr } = cloudModule(() => d.local, {});
    const mgr = Object.create(IaaMgr.prototype);
    let sent = 0;
    Object.assign(mgr, { _userModel: d.user, _localCacheMgr: d.cache, uploadCloudSave: async () => { sent++; } });
    const session = { uid: 1 }, hash = mgr.buildContentHash(snapshot);
    const cloud = { saveEpoch: 1, saveRevision: 4, data: snapshot, contentHash: hash };
    mgr.saveCloudSaveState(1,4,hash);
    d.cache.setString('battle','mock','保留');
    await source.buy(first);
    assert.equal(await mgr.synchronizeSave(session,cloud),'local-newer');
    await assert.rejects(mgr.synchronizeSave(session,{ ...cloud, contentHash:'分叉' }), /基线/);
    await assert.rejects(mgr.synchronizeSave(session,{ ...cloud, saveRevision: 8 }), /冲突/);
    const broken = d.user.exportCacheSnapshot();
    broken.progress.training.v = 2;
    assert.throws(() => d.user.applyCloudCacheSnapshot(broken));
    assert.equal(d.cache.getString('battle','mock'),'保留');
    assert.equal(source.read().gold,370);
    assert.equal(sent,1);
});

/** 两次独立进程分别保存与重开，仅使用本批固定样本文件。 */
if (process.argv[2] === 'save' || process.argv[2] === 'reopen') {
    test('独立进程文件样机 ' + process.argv[2], async () => {
        /** 仅替换 sys.localStorage 的物理介质。 */
        const file = path.join(__dirname, '../待处理事项/游戏迭代/L1-03B/隔离样本.json');
        const save = process.argv[2] === 'save';
        const store = new Map(save ? [] : JSON.parse(fs.readFileSync(file,'utf8')));
        const d = device(store);
        const flush = () => fs.writeFileSync(file, JSON.stringify([...store],null,2) + '\n','utf8');
        d.io.setItem = (k,v) => { store.set(k,v); flush(); };
        d.io.removeItem = k => { store.delete(k); flush(); };
        d.io.getItem = k => {
            if (!fs.existsSync(file) || !store.size) return null;
            const disk = new Map(JSON.parse(fs.readFileSync(file,'utf8')));
            return disk.has(k) ? disk.get(k) : null;
        };
        const source = save ? d.seed(500) : d.open();
        assert.equal((await source.buy(first)).status, save ? 'success' : 'stale');
        assert.equal(source.read().gold,370);
        assert.equal(source.read().rev,1);
        assert.equal(d.events.length, Number(save));
        assert.equal(d.data().progress.talentLevel,7);
        assert.equal(store.has(pending),false);
    });
}

test('外部快照不一致、损坏余额、超出有符号32位的合法余额', async () => {
    /** 隔离主键变更和越界。 */
    const d = device(), source = d.seed(3000000000);
    assert.equal((await source.buy(first)).snapshot.gold,2999999870);
    assert.equal(device(d.store).open().read().gold,2999999870);
    for (const gold of [-1, 0.5, null, '100', Number.MAX_SAFE_INTEGER + 1]) {
        const raw = d.data();
        raw.progress.gold = gold;
        d.store.set(key, JSON.stringify(raw));
        const before = new Map(d.store);
        assert.throws(() => device(d.store).open());
        await assert.rejects(source.buy(first));
        assert.deepEqual(d.store,before);
    }
});

test('校验报价时另一实例先完成同一购买，外层不得二次通知或写入凭据', async () => {
    /** 第二个账号实例与外层共享相同介质。 */
    const d = device(), source = d.seed(), second = device(d.store), other = second.open();
    let nested;
    const quote = { ...first, get quotedPrice() { nested = other.buy(first); return 130; } };
    await assert.rejects(source.buy(quote), /提交前/);
    assert.equal((await nested).status, 'success');
    assert.equal(d.events.length,0);
    assert.equal(second.events.length,1);
    assert.equal(d.store.has(pending),false);
    assert.equal(device(d.store).open().read().gold,370);
});

test('开发空档从零金币开始，四线逐笔实扣，机动仍需32次，续局不重算属性', async () => {
    /** 只使用内存样机和正式默认规则。 */
    const d = device();
    d.app.developmentAccess = true;
    d.app.userModel = d.user;
    d.open();
    d.user.applyGameRules(readConfig('gameRules')[1]);
    /** 按真实面板报价，复用窗口购买方法。 */
    const { extractClass } = require('./phase0TestHelpers.cjs');
    const { TrainingPanel, routes } = loadSource('assets/script/game/window/trainingPanel.ts');
    const { freezeCityTraining } = loadSource('assets/script/model/trainingModel.ts');
    const source = d.user.trainingSource;
    const panel = new TrainingPanel(source);
    assert.deepEqual(routes, ['fire', 'guard', 'vital', 'mobility']);
    assert.equal(panel.done, 0);
    assert.equal(panel.quote, null);
    assert.equal((await source.buy(first)).status, 'insufficient');
    assert.equal(d.user.highestClearedMapId, 0);
    /** 为测试准备恰好能买前三十三点的金币，不更改关卡进度。 */
    const points = Object.values(source.catalog.tracks).flat().sort((a, b) => a.sourceLevel - b.sourceLevel).slice(0, 33);
    d.user.addGold(points.reduce((sum, point) => sum + point.sourcePrice, 0), '训练测试');
    panel.refresh();
    /** 记录窗口回执及短暂禁用。 */
    let confirmations = 0, dismiss;
    d.app.audioMgr = { playUpgradeEffectClip() { confirmations++; } };
    const Window = extractClass('assets/script/game/window/trainingWindow.ts', ['purchase'],
        { app: d.app, isValid: () => true }, true);
    const win = Object.assign(new Window(), { panel, renderPanel() {}, refresh: () => panel.refresh(),
        scheduleOnce(callback) { dismiss = callback; } });
    /** 新局取账号快照，旧局只恢复已保存值。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['cityTraining', 'newCityTraining'], { app: d.app, freezeCityTraining }, true);
    const save = Object.assign(new Save(), { _isEnabled: true, useCityRifle: true });
    const before = save.newCityTraining;
    for (const point of points) {
        panel.route = 'mobility';
        panel.locate();
        if (panel.done < 32) {
            assert.equal(panel.quote, null);
            assert.equal((await source.buy({ nodeId: 'mobility.001', expectedRev: panel.done, quotedPrice: panel.price })).status, 'locked');
        }
        panel.route = point.route;
        panel.locate();
        /** 同一报价重复提交只允许一次成功。 */
        const quote = panel.quote, gold = d.user.gold;
        assert.equal(quote.nodeId, point.id);
        await win.purchase(quote);
        assert.equal(confirmations, point.sourceLevel);
        assert.equal(panel.quote, null);
        assert.equal((await source.buy(quote)).status, 'stale');
        assert.equal(d.user.gold, gold - point.sourcePrice);
        assert.equal(d.data().progress.gold, d.user.gold);
        dismiss();
    }
    assert.equal(d.user.gold, 0);
    assert.deepEqual(d.data().progress.clearedMapIdList, []);
    assert.equal(d.data().hasCompletedFirstGameEntry, false);
    assert.equal(d.data().homeTutorialCompletedMask, 0);
    assert.deepEqual(device(d.store).open().read(), source.read());
    /** 检查正式英雄初始化写入的属性。 */
    d.app.combatData = { useCityRifle: true, cityTraining: save.newCityTraining };
    const Stats = extractClass('assets/script/game/entity/hero/heroStats.ts', ['applyTalentAttributes'], { app: d.app }, true);
    const applied = {};
    const stats = Object.assign(new Stats(), { _characterAttributes: {
        begin() {}, add(key, kind, value) { applied[key] = value; }, end() {},
    } });
    stats.applyTalentAttributes();
    for (const key of ['attack', 'armor', 'maxHp', 'moveSpeed']) {
        assert.ok(applied[key] > 0);
        assert.equal(applied[key], source.read().totals[key]);
    }
    save._pendingSnapshot = { cityTraining: before };
    d.app.combatData.cityTraining = save.cityTraining;
    stats.applyTalentAttributes();
    assert.equal(applied.attack, 0);
    assert.equal(applied.moveSpeed, 0);
});

test('仅布尔开发开关允许零通关购买，异常主档仍冻结，首单不得绕过路线前置', async () => {
    for (const access of [false, undefined, 1, 'true', true]) {
        /** 独立账号保留原始主档用于拒绝路径比对。 */
        const d = device();
        d.app.developmentAccess = access;
        const source = d.seed(500, { clearedMapIdList: [] }), raw = d.store.get(key);
        assert.equal((await source.buy({ ...first, nodeId: 'fire.002' })).status, 'locked');
        if (access !== true) {
            assert.equal((await source.buy(first)).status, 'locked');
            assert.equal(d.store.get(key), raw);
            continue;
        }
        /** 制造内存余额与存储不一致，验证开发模式没有跳过账号保护。 */
        const corrupt = d.data();
        corrupt.progress.gold++;
        d.store.set(key, JSON.stringify(corrupt));
        await assert.rejects(source.buy(first));
        assert.equal(d.user.trainingWriteBlocked, true);
        assert.throws(() => d.user.saveToLocalCache());
        assert.deepEqual(d.data(), corrupt);
    }
});

test('零通关试用二号角色进入真实战斗初始化，续局只取原角色，试用不写入账号', async () => {
    /** 使用账号正式模型和局内会话。 */
    const { extractClass, load } = require('./phase0TestHelpers.cjs');
    const { CityEntrySession } = load('assets/script/game/battle/ui/EntrySelect/cityEntrySession.ts');
    const d = device(), { app, user } = d;
    app.userModel = user;
    app.developmentAccess = true;
    d.open();
    user.applyGameRules(readConfig('gameRules')[1]);
    /** 只传入角色初始化所需的两行运行时字段。 */
    const heroes = new Map([1, 2].map(heroId => [heroId, { heroId, defaultUnlocked: heroId === 1, prefab: '角色' + heroId }]));
    app.heroRuntimeData = { heroRuntimeMap: heroes, getHeroRuntime: id => heroes.get(id), ensureInitialized() {} };
    const Heroes = extractClass('assets/script/game/entity/hero/heroDataSystem.ts',
        ['canDeployHero', 'isHeroUnlocked', 'initializeDefaultWeapons', 'getHeroData'], { app }, true);
    app.heroDataSystem = Object.assign(new Heroes(), { _userModel: user, _heroRuntimeData: app.heroRuntimeData });
    /** 记录启动默认武器补发请求，试用不得增加初始武器。 */
    const grants = [];
    user.equipment.ensureStarterWeapon = id => grants.push(id);
    app.heroDataSystem.initializeDefaultWeapons();
    assert.deepEqual(grants, [1]);
    /** 使用真实角色点击入口。 */
    const Hero = extractClass('assets/script/game/window/heroWindow.ts', ['onClickUseHero', 'onClickAdvanceHero'], { app }, true);
    const hero = Object.assign(new Hero(), { heroId: 2 });
    hero.onClickUseHero();
    await hero.onClickAdvanceHero();
    assert.equal(user.useHeroId, 2);
    assert.equal(user.displayHeroId, 2);
    assert.equal(app.heroDataSystem.getHeroData(2).unlocked, false);
    assert.deepEqual(grants, [1]);
    user.saveToLocalCache();
    assert.equal(d.data().progress.useHeroId, 1);
    assert.equal(d.data().progress.displayHeroId, 1);
    assert.deepEqual(d.data().progress.clearedMapIdList, []);
    /** 战斗入口在预制体加载前已经锁定角色、训练和本局强化池。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['useCityRifle', 'cityHeroId', 'cityWeapon', 'cityControls', 'hasPendingResume', 'pendingHeroId', 'createCityEntries'],
        { app, PREVIEW: false, BattleMode: { NORMAL: 1 }, CityEntrySession }, true);
    const save = app.battleSaveSystem = Object.assign(new Save(), { _pendingSnapshot: null, cityTraining: null, canStartCityBattle: () => true });
    const stop = new Error('已到场景资源加载边界');
    app.combatData = { mapId: 1, battleMode: 1, autoPlay: { setEnabled() {} }, beginBattleEquipment() { throw stop; } };
    const Game = extractClass('assets/script/game/gameView.ts', ['enterCurrentBattle'], { app }, true);
    const game = new Game();
    /** 进一步校验地图加载的英雄和动画模型。 */
    const controller = { initUI() {}, equipCityRifle() {} };
    const player = { setWorldPosition() {}, addComponent: () => controller };
    app.loadResMgr = { loadAsset() {} };
    const Scene = extractClass('assets/script/game/battle/systems/mapInitSystems.ts', ['initHero'],
        { app, instantiate: () => player, HeroController: {}, Prefab: {} }, true);
    for (const id of [2, 1]) {
        if (id === 1) save._pendingSnapshot = { useCityRifle: true, heroId: 1, cityHeroId: 1, heroLevel: 1, cityWeapon: 'rifle' };
        await assert.rejects(game.enterCurrentBattle(), error => error === stop);
        assert.equal(app.combatData.cityEntries.snapshot().hero, id);
        assert.equal(user.useHeroId, id);
        await Object.assign(new Scene(), { _mapData: { daytime: true }, views: { entityRoot: { addChild() {} } },
            loadRes(prefab) { assert.equal(prefab, '角色' + id); } }).initHero();
        assert.equal(controller.heroData.heroId, id);
    }
    assert.equal(user.deployHero(2), false);
    user.cityResumeHeroId = 0;
    assert.equal(user.useHeroId, 2);
    hero.heroId = 1;
    hero.onClickUseHero();
    assert.equal(user.useHeroId, 1);
    assert.equal(user.deployHero(3), false);
    app.developmentAccess = false;
    assert.equal(user.deployHero(2), false);
    assert.equal(user.useHeroId, 1);
    assert.deepEqual(grants, [1]);
});

test('同档开发试用切回正式：锁定角色只可取回原装备，训练有效且不再开放购买', async () => {
    /** 使用同一隔离存储模拟三次启动，正式角色、装备和成长配置均从项目读取。 */
    const { createContext } = require('./equipWindowInteraction.test.cjs');
    const { extractClass } = require('./phase0TestHelpers.cjs');
    const { calculatePower } = require('./combatPowerTestHelpers.cjs');
    const store = new Map();
    const rows = new Map(Object.entries(readConfig('heroData')).map(([id, row]) => [Number(id), { ...row, heroId: Number(id) }]));
    const runtime = { heroRuntimeMap: rows, getHeroRuntime: id => rows.get(id) };
    /** 使用实际五档品质成长及材料规则。 */
    const { EquipmentGrowthData } = loadSource('assets/script/cfg/equipmentGrowthData.ts');
    const growth = new EquipmentGrowthData({ ensureLoaded() {}, getTable: readConfig });
    await growth.ensureInitialized();
    function boot(developmentAccess, expectedWeapon) {
        /** 样机使用实际账号模型和角色服务，不调用外部服务。 */
        const d = device(store), { user, app } = d;
        app.userModel = user;
        app.developmentAccess = developmentAccess;
        app.heroRuntimeData = runtime;
        app.combatPowerWeightData = { calculate: calculatePower };
        app.equipmentGrowthData = growth;
        app.taskSystem = { recordTaskProgressByAdd() {} };
        const { HeroDataSystem } = loadSource('assets/script/game/entity/hero/heroDataSystem.ts', app);
        app.heroDataSystem = new HeroDataSystem(user, runtime);
        d.open();
        user.applyGameRules(readConfig('gameRules')[1]);
        app.heroDataSystem.initializeDefaultWeapons();
        app.heroDataSystem.initializeDefaultWeapons();
        assert.equal(user.highestClearedMapId, 0);
        assert.equal(app.heroDataSystem.isHeroUnlocked(2), false);
        assert.equal(user.equipment.getSlots(1)[3], 30001);
        assert.equal(user.equipment.getSlots(2)[3], 0);
        assert.deepEqual(user.equipment.snapshot().starterWeaponHeroIds, [1]);
        /** 所有角色及仓库合计只有一把初始枪，重开后必须仍是同一实例。 */
        const all = user.equipment.getAllInstances();
        const weapons = all.filter(item => user.equipment.getRow(item.itemId).itemType === 'weapon');
        assert.equal(all.length, expectedWeapon ? 3 : 1);
        assert.equal(new Set(all.map(item => item.uid)).size, all.length);
        assert.equal(weapons.length, 1);
        assert.equal(weapons[0].itemId, 30001);
        assert.equal(weapons[0].uid, user.equipment.getSlotInstances(1)[3].uid);
        if (expectedWeapon) assert.deepEqual(weapons[0], expectedWeapon);
        return d;
    }
    /** 开发试用：购买一个训练点，强化一件真实装备后穿给二号角色。 */
    const dev = boot(true);
    /** 保存首次发放的武器编号和强化等级。 */
    const starter = dev.user.equipment.getSlotInstances(1)[3];
    dev.user.addGold(2000, '测试余额');
    assert.equal((await dev.user.trainingSource.buy(first)).status, 'success');
    assert.equal(dev.user.deployHero(2), true);
    dev.user.equipment.addItem(601);
    const uid = dev.user.equipment.getWarehouseInstances()[0].uid;
    assert.equal(dev.user.enhanceEquipment(uid), 'SUCCESS');
    dev.user.equipment.equip(2, uid);
    const original = dev.user.equipment.getSlotInstances(2)[0];
    assert.equal(original.enhanceLevel, 2);
    assert.deepEqual(dev.user.equipment.warehouse, []);
    /** 再放入一件仓库物品，证明正式锁定后无法穿入新的装备。 */
    dev.user.equipment.addItem(602);
    const spare = dev.user.equipment.getWarehouseInstances()[0];
    const training = dev.user.trainingSource.read();
    /** 正式启动不再允许试用或新增零通关训练。 */
    const release = boot(false, starter), { user, app } = release;
    assert.equal(user.useHeroId, 1);
    assert.equal(user.deployHero(2), false);
    assert.deepEqual(user.equipment.getSlotInstances(2)[0], original);
    assert.deepEqual(user.trainingSource.read(), training);
    assert.equal((await user.trainingSource.buy({ nodeId: 'guard.001', expectedRev: 1, quotedPrice: 150 })).status, 'locked');
    /** 已购买训练仍按新局真实规则生效。 */
    const { freezeCityTraining } = loadSource('assets/script/model/trainingModel.ts');
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['newCityTraining'], { app, freezeCityTraining }, true);
    const save = Object.assign(new Save(), { _isEnabled: true });
    assert.equal(save.newCityTraining.totals.attack, training.totals.attack);
    app.combatData = { useCityRifle: true, cityTraining: save.newCityTraining };
    /** 真实战斗初始化写入的固定攻击增量。 */
    const Stats = extractClass('assets/script/game/entity/hero/heroStats.ts', ['applyTalentAttributes'], { app }, true);
    const attack = [];
    Object.assign(new Stats(), { _characterAttributes: {
        begin() {}, add(key, kind, value) { if (key === 'attack') attack.push([kind, value]); }, end() {},
    } }).applyTalentAttributes();
    assert.deepEqual(attack, [['FLAT', 4]]);
    /** 将同档正式账号传给装备大厅真实头像、动作和刷新逻辑。 */
    const view = createContext(true), layers = view.window._page.layers;
    Object.assign(view.app, { userModel: user, heroRuntimeData: runtime, heroDataSystem: app.heroDataSystem });
    await layers[57].click();
    assert.equal(view.window._heroId, 2);
    assert.deepEqual([111, 112, 113, 114].map(i => layers[i].active), [true, true, false, false]);
    assert.equal(user.useHeroId, 1);
    assert.deepEqual(user.equipment.getWarehouseInstances(), [spare]);
    /** 详情不得打开锁定角色的穿戴物，也不允许从仓库再穿新物品。 */
    const tips = [], details = [];
    view.app.uiMgr.showTopWindow = (event, text) => tips.push(text);
    view.app.uiMgr.showWindow = async (event, data) => details.push(data);
    view.window.onItemClick(original);
    assert.equal(details.length, 0);
    assert.match(tips[0], /全部卸下/);
    view.window.onItemClick(spare);
    assert.equal(details[0].hideEquip, true);
    /** 绑到同一批量按钮的按下、取消及抬手，失效事件不能改动存档。 */
    const event = view.Node.EventType;
    const start = () => layers[111].emit(event.TOUCH_START);
    const releaseButton = () => layers[111].click();
    const before = store.get(key);
    layers[113].emit(event.TOUCH_START);
    layers[113].click();
    start();
    layers[111].emit(event.TOUCH_CANCEL);
    releaseButton();
    start();
    await layers[55].click();
    releaseButton();
    await layers[57].click();
    start();
    store.set(pending, '待恢复');
    releaseButton();
    start();
    store.delete(pending);
    releaseButton();
    assert.equal(store.get(key), before);
    assert.deepEqual(user.equipment.getSlotInstances(2)[0], original);
    /** 仅一次提交，装备更新事件立即刷新按键。 */
    let writes = 0;
    const write = release.io.setItem;
    release.io.setItem = (k, value) => { if (k === key) writes++; write(k, value); };
    app.notification.emit = () => view.window.refresh();
    start();
    releaseButton();
    releaseButton();
    start();
    releaseButton();
    assert.equal(writes, 1);
    assert.deepEqual([111, 112, 113, 114].map(i => layers[i].active), [false, false, false, false]);
    assert.deepEqual(user.equipment.getWarehouseInstances(), [spare, original]);
    assert.ok(user.equipment.getSlotInstances(2).every(item => item === null));
    /** 再次正式启动，不重复补发、不写任务或伪造通关。 */
    const reopened = boot(false, starter);
    assert.deepEqual(reopened.user.equipment.getWarehouseInstances(), [spare, original]);
    assert.ok(reopened.user.equipment.getSlotInstances(2).every(item => item === null));
    assert.deepEqual(reopened.user.trainingSource.read(), training);
    assert.deepEqual(reopened.data().progress.taskProgressMap, {});
    assert.deepEqual(reopened.data().progress.clearedMapIdList, []);
    assert.equal(reopened.user.deployHero(2), false);
});
