/** 测试入口、断言和正式源码方法加载器。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 测试需要的引擎向量边界。 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
    set(x, y, z = 0) {
        if (typeof x === 'object') { this.x = x.x; this.y = x.y; this.z = x.z; }
        else { this.x = x; this.y = y; this.z = z; }
        return this;
    }
    length() { return Math.hypot(this.x, this.y, this.z); }
    normalize() { return Vec3.multiplyScalar(this, this, 1 / this.length()); }
    static copy(out, value) { return out.set(value); }
    static multiplyScalar(out, value, scale) { return out.set(value.x * scale, value.y * scale, value.z * scale); }
    static subtract(out, a, b) { return out.set(a.x - b.x, a.y - b.y, a.z - b.z); }
    static dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
    static transformMat4(out, value, matrix) { return out.set(value.x + matrix.x, value.y + matrix.y, value.z); }
}
/** 动态世界应用边界，访问旧寻路系统应立即暴露残留依赖。 */
const app = { combatData: {
    get mapPathfindingSystems() { throw new Error('动态世界不应使用原点附近的旧地图范围'); },
} };

test('玩家在远端地块通过父节点坐标转换和几何碰撞移动，缺失碰撞系统时直接报错', () => {
    /** 正式玩家移动入口及分步碰撞流程。 */
    const HeroMove = extractClass('assets/script/game/entity/hero/heroMove.ts',
        ['executeMove', '_moveWithPlayerCollision', '_resolveOneStepByPlayerCollision'], { app, Vec3 });
    /** 平移后的玩家父节点及当前位置。 */
    const parentOffset = new Vec3(8192, -6144);
    const position = new Vec3(100, 200);
    /** 记录传入碰撞系统的世界坐标。 */
    const steps = [];
    app.combatData.playerCollisionSystem = { resolveWorldMovement: (from, desired, radius, out) => {
        steps.push({ from: new Vec3().set(from), to: new Vec3().set(desired), radius });
        out.set(desired);
    } };
    /** 绑定正式移动方法所需的引擎节点和复用缓存。 */
    const hero = Object.assign(new HeroMove(), {
        views: { root: { getScale: () => new Vec3(1, 1, 1), setScale() {} } },
        node: { getPosition: () => position, parent: { worldMatrix: parentOffset,
            inverseTransformPoint: (out, world) => Vec3.subtract(out, world, parentOffset) } },
        heroStatsScript: { speed: 120, size: 20 }, _maxMoveStepDistance: 8,
        _moveDirCache: new Vec3(), _moveOffsetCache: new Vec3(), _desiredPosCache: new Vec3(),
        _stepOffsetCache: new Vec3(), _currentWorldPosition: new Vec3(), _candidateWorldPosition: new Vec3(),
        _resolvedWorldPosition: new Vec3(), _resolvedLocalPosition: new Vec3(),
        _applyHeroPosition: value => position.set(value),
    });
    hero.executeMove(0.1, new Vec3(1, 0));
    assert.equal(position.x, 112);
    assert.equal(position.y, 200);
    assert.equal(steps[0].from.x, 8292);
    assert.ok(steps.every(step => Math.abs(step.to.x - step.from.x) <= 8));
    app.combatData.playerCollisionSystem = null;
    assert.throws(() => hero.executeMove(0.1, new Vec3(1, 0)), TypeError);
});

test('靶场传送保留远端目标坐标并跳过障碍，全部被阻挡时明确报错', () => {
    /** 正式靶场传送方法。 */
    const Transition = extractClass('assets/script/game/battle/ui/battleCommon/bossBattleTransition.ts',
        ['teleportHeroAroundWorldPosition'], { app, HeroController: class {} });
    /** 实际传送落点和候选位置记录。 */
    const teleports = [];
    const candidates = [];
    app.combatData.heroData = { node: { getComponent: () => ({ heroStatsScript: { size: 20 },
        heroMoveScript: { teleportToWorldPosition: value => teleports.push(new Vec3().set(value)) } }) } };
    app.combatData.playerCollisionSystem = { isWorldPositionWalkable: value => {
        candidates.push(new Vec3().set(value));
        return candidates.length > 1;
    } };
    /** 远离世界原点的靶点。 */
    const target = new Vec3(8192, -6144);
    const transition = Object.assign(new Transition(), { _bossTeleportRadius: 150,
        _bossTeleportTryCount: 16, _teleportWorldPosition: new Vec3() });
    transition.teleportHeroAroundWorldPosition(target);
    assert.equal(candidates.length, 2);
    assert.equal(teleports.length, 1);
    assert.ok(Math.abs(Math.hypot(teleports[0].x - target.x, teleports[0].y - target.y) - 150) < 0.001);
    app.combatData.playerCollisionSystem.isWorldPositionWalkable = () => false;
    assert.throws(() => transition.teleportHeroAroundWorldPosition(target), /不存在合法落点/);
    assert.equal(teleports.length, 1);
});

test('半场斩的预警与伤害锁定施法者所在正负坐标地块，原点目标不会被误伤', () => {
    /** 半场类型及属性组件的引擎边界。 */
    const ArenaHalfType = { POSITIVE_X: 'positive_x', NEGATIVE_X: 'negative_x', POSITIVE_Y: 'positive_y', NEGATIVE_Y: 'negative_y' };
    class BattleAttributeStats {}
    /** 正式半场范围构建和伤害结算流程。 */
    const HalfSlash = extractClass('assets/script/game/battle/systems/battleSkillSystem/bossSkill/halfSlash.ts',
        ['resolveMapRuntime', 'buildSelectedHalfShape', 'resolveRandomAdjacentHalfType', 'executeHalfSlashDamage'],
        { app, Vec3, CHUNK_SIZE: 2048, ArenaHalfType, BattleAttributeStats });
    for (const centerX of [8192, -8192]) {
        /** 当前地块目标和原点目标。 */
        const target = { position: new Vec3(centerX + 200, -5944) };
        const origin = { position: new Vec3(200, 200) };
        const targets = [target, origin].map(node => ({ node, stats: new BattleAttributeStats() }));
        /** 本次伤害实际作用的节点。 */
        const hits = [];
        app.combatData.unitRegistrySystem = {
            getUnitWorldPositionByNode: (_node, out) => out.set(centerX + 100, -6044, 0),
            findTargetsInRangeByWorldPosition: (center, _camp, radius) => targets.filter(runtime =>
                Math.hypot(runtime.node.position.x - center.x, runtime.node.position.y - center.y) <= radius),
        };
        app.combatData.battleEffectSystem = { applyEffectList: (_effects, _context, node) => hits.push(node) };
        /** 正式方法使用的复用缓存及引擎读取边界。 */
        const slash = Object.assign(new HalfSlash(), { node: {}, _hitEpsilon: 0.01,
            _arenaCenterWorldPosition: new Vec3(), _arenaAxisX: new Vec3(), _arenaAxisY: new Vec3(),
            _targetWorldPosition: new Vec3(), _targetOffsetWorldPosition: new Vec3(),
            _indicatorAnchorWorldPosition: new Vec3(), _indicatorDirection: new Vec3(), _hitAreaCenterWorldPosition: new Vec3(),
            readTargetWorldPosition: (node, out) => out.set(node.position),
            readTargetWorldPositionByRuntime: (runtime, out) => out.set(runtime.node.position),
            requireUnitRuntime: () => ({ campId: 2 }),
        });
        slash.resolveMapRuntime(target);
        assert.deepEqual(slash._arenaCenterWorldPosition, new Vec3(centerX, -6144));
        assert.equal(slash._arenaWidth, 2048);
        assert.equal(slash._arenaHeight, 2048);
        assert.ok(Math.abs(Math.hypot(slash._indicatorAnchorWorldPosition.x - centerX,
            slash._indicatorAnchorWorldPosition.y + 6144) - 512) < 0.001);
        slash.executeHalfSlashDamage();
        assert.deepEqual(hits, [target]);
    }
});
