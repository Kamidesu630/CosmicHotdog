'use strict';
/** 正式技能、配置与引擎边界工具。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSkillContext, skillRoot } = require('./enemySkillTestHelpers.cjs');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

/** 完整加载正式Boss技能，只隔离资源、对象池与场景节点。 */
function createBattle(overrides = {}) {
    /** 本轮隔离战斗上下文 */
    const battle = createSkillContext(overrides, false, true);
    /** 已生成弹丸记录 */
    const bullets = [];
    /** 引擎向量类型 */
    const { Vec3 } = battle.cc;
    /** 当前玩家注册实例 */
    const hero = { node: battle.app.combatData.heroData.node, stats: { isDead: false, currentHp: 100 }, body: null, hitAreaNode: null };
    hero.node.active = true;
    hero.node.worldPosition.set(100, 0, 0);
    hero.hitAreaNode = hero.node;
    battle.app.loadResMgr = { async loadBundle() {}, async loadAsset() { return {}; } };
    battle.app.audioMgr = { playBossDeathChargeCastClip() {}, playLightningClip() {} };
    battle.app.combatData.worldRoot.bulletRoot = {};
    battle.app.combatData.isBattleFlowActive = true;
    battle.app.combatData.heroLastMoveDirection = new Vec3(1, 0, 0);
    battle.app.combatData.unitRegistrySystem.getUnitByNode = node => node === hero.node ? hero : { stats: { size: 10, isDead: false }, campId: 2, node };
    battle.app.combatData.unitRegistrySystem.getUnitWorldPositionByNode = (node, out) => out.set(node.worldPosition);
    battle.app.combatData.unitRegistrySystem.findTargetsInForwardRectByWorldPosition = () => [];
    battle.app.objectPoolManager.registerConfig = () => {};
    battle.app.objectPoolManager.spawnAndInit = async (key, _data, _parent, position) => {
        /** 当前对象池节点 */
        const node = { active: false, position: position.clone(), angle: 0, poolKey: key };
        if (key === 'bullet_2' || key === 'bullet_3') {
            node.script = { onFlightEnd: null, initBullet(direction, campId) { this.direction = direction; this.campId = campId; } };
            bullets.push(node);
        } else node.script = { setRadius() {}, setRingRadius() {}, setSize() {}, setProgress() {}, refreshIndicator() {}, setAnchorWorldPosition() {} };
        return node;
    };
    battle.app.objectPoolManager.getCachedScript = node => node.script;
    /** 创建指定等级的正式技能并准备资源 */
    const create = async (id, level) => {
        const skill = battle.createSkill(id, new battle.Node(), level);
        skill.node.active = true;
        skill.caster.setDebuffImmunity = () => {};
        if (typeof skill.prepareEnemySkillResources === 'function') await skill.prepareEnemySkillResources();
        return skill;
    };
    return { ...battle, bullets, create, hero, Vec3 };
}

/** 等待对象池的微任务链完成，不引入真实计时器。 */
async function flush() {
    for (let index = 0; index < 80; index++) await Promise.resolve();
}

test('第一关入门冲撞前摇增加零点二五秒且伤害降低两成，环形实发八枚，第二关沿用原效果', async () => {
    /** 首领出生入口及技能成长使用正式实现 */
    const battle = createBattle();
    const { load } = require('./phase0TestHelpers.cjs');
    const { getBrideSkillProgress } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { getBrideSkillProgress });
    const Spawn = extractClass('assets/script/game/battle/systems/spawn/enemySpawnSystems.ts', ['getEnemyObject'], { app: battle.app });
    const controller = new Controller();
    const spawn = Object.assign(new Spawn(), { _unitAllData: readConfig('unitData'), _pendingEnemySpawnCount: 0 });
    /** 拦截首领对象池边界，保留弹幕的正式发射链路 */
    const spawnObject = battle.app.objectPoolManager.spawnAndInit;
    const generated = [];
    battle.app.objectPoolManager.spawnAndInit = async (key, ...args) => {
        if (key === 'enemy_boss_1') { generated.push(args[0]); return {}; }
        return spawnObject(key, ...args);
    };
    battle.app.combatData.commonBattleHUD = { activateNightBossQuest() {} };
    battle.app.audioMgr.playBossLaughClip = () => {};
    /** 重试与存档恢复共用不改变属性的出生倍率 */
    const scaling = { health: 1, attack: 1, armor: 1, speed: 1, experience: 1 };
    for (const mapId of [1, 2]) {
        battle.app.combatData.mapId = mapId;
        for (const override of [{}, { bossAppearanceCount: 99 }, { skipBossDeathSettlement: true }]) {
            await spawn.getEnemyObject(301, {}, 1, { ...override, spawnScaling: scaling });
            /** 当前关卡出生及序列化后重建的技能等级 */
            const data = controller.buildSpawnData(generated.at(-1));
            const restored = controller.buildSpawnData(JSON.parse(JSON.stringify(data)));
            assert.deepEqual(restored.bossSkillLevels, data.bossSkillLevels);
            assert.equal(data.bossLevel, 1);
            assert.equal(data.isFirstMapBoss, mapId === 1);
            /** 实际冲锋组件的前摇与伤害 */
            const charge = await battle.create(101, data.bossSkillLevels[101]);
            assert.equal(charge.configReactionDuration, mapId === 1 ? 1.45 : 1.2);
            assert.equal(charge.configDamage, mapId === 1 ? 800 : 1000);
            assert.equal(charge.configChargeCount, 1);
            /** 通过正式发射器统计每轮实际生成的弹丸 */
            const radial = await battle.create(108, data.bossSkillLevels[108]);
            const beforeCount = battle.bullets.length;
            const result = radial.triggerByTargetNode(battle.hero.node);
            radial.update(0.01);
            await flush();
            radial.update(0.5);
            assert.equal(await result, true);
            assert.equal(battle.bullets.length - beforeCount, mapId === 1 ? 8 : 12);
            assert.equal(radial.configProjectileSpeed, 168);
            assert.equal(radial.configDamage, 780);
        }
    }
});

test('单位停用时完成冲锋清理，不再通过技能onDestroy访问已销毁的控制器', async () => {
    /** 实际冲锋与完整技能继承链 */
    const battle = createBattle();
    const skill = await battle.create(101, 1);
    /** 控制器的正式停用、取消及免疫登记方法 */
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts',
        ['onDisable', 'cancelEnemySkills', 'setDebuffImmunity'], { BaseEnemySkill: battle.BaseEnemySkill });
    /** 使用实际集合复现截图中被释放的控制器字段 */
    const caster = skill.caster;
    caster._debuffImmunitySources = new Set();
    caster.setDebuffImmunity = Controller.prototype.setDebuffImmunity;
    /** 停用入口通过同节点收集全部技能 */
    const controller = Object.assign(new Controller(), { node: skill.node });
    /** 正在等待冲锋完成的调用方 */
    const result = skill.triggerByTargetNode(battle.hero.node);
    await flush();
    skill.updateReaction(skill.configReactionDuration);
    assert.equal(caster._debuffImmunitySources.has(skill), true);
    controller.onDisable();
    assert.equal(await result, false);
    assert.equal(skill.isCasting, false);
    assert.equal(caster._debuffImmunitySources.size, 0);
    assert.equal(caster.busy, false);
    // 对象池回收已取消过技能时，节点停用允许再次走统一清理。
    controller.onDisable();
    caster._debuffImmunitySources = null;
    assert.equal(Object.hasOwn(battle.BaseEnemySkill.prototype, 'onDestroy'), false);
    assert.equal(Object.hasOwn(Object.getPrototypeOf(skill), 'onDestroy'), false);
});

test('散弹六颗母弹环形分布，终点分裂三颗且子弹不再分裂；时间模式换算射程', async () => {
    const battle = createBattle();
    const skill = await battle.create(109, 1);
    const result = skill.triggerByTargetNode(battle.hero.node, 0);
    skill.update(0.01);
    await flush();
    assert.equal(battle.bullets.length, 6);
    assert.ok(battle.bullets.every(node => node.poolKey === 'bullet_3' && node.script.attack === 780 && node.script.damageRange === 0));
    assert.equal(battle.bullets[0].script.flyDistance, 200);
    assert.ok(Math.abs(battle.bullets[1].angle - 60) < 1e-10);
    skill.update(1);
    assert.equal(await result, true);
    for (const node of battle.bullets.slice()) {
        const parent = node.script;
        parent.onFlightEnd(new battle.Vec3(200, 0, 0), parent.direction);
    }
    await flush();
    assert.equal(battle.bullets.length, 24);
    assert.deepEqual(battle.bullets.slice(6, 9).map(node => Math.round(node.angle)), [-30, 0, 30]);
    for (const node of battle.bullets.slice(6)) assert.equal(node.script.onFlightEnd, null);
    assert.ok(battle.bullets.slice(6).every(node => node.poolKey === 'bullet_2' && node.script.flySpeed === 150 && node.script.attack === 780));
    const time = createBattle({ scatterBarrage: { 1: { ...readConfig('scatterBarrage')[1], splitMode: 'time', splitTime: 1.25 } } });
    const timed = await time.create(109, 1);
    timed.triggerByTargetNode(time.hero.node, 0);
    timed.update(0.01);
    await flush();
    assert.equal(time.bullets[0].script.flyDistance, 125);
    timed.cancelSkill();
});

test('散弹子弹速度始终是本次母弹速度的一点五倍，伤害沿用标准技能缩放', async () => {
    /** 修改母弹速度，验证子弹使用倍率而非旧的绝对速度 */
    const battle = createBattle({scatterBarrage:{1:{...readConfig('scatterBarrage')[1],projectileSpeed:240}}});
    const skill = await battle.create(109,1);
    skill.caster.baseMultiplier = 2;
    skill.caster.unitData.spawnScaling = {attack:1.25};
    skill.triggerByTargetNode(battle.hero.node,0);
    skill.update(0.01);
    await flush();
    const parent = battle.bullets[0].script;
    assert.equal(parent.flySpeed,240);
    assert.equal(parent.attack,780*2*1.25);
    parent.onFlightEnd(new battle.Vec3(200,0,0),parent.direction);
    await flush();
    assert.ok(battle.bullets.slice(6).every(node=>node.script.flySpeed===360 && node.script.attack===parent.attack));
    skill.cancelSkill();
});

test('弹丸对象池跨帧返回前取消施法，迟到节点回收且不继续生成', async () => {
    const battle = createBattle();
    const skill = await battle.create(109, 1);
    /** 延迟对象池完成时机 */
    let resolveSpawn;
    battle.app.objectPoolManager.spawnAndInit = () => new Promise(resolve => { resolveSpawn = resolve; });
    const result = skill.triggerByTargetNode(battle.hero.node, 0);
    skill.update(0.01);
    skill.cancelSkill();
    resolveSpawn({});
    await flush();
    assert.equal(await result, false);
    assert.equal(battle.events.filter(row=>row[0]==='recycle' && row[1]==='bullet_3').length, 1);
    assert.equal(battle.bullets.length, 0);
});

test('取消后重新施法，旧预警异步结果不能替换新预警', async () => {
    const battle = createBattle();
    const skill = await battle.create(103, 1);
    /** 原对象池方法及首轮待完成请求 */
    const spawn = battle.app.objectPoolManager.spawnAndInit;
    let resolveOld;
    battle.app.objectPoolManager.spawnAndInit = () => new Promise(resolve=>{resolveOld=resolve;});
    skill.triggerByTargetNode(battle.hero.node);
    skill.cancelSkill();
    battle.app.objectPoolManager.spawnAndInit = spawn;
    skill.triggerByTargetNode(battle.hero.node);
    await flush();
    const current = skill._indicatorNode;
    resolveOld({});
    await flush();
    assert.equal(skill._indicatorNode, current);
    assert.equal(battle.events.filter(row=>row[0]==='recycle' && row[1]==='redCircle_1').length, 1);
    skill.cancelSkill();
});

test('母弹末段先检测命中；终点回调仅执行一次，命中与回收不触发分裂', () => {
    const Bullet = extractClass('assets/script/game/weapon/bullet/primaryBullet.ts', [
        '_finishAtEndPoint', '_recycle', 'processFrameTask',
    ], { app: { combatData: { autoPlay: { sources: new Set() } }, objectPoolManager: { recycle() {} } } });
    let splits = 0;
    /** 爆炸动效调用次数，分裂不另行结算伤害 */
    let explosions = 0;
    const make = hit => Object.assign(new Bullet(), { _isPaused: false, _isFlying: true, _isHit: false,
        _isWaitingFinishCheck: true, _worldPosition: {}, _direction: {}, _lastHitCheckWorldPosition: { set() {} },
        onFlightEnd: () => splits++, onBeforeRecycle() {}, unregisterProjectileFrameTask() {}, views: { img: {} },
        playHitEffectAtCurrentPosition() { explosions++; },
        _checkHit() { if (hit) this._recycle(); } });
    const arrived = make(false);
    arrived.processFrameTask(0.1);
    arrived.processFrameTask(0.1);
    assert.equal(splits, 1);
    assert.equal(explosions, 1);
    assert.equal(arrived.onFlightEnd, null);
    make(true).processFrameTask(0.1);
    const recycled = make(false);
    recycled._recycle();
    recycled.processFrameTask(0.1);
    assert.equal(splits, 1);
    assert.equal(explosions, 1);
});

test('施法完成后仍可分裂，取消、死亡和战斗切换后不再追加子弹', async () => {
    for (const cancel of ['cancel', 'death', 'battle', 'settlement', 'reuse']) {
        const battle = createBattle();
        const skill = await battle.create(109, 1);
        skill.triggerByTargetNode(battle.hero.node, 0);
        skill.update(0.01);
        await flush();
        skill.update(1);
        if (cancel === 'cancel') skill.cancelSkill();
        if (cancel === 'death') skill.caster.unitStats.isDead = true;
        if (cancel === 'battle') battle.app.combatData.unitRegistrySystem = {};
        if (cancel === 'settlement') battle.app.combatData.isBattleFlowActive = false;
        if (cancel === 'reuse') skill.caster.unitData = {};
        const parent = battle.bullets[0].script;
        parent.onFlightEnd(new battle.Vec3(), parent.direction);
        await flush();
        assert.equal(battle.bullets.length, 6);
    }
});

test('死亡冲撞三至五级段数、缩短前摇及后续倍率与每段终点固定二级环形弹幕', async () => {
    for (const [level, rounds] of [[3, 2], [4, 3], [5, 3]]) {
        const battle = createBattle();
        const skill = await battle.create(101, level);
        const result = skill.triggerByTargetNode(battle.hero.node);
        assert.equal(skill._reactionRemaining, 1.2);
        for (let index = 0; index < rounds; index++) {
            skill.hideIndicator();
            skill._isCharging = true;
            skill.node.worldPosition.set(index * 100, 0, 0);
            battle.hero.node.worldPosition.set(index * 100, 100, 0);
            skill.requestFinishSkill(true);
            if (index < rounds - 1) {
                assert.equal(skill.isCasting, true);
                assert.equal(skill._reactionRemaining, 1.2 * skill.configFollowupReactionScale);
                assert.ok(Math.abs(skill._lockedDirection.y - 1) < 1e-10);
            }
            await flush();
        }
        assert.equal(await result, true);
        assert.equal(battle.bullets.length, level === 5 ? 36 : 0);
        if (level === 5) assert.equal(battle.bullets[12].position.x, 100);
    }
});

test('波纹齐射二轮各自预警、旋转半个方向间距，四级长度翻倍且只消费一次冷却', async () => {
    const battle = createBattle();
    const skill = await battle.create(105, 4);
    const result = skill.triggerByTargetNode(battle.hero.node);
    assert.equal(skill.configBarrageLength, 1600);
    assert.equal(skill._reactionRemaining, 1.5);
    const first = skill._barrageDirectionList[0].clone();
    let rounds = 0;
    skill.executeBarrageDamage = () => rounds++;
    skill.update(1.5);
    assert.equal(rounds, 1);
    assert.equal(skill.isCasting, true);
    assert.equal(skill._reactionRemaining, 1.5);
    const second = skill._barrageDirectionList[0];
    assert.ok(Math.abs(Math.atan2(second.y, second.x) - Math.atan2(first.y, first.x) - Math.PI / 12) < 1e-10);
    assert.equal(skill.isSkillReady(), true);
    skill.update(1.5);
    skill.update(0.5);
    assert.equal(await result, true);
    assert.equal(rounds, 2);
    assert.equal(skill.isSkillReady(), false);
});

test('波纹齐射四级首轮特效延迟出池仍保持首轮方向，两轮各条位置独立', async () => {
    /** 保留正式两轮施法和伤害入口，仅延迟特效出池 */
    const battle = createBattle();
    const skill = await battle.create(105, 4);
    /** 等待出池的特效请求 */
    const pending = [];
    /** 非特效请求继续使用原对象池边界 */
    const spawn = battle.app.objectPoolManager.spawnAndInit;
    battle.app.objectPoolManager.spawnAndInit = (key, data, parent, position) => {
        if (key !== 'waveBarrageCastEffect') return spawn(key, data, parent, position);
        return new Promise(resolve => pending.push({ position, resolve }));
    };
    battle.app.audioMgr.playBossWaveBarrageCastClip = () => {};
    skill.playCastEffectAnimation = () => {};
    /** 当前整次齐射的完成结果 */
    const result = skill.triggerByTargetNode(battle.hero.node);
    await flush();
    for (let round = 0; round < 2; round++) {
        skill.update(skill.configReactionDuration);
        assert.equal(pending.length, skill.configBarrageCount);
        assert.equal(skill._barrageRound, round + 1);
        for (let index = 0; index < pending.length; index++) {
            /** 独立计算本条波纹本轮应有的角度 */
            const angle = (index + round * 0.5) * Math.PI * 2 / skill.configBarrageCount;
            assert.ok(Math.abs(pending[index].position.x - Math.cos(angle) * skill.configEdgeRadius) < 1e-10);
            assert.ok(Math.abs(pending[index].position.y - Math.sin(angle) * skill.configEdgeRadius) < 1e-10);
            /** 出池节点及实际显示尺寸 */
            const dimensions = [];
            const effect = { active:false, angle:0, setScale() {},
                getChildByName:()=>({getComponent:()=>({setContentSize:(...size)=>dimensions.push(size)})}) };
            pending[index].resolve(effect);
            await flush();
            assert.ok(Math.abs(effect.angle - (Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI - 90)) < 1e-10);
            assert.deepEqual(dimensions, [[skill.configBarrageWidth + 200, skill.configBarrageLength + 400]]);
        }
        pending.length = 0;
    }
    skill.update(0.5);
    assert.equal(await result, true);
});

test('地火每次实际触发只追加一次，三级半数量二级环形、四级替换为一级散弹', async () => {
    for (const [level, count, split] of [[3, 6, false], [4, 6, true]]) {
        const battle = createBattle();
        const skill = await battle.create(106, level);
        assert.equal(skill.configRadius, level === 4 ? 225 : 150);
        assert.equal(skill.configDurationSeconds, 8);
        assert.ok(Math.abs(skill.configSpawnIntervalSeconds - 0.6) < 1e-10);
        const result = skill.triggerByTargetNode(battle.hero.node, 0);
        skill.playCastEffect = () => {};
        skill.executeGroundFireDamage = () => {};
        skill.updateGroundFireInstances(0.01);
        skill.updateGroundFireInstances(0.01);
        await flush();
        assert.equal(battle.bullets.length, count);
        assert.equal(battle.bullets[0].script.onFlightEnd !== null, split);
        assert.equal(skill.configExtraBarrageLevel, level === 3 ? 2 : 1);
        skill.cancelSkill();
        assert.equal(await result, false);
    }
});

test('钢铁冲击与月环冲击附加弹幕保持原数量，原技能继续运行', async () => {
    for (const [id, count, split] of [[103, 12, false], [104, 6, true]]) {
        const battle = createBattle();
        const skill = await battle.create(id, 2);
        const result = skill.triggerByTargetNode(battle.hero.node);
        await flush();
        assert.equal(battle.bullets.length, count);
        assert.equal(battle.bullets[0].script.onFlightEnd !== null, split);
        skill.update(0.1);
        skill.update(0.1);
        assert.equal(battle.bullets.length, count);
        assert.equal(skill.isCasting, true);
        skill.cancelSkill();
        assert.equal(await result, false);
    }
});

test('节点独立解锁与升级、超过实现上限截断，旧配置保持原技能池', () => {
    const battle = createBattle();
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], {
        getBrideSkillProgress: level => ({ skills: [101, 108], barrageLevel: level }), app: battle.app,
    });
    const controller = new Controller();
    const data = { unitType: 'boss', bossLevel: 4, useSkill: [101, 108], bossSkill101Levels: [1, 3, 5, 7], bossSkill109Levels: [6] };
    const result = controller.buildSpawnData(data);
    assert.deepEqual(result.bossSkillLevels, {101: 2});
    assert.deepEqual(result.useSkill, [101, 108]);
    assert.deepEqual(controller.buildSpawnData({...data,bossLevel: 6}).useSkill, [101,108,109]);
    assert.equal(controller.buildSpawnData({unitType:'boss',useSkill:[101]}).bossSkillLevels, undefined);
    const { clampEnemySkillLevel } = battle.load('assets/script/game/entity/unit/enemySkillConfig.ts');
    assert.equal(clampEnemySkillLevel(101, 20), 5);
    assert.throws(()=>controller.buildSpawnData({...data,bossSkill101Levels:[3,2]}),/递增/);
});

test('正式关卡从Boss一级到一百级按独立节点解锁升级，全部引用可解析且不回退', () => {
    /** 正式配置、成长计算与出生构建方法。 */
    const { load } = require('./phase0TestHelpers.cjs');
    const { getBrideSkillProgress } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
    const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { getBrideSkillProgress });
    const controller = new Controller();
    const boss = readConfig('unitData')['301'];
    const maps = readConfig('mapData');
    const battle = createBattle();
    const { getEnemySkillConfig, clampEnemySkillLevel } = battle.load('assets/script/game/entity/unit/enemySkillConfig.ts');
    /** 每项技能上一次解锁的等级，验证后续不会降低。 */
    const previous = new Map();
    for (let level = 1; level <= 100; level++) {
        /** 每两关共享一个Boss等级。 */
        const map = maps[level * 2];
        assert.equal(map.bossLevel, level);
        /** 按正式怪物配置生成本次技能池。 */
        const data = controller.buildSpawnData({ ...boss, battleEnemyId: 301, bossLevel: level,
            spawnScaling: { health: 1, attack: 1, armor: 1, speed: 1, experience: 1 } });
        for (const [skillId, skillLevel] of Object.entries(data.bossSkillLevels)) {
            assert.ok(skillLevel >= (previous.has(skillId) ? previous.get(skillId) : 0));
            assert.equal(clampEnemySkillLevel(Number(skillId), skillLevel), skillLevel);
            assert.equal(getEnemySkillConfig(Number(skillId), skillLevel).row.level, skillLevel);
            assert.ok(data.useSkill.includes(Number(skillId)));
            previous.set(skillId, skillLevel);
        }
        if (level === 1) assert.deepEqual(data.useSkill, [101, 108, 110]);
        if (level === 5) assert.deepEqual(data.useSkill, [101, 108, 110, 103, 104, 105, 106]);
        if (level === 8) assert.ok(!data.useSkill.includes(109));
        if (level === 9) assert.ok(data.useSkill.includes(109));
        if (level >= 40) assert.deepEqual(data.bossSkillLevels, { 101: 5, 103: 2, 104: 2, 105: 4, 106: 4, 108: 9, 109: 8 });
    }
});

test('难度倍率只改变全局间隔，旧配置保留三至六秒且倍率不得随难度上升', () => {
    const Elite = extractClass('assets/script/game/entity/unit/eliteBrain.ts', ['onSkillFinished']);
    const Boss = extractClass('assets/script/game/entity/unit/bossBrain.ts', ['onSkillFinished']);
    Object.setPrototypeOf(Boss.prototype, Elite.prototype);
    const boss = Object.assign(new Boss(), {unitController:{unitData:{bossLevel:2,bossSkillIntervalMin:3,bossSkillIntervalMax:6,bossSkillIntervalMinimum:1,bossSkillIntervalMultipliers:[1,0.5]}}});
    boss.onSkillFinished(true);
    assert.ok(boss._skillCastIntervalRemaining >= 1.5 && boss._skillCastIntervalRemaining <= 3);
    boss.onSkillFinished(false);
    assert.equal(boss._skillCastIntervalRemaining, 0);
    boss.unitController.unitData.bossSkillIntervalMultipliers = undefined;
    boss.onSkillFinished(true);
    assert.ok(boss._skillCastIntervalRemaining >= 3 && boss._skillCastIntervalRemaining <= 6);
    boss.unitController.unitData.bossSkillIntervalMultipliers = [1,2];
    assert.throws(()=>boss.onSkillFinished(true),/配置非法/);
});

test('Boss技能源表经正式Excel导表后与资源、发布JSON逐字段一致', () => {
    /** 源表读取和正式导表工具 */
    const fs = require('node:fs');
    const ts = require('typescript');
    const XLSX = require('../extensions/excel-to-json-plugin/node_modules/xlsx');
    const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts','utf8'),
        {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
    const convert = new Function('require','exports','console',compiled+'\nreturn processExcelData;')(
        name=>name==='xlsx'?XLSX:require(name),{}, {log(){},error:console.error});
    for (const [file,name] of [['!怪物技能索引表','enemySkillData'],['101_死亡冲撞','deathCharge'],['103_钢铁冲击','shockwave'],
        ['104_月环冲击','donutBlast'],['105_波纹齐射','waveBarrage'],['106_地火','groundFire'],['108_环形低速弹幕','radialBarrage'],['109_散弹弹幕','scatterBarrage'],
        ['110_死亡传送','deathTransference'],['../../子弹表','bulletData']]) {
        /** 当前技能源表 */
        const book = XLSX.readFile(`配置表_程序/技能系统/怪物技能/${file}.xlsx`);
        const sheet = book.Sheets[name];
        assert.deepEqual(convert(XLSX.utils.sheet_to_json(sheet,{raw:false}),sheet.A1.v),readConfig(name),name);
        assert.deepEqual(JSON.parse(fs.readFileSync(`配置表_程序/gameConfig/${name}.json`,'utf8')),readConfig(name),name);
    }
});
