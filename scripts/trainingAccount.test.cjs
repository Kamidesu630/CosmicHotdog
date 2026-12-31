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
