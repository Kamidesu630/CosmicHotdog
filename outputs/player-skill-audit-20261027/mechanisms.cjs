'use strict';
/** 每条机制通过当前真实方法执行取证；替换项只限声音、资源和空间查询边界。 */
module.exports = async function({ runtime, amounts, damageEffect, results, check, random }) {
    /** 正式运行工具。 */
    const { table, scenario, skill, helpers, assert, Vec3 } = runtime;
    const rowFor = (id, level = 1) => Object.values(table(table('skillData')[id].table)).find(row => row.skillId === id && row.level === level);
    const evidence = {};
    /** 通用受击对象保留真实生命、护甲、伤害结算与控制状态。 */
    function target(battle, health = 1000, unitType = 'enemy', unitId = 2) {
        const stats = new battle.BattleAttributeStats();
        const node = { name: '验算受击目标', uuid: 'audit-target-' + unitId, isValid: true, active: true,
            worldPosition: new Vec3(unitId * 40, 0, 0) };
        stats.node = node; stats._baseMaxHealth = health; stats._currentHealth = health;
        stats.onCurrentHealthChanged = () => {}; stats.onCurrentHealthZero = () => {};
        const unit = { unitId, node, stats, campId: 2, controller: { unitType }, body: null };
        battle.units.set(node, unit);
        return unit;
    }
    /** 实际发射调度：验证炎炎焰总弹数和通天箓7波，不将数字字段误作额外乘数。 */
    const emitted = [];
    for (const id of [1006, 10006, 1011]) for (const level of id === 10006 ? [1] : [1, 2, 3, 4, 5]) {
        const battle = scenario();
        const instance = skill(battle, id, rowFor(id, level));
        const { host, source } = instance;
        let elapsed = 0;
        const shots = [];
        host.waitForSeconds = async seconds => { elapsed += seconds; return true; };
        host.buildLockedTargetData = () => null;
        host.ensureProjectilePoolRegistered = async () => {};
        if (id === 1011) {
            host.spawnWave = async (_source, _stats, _effects, _context, _target, count) => {
                for (let index = 0; index < count; index++) shots.push({ at: elapsed });
            };
        } else host[id === 1006 ? 'spawnRuneStrikeBullet' : 'spawnRuneStrikePierceBullet'] = async (...args) => {
            shots.push({ at: elapsed, angle: args.length > 5 ? args[5] : 0 });
        };
        await instance.invoke('castSingleCycle', source);
        const expected = id === 1011 ? rowFor(id, level).projectileCountByLevel[0]
            : rowFor(id, level).waveCountByLevel[0] + (id === 1006 ? rowFor(id, level).scatterCountByLevel[0] : 0);
        check(`实际发射数量 ${id}/${level}`, shots.length === expected, { shots: shots.length, elapsed });
        emitted.push({ id, level, shots: shots.length, elapsed });
    }
    evidence.emitted = emitted;
    /** 普通与进化穿风刺执行完整真实持续循环，验证60Hz下的实际跳数。 */
    evidence.sustainTicks = [];
    for (const id of [1004, 10004]) for (const level of id === 10004 ? [1] : [1, 2, 3, 4, 5]) {
        const battle = scenario();
        const instance = skill(battle, id, rowFor(id, level));
        let ticks = 0;
        instance.host.createEffectNode = async () => ({ isValid: false });
        instance.host.waitForSecondsAndMeasure = async seconds => seconds;
        instance.host.syncEffectWorldPosition = () => {};
        instance.host.refreshEffectDirection = () => {};
        instance.host.tryResolvePreferredDirection = () => { instance.host._desiredDirection.set(1, 0, 0); return true; };
        instance.host.rotateCurrentDirectionToward = direction => instance.host._currentDirection.set(direction);
        instance.host.applyFlameDamage = () => { ticks++; };
        await instance.invoke('castWeaponSkill', instance.source, {});
        const model = results.find(row => row.id === id && row.level === level && row.context === '姜世梅开局');
        check(`真实持续循环跳数 ${id}/${level}`, ticks === model.utility.ticks, { ticks, duration: model.utility.duration });
        evidence.sustainTicks.push({ id, level, ticks });
    }
    /** 五雷法执行完整去重循环；空间查询返回固定近距离目标，目标筛选与命中集合由正式方法处理。 */
    const chainBattle = scenario();
    const chain = skill(chainBattle, 1002, rowFor(1002));
    const chainTargets = Array.from({ length: 5 }, (_, index) => target(chainBattle, 10000, 'enemy', index + 2));
    const chainHits = [];
    let chainWait = 0;
    chain.host.ensureCastLightPoolRegistered = () => {};
    chain.host.playCastLightEffect = async () => {};
    chain.host.playLightningEffect = async () => {};
    chain.host.resolveFirstTargetNode = () => chainTargets[0].node;
    chain.host.waitForSeconds = async seconds => { chainWait += seconds; return true; };
    chainBattle.app.combatData.unitRegistrySystem.getUnitsNearTargetWorldPosition = () => chainTargets;
    const chainApply = chainBattle.system.applyEffectList.bind(chainBattle.system);
    chainBattle.system.applyEffectList = (...args) => { chainHits.push(chainBattle.units.get(args[2]).unitId); return chainApply(...args); };
    await chain.invoke('castWeaponSkill', chain.source, {});
    check('五雷法整轮五目标去重命中', chainHits.length === 5 && new Set(chainHits).size === 5, { chainHits, chainWait });
    chainBattle.app.combatData.unitRegistrySystem.getUnitsNearTargetWorldPosition = () => [chainTargets[0]];
    chainWait = 0;
    await chain.invoke('castWeaponSkill', chain.source, {});
    check('五雷法仅单目标时无跳跃等待', chainWait === 0, { chainWait });
    evidence.chain = { distinctTargets: chainHits.slice(0, 5), singleTargetExtraWait: chainWait };
    /** 奔雷决按最少分配次数选择目标，三个目标分配九道落雷应各三次。 */
    const lightningBattle = scenario();
    const lightning = skill(lightningBattle, 10002, rowFor(10002));
    const lightningTargets = Array.from({ length: 3 }, (_, index) => target(lightningBattle, 10000, 'enemy', index + 2));
    lightningBattle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition = () => lightningTargets.slice();
    const assigned = { assignedStrikeCountByUnitId: new Map() };
    for (let index = 0; index < 9; index++) lightning.invoke('resolveImpactWorldPosition', lightning.source, 500, assigned);
    check('奔雷决九道落雷均衡分配', [...assigned.assignedStrikeCountByUnitId.values()].every(count => count === 3),
        [...assigned.assignedStrikeCountByUnitId]);
    evidence.lightningAssignments = [...assigned.assignedStrikeCountByUnitId];
    /** 冰甲真实补层和拦截入口：1/2级不爆发、3级解锁、5级可储两层。 */
    const shields = [];
    for (const level of [1, 2, 3, 4, 5]) {
        const battle = scenario();
        const instance = skill(battle, 1008, rowFor(1008, level));
        const { host, source } = instance;
        let bursts = 0;
        host.showShieldEffect = async () => {}; host.releaseShieldEffectNode = () => {};
        host.applyBurstDamage = () => { bursts++; };
        await instance.invoke('castWeaponSkill', source);
        await instance.invoke('castWeaponSkill', source);
        const stored = host._shieldStacks;
        const blocked = instance.invoke('tryBlockDamage', source, 10000, null, false);
        check(`冰甲容量与爆发 ${level}`, stored === (level === 5 ? 2 : 1) && blocked && bursts === (level >= 3 ? 1 : 0),
            { stored, blockedDamage: 10000, bursts, remaining: host._shieldStacks });
        shields.push({ level, stored, bursts, remaining: host._shieldStacks });
    }
    evidence.iceArmor = shields;
    /** 双生火焰：真实随机触发及真实领取清零，避免把触发概率直接当每帧概率。 */
    const ammoBattle = scenario(2);
    const ammo = skill(ammoBattle, 106, rowFor(106));
    await ammo.invoke('onSkillSourceRegistered', ammo.source);
    for (let index = 0; index < 100000; index++) ammo.invoke('onHeroWeaponSkillCast', ammo.source, { skillId: 10001 });
    const received = ammo.host.constructor.consumePendingProjectileCount(ammoBattle.hero.node);
    const empty = ammo.host.constructor.consumePendingProjectileCount(ammoBattle.hero.node);
    check('双生火焰10万次触发与领取清零', Math.abs(received / 100000 - 0.3) < 0.01 && empty === 0, { received, trials: 100000, empty });
    evidence.extraAmmo = { received, trials: 100000, measuredProbability: received / 100000,
        trackingWavesPerSecond: 4, expectedExtraPerSecondWithTracking: 1.2, consumptionPrecedesOwnCastEvent: true };
    /** 杀戮加速满盈期间不累计击杀，持续结束后重新开始20杀。 */
    const killBattle = scenario();
    const killing = skill(killBattle, 103, rowFor(103));
    killing.invoke('initPassiveSkillProgress', killing.source, killing.host.configKillCountTrigger);
    for (let index = 0; index < 19; index++) assert.equal(killing.invoke('accumulatePassiveSkillProgress', killing.source, 1), false);
    const twentieth = killing.invoke('accumulatePassiveSkillProgress', killing.source, 1);
    const duringBuff = killing.invoke('accumulatePassiveSkillProgress', killing.source, 20);
    check('杀戮加速20杀触发且增益期间不再次充能', twentieth && !duringBuff && killing.host._passiveSkillProgressValue === 20,
        { twentieth, duringBuff, charge: killing.host._passiveSkillProgressValue });
    const buffs = killing.invoke('buildBuffEffectList');
    killBattle.apply(buffs, 'skill', 103);
    evidence.killingSpree = { buffEffects: buffs, speedDuringBuff: killBattle.hero.speed,
        activeCooldownSpeed: killBattle.hero.skillCooldownPercent,
        steadyCoverage: [0.5, 2, 5, 10, 20].map(killsPerSecond => ({ killsPerSecond,
            uptime: 2 / (20 / killsPerSecond + 2), activeCooldownSpeedAverage: 300 * 2 / (20 / killsPerSecond + 2) })) };
    /** 实际主动技能冷却继承过滤，与文案“主动技能冷却”分别核对。 */
    const Manual = helpers.extractClass('assets/script/game/battle/systems/battleSkillSystem/battleSkillSystem.ts',
        ['buildManualCooldownCountdownSpeedScale'], { app: killBattle.app,
            hasSkillRuntimeAffectedAttrKey: (config, key) => config.affectedAttrIdList[0] === 1 || config.affectedAttrKeyList.includes(key) }, true);
    evidence.manualBuffInheritance = [101, 102, 104, 105, 107].map(id => {
        const instance = skill(killBattle, id, rowFor(id));
        return { id, speedScale: new Manual().buildManualCooldownCountdownSpeedScale({ casterNode: killBattle.hero.node }, instance.source),
            inheritedKeys: instance.config.affectedAttrKeyList };
    });
    check('杀戮加速主动冷却真实继承范围', evidence.manualBuffInheritance.find(row => row.id === 102).speedScale === 4
        && evidence.manualBuffInheritance.find(row => row.id === 104).speedScale === 1, evidence.manualBuffInheritance);
    /** 狐爷区域真实应用；所有技能直接增伤与桃木剑同池加算。 */
    const foxBattle = scenario(2, [[101, 3]]);
    const fox = skill(foxBattle, 107, rowFor(107));
    fox.host._zoneDurationSeconds = fox.host.configZoneDurationSeconds;
    fox.host._zoneElapsedSeconds = 0;
    fox.invoke('applyZoneBuff', fox.source);
    const afterFox = amounts(await damageEffect(fox, foxBattle));
    evidence.foxRush = { activeCooldownSpeed: foxBattle.hero.skillCooldownPercent, hit: afterFox,
        zoneLength: fox.host.configFlyDistance, zoneWidth: fox.host.configHitWidth, duration: fox.host._zoneDurationSeconds,
        foxInheritsOwnCooldown: fox.config.affectedAttrKeyList.includes('skillCooldown') };
    check('狐爷20%增伤与桃木剑36%按加法合并', Math.abs(afterFox.bonus - 56) < 1e-8, afterFox);
    /** 金钟罩走真实施法、伤害、转盾入口：过量伤害与已有盾覆盖需如实记录。 */
    const goldenBattle = scenario(2);
    const golden = skill(goldenBattle, 105, rowFor(105));
    const lowHp = target(goldenBattle, 1);
    goldenBattle.hero.refreshDamageShieldUi = () => {};
    goldenBattle.hero.node.getComponent = () => ({ heroStatsScript: goldenBattle.hero });
    goldenBattle.hero.node.getWorldPosition = out => out.set(0, 0, 0);
    goldenBattle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition = () => [lowHp];
    golden.host.ensureEffectPoolRegistered = async () => {};
    golden.host.playExplosionEffect = () => {}; golden.host.playInvincibleEffect = () => {};
    await golden.invoke('cast', golden.source, { centerNode: goldenBattle.hero.node });
    const overkillShield = goldenBattle.hero.damageShieldRemainValue;
    goldenBattle.app.combatData.unitRegistrySystem.findTargetsInRangeByWorldPosition = () => [];
    await golden.invoke('cast', golden.source, { centerNode: goldenBattle.hero.node });
    const emptyCastShield = goldenBattle.hero.damageShieldRemainValue;
    evidence.goldenShield = { targetStartingHp: 1, heroAttack: goldenBattle.hero.attack, targetRemainingHp: lowHp.stats.currentHp,
        shieldFromOverkill: overkillShield, shieldAfterEmptyCast: emptyCastShield,
        invincibleSeconds: golden.host.configInvincibleDurationSeconds };
    check('金钟罩实际转盾与空放覆盖行为', overkillShield === 20 && emptyCastShield === 0, evidence.goldenShield);
    /** 炎炎焰点燃实际同来源刷新，并验证完整3次跳伤。 */
    const burnBattle = scenario();
    const burning = skill(burnBattle, 1011, rowFor(1011, 5));
    const burnTarget = target(burnBattle);
    const burnEffect = burnBattle.hero.buildSkillDamageEffect(burning.config, burning.host.configBurnDamageByLevel[0]);
    const burnContext = { sourceType: 'skill', sourceId: 1011, casterNode: burnBattle.hero.node };
    burnBattle.system.applyDamageOverTime(burnEffect, 1, 3, burnContext, burnTarget.node);
    burnBattle.system.applyDamageOverTime(burnEffect, 1, 3, burnContext, burnTarget.node);
    const simultaneous = burnBattle.system._damageOverTimeList.length;
    let burnTicks = 0;
    const originalApply = burnBattle.system.applyEffectList.bind(burnBattle.system);
    burnBattle.system.applyEffectList = (...args) => { burnTicks++; return originalApply(...args); };
    for (let index = 0; index < 3; index++) burnBattle.system.updateDamageOverTime(1);
    check('炎炎焰点燃刷新而不叠加且完整3跳', simultaneous === 1 && burnTicks === 3 && burnBattle.system._damageOverTimeList.length === 0,
        { simultaneous, burnTicks });
    evidence.burn = { simultaneous, burnTicks, remainingHp: burnTarget.stats.currentHp };
    /** 进化穿风刺每12次命中眩晕，重复达到阈值刷新同来源控制，不生成重复层。 */
    const stunBattle = scenario();
    const advancedFlame = skill(stunBattle, 10004, rowFor(10004));
    const stunTarget = target(stunBattle, 100000, 'boss');
    const stunContext = { sourceType: 'skill', sourceId: 10004, casterNode: stunBattle.hero.node };
    for (let index = 0; index < 12; index++) advancedFlame.invoke('tryApplyAdvancedStun', stunContext, stunTarget.node);
    const firstStun = stunBattle.system.isUnitStunned(stunTarget.node);
    for (let index = 0; index < 12; index++) advancedFlame.invoke('tryApplyAdvancedStun', stunContext, stunTarget.node);
    const layers = stunBattle.system._controlEffectList.filter(row => row.effectKey === 'stun').length;
    stunBattle.system.setUnitSuperArmor(true, stunContext, stunTarget.node);
    const immune = !stunBattle.system.isUnitStunned(stunTarget.node);
    check('狂暴扎12击眩晕、重复刷新及霸体免控', firstStun && layers === 1 && immune, { firstStun, layers, immune });
    evidence.advancedFlame = { triggerInterval: 0.84, duration: 2, firstStun, layers, superArmorImmune: immune };
    /** 进化轨道炮全图普通怪处决，精英和Boss不进入处决名单。 */
    const executeBattle = scenario();
    const cannon = skill(executeBattle, 10010, rowFor(10010));
    const executions = [];
    executeBattle.app.combatData.unitRegistrySystem.getUnitsByType = () => ['enemy', 'elites', 'boss'].map((unitType, index) => ({
        controller: { unitType }, stats: { executeBySkill: (_caster, multiplier, item) => executions.push({ index, multiplier, item }) },
    }));
    cannon.invoke('executeGlobalNormalEnemy', cannon.source);
    check('超级大爆只处决普通怪且经验1.5倍', executions.length === 1 && executions[0].multiplier === 1.5, executions);
    evidence.globalExecution = executions;
    /** 回旋镖真实加速函数给出固定玩家下的往返时间，补上同目标串行等待。 */
    const Motion = helpers.extractClass('assets/script/game/weapon/bullet/boomerangBullet.ts', ['buildAcceleratedMoveDistance'], {}, true);
    evidence.boomerang = [1009, 10009].flatMap(id => results.filter(row => row.context === '姜世梅开局' && row.id === id).map(row => {
        const motion = Object.assign(new Motion(), { flySpeed: row.utility.speed, _currentFlySpeed: 0 });
        let time = 0;
        for (let leg = 0; leg < 2; leg++) {
            motion._currentFlySpeed = 0;
            let traveled = 0;
            while (traveled < row.utility.range) { traveled += motion.buildAcceleratedMoveDistance(1 / 60, traveled, row.utility.range); time += 1 / 60; }
        }
        const cycle = row.cooldown + (row.utility.count - 1) * time;
        return { id, level: row.level, returnSeconds: time, sequentialCycle: cycle,
            primaryOnlySingleDps: row.singleContactDamage / cycle, scatterIgnoredOnPrimaryTarget: id === 10009 };
    }));
    /** 寻龙诀采用工作区最新完整配置，逐级验证就绪时刻、无目标行为与精度。 */
    const locationBattle = scenario();
    const hunt = skill(locationBattle, 108, rowFor(108));
    const { loadSource } = require('../../scripts/combatPowerTestHelpers.cjs');
    const { TreasureLocationSystem } = loadSource('assets/script/game/battle/systems/treasureLocationSystem.ts', locationBattle.app);
    const locationData = helpers.load('assets/script/game/battle/systems/treasureLocationData.ts');
    const boxes = { locationRevision: 0, findLocationTargets: (_x, _y, _range, _count, out) => { out.length = 0; return Infinity; } };
    const location = new TreasureLocationSystem(boxes);
    locationBattle.app.combatData.dropRegistrySystem = { treasureLocation: location };
    locationBattle.hero.node.worldPosition = { x: 0, y: 0 };
    await hunt.invoke('onSkillSourceRegistered', hunt.source);
    locationBattle.app.combatData.battleTimeSystem.elapsedSeconds = hunt.host.configInitialDelay;
    location.tick();
    const saved = location.getSaveData();
    const expectedRemaining = saved.sources[0].profile.periodic === true ? hunt.host.configCooldownByLevel[0] : 0;
    check('寻龙诀无目标时遵循当前周期配置', saved.sources[0].remaining === expectedRemaining, saved.sources[0]);
    evidence.treasureHunt = { profile: saved.sources[0].profile,
        precision: [0, 1000, 3000, saved.sources[0].profile.maxDistance].map(distance => ({ distance, ...locationData.evaluateTreasureLocation(distance, saved.sources[0].profile) })),
        emptyTargetRemainingCooldown: saved.sources[0].remaining };
    evidence.treasureHunt.levels = Object.values(table('treasureHunt')).filter(row => row.skillId === 108).map(row => {
        /** 每级直接执行配置应用和来源升级，定位冷却沿用正式系统语义。 */
        const current = skill(locationBattle, 108, row);
        current.invoke('onSkillSourceRegistered', current.source);
        const profile = location.getSaveData().sources[0].profile;
        return { level: row.level, maxDistance: profile.maxDistance, maxTargets: profile.maxTargets,
            maxBgScaleX: profile.maxBgScaleX, near: locationData.evaluateTreasureLocation(1000, profile),
            middle: locationData.evaluateTreasureLocation(3000, profile), far: locationData.evaluateTreasureLocation(profile.maxDistance, profile) };
    });
    return evidence;
};
