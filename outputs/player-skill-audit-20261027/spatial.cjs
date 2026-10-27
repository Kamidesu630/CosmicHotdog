'use strict';
/** 固定九目标站位的空间伤害预算；只比较覆盖与命中，不将其当成真实击杀率。 */
module.exports = function(instance, battle, result, random, runtime) {
    /** 目标圆形半径和固定世界坐标，所有技能使用同一组站位。 */
    const targets = [90, 150, 210].flatMap(x => [-60, 0, 60].map(y => ({ x, y, radius: 30.3 })));
    const aim = { x: 90, y: 0 };
    const origin = { x: 0, y: 0 };
    const { id, host, config } = instance;
    const { hero } = battle;
    const value = field => runtime.levelValue(instance, host[field], field);
    const range = base => hero.buildSkillRangeValue(base, config);
    const distance = (left, right) => Math.hypot(left.x - right.x, left.y - right.y);
    const withinCircle = (point, radius) => targets.map((target, index) => distance(target, point) <= radius + target.radius ? index : -1).filter(index => index >= 0);
    /** 有限射线胶囊与目标圆相交，非穿透弹只保留第一个相交目标。 */
    function ray(start, angle, length, width, piercing, ignored = -1) {
        const direction = { x: Math.cos(angle), y: Math.sin(angle) };
        const hits = targets.map((target, index) => {
            const along = (target.x - start.x) * direction.x + (target.y - start.y) * direction.y;
            const t = Math.max(0, Math.min(length, along));
            const point = { x: start.x + direction.x * t, y: start.y + direction.y * t };
            return { index, along, hit: index !== ignored && distance(target, point) <= width + target.radius };
        }).filter(entry => entry.hit).sort((left, right) => left.along - right.along);
        return (piercing ? hits : hits.slice(0, 1)).map(entry => entry.index);
    }
    /** 每个目标的期望伤害预算，不移除死亡目标，避免把预算当成实战击杀。 */
    const damage = Array(9).fill(0);
    /** 存在刷新类DOT时，分别保存单次预算和持续输出率。 */
    let sustainedRate = null;
    const mean = result.hit === null ? 0 : result.hit.mean;
    const add = (indices, amount) => { for (const index of indices) damage[index] += amount; };
    if ([103, 106, 108].includes(id)) return { targetCount: 9, directDamage: null, note: '被动收益见机制表，无直接攻击伤害。' };
    if ([101, 107].includes(id)) add(ray(origin, 0, host.configFlyDistance, host.configHitWidth / 2, true), mean);
    else if (id === 102) add(withinCircle(aim, range(host.configExplosionRadius)), mean);
    else if (id === 104) {
        /** 实际通道随机计划；蛇形偏移未加入，明确为直线通道近似。 */
        const samples = 500;
        for (let trial = 0; trial < samples; trial++) {
            const plan = instance.invoke('buildWaveShotPlanList', value('configProjectileCountByLevel'), host.configWaveEmitDuration, host.configRandomOffsetAngle);
            for (const shot of plan) add(ray(origin, shot.angleOffset * Math.PI / 180,
                host.configProjectileFlyDistance, host.configProjectileHitRadius, false), mean * value('configWaveCountByLevel') / samples);
        }
    } else if (id === 105) add(withinCircle(origin, range(host.configDamageRadius)), mean);
    else if (id === 1001 || id === 1010 || id === 10010) {
        /** 圆内均匀采样，群体覆盖按逐目标命中而非固定乘2.5。 */
        const samples = 3000;
        const center = id === 1001 ? aim : origin;
        const scatter = id === 1001 ? host.configSpawnRadius : host.configSearchRange;
        const radius = id === 1001 ? range(value('configExplosionRadiusByLevel')) : result.utility.radius;
        const count = id === 1001 ? result.utility.allProjectiles : result.utility.count;
        for (let sample = 0; sample < samples; sample++) {
            const angle = random() * Math.PI * 2;
            const length = Math.sqrt(random()) * scatter;
            const point = { x: center.x + Math.cos(angle) * length, y: center.y + Math.sin(angle) * length };
            add(withinCircle(point, radius), mean * count / samples);
        }
    } else if (id === 10001) add(withinCircle(aim, result.utility.explosionRadius), mean * result.contactHits);
    else if (id === 1002) {
        /** 每个被选目标只受一次连锁伤害，不向所有九个目标重复分配首跳伤害。 */
        result.utility.chain.forEach((hit, index) => { if (index < targets.length) damage[index] += hit.mean; });
    } else if (id === 10002) {
        /** 九道雷对九目标均匀分配后，周围圆形AOE可以覆盖其他目标。 */
        for (let strike = 0; strike < result.contactHits; strike++) add(withinCircle(targets[strike % targets.length], result.utility.aoeRadius), mean);
    } else if (id === 1003) {
        /** 列车从锁定目标周围300范围随机方位穿过，计算路径覆盖。 */
        const samples = 3000;
        for (let sample = 0; sample < samples; sample++) {
            const angle = random() * Math.PI * 2;
            const start = { x: aim.x + Math.cos(angle) * host.configSpawnRadius, y: aim.y + Math.sin(angle) * host.configSpawnRadius };
            add(ray(start, angle + Math.PI, range(value('configHitLength')), range(host.configHitWidth) / 2, true), mean * result.contactHits / samples);
        }
    } else if (id === 1004 || id === 10004) {
        /** 穿风刺当前实现按目标锚点判断半径与扇形，不扩大为目标碰撞半径。 */
        const selected = targets.map((target, index) => ({ index, r: distance(target, origin), angle: Math.abs(Math.atan2(target.y, target.x) * 180 / Math.PI) }))
            .filter(target => target.r >= host.configMinRadius && target.r <= result.utility.radius && target.angle <= host.configAngle).map(target => target.index);
        add(selected, result.singleContactDamage);
    } else if (id === 1005 || id === 10005) {
        /** 飞剑完整绕圈扫过的环带，半径直接读取当前预制体。 */
        const prefab = JSON.parse(runtime.fs.readFileSync(runtime.path.join(runtime.root,
            'assets/res/battle/skill/heroSkill/weapon/orbitSword/prefab/followerSword.prefab'), 'utf8'));
        const radius = prefab.find(node => node.__type__ === 'cc.Node' && node._name === 'sword')._lpos.y;
        const length = id === 10005 ? host.configHitDiameter : value('configHitDiameterByLevel');
        add(targets.map((target, index) => ({ index, distance: distance(target, origin), radius: target.radius }))
            .filter(target => target.distance + target.radius + 5 >= radius
                && target.distance - target.radius - 5 <= radius + length).map(target => target.index), result.singleContactDamage);
    } else if (id === 1006 || id === 10006) {
        const piercing = id === 10006 || host.configPiercing;
        add(ray(origin, 0, host.configProjectileFlyDistance, range(host.configProjectileHitRadius), piercing), mean * result.contactHits);
        if (id === 1006) for (let index = 0; index < result.utility.scatter; index++) {
            const angle = (index - (result.utility.scatter - 1) / 2) * host.configScatterAngle * Math.PI / 180;
            add(ray(origin, angle, host.configProjectileFlyDistance, range(host.configProjectileHitRadius), piercing), mean);
        }
    } else if (id === 1007) {
        /** 每箭击中锁定目标一次，火圈分别对圈内目标结算。 */
        add([1], mean * result.contactHits);
        add(withinCircle(aim, result.utility.dotRadius), result.utility.dotHit.mean * result.utility.ticks * result.contactHits);
    } else if (id === 1008 || id === 10008) {
        const radius = range(value('configBurstRadiusByLevel'));
        add(withinCircle(origin, radius), result.utility.burstEnabled ? mean : 0);
    } else if (id === 1009 || id === 10009) {
        /** 多目标时主弹可并发锁定不同目标；不使用单体串行周期。 */
        const order = targets.map((target, index) => ({ target, index, distance: distance(target, origin) })).sort((left, right) => left.distance - right.distance);
        for (const selected of order.slice(0, result.utility.count)) {
            const angle = Math.atan2(selected.target.y, selected.target.x);
            const radius = id === 10009 ? host.configProjectileHitRadius : value('configProjectileHitRadiusByLevel');
            add(ray(origin, angle, range(host.configSearchRange), range(radius), true), mean * 2);
            if (id === 10009) for (let scatter = 0; scatter < result.utility.count; scatter++) {
                add(ray(selected.target, scatter / result.utility.count * Math.PI * 2,
                    range(host.configScatterProjectileFlyDistance), range(host.configScatterProjectileHitRadius), false, selected.index), mean);
            }
        }
    } else if (id === 1011) {
        const burned = new Set();
        for (let index = 0; index < result.utility.totalProjectiles; index++) {
            const angle = result.utility.angles[index] * Math.PI / 180;
            const start = { x: Math.cos(angle) * host.configProjectileSpawnRadius, y: Math.sin(angle) * host.configProjectileSpawnRadius };
            const hits = ray(start, angle, host.configProjectileFlyDistance, range(value('configProjectileHitRadius')), true);
            add(hits, mean); hits.forEach(target => burned.add(target));
        }
        sustainedRate = damage.reduce((sum, value) => sum + value, 0) / result.cycle;
        if (result.utility.burnTicks > 0) sustainedRate += burned.size * result.utility.steadyBurnDps;
        add([...burned], result.utility.burn.mean * result.utility.burnTicks);
    } else throw new Error('群体几何未覆盖技能：' + id);
    const total = damage.reduce((sum, value) => sum + value, 0);
    const cycle = id === 1002 ? result.utility.fullChainCycle : result.cycle;
    return { targetCount: 9, layout: 'x=90/150/210，y=-60/0/60，圆形半径30.3；单位无限血、不移动、不击退',
        perTargetDamageBudget: damage, totalDamageBudget: total, damageBudgetPerSecond: sustainedRate === null ? total / cycle : sustainedRate,
        targetsCovered: damage.filter(value => value > 0).length,
        controlledTargetBudgetPerSecond: id === 10004 ? result.utility.controlledTargetDps * damage.filter(value => value > 0).length : null,
        executedOrdinaryCount: id === 10010 ? targets.length : 0,
        note: '固定站位的空间伤害预算，不是实际清怪DPS；不移除死亡目标。火弓完整驻留，回旋镖群体并发；进化炮全图处决另列，点燃重复刷新另按持续率修正。' };
};
