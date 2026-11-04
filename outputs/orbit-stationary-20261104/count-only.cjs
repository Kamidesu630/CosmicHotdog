'use strict';
/** 读取正式配置、提取正式方法，只在离线替换引擎节点与时间。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { extractClass } = require('../../scripts/phase0TestHelpers.cjs');
/** 固定攻击1000、无暴击、无词条天赋、目标无甲且存活的比较口径。 */
const attack = 1000;
const table = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, ''));
const rowAt = (name, id, level) => {
    /** 当前级数保留刀数，其他战斗参数采用一级配置。 */
    const rows = Object.values(table(name));
    const current = rows.find(row => row.skillId === id && row.level === level);
    const first = rows.find(row => row.skillId === id && row.level === 1);
    return { ...first, level, swordCountByLevel: current.swordCountByLevel };
};
/** 固定60帧时钟，只用于同步出场缓动和碰撞位置。 */
let clock = 0;
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { Object.assign(this, { x, y, z }); }
    set(value, y, z) {
        if (typeof value === 'object') Object.assign(this, { x: value.x, y: value.y, z: value.z });
        else Object.assign(this, { x: value, y, z });
        return this;
    }
    static distance(left, right) { return Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z); }
    static transformMat4(out, value, node) { out.set(node.transform(value)); }
}
/** 二维平移旋转和缩放，匹配本预制体没有倾斜的节点结构。 */
class Node {
    constructor(name) {
        this.name = name; this.parent = null; this.children = {}; this.position = new Vec3();
        this.scale = new Vec3(1, 1, 1); this.angle = 0; this.isValid = true; this.active = true;
        this.animationStart = null;
    }
    setPosition(x, y, z) { this.position.set(x, y, z); }
    setScale(x, y, z) { this.scale.set(x, y, z); this.animationStart = null; }
    getChildByName(name) { return this.children[name]; }
    getComponent() { return { contentSize: { width: 100, height: 100 }, setContentSize() {} }; }
    get worldMatrix() { return this; }
    transform(value) {
        /** 本节点缩放及绕Z轴旋转后的位置，继续应用父节点变换。 */
        const progress = this.animationStart === null ? 1 : Math.min(1, (clock - this.animationStart) / 0.25);
        const sx = this.animationStart === null ? this.scale.x : progress;
        const sy = this.animationStart === null ? this.scale.y : progress;
        const angle = this.angle * Math.PI / 180;
        const point = new Vec3(this.position.x + value.x * sx * Math.cos(angle) - value.y * sy * Math.sin(angle),
            this.position.y + value.x * sx * Math.sin(angle) + value.y * sy * Math.cos(angle), value.z + this.position.z);
        return this.parent === null ? point : this.parent.transform(point);
    }
    getWorldPosition(out) { out.set(this.transform(new Vec3())); }
    destroy() { this.isValid = false; }
}
/** 从正式预制体读取剑柄距离和剑节点姿态。 */
const prefab = JSON.parse(fs.readFileSync('assets/res/battle/skill/heroSkill/weapon/orbitSword/prefab/followerSword.prefab', 'utf8'));
const swordLayout = prefab.find(item => item.__type__ === 'cc.Node' && item._name === 'sword');
assert.equal(swordLayout._lrot.z, 0);
function instantiate() {
    /** 明确构造本预制体中用于碰撞和图片尺寸设置的三级节点。 */
    const root = new Node('followerSword');
    const sword = new Node('sword');
    const image = new Node('img');
    sword.position.set(swordLayout._lpos);
    sword.parent = root; image.parent = sword; image.scale.set(0.421, 0.421, 1);
    root.children.sword = sword; sword.children.img = image;
    return root;
}
/** 缓动只记录开始时刻，世界变换在采样时计算线性缩放。 */
const tween = target => ({ to() { return this; }, start() { target.animationStart = clock; } });
/** 本次静止目标和实际伤害事件。 */
let target;
let hitTimes;
const app = { audioMgr: { playOrbitSwordHitClip() {} }, combatData: {
    heroData: { bodyBack: new Node('bodyBack') },
    unitRegistrySystem: { getUnitByNode: () => ({ stats: {} }), getUnitsNearTargetWorldPosition: () => [target] },
    battleEffectSystem: { applyEffectList() { hitTimes.push(clock); } },
} };
/** 出场、转动、每圈命中去重和扫掠几何全部取当前正式源码。 */
const Orbit = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/orbitSword.ts', [
    'castWeaponSkill', 'createSwordInstanceList', 'applyOrbitRadius', 'applySwordHitDiameter', 'spawnSingleSword',
    'tryApplySwordHit', 'updateSwordHitCycle', 'findEnemyListInSwordSweepCapsule', 'buildSwordHitQueryRadius',
    'isWorldPositionInSwordHitSweepCapsule', 'isWorldPositionInConvexQuadrilateral', 'getPointToLineCross',
    'isWorldPositionInSwordHitCapsule', 'readUnitWorldPosition', 'buildSpawnInterval',
], { app, Node, Vec3, instantiate, tween, UITransform: class {}, ORBIT_SWORD_ROTATE_SPEED: 360,
    PERMANENT_ORBIT_SWORD_DURATION: -1, ORBIT_SWORD_UPDATE_INTERVAL: 1 / 60, ORBIT_SWORD_SCALE_IN_DURATION: 0.25,
    ORBIT_SWORD_HIT_CHECK_ANGLE_STEP: 12, ORBIT_SWORD_HIT_WIDTH: 10, ORBIT_SWORD_IMAGE_HEIGHT_OFFSET: 0 }, true);
async function simulate(level, angle, radius = 150) {
    /** 当前等级配置与固定在半径150处的靶点。 */
    const row = rowAt('orbitSword', 1005, level);
    const body = new Node('target');
    body.position.set(radius * Math.cos(angle * Math.PI / 180), radius * Math.sin(angle * Math.PI / 180), 0);
    target = { unitId: 1, campId: 2, node: body, body };
    clock = 0; hitTimes = [];
    /** 属性不加成，节点特效的资源等待不进入技能释放周期。 */
    const skill = Object.assign(new Orbit(), { configIsAdvancedWeapon: false, configRotateSpeedByLevel: row.rotateSpeedByLevel,
        configSwordCountByLevel: row.swordCountByLevel, configDurationByLevel: row.durationByLevel, configDamageByLevel: row.damage,
        configHitDiameterByLevel: row.hitDiameterByLevel, configSlowPercent: row.slowPercent, configSlowDuration: row.slowDuration,
        configKnockbackDistance: 0, _nearbyUnitRuntimeList: [], _targetRuntimeList: [],
        _swordWorldPosition: new Vec3(), _swordHitEndLocalPosition: new Vec3(), _swordHitEndWorldPosition: new Vec3(), _targetWorldPosition: new Vec3(),
        readLevelNumberConfigValue: values => values[0],
        getAttributeStats: () => ({ buildSkillDamageEffect: (config, percent) => ({ value: percent }) }),
        buildSwordCount: () => row.swordCountByLevel[0], buildDuration: () => row.durationByLevel[0],
        buildHitDiameter: (source, attributes, diameter) => diameter, hasSwordConfigChanged: () => false,
        waitForSecondsAndMeasure: async seconds => { clock += seconds; return seconds; },
    });
    await skill.castWeaponSkill({ skillId: 1005, skillLevel: level, casterNode: {}, campId: 1, skillRuntimeConfig: {} }, {});
    return { angle, hits: hitTimes.length, activeSeconds: clock, firstHit: hitTimes[0], hitTimes: [...hitTimes] };
}
async function main() {
    /** 每隔1度采样固定目标方位，获得每次施放的命中次数区间与均值。 */
    const orbit = [];
    for (let level = 1; level <= 5; level++) {
        const row = rowAt('orbitSword', 1005, level);
        const samples = [];
        // 外圈对照点超出所有等级的剑轨，不能出现命中。
        assert.equal((await simulate(level, 45, 300)).hits, 0);
        for (let angle = 0; angle < 360; angle++) samples.push(await simulate(level, angle));
        const meanHits = samples.reduce((sum, item) => sum + item.hits, 0) / samples.length;
        const activeSeconds = samples[0].activeSeconds;
        const fullCycle = activeSeconds + row.cooldown[0];
        /** 近身50距离的对照，用于识别完整剑轨以内的命中盲区。 */
        const nearSamples = [];
        for (let angle = 0; angle < 360; angle += 15) nearSamples.push(await simulate(level, angle, 50));
        const nearMeanHits = nearSamples.reduce((sum, item) => sum + item.hits, 0) / nearSamples.length;
        orbit.push({ level, damagePercent: row.damage[0], swords: row.swordCountByLevel[0], speed: row.rotateSpeedByLevel[0],
            duration: row.durationByLevel[0], cooldown: row.cooldown[0], meanHits,
            minHits: Math.min(...samples.map(item => item.hits)), maxHits: Math.max(...samples.map(item => item.hits)),
            fullCycle, activeDps: meanHits * attack * row.damage[0] / 100 / activeSeconds,
            cycleDps: meanHits * attack * row.damage[0] / 100 / fullCycle,
            near50MeanHits: nearMeanHits, near50Dps: nearMeanHits * attack * row.damage[0] / 100 / fullCycle, samples });
    }
    assert.ok(orbit.every(item => item.meanHits > 0 && item.activeDps > item.cycleDps));
    fs.writeFileSync(__dirname + '/count-only.json', JSON.stringify({ attack, radius: 150, orbit }, null, 2) + '\n', 'utf8');
    console.table(orbit.map(({ samples, ...row }) => row));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
