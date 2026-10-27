'use strict';
/** 正式技能运行环境及文件工具。 */
const runtime = require('./runtime.cjs');
const { root, fs, path, helpers, table, assert, Vec3, scenario, skill, levelValue, usedMethods, usedFiles } = runtime;
const crypto = require('node:crypto');
/** 唯一正式技能伤害公式。 */
const { calculateSkillSnapshotDamage } = helpers.load('assets/script/game/battle/damage/damageContracts.ts');
/** 固定随机种子，使几何与被动采样可复算。 */
let seed = 20261027;
function random() { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; }
/** 只在隔离脚本中替换随机入口，退出前恢复。 */
const originalRandom = Math.random;
Math.random = random;
/** 输入文件指纹，禁止验算过程中混用修改前后的数据。 */
const protectedFiles = [];
function collect(directory) {
    for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
        /** 当前源文件的相对路径。 */
        const relative = directory + '/' + entry.name;
        if (entry.isDirectory()) collect(relative);
        else if (relative.endsWith('.ts') || relative.endsWith('.json')) protectedFiles.push(relative);
    }
}
collect('assets/script'); collect('assets/res/gameConfig');
protectedFiles.push('assets/res/battle/skill/heroSkill/weapon/orbitSword/prefab/followerSword.prefab');
const hash = relative => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, relative))).digest('hex');
const before = Object.fromEntries(protectedFiles.map(relative => [relative, hash(relative)]));
/** 实际等级清单、输出清单及可执行机制核查记录。 */
const configuredLevels = Object.entries(table('skillData')).flatMap(([id, registration]) =>
    Object.values(table(registration.table)).filter(row => row.skillId === Number(id)).map(row => ({ id: Number(id), row })));
/** 单行进化配置保留旧版多级数组，额外覆盖兼容档位，不将其当成进化后自动拥有的等级。 */
const levels = configuredLevels.flatMap(entry => {
    const sameSkill = configuredLevels.filter(value => value.id === entry.id);
    const count = sameSkill.length === 1 && entry.row.damage !== undefined ? entry.row.damage.length : 1;
    return Array.from({ length: count }, (_, index) => ({ ...entry,
        row: index === 0 ? entry.row : { ...entry.row, level: index + 1 }, compatibilityVariant: index > 0 }));
});
const results = [];
const checks = [];
function check(name, condition, evidence) { assert.ok(condition, name); checks.push({ name, evidence }); }
/** 当前等级数组使用真实组件读取方法。 */
const value = (instance, field) => levelValue(instance, instance.host[field], field);

/** 运行真实伤害构建入口；持续技能在首个快照形成后停止，避免引擎表现依赖。 */
async function damageEffect(instance, battle) {
    /** 单独定义伤害构建方法的真实技能。 */
    const methods = { pierceProjectile: 'buildEffectList', explodeProjectile: 'buildEffectList', shotgunBurst: 'buildEffectList',
        goldenShield: 'buildDamageEffect', foxRush: 'buildEffectList', rocketStorm: 'buildEffectList',
        trainCharge: 'buildEffectList', runeStrike: 'buildEffectList',
        fireBow: 'buildHitEffectList', boomerang: 'buildEffectList', orbitalCannon: 'buildDamageEffectList',
        shotgunPierce: 'buildEffectList', trackingRocketStorm: 'buildEffectList', runeStrikePierce: 'buildEffectList' };
    if (instance.row.damage === undefined) return null;
    if (instance.file === 'iceArmor') return instance.invoke('buildBurstDamage', battle.hero, instance.config, instance.source.skillLevel);
    if (Object.hasOwn(methods, instance.file)) {
        /** 技能可能返回一份效果或效果数组，二者均为正式方法结果。 */
        const effect = instance.invoke(methods[instance.file], instance.source, battle.hero, battle.hero);
        return Array.isArray(effect) ? effect[0] : effect;
    }
    /** 没有独立构建函数的穿风刺、飞剑、奔雷决，进入真实施放方法捕获效果。 */
    let captured;
    const stop = new Error('本轮快照已取得');
    const original = battle.hero.buildSkillDamageEffect;
    battle.hero.buildSkillDamageEffect = function(...args) { captured = original.apply(this, args); throw stop; };
    try { await assert.rejects(instance.invoke('castWeaponSkill', instance.source, {}), error => error === stop); }
    finally { battle.hero.buildSkillDamageEffect = original; }
    assert.ok(captured !== undefined, `未捕获技能快照：${instance.id}`);
    return captured;
}

/** 计算非暴击和期望暴击伤害，附加眩晕增伤与普通增伤同池加算。 */
function amounts(effect, bonus = 0) {
    if (effect === null) return null;
    /** 正式快照伤害与独立暴击期望。 */
    const raw = calculateSkillSnapshotDamage(effect.skillDamageSnapshot, effect.value, bonus);
    const criticalFactor = 1 + Math.min(100, effect.skillDamageSnapshot.critRate) / 100 * effect.skillDamageSnapshot.critDamage / 100;
    return { raw, mean: raw * criticalFactor, critRate: effect.skillDamageSnapshot.critRate,
        critDamage: effect.skillDamageSnapshot.critDamage, special: effect.skillDamageSnapshot.specialDamage,
        bonus: effect.skillDamageSnapshot.bonusPercent };
}

/** 计算完整技能周期；明确区分单体理论接触、群体总量和实际命中概率。 */
async function evaluate(instance, battle) {
    /** 当前角色、实际组件、等级及正式伤害效果。 */
    const { id, host, source, row } = instance;
    const hero = battle.hero;
    const effect = await damageEffect(instance, battle);
    const hit = amounts(effect);
    const cd = host.configCooldownByLevel.length === 0 ? null
        : hero.buildActiveSkillCooldown(value(instance, 'configCooldownByLevel'), instance.config);
    /** 周期、同目标命中系数和附加收益均按机制分别记录。 */
    const output = { id, name: row.name, level: row.level, hit, cooldown: id === 10001 ? 0 : cd,
        cycle: cd, contactHits: 0, crowdDamage: null, utility: {}, notes: [], effect };
    if ([103, 106, 108].includes(id)) {
        output.cycle = null;
        if (id === 103) {
            /** 被动持续时间通过真实通用Buff持续计算，不使用技能绑定名单过滤。 */
            const buffs = instance.invoke('buildBuffEffectList');
            const duration = hero.buildTimedEffectDuration(buffs[0].duration);
            output.utility = { killsRequired: host.configKillCountTrigger, duration,
                moveSpeedPercent: host.configMoveSpeedPercent, activeCooldownSpeedPercent: host.configCooldownCountdownSpeedPercent,
                coverage: [0.5, 2, 5, 10, 20].map(rate => ({ killsPerSecond: rate,
                    uptime: duration / (host.configKillCountTrigger / rate + duration) })) };
        }
        if (id === 106) output.utility = { triggerProbabilityPerWeaponCast: host.configTriggerProbability,
            extraProjectilesPerTrigger: host.configExtraProjectileCount, consumerSkillId: 1011,
            noConsumerDamageGain: 0, stacksWithoutCap: true };
        if (id === 108) output.utility = { initialDelay: host.configInitialDelay, cooldown: host.configCooldownByLevel[0],
            nearDistance: host.configNearDistance, maxDistance: host.configMaxDistance, maxTargets: host.configMaxTargets,
            maxErrorDeg: host.configMaxErrorDeg, errorScalePower: host.configErrorScalePower };
        return output;
    }
    if ([101, 102, 105, 107].includes(id)) output.contactHits = 1;
    if (id === 104) {
        /** 灵符爆发单波弹数和三波释放时长，由实际通道生成器核对。 */
        const waves = value(instance, 'configWaveCountByLevel');
        const bullets = value(instance, 'configProjectileCountByLevel');
        instance.invoke('rebuildChannelIndexGroups', host.configSpreadAngle, host.configChannelStepAngle);
        const plan = instance.invoke('buildWaveShotPlanList', bullets, host.configWaveEmitDuration, host.configRandomOffsetAngle);
        output.utility.shotPlan = plan;
        output.utility.projectiles = waves * bullets;
        output.contactHits = waves;
        output.utility.allProjectileDamage = hit.mean * waves * bullets;
        output.utility.releaseDurationUpper = waves * host.configWaveEmitDuration + (waves - 1) * host.configWaveInterval;
        output.cycle = cd;
        output.notes.push('主动冷却在开始施放时启动，释放时长不重复加到冷却周期。');
        output.notes.push('单体参照每波仅中线一弹；全弹命中只作接近目标的上限，不能当默认值。蛇形弹道需引擎实测。');
    }
    if (id === 1001) {
        /** 咒灵力普通弹数与发射间隔，实际运行表优先。 */
        const waves = value(instance, 'configWaveCountByLevel');
        const bullets = host.configProjectileCount;
        const radius = value(instance, 'configExplosionRadiusByLevel');
        const probability = Math.min(1, radius * radius / (host.configSpawnRadius * host.configSpawnRadius));
        output.contactHits = waves * bullets * probability;
        output.cycle = cd + (waves - 1) * host.configWaveInterval;
        output.utility = { waves, bullets, pointTargetHitProbability: probability, allProjectiles: waves * bullets,
            allMissProbability: (1 - probability) ** (waves * bullets), blastRadius: radius };
        output.notes.push('单体采用静止点目标几何概率；碰撞体和群怪实际覆盖另列，不能套用统一70%命中。');
    }
    if (id === 10001) {
        output.contactHits = instance.invoke('buildProjectileCount', hero);
        output.cycle = instance.invoke('buildWaveInterval');
        output.utility = { tracking: true, projectilesPerSecond: output.contactHits / output.cycle,
            explosionRadius: instance.invoke('buildExplosionRange', source) };
        output.notes.push('连续追踪波，不叠加0.2秒冷却下限；转火和飞行延迟未假定为零命中损失。');
    }
    if (id === 1002) {
        /** 五雷法使用正式跳跃效果复制函数，特殊属性不会被误重复乘衰减。 */
        const jumps = value(instance, 'configJumpCountByLevel');
        const decay = value(instance, 'configDamageDecayByLevel');
        const chain = Array.from({ length: jumps }, (_, index) => amounts(instance.invoke('buildJumpEffectList', [effect], decay, index)[0]));
        output.contactHits = 1;
        output.cycle = cd;
        output.crowdDamage = chain.reduce((sum, damage) => sum + damage.mean, 0);
        output.utility = { jumps, decay, chain, fullChainCycle: cd + (jumps - 1) * host.configJumpInterval,
            crowdDps: output.crowdDamage / (cd + (jumps - 1) * host.configJumpInterval) };
        output.notes.push('同一轮不会重复命中同一目标，跳跃不足时释放耗时更短。');
    }
    if (id === 10002) {
        output.contactHits = instance.invoke('buildStrikeCount', hero, instance.config, source.skillLevel);
        output.utility = { aoeRadius: instance.invoke('buildAoeRadius', hero, instance.config),
            minimumDelay: host.configDamageDelay, maximumDelay: host.configDamageDelay + host.configRandomDelay };
        output.cycle = cd;
        output.notes.push('单目标可分配全部落雷；多目标按本轮已分配次数均衡，不等同普通五雷法去重。随机落雷异步排程不延后下次冷却。');
    }
    if (id === 1003) {
        output.contactHits = value(instance, 'configProjectileCountByLevel');
        output.utility = { length: value(instance, 'configHitLength'), width: host.configHitWidth,
            flySpeed: host.configProjectileFlySpeed };
        output.notes.push('每辆列车对路径目标单次命中；烟雾帧事件延迟需要引擎测量，表内周期为数值冷却。');
    }
    if ([1004, 10004].includes(id)) {
        /** 真实持续攻击循环以60Hz计时，逐帧计算触发次数，而非把数组值误当频率。 */
        const duration = hero.buildSkillDurationValue(instance.config, value(instance, 'configDurationByLevel'));
        let elapsed = 0;
        let tickElapsed = 0;
        let ticks = 0;
        while (elapsed <= duration) {
            elapsed += 1 / 60; tickElapsed += 1 / 60;
            if (tickElapsed >= host.configTickInterval) { tickElapsed -= host.configTickInterval; ticks++; }
            if (elapsed >= duration) break;
        }
        output.cycle = duration + cd;
        output.contactHits = ticks;
        output.utility = { duration, ticks, interval: host.configTickInterval,
            radius: hero.buildSkillRangeValue(value(instance, 'configRadiusByLevel'), instance.config),
            fullAngle: host.configAngle * 2, blindRadius: host.configMinRadius };
        if (id === 10004) {
            output.utility.stunEverySeconds = host.configStunHitCount * host.configTickInterval;
            output.utility.stunDuration = host.configStunDuration;
            output.utility.stunnedHit = amounts(effect, host.configDamageBonusWhenTargetStunnedPct);
            output.utility.slowPercent = host.configSlowPercent;
            output.utility.controlledTargetDamage = hit.mean * Math.min(ticks, host.configStunHitCount)
                + output.utility.stunnedHit.mean * Math.max(0, ticks - host.configStunHitCount);
            output.utility.controlledTargetDps = output.utility.controlledTargetDamage / output.cycle;
        }
        output.notes.push('持续DPS为目标始终留在扇形内的条件值；角度配置是单侧夹角，实际总角度为60度。');
    }
    if ([1005, 10005].includes(id)) {
        /** 飞剑数量、旋速和逐把出场来自当前实际组件。 */
        const count = instance.invoke('buildSwordCount', source, hero, value(instance, 'configSwordCountByLevel'));
        const speed = id === 10005 ? 360 : value(instance, 'configRotateSpeedByLevel');
        const duration = id === 10005 ? -1 : hero.buildSkillDurationValue(instance.config, value(instance, 'configDurationByLevel'));
        host._rotateSpeed = speed;
        const interval = instance.invoke('buildSpawnInterval', 360 / count);
        output.utility = { count, rotateSpeed: speed, duration, spawnInterval: interval, knockback: host.configKnockbackDistance };
        if (duration === -1) { output.cycle = 1; output.contactHits = count * speed / 360; }
        else {
            output.cycle = duration + cd;
            output.contactHits = Array.from({ length: count }, (_, index) => Math.max(0, duration - interval * index) * speed / 360)
                .reduce((sum, hits) => sum + hits, 0);
        }
        output.notes.push('按每把剑每圈至多一次命中估算贴身持续输出；普通版已扣逐把出场，视觉缩放和目标实际接触弧段需实测。永久版按稳定每秒计。');
    }
    if ([1006, 10006].includes(id)) {
        const waves = value(instance, 'configWaveCountByLevel');
        const bullets = host.configProjectileCount;
        output.contactHits = waves * bullets;
        output.cycle = cd + (waves - 1) * host.configWaveInterval + waves * (bullets - 1) * host.configProjectileInterval;
        output.utility = { waves, bullets, scatter: id === 1006 ? value(instance, 'configScatterCountByLevel') : 0,
            piercing: id === 10006 || host.configPiercing };
        output.notes.push('单体不把两侧扩散假定为必中；穿透收益随沿途目标数增长。');
    }
    if (id === 1007) {
        /** 火圈生成即伤害一次，随后在截止前继续跳伤。 */
        const dot = instance.invoke('buildDotEffectList', source, hero)[0];
        const dotHit = amounts(dot);
        const duration = hero.buildSkillDurationValue(instance.config, value(instance, 'configDotDuration'));
        const ticks = Math.ceil(duration / host.configDotTickInterval - 1e-9);
        const waves = value(instance, 'configWaveCountByLevel');
        output.contactHits = waves * host.configProjectileCount;
        output.cycle = cd + (waves - 1) * host.configWaveInterval;
        output.utility = { dotHit, duration, ticks, waves, slow: value(instance, 'configSlowPercentByLevel'),
            totalPerArrowRaw: hit.raw + dotHit.raw * ticks,
            totalPerArrowMean: hit.mean + dotHit.mean * ticks,
            dotRadius: hero.buildSkillRangeValue(host.configDotRadius, instance.config) };
        output.notes.push('火圈可多实例叠加；单体完整驻留值不能用于持续移动目标。');
    }
    if ([1008, 10008].includes(id)) {
        /** 普通替身符不会按旧shieldDuration自动到期；进化符等待受击后才开始下一轮冷却。 */
        const enabled = id === 10008 || value(instance, 'configBurstEnabledByLevel') > 0;
        output.contactHits = enabled ? 1 : 0;
        output.utility = { capacity: id === 1008 ? value(instance, 'configMaxShieldStacksByLevel') : 1,
            burstEnabled: enabled, shieldExpires: false, freeze: id === 10008 ? host.configAdvancedFreezeDuration : 0,
            knockback: id === 1008 ? host.configBurstKnockbackDistance : 0 };
        output.notes.push('攻击为受击触发，DPS仅表示每次补充都立即被消耗的频率上限；无受击时输出为零。每层可阻挡一次有效命中，不是固定血量护盾。');
    }
    if ([1009, 10009].includes(id)) {
        /** 同目标多枚回旋镖要等待上一枚回收；不能把所有主弹同时命中Boss。 */
        const count = value(instance, 'configProjectileCountByLevel');
        output.contactHits = 2 * count;
        output.utility = { count, outboundAndReturn: true, scatterCountPerFirstHit: id === 10009 ? count : 0,
            scatteredIgnoresOriginTarget: id === 10009, speed: id === 10009 ? host.configProjectileFlySpeed
                : value(instance, 'configProjectileFlySpeedByLevel'), range: host.configSearchRange };
        output.notes.push('单体主弹需串行，完整周期另加(count−1)×往返回收时间；散射忽略触发目标，不能算作对同一Boss的额外命中。表内DPS先标为瞬时发射预算，另列串行修正。');
    }
    if ([1010, 10010].includes(id)) {
        const count = instance.invoke('buildExplosionCount', source);
        output.contactHits = count;
        output.utility = { count, experience: hero.currentTotalBattleExperience,
            radius: instance.invoke('buildExplosionRadius', hero, instance.config, source.skillLevel),
            executeOrdinaryGlobally: id === 10010, experienceDropMultiplier: id === 10010 ? host.configAdvancedExperienceDropMultiplier : 1 };
        output.notes.push('范围爆炸随机落点；Boss不受全图处决。全图普通怪处决和1.5倍经验独立于爆炸命中，不能只用DPS评价进化收益。');
    }
    if (id === 1011) {
        const count = value(instance, 'configProjectileCountByLevel');
        const waves = Math.ceil(count / host.configProjectileCountPerWave);
        output.contactHits = 1;
        output.cycle = cd + (waves - 1) * host.configWaveInterval;
        const burn = value(instance, 'configBurnDamageByLevel');
        const burnEffect = hero.buildSkillDamageEffect(instance.config, burn);
        output.utility = { totalProjectiles: count, waves, maxPerWave: host.configProjectileCountPerWave,
            angles: Array.from({ length: count }, (_, index) => instance.invoke('buildWaveProjectileAngle', index, count, host.configProjectileCountPerWave)),
            burn: amounts(burnEffect), burnTicks: burn > 0 ? Math.floor(host.configBurnDuration / host.configBurnTickInterval) : 0,
            burnRefreshesNotStacks: true };
        output.notes.push('1/2/2/3/3是总弹数；常规各级只有一波，近身扇形重叠另外列为上限。点燃同目标同技能刷新而不叠层。');
    }
    if (id === 105) output.utility = { invincible: host.configInvincibleDurationSeconds,
        shieldPerUnarmoredTarget: hit.mean * host.configDamageToShieldRatio, shieldDuration: host.configShieldDurationSeconds,
        radius: host.configDamageRadius };
    if (id === 107) output.utility = { zoneDuration: hero.buildSkillDurationValue(instance.config, host.configZoneDurationSeconds),
        damageBonus: host.configZoneSkillDamagePercent, activeCooldownSpeed: host.configZoneSkillCooldownPercent,
        width: host.configHitWidth, length: host.configFlyDistance };
    /** 所有伤害技能必须有自己的显式机制，不能遗漏后默认当作单次命中。 */
    assert.ok(output.contactHits > 0 || id === 1008, `技能未建模：${id}`);
    output.singleContactDamage = hit.mean * output.contactHits;
    if (id === 1007) output.singleContactDamage = output.utility.totalPerArrowMean * output.contactHits;
    if (id === 1011) output.singleContactDamage += output.utility.burn.mean * output.utility.burnTicks;
    output.contactDps = output.singleContactDamage / output.cycle;
    if (id === 1011 && output.utility.burnTicks > 0) {
        /** 同技能点燃会刷新而不叠加，重复命中不能把完整三跳反复除以两秒CD。 */
        output.utility.steadyBurnDps = output.cycle <= host.configBurnDuration ? output.utility.burn.mean / host.configBurnTickInterval
            : output.utility.burn.mean * output.utility.burnTicks / output.cycle;
        output.contactDps = hit.mean * output.contactHits / output.cycle + output.utility.steadyBurnDps;
    }
    output.armored = [0, 20, 70, 114.4].map(armor => {
        /** 目标侧也执行当前正式承伤公式，避免与运行代码出现第二套公式。 */
        const incoming = new battle.BattleAttributeStats();
        incoming._baseArmor = armor;
        return { armor, damage: incoming.calculateTakenDamage(output.singleContactDamage),
            dps: incoming.calculateTakenDamage(output.contactDps) };
    });
    return output;
}

/** 主流程；每个等级同时覆盖两名角色与词条构筑情景。 */
async function main() {
    /** 正式可选词条组成的中等构筑，不伪造不存在的弹道数量词条。 */
    const contexts = [{ name: '姜世梅开局', heroId: 1, upgrades: [], experience: 0 },
        { name: '霍燃燃开局', heroId: 2, upgrades: [], experience: 0 },
        { name: '姜世梅局内构筑', heroId: 1, upgrades: [[101, 3], [103, 3], [106, 3], [107, 3], [108, 3], [105, 3]], experience: 20000 }];
    for (const context of contexts) {
        /** 每种构筑独立初始化角色。 */
        const battle = scenario(context.heroId, context.upgrades);
        battle.hero.totalBattleExperience = context.experience;
        for (const entry of levels) {
            /** 当前技能和实际组件。 */
            const instance = skill(battle, entry.id, entry.row);
            const output = await evaluate(instance, battle);
            output.spatial = require('./spatial.cjs')(instance, battle, output, random, runtime);
            results.push({ context: context.name, compatibilityVariant: entry.compatibilityVariant,
                hero: { attack: battle.hero.attack, health: battle.hero.maxHealth,
                armor: battle.hero.armor, speed: battle.hero.speed }, ...output });
        }
    }
    check('27项技能逐项覆盖', new Set(results.map(row => row.id)).size === Object.keys(table('skillData')).length,
        [...new Set(results.map(row => row.id))]);
    check('全部等级配置覆盖三种角色/构筑情景', results.length === levels.length * contexts.length, { levels: levels.length, results: results.length });
    check('全部伤害结果、周期与空间预算为有效非负数', results.filter(row => row.hit !== null).every(row =>
        [row.hit.raw, row.contactDps, row.spatial.damageBudgetPerSecond].every(number => Number.isFinite(number) && number >= 0)
        && Number.isFinite(row.cycle) && row.cycle > 0), results.filter(row => row.hit !== null).length);
    /** 把同条件的进化前后收益单独列出，不能预设每次进化都提高单体伤害。 */
    const baseline = results.filter(row => row.context === '姜世梅开局');
    const evolution = [[1001, 10001], [1002, 10002], [1004, 10004], [1005, 10005], [1006, 10006],
        [1008, 10008], [1009, 10009], [1010, 10010]].map(([normal, advanced]) => {
        const previous = baseline.find(row => row.id === normal && row.level === 5);
        const next = baseline.find(row => row.id === advanced);
        return { normal, advanced, previousDps: previous.contactDps, advancedDps: next.contactDps,
            ratio: next.contactDps / previous.contactDps,
            condition: normal === 1001 ? '普通点目标25/36%几何命中与进化追踪全命中，不是严格等命中比较'
                : normal === 1009 ? '主表发射预算，需看回旋镖串行修正'
                : normal === 1010 ? '随机爆炸全命中上限，不含全图处决的群怪价值'
                : '贴身/驻留或受击消耗等条件相同，进化额外控制和功能价值另列' };
    });
    /** 额外机制执行验证在独立模块中运行，避免只依赖配置推算。 */
    const mechanisms = await require('./mechanisms.cjs')({ runtime, amounts, damageEffect, results, check, random });
    /** 输入被并行修改时整轮失败，禁止静默继续交付。 */
    const changed = protectedFiles.filter(relative => hash(relative) !== before[relative]);
    assert.deepEqual(changed, [], '验算期间业务源码或运行配置变化，需重新执行');
    const report = { generatedAt: new Date().toISOString(), seed: 20261027, skillCount: Object.keys(table('skillData')).length,
        levelCount: configuredLevels.length, evaluatedLevelCount: levels.length, scenarioCount: contexts.length, results, mechanisms, evolution, checks,
        sourceMethods: [...usedMethods].sort(), sourceFiles: [...usedFiles].sort(), hashes: before,
        limitations: ['本次是正式公式、技能方法执行与显式条件模型的离线验算，不等同引擎走位试玩或真实通关率。',
            '每项输出分别说明命中、驻留和并发条件，不将所有弹数或全部AOE覆盖当成实际必达。',
            '没有调整业务代码、配置、源表或关卡时长。'] };
    fs.writeFileSync(path.join(__dirname, 'result.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
    require('./report.cjs')(report);
    console.log(JSON.stringify({ skills: report.skillCount, levels: levels.length, scenarios: contexts.length,
        resultRows: results.length, mechanismChecks: checks.length, sourceMethods: usedMethods.size }, null, 2));
}
main().then(() => { Math.random = originalRandom; }, error => { Math.random = originalRandom; console.error(error); process.exitCode = 1; });
