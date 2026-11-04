'use strict';
/** 按同一攻击与单个静止靶点，比较普通武器的配置输出。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { extractClass } = require('../../scripts/phase0TestHelpers.cjs');
/** 正式配置与已通过正式飞剑命中逻辑得到的结果。 */
const table = name => JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, ''));
const rowAt = (name, id, level) => Object.values(table(name)).find(row => row.skillId === id && row.level === level);
const orbit = JSON.parse(fs.readFileSync(__dirname + '/orbit.json', 'utf8'));
const attack = orbit.attack;
/** 蜘蛛正式预制体的受击圆与身体锚点，保持预制体默认朝向、世界缩放1。 */
const spiderPrefab = JSON.parse(fs.readFileSync('assets/res/battle/entity/enemy/enemy_3/prefab/enemy.prefab', 'utf8'));
const spiderCircle = spiderPrefab.find(item => item.__type__ === 'cc.CircleCollider2D');
const hitArea = spiderPrefab[spiderCircle.node.__id__];
const bodyAnchor = spiderPrefab.find(item => item.__type__ === 'cc.Node' && item._name === 'body');
const targetCircle = { x: 150 + hitArea._lpos.x + spiderCircle._offset.x - bodyAnchor._lpos.x,
    y: hitArea._lpos.y + spiderCircle._offset.y - bodyAnchor._lpos.y, radius: spiderCircle._radius };
/** 静止受击圆与从角色出发的弹道相交判定。 */
function rayHits(angle, bulletRadius) {
    const radians = angle * Math.PI / 180;
    const projection = targetCircle.x * Math.cos(radians) + targetCircle.y * Math.sin(radians);
    const perpendicular = Math.abs(targetCircle.x * Math.sin(radians) - targetCircle.y * Math.cos(radians));
    return projection >= 0 && perpendicular <= bulletRadius + targetCircle.radius;
}
/** 血滴子实际加速方法，按60帧、去程600、回程距角色30以内回收。 */
const Flight = extractClass('assets/script/game/weapon/bullet/boomerangBullet.ts', ['buildAcceleratedMoveDistance'], {}, true);
function flightSeconds(speed) {
    const bullet = Object.assign(new Flight(), { flySpeed: speed, _currentFlySpeed: 0 });
    let elapsed = 0;
    let distance = 0;
    while (distance < 600) { distance += Math.min(600 - distance, bullet.buildAcceleratedMoveDistance(1 / 60, distance, 600)); elapsed += 1 / 60; }
    distance = 0; bullet._currentFlySpeed = 0;
    while (distance < 570) { distance += bullet.buildAcceleratedMoveDistance(1 / 60, distance, 600); elapsed += 1 / 60; }
    return elapsed;
}
/** 随机轰炸以角色为圆心均匀落点，计算半径150靶点的覆盖概率。 */
function circleOverlapProbability(spawnRadius, explosionRadius, distance) {
    if (explosionRadius >= spawnRadius + distance) return 1;
    if (distance >= spawnRadius + explosionRadius) return 0;
    const square = distance * distance;
    const spawnSquare = spawnRadius * spawnRadius;
    const explosionSquare = explosionRadius * explosionRadius;
    const area = spawnSquare * Math.acos((square + spawnSquare - explosionSquare) / (2 * distance * spawnRadius))
        + explosionSquare * Math.acos((square + explosionSquare - spawnSquare) / (2 * distance * explosionRadius))
        - 0.5 * Math.sqrt((-distance + spawnRadius + explosionRadius) * (distance + spawnRadius - explosionRadius)
            * (distance - spawnRadius + explosionRadius) * (distance + spawnRadius + explosionRadius));
    return area / (Math.PI * spawnSquare);
}
/** 所有持续输出均包含该技能释放过程与后续冷却，不含资源加载等待。 */
const results = [];
for (let level = 1; level <= 5; level++) {
    /** 当前等级的普通武器配置。 */
    const rune = rowAt('runeStrike', 1006, level);
    const rocket = rowAt('rocketStorm', 1001, level);
    const lightning = rowAt('chainLightning', 1002, level);
    const train = rowAt('trainCharge', 1003, level);
    const bow = rowAt('fireBow', 1007, level);
    const boomerang = rowAt('boomerang', 1009, level);
    const cannon = rowAt('orbitalCannon', 1010, level);
    const pierce = rowAt('shotgunPierce', 1011, level);
    /** 本轮周期与散布、飞行回收因素。 */
    const runeCycle = rune.cooldown[0] + (rune.waveCountByLevel[0] - 1) * rune.waveInterval;
    const rocketCycle = rocket.cooldown[0] + (rocket.waveCountByLevel[0] - 1) * rocket.waveInterval;
    const rocketProbability = Math.min(1, (rocket.explosionRadiusByLevel[0] / rocket.spawnRadius) ** 2);
    const rocketSpiderProbability = ((rocket.explosionRadiusByLevel[0] + targetCircle.radius) / rocket.spawnRadius) ** 2;
    const scatterHits = Array.from({ length: rune.scatterCountByLevel[0] }, (_, index) =>
        rayHits((index - (rune.scatterCountByLevel[0] - 1) / 2) * rune.scatterAngle, rune.projectileHitRadius)).filter(Boolean).length
        * (level >= 5 ? 2 : 1);
    const bowCycle = bow.cooldown[0] + (bow.waveCountByLevel[0] - 1) * bow.waveInterval;
    const bowTicks = Math.ceil(bow.dotDuration[0] / bow.dotTickInterval - 1e-8);
    const flight = flightSeconds(boomerang.projectileFlySpeedByLevel[0]);
    const boomerangCycle = boomerang.cooldown[0] + (boomerang.projectileCountByLevel[0] - 1) * flight;
    const cannonProbability = circleOverlapProbability(cannon.searchRange, cannon.explosionRadiusByLevel[0], 150);
    /** 单靶点位于角色前方150处，符箓散射及炎炎焰侧弹不直接命中该点。 */
    const row = {
        level,
        orbitDps: orbit.orbit[level - 1].cycleDps,
        runeDps: attack * rune.damage[0] / 100 * rune.waveCountByLevel[0] / runeCycle,
        runeSpiderDps: attack * rune.damage[0] / 100 * (rune.waveCountByLevel[0] + scatterHits) / runeCycle,
        runeScatterHits: scatterHits,
        rocketAllHitUpper: attack * rocket.damage[0] / 100 * rocket.waveCountByLevel[0] / rocketCycle,
        rocketPointExpected: attack * rocket.damage[0] / 100 * rocket.waveCountByLevel[0] / rocketCycle * rocketProbability,
        rocketSpiderExpected: attack * rocket.damage[0] / 100 * rocket.waveCountByLevel[0] / rocketCycle * rocketSpiderProbability,
        rocketProbability,
        lightningDps: attack * lightning.damage[0] / 100 / lightning.cooldown[0],
        trainDps: attack * train.damage[0] / 100 * train.projectileCountByLevel[0] / train.cooldown[0],
        bowDps: attack * (bow.damage[0] + bow.dotDamageByLevel[0] * bowTicks) / 100 * bow.waveCountByLevel[0] / bowCycle,
        boomerangDps: attack * boomerang.damage[0] / 100 * boomerang.projectileCountByLevel[0] * 2 / boomerangCycle,
        boomerangFlight: flight,
        cannonAllHitUpper: attack * cannon.damage[0] / 100 * cannon.explosionCountByLevel[0] / cannon.cooldown[0],
        cannonPointExpected: attack * cannon.damage[0] / 100 * cannon.explosionCountByLevel[0] / cannon.cooldown[0] * cannonProbability,
        cannonSpiderExpected: attack * cannon.damage[0] / 100 * cannon.explosionCountByLevel[0] / cannon.cooldown[0]
            * circleOverlapProbability(cannon.searchRange, cannon.explosionRadiusByLevel[0] + targetCircle.radius, Math.hypot(targetCircle.x, targetCircle.y)),
        pierceDps: attack * pierce.damage[0] / 100 / pierce.cooldown[0] + (level === 5 ? attack * pierce.burnDamageByLevel[0] / 100 / pierce.burnTickInterval : 0),
    };
    assert.ok(Object.values(row).every(Number.isFinite));
    results.push(row);
}
fs.writeFileSync(__dirname + '/comparison.json', JSON.stringify({ attack, targetDistance: 150, targetShape: '同时保留中心点与正式蜘蛛受击圆对照', targetCircle, results }, null, 2) + '\n', 'utf8');
console.table(results.map(row => Object.fromEntries(Object.entries(row).map(([key, value]) => [key, Math.round(value * 100) / 100]))));
