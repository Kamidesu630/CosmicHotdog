'use strict';
/** 正式纯训练模型边界测试。不创建用户、不写缓存。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
/** 正式配置、源表和已校验目录。 */
const { TRAINING_V1 } = loadSource('assets/script/model/trainingCatalog.ts');
const { TrainingCatalog, TrainingModel } = loadSource('assets/script/model/trainingModel.ts');
const raw = readConfig('talentData');
const catalog = new TrainingCatalog(raw);
const history = (...owned) => ({ v: 1, catalog: 1, rev: owned.length, owned });
const model = (data, gold = 1000) => new TrainingModel(catalog, data, gold);

/** 仅在内存替换清单，验证重排与损坏，不编辑正式 TS。 */
const source = fs.readFileSync(path.resolve(__dirname, '../assets/script/model/trainingModel.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
function withCatalog(points) {
    const target = {};
    new Function('exports', 'require', code)(target, name => {
        assert.equal(name, './trainingCatalog');
        return { TRAINING_V1: points };
    });
    return new target.TrainingCatalog(raw);
}

test('两份源表完全相同，反序静态节点仍按原 ID 与 rank 定位', () => {
    assert.deepEqual(raw, require('../配置表_程序/gameConfig/talentData.json'));
    const other = withCatalog([...TRAINING_V1].reverse());
    assert.deepEqual(other.tracks, catalog.tracks);
    assert.deepEqual(other.prices, catalog.prices);
    for (const p of TRAINING_V1) assert.equal(other.point(p.id), p);
    assert.deepEqual(Object.values(other.tracks).map(line => line.length), [36, 30, 31, 3]);
    assert.equal(other.prices.reduce((a, b) => a + b, 0), 744452);
});

test('表缺失、重复等级、属性变化、非法增量、价格对调保持总额也拒绝', () => {
    for (const bad of [null, {}, Object.values(raw), { ...raw, extra: raw[1] }]) {
        assert.throws(() => new TrainingCatalog(bad), /训练/);
    }
    for (const edit of [{level: 2}, {level: '1'}, {talentType: 'moveSpeed'}, {value: -1}, {value: '4'},
        {value: 5}, {value: NaN}, {price: 0}, {price: 130.5}, {price: '130'}, {price: Infinity}]) {
        assert.throws(() => new TrainingCatalog({...raw, 1: {...raw[1], ...edit}}), /训练/);
    }
    assert.throws(() => new TrainingCatalog({...raw, 1: {...raw[1], price: 150}, 2: {...raw[2], price: 130}}), /训练/);
});

test('拒绝损坏的固定映射及对调两个 ID，不能按位置重新生成', () => {
    for (const edit of [{id: 'fire.002'}, {id: 'fire.000'}, {route: 'guard'}, {rank: 0}, {rank: 37},
        {rank: 1.2}, {sourceLevel: 0}, {sourceLevel: 101}, {sourceLevel: 4}, {stat: 'armor'}, {delta: 0},
        {threshold: 1}, {sourcePrice: 131}]) {
        assert.throws(() => withCatalog([{...TRAINING_V1[0], ...edit}, ...TRAINING_V1.slice(1)]), /训练/);
    }
    assert.throws(() => withCatalog(TRAINING_V1.slice(1)), /训练/);
    const swapped = TRAINING_V1.map((p, i) => i < 2 ? {...p, id: TRAINING_V1[1-i].id} : p);
    assert.throws(() => withCatalog(swapped), /训练/);
});

test('仅缺训练字段才建空状态，旧天赋记录、历史和余额不被写入', () => {
    const old = Object.freeze({talentLevel: 87, gold: 50000});
    const current = model(old.training, old.gold);
    assert.deepEqual(current.read().training, history());
    assert.equal(current.read().totals.attack, 0);
    const outcome = current.candidate(current.quote('guard.001'));
    assert.equal(outcome.status, 'candidate');
    assert.equal(outcome.snapshot.gold, 49870);
    assert.deepEqual(old, {talentLevel: 87, gold: 50000});
    assert.equal(current.read().gold, 50000);
    assert.equal(current.read().total, 0);
});

test('错误版本、未知字段、伪造等级、空洞、重复、乱序及提前购买均拒绝', () => {
    const inherited = Object.assign(Object.create({v: 1}), {catalog: 1, rev: 0, owned: [], other: 0});
    for (const bad of [null, false, 0, '', [], {}, inherited, {...history(), v: 2}, {...history(), catalog: 2},
        {...history(), rev: '0'}, {...history(), rev: -1}, {...history(), rev: 0.5}, {...history(), counts: {fire: 40}},
        {...history(), rev: 1}, {...history(), owned: null}, {...history(), owned: 'fire.001'},
        {...history(), rev: 1, owned: new Array(1)}, history(...Array(101).fill('fire.001')),
        history('fire.002'), history('fire.001','fire.001'), history('fire.001','fire.003'),
        history('mobility.001'), history('guard.001','guard.002','guard.003'),
        history('guard.001','guard.002','guard.003','fire.001','fire.002','vital.001','vital.002')]) {
        assert.throws(() => model(bad), /训练/);
    }
});

test('非法余额、未知节点和非法路线直接失败，非字符串不做隐式转换', () => {
    for (const gold of [-1, NaN, Infinity, '100', null, 0.1, 2**53, false, undefined]) {
        assert.throws(() => new TrainingModel(catalog, undefined, gold), /余额/);
    }
    const current = model();
    for (const id of [null, 0, {}, ['fire.001'], 'constructor','__proto__','fire.000','fire.037','fire.1','other.001']) {
        assert.throws(() => model(history(id)), /未知节点/);
        assert.throws(() => current.quote(id), /未知节点/);
        assert.equal(current.candidate({nodeId:id, expectedRev:0, quotedPrice:130}).status, 'invalid');
    }
    for (const key of ['__proto__','other',null,['fire']]) assert.throws(() => current.next(key), /未知路线/);
});

test('锁因包含线内缺口、总训练差额；单线满与全满不再报价', () => {
    const current = model(undefined, 129);
    assert.deepEqual(current.inspect('mobility.002'), {status:'locked', rankGap:1, totalGap:65, missingGold:0});
    assert.deepEqual(current.inspect('vital.001'), {status:'insufficient', rankGap:0, totalGap:0, missingGold:1});
    assert.equal(current.quote('vital.001'), null);
    const ids = [...TRAINING_V1].sort((a,b)=>a.sourceLevel-b.sourceLevel).map(p=>p.id);
    const partial = model(history(...ids.slice(0,98)), 50000);
    assert.equal(partial.next('fire'), null);
    assert.equal(partial.quote('fire.036'), null);
    assert.equal(partial.quote('mobility.003').quotedPrice, 18960);
    const full = model(history(...ids));
    assert.equal(full.read().price, null);
    assert.equal(full.read().full, true);
    for (const key of Object.keys(catalog.tracks)) assert.equal(full.next(key), null);
    assert.deepEqual(full.read().totals, {attack:180, armor:470, maxHp:3500, moveSpeed:15, healthRegen:22,
        critRate:4, critDamage:30, monsterDamageBonus:36, bossDamageBonus:63, monsterDamageReduction:60, bossDamageReduction:90});
});

test('报价失效、改价、跳级、余额不足与重复重放均不生成第二个候选', () => {
    const first = model(undefined,280);
    const guard = first.quote('guard.001'), fire = first.quote('fire.001');
    assert.equal(guard.quotedPrice,130);
    for (const bad of [null,{},[],Object.create(guard),{...guard,quotedPrice:'130'},{...guard,quotedPrice:0},{...guard,quotedPrice:0.5},
        {...guard,quotedPrice:NaN},{...guard,quotedPrice:Infinity},{...guard,expectedRev:-1},{...guard,expectedRev:101},
        {...guard,expectedRev:0.1},{...guard,expectedRev:'0'}]) {
        assert.equal(first.candidate(bad).status,'invalid');
    }
    assert.equal(first.candidate({...guard,quotedPrice:179}).status,'stale');
    assert.equal(first.candidate({...guard,nodeId:'guard.002'}).status,'locked');
    assert.equal(model(undefined,129).candidate(guard).status,'insufficient');
    const after = first.candidate(guard).snapshot;
    const second = model(after.training, after.gold);
    assert.equal(second.candidate(guard).status,'owned');
    assert.equal(second.candidate(fire).status,'stale');
    assert.equal(second.read().price,150);
    const last = second.candidate(second.quote('fire.001')).snapshot;
    assert.equal(last.gold,0);
    assert.deepEqual(last.training,history('guard.001','fire.001'));
});

test('独立评审反例：报价和历史只取一次，外部改写不能篡改已校验内容', () => {
    const ids=['guard.001'];
    let reads=0, idsRead=0, pricesRead=0;
    const current = model({v:1,catalog:1,rev:1,get owned(){reads++; return ids;}},50000);
    ids[0]='fire.001';
    const result=current.candidate({get nodeId(){return ++idsRead===1?'fire.001':'mobility.001';},
        expectedRev:1,get quotedPrice(){return ++pricesRead===1?150:0;}});
    assert.equal(result.status,'candidate');
    assert.deepEqual([reads,idsRead,pricesRead],[1,1,1]);
    assert.deepEqual(result.snapshot.training,history('guard.001','fire.001'));
    assert.equal(result.snapshot.gold,49850);
    for(const object of [catalog,catalog.tracks,catalog.tracks.fire,catalog.prices,TRAINING_V1,TRAINING_V1[0],
        current,current.read(),current.read().training,current.read().training.owned,current.read().counts,current.read().totals,current.quote('fire.001')]){
        assert.ok(Object.isFrozen(object));
    }
});
