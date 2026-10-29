'use strict';
/** 实际施放入口、断言及当前配置读取工具 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

/** 只替换引擎几何和临时根节点 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(value) { Object.assign(this, value); }
    static transformMat4(out, value) { out.set(value); }
}
/** 环绕根节点的引擎边界 */
class Node {
    constructor() { this.isValid = true; }
    setPosition() {}
    setScale() {}
    destroy() { this.isValid = false; }
}

test('辟邪剑正式施放及命中：仅五级附加10%减速2秒，各级无击退', async () => {
    for (let level = 1; level <= 5; level++) {
        /** 当前等级真实配置及命中效果记录 */
        const row = Object.values(readConfig('orbitSword')).find(row => row.skillId === 1005 && row.level === level);
        const hits = [];
        let knockbacks = 0;
        let waitCount = 0;
        const target = { unitId: 1, node: {}, stats: { isDead: false } };
        const app = { audioMgr: { playOrbitSwordHitClip() {} }, combatData: {
            heroData: { bodyBack: {} }, unitRegistrySystem: { getUnitByNode: () => ({ stats: {} }) },
            battleEffectSystem: { applyEffectList: (effects, context, node, original) => {
                assert.equal(node, target.node);
                assert.equal(original, target);
                hits.push(effects);
            } },
        } };
        /** 保留真实施放和命中方法，资源、计时及几何查询由测试驱动 */
        const Skill = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/orbitSword.ts',
            ['castWeaponSkill', 'tryApplySwordHit'], { app, Node, Vec3,
                ORBIT_SWORD_ROTATE_SPEED: 360, PERMANENT_ORBIT_SWORD_DURATION: -1,
                ORBIT_SWORD_UPDATE_INTERVAL: 1 / 60, ORBIT_SWORD_HIT_CHECK_ANGLE_STEP: 12 }, true);
        const sword = { isSpawned: true, rotationDegreeSinceHitCheck: 12, hasPreviousHitSegment: true,
            swordNode: { position: { y: 79 }, getWorldPosition() {}, worldMatrix: {} }, hitUnitIdSet: new Set(),
            previousHitSegmentStartWorldPosition: new Vec3(), previousHitSegmentEndWorldPosition: new Vec3() };
        const skill = Object.assign(new Skill(), {
            configSlowPercent: row.slowPercent, configSlowDuration: row.slowDuration,
            configKnockbackDistance: row.knockbackDistance, configRotateSpeedByLevel: row.rotateSpeedByLevel,
            configSwordCountByLevel: row.swordCountByLevel, configDurationByLevel: row.durationByLevel,
            configDamageByLevel: row.damage, configHitDiameterByLevel: row.hitDiameterByLevel,
            readLevelNumberConfigValue: values => values[0], getAttributeStats: () => ({
                buildSkillDamageEffect: () => ({ effectKey: 'damage', value: 66 }),
            }), buildSwordCount: () => row.swordCountByLevel[0], buildDuration: () => 10,
            createSwordInstanceList: () => [sword], applyOrbitRadius() {}, buildHitDiameter: () => 156,
            applySwordHitDiameter() {}, buildSpawnInterval: () => 1, spawnSingleSword() {},
            waitForSecondsAndMeasure: async () => waitCount++ === 0 ? 1 / 60 : -1,
            hasSwordConfigChanged: () => false, updateSwordHitCycle() {},
            _swordWorldPosition: new Vec3(), _swordHitEndLocalPosition: new Vec3(), _swordHitEndWorldPosition: new Vec3(),
            findEnemyListInSwordSweepCapsule: () => [target], applySwordKnockback: () => { knockbacks++; },
        });
        await skill.castWeaponSkill({ skillId: 1005, skillLevel: level, casterNode: {}, campId: 1, skillRuntimeConfig: {} }, {});
        assert.equal(hits.length, 1);
        assert.equal(hits[0][0].effectKey, 'damage');
        assert.deepEqual(hits[0].slice(1), level === 5
            ? [{ effectId: 0, name: '飞剑减速', effectKey: 'slow', value: 10, duration: 2 }] : []);
        assert.equal(knockbacks, 0);
        if (level === 5) assert.match(row.desc, /10%减速.*2秒.*刷新/);
    }
});
