'use strict';
/** 读取正式弹丸代码和注册表线段判定。 */
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const { extractClass, root } = require('./phase0TestHelpers.cjs');

/** 引擎位置替身，仅提供命中检测所需坐标。 */
class Vec3 {
    constructor(x = 0) { this.set(x, 0, 0); }
    set(x, y, z) {
        if (typeof x === 'object') Object.assign(this, x);
        else Object.assign(this, { x, y, z });
    }
}

/** 实际空间查询，替换目标来源。 */
const Registry = extractClass('assets/script/game/battle/systems/unitRegistrySystem.ts',
    ['findFirstHitTargetByBulletSegment', '_getRuntimeSegmentHitProgress', '_getSegmentHitProgress'], { Vec3 }, true);
/** 正式弹丸包含本批概率和衰减配置。 */
const code = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/game/weapon/bullet/primaryBullet.ts'), 'utf8'),
    { compilerOptions: { experimentalDecorators: true, target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } }).outputText;

/** 倒序输入碰撞单位，确保按线段进度而非数组顺序处理。 */
function setup(levels, roll = 0) {
    /** 输出命中、命中反馈、状态与回收次数。 */
    const result = { hits: [], feedback: [], status: [], rolls: 0, recycled: 0 };
    /** 第一个目标直接死亡，其他目标能继续接受控制。 */
    const targets = Array.from({ length: 8 }, (_, i) => ({ unitId: i + 1, campId: 2, hitShape: null,
        body: { getWorldPosition: p => p.set(10 * (i + 1), 0, 0) } })).reverse();
    /** 仅替代当前场景的空间哈希。 */
    const registry = Object.assign(new Registry(), {
        getUnitsNearTargetWorldBounds: () => targets, _isRuntimeTargetable: () => true,
    });
    /** 对象池回收及应用依赖。 */
    const app = { combatData: { unitRegistrySystem: registry, autoPlay: { sources: new Set() } },
        objectPoolManager: { recycle() { result.recycled++; } } };
    /** 模块外部接口。 */
    const imports = {
        cc: { Vec3, _decorator: { ccclass: () => cls => cls } }, '../../../app': { default: app },
        '../base/bulletBase': { bulletBase: class { constructor() { this.views = {}; } } },
        '../../battle/systems/cityRifleStatus': {
            applyCityRifleStatus: (target, direction, ...state) => result.status.push([target.unitId, ...state]),
        },
    };
    /** 仅固定穿透判定，避免污染其他测试的随机源。 */
    const module = {};
    new Function('exports', 'require', 'Math', code)(module, name => imports[name], Object.assign(Object.create(Math),
        { random: () => { result.rolls++; return roll; } }));
    /** 同轮共享、不得原地修改的直接伤害快照。 */
    const shared = Object.freeze([Object.freeze({ effectKey: 'damage', value: 100 })]);
    /** 驱动正式命中及回收流程，伤害与表现转为事件输出。 */
    const bullet = Object.assign(new module.PrimaryBullet(), {
        cityRifleHit: levels, campId: 1, hitRadius: 1, damageRange: 0, _isFlying: true, skillEffectList: shared,
        node: { setWorldPosition() {} }, unregisterProjectileFrameTask() {},
        applyDamageToRuntime(unit) { result.hits.push([unit.unitId, this.skillEffectList[0].value]); },
        canApplyDamageToRuntime: unit => unit.unitId !== 1, playHero1AttackHitSoundIfNeeded() {},
        playHitEffectAtWorldPosition(p) { result.feedback.push(p.x); },
        playHitEffectAtCurrentPosition() { result.feedback.push(this._worldPosition.x); },
    });
    bullet.views.img = {};
    return Object.assign(result, { bullet, step(x) {
        bullet._worldPosition.set(x, 0, 0);
        bullet.processFrameTask(0.1);
    } });
}

test('首发判定只抽一次，按顺序衰减，末次回收且状态只施加给存活单位', () => {
    /** 成功穿透后可继续打到两名目标。 */
    const run = setup({ pierce: 1, extra: 1, burn: 2, push: 4, attack: 340 }, 0.09999);
    run.step(90);
    assert.deepEqual(run.hits, [[1,100],[2,80],[3,64]]);
    assert.deepEqual(run.feedback, [10,20,30]);
    assert.deepEqual(run.status, [[2,2,4,340],[3,2,4,340]]);
    assert.equal(run.rolls, 1);
    assert.equal(run.recycled, 1);
    assert.equal(run.bullet.cityPiercedIds, null);
    assert.equal(run.bullet.cityRifleHit, null);
});

test('跨帧相交、停表及射程终点不重复结算，满级最多额外六名', () => {
    /** 位置刚好停在目标上，下一段起点仍与该目标重叠。 */
    const run = setup({ pierce: 5, extra: 5, burn: 0, push: 0, attack: 340 }, 0.49999);
    run.step(10);
    run.step(10);
    run.bullet._isPaused = true;
    run.step(40);
    assert.deepEqual(run.hits, [[1,100]]);
    run.bullet._isPaused = false;
    run.step(90);
    assert.deepEqual(run.hits.map(h=>h[0]), [1,2,3,4,5,6,7]);
    assert.equal(run.rolls, 1);
    assert.equal(run.recycled, 1);
    /** 穿透尚未耗尽时到达终点。 */
    const end = setup({ pierce: 1, extra: 0, burn: 0, push: 0, attack: 340 });
    end.bullet._isWaitingFinishCheck = true;
    end.step(10);
    assert.equal(end.recycled, 1);
    assert.deepEqual(end.hits, [[1,100]]);
});

test('概率边界不成功，零级与非步枪不触发穿透或额外随机采样', () => {
    for (const level of [0,1,5,null]) {
        /** 单发穿透概率上界为开区间。 */
        const run = setup(level === null ? null : { pierce: level, extra: 0, burn: 0, push: 0, attack: 340 }, level * 0.1);
        run.step(90);
        assert.deepEqual(run.hits, [[1,100]]);
        assert.equal(run.rolls, level ? 1 : 0);
        assert.equal(run.recycled, 1);
    }
});
