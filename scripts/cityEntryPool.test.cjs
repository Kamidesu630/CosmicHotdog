'use strict';
/** 使用当前工程的纯数据加载器，不依赖场景、存档或旧槽位。 */
const { load } = require('./phase0TestHelpers.cjs');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { CityEntryPool, CITY_ENTRY_NAMES } = load('assets/script/game/battle/ui/EntrySelect/cityEntryPool.ts');

/** 独立按策划编号生成预期序列。 */
function ids(group, count) {
    return Array.from({ length: count }, (_, i) => group + '-' + String(i + 1).padStart(2, '0'));
}

test('首版46个编号与策划名称逐项对应，插入或重排必须复核映射', () => {
    /** 独立锁定首版编号顺序，后续显示名变动需核对原编号。 */
    const snapshot = {
        common: '生命 防御 移动速度 暴击率 暴击伤害 拾取半径 爆炸半径 技能冷却',
        projectile: '弹丸伤害提升',
        AR: '射速加快 换弹加速 穿透概率 穿透目标增加 子弹点燃 子弹击退',
        SG: '射速加快 弹容量提升 弹丸数量增加 贯穿散弹 子弹击退 集束射击 扇形覆盖',
        SMG: '弹容量提升 弹道散布减少 连续压制 换弹加速 近距离伤害提升 追加子弹',
        MG: '弹容量提升 换弹加速 子弹击退 弹道散布减少 持续火力 重型穿甲弹',
        airstrike: '航弹投掷数量增加 轰炸区域扩大 空袭冷却缩减',
        strafe: '机炮扫射伤害提升 扫射距离增加 机炮冷却缩减',
        naval: '炮弹散布缩小 炮弹数量增加 舰炮冷却缩减',
        barrage: '导弹数量增加 覆盖范围扩大 轰炸冷却缩减',
    };
    assert.equal(CITY_ENTRY_NAMES.size, 46);
    for (const [group, names] of Object.entries(snapshot)) {
        names.split(' ').forEach((name, index) => assert.equal(CITY_ENTRY_NAMES.get(group + '-0' + (index + 1)), name));
    }
});

test('拒绝错误角色、枪型、无效随机值及外部篡改，空池不调用随机源', () => {
    assert.throws(() => new CityEntryPool(3, 'rifle'), RangeError);
    assert.throws(() => new CityEntryPool(1, 'constructor'), RangeError);
    /** 空池不发牌也不消耗次数。 */
    const empty = new CityEntryPool(2, 'rifle', { weight: 0, repeatWeight: 0 });
    assert.deepEqual(empty.draw(() => assert.fail('空池不应抽选')), []);
    assert.equal(empty.total, 0);
    /** 抽取结果是独立副本，异常中断的抽选不留下半轮卡牌。 */
    const pool = new CityEntryPool(1, 'rifle');
    /** 修改发出的选项不能授予选择资格。 */
    const cards = pool.draw(() => 0);
    cards[0] = 'AR-03';
    assert.equal(pool.choose('AR-03'), false);
    for (const bad of [-1, 1, Infinity, NaN]) {
        /** 第二次取值时出错。 */
        let first = true;
        assert.throws(() => pool.draw(() => {
            if (!first) return bad;
            first = false;
            return 0;
        }), RangeError);
        assert.equal(pool.choose('common-01'), false);
    }
    assert.equal(pool.total, 0);
});

/** 默认等权时选中指定区间的中点，全程通过公开抽取与选择接口。 */
function take(pool, id) {
    /** 取当前合法项，避免对过滤前索引作假设。 */
    const choices = pool.candidates();
    assert.ok(choices.includes(id), id);
    /** 目标区间中点。 */
    const sample = (choices.indexOf(id) + 0.5) / choices.length;
    assert.equal(pool.draw(() => sample)[0], id);
    assert.equal(pool.choose(id), true);
}

test('八种组合使用稳定编号，角色和枪型隔离，单局可获得全部21组', () => {
    /** 独立列出四类枪械前缀和双角色支援归属。 */
    const weapons = { rifle: 'AR', shotgun: 'SG', smg: 'SMG', hmg: 'MG' };
    const supports = { 1: ['airstrike', 'strafe'], 2: ['naval', 'barrage'] };
    for (const hero of [1, 2]) {
        for (const [weapon, prefix] of Object.entries(weapons)) {
            /** 每局不继承上局的等级。 */
            const pool = new CityEntryPool(hero, weapon);
            /** 初始步枪缺少穿透后置项，霰弹两方向均可选。 */
            const expected = [...ids('common', 8), ...ids(prefix, prefix === 'SG' ? 7 : 6),
                'projectile-01', ...supports[hero].flatMap(group => ids(group, 3))];
            assert.deepEqual(pool.candidates(), expected.filter(id => id !== 'AR-04'));
            assert.equal(pool.total, 0);
            /** 先解锁步枪前置，霰弹只取其中一个互斥分支。 */
            const build = expected.filter(id => id !== 'SG-07');
            for (const id of build) take(pool, id);
            assert.equal(pool.total, 21);
            assert.deepEqual(pool.candidates(), build);
            for (const id of build) assert.equal(pool.level(id), 1);
        }
    }
});

test('穿透概率解锁后置词条，前置满级后仍保留后置', () => {
    /** 首关步枪。 */
    const pool = new CityEntryPool(1, 'rifle');
    assert.equal(pool.choose('AR-04'), false);
    for (let i = 1; i <= 5; i++) {
        take(pool, 'AR-03');
        assert.ok(pool.candidates().includes('AR-04'));
    }
    assert.ok(!pool.candidates().includes('AR-03'));
    take(pool, 'AR-04');
    assert.equal(pool.level('AR-03'), 5);
});

test('霰弹方向双向互斥，未选择时重抽不锁方向', () => {
    for (const [chosen, blocked] of [['SG-06', 'SG-07'], ['SG-07', 'SG-06']]) {
        /** 两个方向分别从新局验证。 */
        const pool = new CityEntryPool(2, 'shotgun');
        pool.draw(() => 0.61);
        assert.ok(pool.candidates().includes(blocked));
        take(pool, chosen);
        assert.ok(!pool.candidates().includes(blocked));
        assert.equal(pool.choose(blocked), false);
        assert.equal(pool.total, 1);
    }
});

test('重抽使旧选项失效，拒绝跨角色、跨枪、未发牌、重复选择和伪造编号', () => {
    /** 固定随机数验证不放回，首尾两轮完全不同。 */
    const pool = new CityEntryPool(1, 'smg');
    assert.equal(pool.choose('common-01'), false);
    assert.deepEqual(pool.draw(() => 0), ids('common', 3));
    assert.deepEqual(pool.draw(() => 0.999999), ['strafe-03', 'strafe-02', 'strafe-01']);
    for (const id of ['common-01', 'naval-01', 'MG-01', 'unknown', '__proto__', '']) {
        assert.equal(pool.choose(id), false);
        assert.equal(pool.level(id), 0);
    }
    assert.equal(pool.total, 0);
    assert.equal(pool.choose('strafe-02'), true);
    assert.equal(pool.choose('strafe-02'), false);
    assert.equal(pool.choose('strafe-01'), false);
    assert.equal(pool.total, 1);
});

test('已持有项权重生效，累计区间左闭右开，零权重不抽取', () => {
    /** 已持有首项权重为4，另20项各为1。 */
    const pool = new CityEntryPool(2, 'hmg', { weight: 1, repeatWeight: 4 });
    pool.draw(() => 0);
    assert.equal(pool.choose('common-01'), true);
    assert.equal(pool.draw(() => 0.15)[0], 'common-01');
    assert.equal(pool.draw(() => 4 / 24)[0], 'common-02');
    /** 只抽新项，直至所有可选组均有等级。 */
    const fresh = new CityEntryPool(2, 'hmg', { weight: 1, repeatWeight: 0 });
    for (let remaining = 21; remaining > 0; remaining--) {
        /** 每轮接近空池时只发实际可抽取数量。 */
        const cards = fresh.draw(() => 0);
        assert.equal(cards.length, Math.min(remaining, 3));
        assert.equal(new Set(cards).size, cards.length);
        assert.equal(fresh.choose(cards[0]), true);
    }
    assert.deepEqual(fresh.draw(), []);
    assert.equal(fresh.total, 21);
    for (const bad of [-1, Infinity, NaN]) {
        assert.throws(() => new CityEntryPool(1, 'rifle', { weight: bad, repeatWeight: 1 }));
        assert.throws(() => new CityEntryPool(1, 'rifle', { weight: 1, repeatWeight: bad }));
    }
});

test('每组五级，满级不重现，剩两项按实抽取，累计100次后停止', () => {
    /** 先满19组，剩余两组的总容量大于本局剩余机会。 */
    const pool = new CityEntryPool(2, 'smg');
    for (let i = 0; i < 100; i++) {
        /** 每次优先选第一项。 */
        const cards = pool.draw(() => 0);
        assert.equal(cards.length, Math.min(100 - i, i < 95 ? 3 : 2));
        assert.equal(pool.choose(cards[0]), true);
        assert.equal(pool.level(cards[0]), i % 5 + 1);
        assert.equal(pool.total, i + 1);
    }
    assert.equal(pool.level('barrage-03'), 0);
    assert.deepEqual(pool.candidates(), []);
    assert.deepEqual(pool.draw(), []);
    assert.equal(pool.choose('barrage-03'), false);
    assert.equal(pool.total, 100);
});

test('固定种子99复验双角色四枪400局共40000次强化', () => {
    /** 可重放的伪随机序列。 */
    let seed = 99;
    /** 每次返回零到一之间的数，不含一。 */
    const random = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
    };
    for (const hero of [1, 2]) {
        for (const weapon of ['rifle', 'smg', 'hmg', 'shotgun']) {
            for (let round = 0; round < 50; round++) {
                /** 交替验证偏向新项及偏向已取得项的两套权重。 */
                const pool = new CityEntryPool(hero, weapon, { weight: 1, repeatWeight: round % 2 ? 3 : 0.2 });
                for (let step = 1; step <= 100; step++) {
                    /** 独立核对本轮抽到的编号与等级。 */
                    const eligible = pool.candidates();
                    /** 本轮抽选结果。 */
                    const cards = pool.draw(random);
                    /** 霰弹分支只占一个可同时取得的位置，末手不超过剩余额度。 */
                    const conflict = eligible.includes('SG-06') && eligible.includes('SG-07');
                    assert.equal(new Set(cards).size, Math.min(3, 101 - step, eligible.length - Number(conflict)));
                    assert.ok(!cards.includes('SG-06') || !cards.includes('SG-07'));
                    assert.equal(cards.length, new Set(cards).size);
                    assert.ok(cards.every(id => eligible.includes(id) && pool.level(id) < 5));
                    /** 随机选择一张并立即尝试重复提交。 */
                    const id = cards[Math.floor(random() * cards.length)];
                    assert.equal(pool.choose(id), true);
                    assert.equal(pool.choose(id), false);
                    assert.equal(pool.total, step);
                    assert.ok(!pool.level('SG-06') || !pool.level('SG-07'));
                    assert.ok(!pool.level('AR-04') || pool.level('AR-03'));
                }
                assert.deepEqual(pool.draw(random), []);
            }
        }
    }
});
