'use strict';
/** 城市首关只替换自动发射，实测正式施放循环、点射和冷却。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { root, readConfig, extractClass } = require('./phase0TestHelpers.cjs');

/** 引擎向量替身，保留世界坐标和方向运算。 */
class Vec3 {
    constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
    set(x, y, z) { Object.assign(this, typeof x === 'object' ? x : { x, y, z }); return this; }
    lengthSqr() { return this.x ** 2 + this.y ** 2 + this.z ** 2; }
    static subtract(out, a, b) { return out.set(a.x - b.x, a.y - b.y, a.z - b.z); }
}

test('枪口镜像转向后枪管与目标共线，贴身目标从握把检测', () => {
    /** 正式瞄准方法与不执行计时的场景边界。 */
    const Visual = extractClass('assets/script/game/entity/hero/heroWeaponVisual.ts', ['aimAt']);
    /** 两种朝向共用同一握把。 */
    const grip = new Vec3(200, 80, 0);
    for (const scale of [0.237, -0.237]) {
        /** 根据实际枪口挂点还原节点变换。 */
        const visual = Object.assign(new Visual(), {
            node: { worldScale: { x: scale, y: 0.237 } },
            weapon: { node: { worldPosition: grip } },
            unschedule() {}, scheduleOnce() {},
            barrelLength: 213,
            muzzle: { position: { y: 20 }, getWorldPosition(out) {
                /** 武器本地旋转弧度。 */
                const a = visual.weapon.node.angle * Math.PI / 180;
                out.set(grip.x + scale * (212 * Math.cos(a) - 20 * Math.sin(a)),
                    grip.y + 0.237 * (212 * Math.sin(a) + 20 * Math.cos(a)), 0);
            } },
        });
        /** 每发重用的世界起点。 */
        const origin = new Vec3();
        visual.aimAt(new Vec3(grip.x + scale * 1000, grip.y + 100), origin);
        /** 枪管实际斜率。 */
        const angle = visual.weapon.node.angle * Math.PI / 180;
        assert.ok(Math.abs((grip.y + 100 - origin.y) * scale * Math.cos(angle)
            - (grip.x + scale * 1000 - origin.x) * 0.237 * Math.sin(angle)) < 1e-6);
        assert.ok((origin.x - grip.x) * scale > 0);
        visual.aimAt(new Vec3(grip.x + scale, grip.y), origin);
        assert.deepEqual(origin, grip);
    }
});

/** 隔离场景表现，仅记录正式武器提交的命中参数。 */
class BattleAttributeStats {
    buildActiveSkillCooldown(seconds, config) { return Math.max(seconds, config.minCooldownSeconds ?? 0.2); }
    buildSkillDamageEffect(config, value) { return { skillId: config.skillId, value }; }
}

/** 加载真实武器和所有施放基类，不复制正式循环。 */
function loadSkill(name, app) {
    /** 技能模块源码。 */
    const file = path.join(root, 'assets/script/game/battle/systems/battleSkillSystem/skill', name + '.ts');
    /** 转译后的组件声明。 */
    const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true },
    }).outputText;
    /** 本轮测试的类导出。 */
    const output = {};
    new Function('require', 'exports', compiled)(request => {
        if (request === 'cc') return { Vec3, _decorator: { ccclass: () => cls => cls } };
        if (request.endsWith('/app')) return { default: app };
        if (request.endsWith('/baseWindow')) return { BaseWindow: class { node = { isValid: true }; } };
        if (request.endsWith('/battleAttributeStats')) return { BattleAttributeStats };
        if (request.endsWith('/heroController')) return { HeroController: class {} };
        if (request.startsWith('./base')) return loadSkill(request, app);
        throw new Error('未声明的技能依赖 ' + request);
    }, output);
    return output;
}

/** 等待当前帧的异步出池和施放回调完成。 */
const flush = () => new Promise(resolve => setImmediate(resolve));

/** 使用正式弹匣和局内时钟。 */
function rifleMagazine(app, shotgun = false, smg = false, hmg = false) {
    /** 加载真实装备脚本并注入本次时钟。 */
    const { WeaponMagazine } = require('./combatPowerTestHelpers.cjs').loadSource('assets/script/game/entity/hero/heroWeapon.ts', app);
    return hmg ? new WeaponMagazine(100, 4) : shotgun ? new WeaponMagazine(8, 2) : new WeaponMagazine(30, smg ? 1.25 : 1.5);
}

test('陆战队四枪初始容量取整，恢复余弹不重复加成，空降兵和旧档沿用原容量', () => {
    /** 首关角色及时钟。 */
    const app = { combatData: { cityHeroId: 2, battleTimeSystem: { elapsedSeconds: 0 } } };
    /** 使用正式装配入口。 */
    const { WeaponMagazine } = require('./combatPowerTestHelpers.cjs').loadSource('assets/script/game/entity/hero/heroWeapon.ts', app);
    for (const [rounds, reload, capacity] of [[30, 1.5, 33], [8, 2, 9], [30, 1.25, 33], [100, 4, 110]]) {
        app.combatData.cityHeroId = 2;
        /** 初次装配及续局装配。 */
        const mag = WeaponMagazine.forCity(rounds, reload);
        const restored = WeaponMagazine.forCity(rounds, reload);
        assert.equal(mag.rounds, capacity);
        mag.tryFire();
        restored.restore(JSON.parse(JSON.stringify(mag.snapshot())));
        assert.equal(restored.rounds, capacity - 1);
        for (const id of [1, 0]) {
            app.combatData.cityHeroId = id;
            assert.equal(WeaponMagazine.forCity(rounds, reload).rounds, rounds);
        }
    }
});

test('弹匣仅按战斗时间恢复，最后一发、暂停、跨局读档与非法快照互相隔离', () => {
    /** 直接推进战斗时间，模拟暂停和续局。 */
    const clock = { elapsedSeconds: 7 };
    const app = { combatData: { battleTimeSystem: clock } };
    const mag = rifleMagazine(app);
    for (let i = 30; i > 0; --i) {
        assert.equal(mag.rounds, i);
        assert.equal(mag.tryFire(), true);
    }
    assert.deepEqual(mag.snapshot(), { rounds: 0, reloadRemaining: 1.5 });
    assert.equal(mag.tryFire(), false);
    clock.elapsedSeconds += 0.625;
    const saved = mag.snapshot();
    assert.equal(saved.reloadRemaining, 0.875);
    clock.elapsedSeconds = 100;
    const resumed = rifleMagazine(app);
    assert.equal(resumed.rounds, 30);
    resumed.restore(saved);
    assert.equal(resumed.tryFire(), false);
    assert.deepEqual(resumed.snapshot(), saved);
    clock.elapsedSeconds += 0.875;
    assert.deepEqual(resumed.snapshot(), { rounds: 30, reloadRemaining: 0 });
    assert.ok(resumed.tryFire());
    mag.restore(resumed.snapshot());
    assert.equal(mag.rounds, 29);
    // 最后一发与存档同帧，浮点减法不得导致 1.6 秒或拒绝自己的存档。
    clock.elapsedSeconds = 41 / 60;
    mag.restore({ rounds: 1, reloadRemaining: 0 });
    assert.ok(mag.tryFire());
    resumed.restore(mag.snapshot());
    assert.equal(resumed.reloadRemaining, 1.5);
    for (const [rounds, reloadRemaining] of [[31, 0], [1.5, 0], [1, 1], [0, 0], [0, 2], [0, NaN]]) {
        assert.throws(() => mag.restore({ rounds, reloadRemaining }), /弹匣存档非法/);
    }
});

test('城市步枪无目标不空放，移动中三连点射，停表或注销后不补发', () => verifyCityFire(false));
test('霰弹枪每次扣一发，五颗弹丸对称散布，最后一发换弹两秒', () => verifyCityFire(true));

test('冲锋枪逐发散布、连续射击，30发后停火并保留换弹进度', () => verifyCityFire(false, true));

test('重机枪持续扫射100发，换弹4秒，读档不提前开火', () => verifyCityFire(false, false, true));

test('步枪强化加快三连轮次和换弹，已开始换弹再升级及读档不二次缩短', () => verifyCityFire(false,false,false,true));

test('霰弹集束与覆盖各五级，频率、扇面、单颗系数和每组扣一发独立验证',async()=>{
    for(const direction of ['SG-06','SG-07'])for(let level=1;level<=5;level++){
        await verifyCityFire(true,false,false,false,{direction,level});
    }
});

test('冲锋枪连续段数封顶、追加不递归、无目标超时与注销复位', async () => {
    /** 固定命中追加分支并取最大偏角，结束后恢复。 */
    const original = Math.random;
    try {
        Math.random = () => 0;
        await verifyCityFire(false,true,false,false,null,true);
    } finally { Math.random = original; }
});

async function verifyCityFire(shotgun, smg = false, hmg = false, upgraded = false, sg = null, chain = false) {
    /** 每发结果与对象池注册记录。 */
    const shots = [], pools = [];
    /** 武器施放通知次数。 */
    let casts = 0;
    /** 敌人的横向位置，空值代表没有敌人。 */
    let targetX = null;
    /** 模拟挂点接口，贴身返回握把，远处返回前方四十单位的枪口。 */
    const hero = { isValid: true, getComponent: () => ({
        aimRifleAt(target, muzzle) { muzzle.set(Math.abs(target.x) < 40 ? 0 : Math.sign(target.x) * 40, 0, 0); },
    }) };
    /** 唯一目标节点。 */
    const enemy = {};
    /** 战斗时钟和正式索敌方法依赖。 */
    const combatData = {
        useCityRifle: true, cityWeapon: hmg ? 'hmg' : smg ? 'smg' : shotgun ? 'shotgun' : 'rifle', mapId: 1, worldRoot: { bulletRoot: {} }, battleTimeSystem: { elapsedSeconds: 0 },
        battleSkillSystem: { notifyHeroWeaponSkillCast() { casts++; } },
        unitRegistrySystem: {
            getUnitByNode: node => ({ node, body: null, stats: new BattleAttributeStats() }),
            getUnitWorldPositionByNode: (node, out) => out.set(node === hero ? 0 : targetX, 0, 0),
            findNearestEnemyNodeByPosition: (_position, camp, range) => {
                assert.equal(camp, 1);
                assert.equal(range, hmg ? 560 : smg ? 450 : shotgun ? 420 : 600);
                return targetX === null ? null : enemy;
            },
        },
    };
    /** 每组只记录一次实际击发，另记空仓与就绪边界。 */
    const cues = [];
    /** 从已预热的池出弹，复制发射时的坐标和方向。 */
    const app = { combatData, commonModel: { gameStatus: true }, audioMgr: {
        playCityShot(kind) { cues.push(kind); },
        playReloadStart() { cues.push('start'); },
        playReloadReady() { cues.push('ready'); },
    },
        objectPoolManager: {
            registerConfigByPath(...args) { pools.push(args); },
            spawnAndInit(key) {
                assert.equal(key, 'city_rifle_bullet');
                return { getComponent: () => ({}), setWorldPosition(position) { this.x = position.x; } };
            },
            getCachedScript(node) { return { initBullet(direction, camp) {
                assert.equal(node.active, true);
                assert.equal(camp, 1);
                assert.equal(this.damageRange, 0);
                assert.equal(this.skillEffectContext.casterNode, hero);
                if (smg || hmg) {
                    if (chain) {
                        /** 每次施放只有一份增益快照，追加沿用。 */
                        const base = 13.6 * (1 + skill.chainSteps * 0.05);
                        assert.ok(Math.abs(node.angle + 4)<1e-6);
                        assert.equal(this.falloffDistance,175);
                        assert.ok(Math.abs(this.farEffects[0].value-base)<1e-6);
                        assert.ok(Math.abs(this.skillEffectList[0].value-base*1.5)<1e-6);
                        assert.equal(this.cityRifleHit,null);
                        assert.equal(this.cityShotgunHit,null);
                        shots.push(node.angle);
                        return;
                    }
                    assert.equal(this.flyDistance, hmg ? 560 : 450);
                    assert.ok(Math.abs(node.angle) <= (hmg ? 7 : 10));
                    assert.ok(Math.abs(this.skillEffectList[0].value - (hmg ? 18.7 : 13.6)) < 0.001);
                    shots.push(node.angle);
                    return;
                }
                if (shotgun) {
                    if(sg){
                        /** 近距和远距均在直接弹丸加成之外应用方向增伤。 */
                        const near=35.7*1.1*(1+0.05*sg.level);
                        assert.ok(Math.abs(this.skillEffectList[0].value-near)<1e-8);
                        assert.ok(Math.abs(this.farEffects[0].value-near*0.4)<1e-8);
                        assert.deepEqual(this.cityShotgunHit,{pierce:sg.level,push:sg.level});
                        assert.equal(this.cityRifleHit,null);
                        shots.push(node.angle);
                        return;
                    }
                    assert.equal(this.flyDistance, 420);
                    assert.equal(this.falloffDistance, 175);
                    assert.ok(Math.abs(this.farEffects[0].value - 14.28) < 0.001);
                    assert.ok(Math.abs(this.skillEffectList[0].value - 35.7) < 0.001);
                    shots.push(Math.round(node.angle));
                    return;
                }
                assert.deepEqual(this.skillEffectList, [{ skillId: 1006, value: 21.25 }]);
                shots.push([node.x, Math.sign(direction.x)]);
            } }; },
        },
    };
    /** 复用正式弹匣，不以模拟计数代替扣弹。 */
    const magazine = rifleMagazine(app, shotgun, smg, hmg);
    if (chain) combatData.cityEntries={level:id=>['SMG-02','SMG-03','SMG-05','SMG-06'].includes(id)?5:0};
    if (upgraded) combatData.cityEntries = {level:id=>id==='AR-01'?5:id==='AR-02'?3:0};
    if (sg) combatData.cityEntries={level:id=>id==='projectile-01'?1:
        ['SG-01','SG-03','SG-04','SG-05',sg.direction].includes(id)?sg.level:0};
    combatData.heroData = { weapon: { magazine } };
    /** 正式一级配置及施放组件。 */
    const config = readConfig('runeStrike')[10061];
    const skill = new (loadSkill('runeStrike', app).RuneStrike)();
    skill.applyRuntimeConfig({ ...config, affectedAttrKeyList: [], damageByLevel: config.damage, cooldownByLevel: config.cooldown });
    /** 记录冷却，确认本轮只进入一次冷却。 */
    const cooldowns = [];
    const source = { skillId: 1006, skillLevel: 1, campId: 1, casterNode: hero, skillRuntimeConfig: config,
        isAutoCastAllowed: () => true, syncAutoCooldownState(total) { cooldowns.push(total); }, markAutoCooldownReady() {} };
    /** 只按局内时间推进。 */
    async function tick(seconds) {
        combatData.battleTimeSystem.elapsedSeconds += seconds;
        skill.updateSkillWaitTask(seconds);
        await flush();
    }
    /** 从正式注册开始，等待注销时循环自然结束。 */
    const loop = skill.onSkillSourceRegistered(source);
    await flush();
    assert.equal(pools.length, 2);
    assert.equal(pools[0][5], 'PrimaryBullet');
    assert.equal(casts, 0);
    assert.deepEqual(cues, []);
    assert.equal(shots.length, 0);
    assert.equal(magazine.rounds, hmg ? 100 : shotgun ? 8 : 30);
    targetX = 180;
    await tick(0.1);
    await tick(0);
    if (chain) {
        assert.equal(shots.length,1);
        for(let i=1;i<=12;i++){
            await tick(0.1);
            assert.equal(skill.chainSteps,Math.min(i,10));
            assert.equal(shots.length,1+2*i);
            assert.equal(magazine.rounds,29-i);
            assert.equal(casts,1+i);
        }
        targetX=null;
        await tick(0.4);
        targetX=180;
        await tick(0.1);
        assert.equal(shots.length,26);
        assert.deepEqual(cues, Array(14).fill('smg'));
        assert.equal(skill.chainSteps,0);
        await tick(0.1);
        assert.equal(skill.chainSteps,1);
        skill.onSkillSourceUnregistered(source);
        assert.equal(skill.chainSteps,0);
        await tick(1);
        await loop;
        return;
    }
    if (smg || hmg) {
        /** 两种连射武器分别核对整匣及换弹边界。 */
        const capacity = hmg ? 100 : 30;
        /** 换弹总时长。 */
        const reload = hmg ? 4 : 1.25;
        assert.equal(magazine.rounds, capacity - 1);
        assert.equal(cooldowns[0], hmg ? 0.16 : 0.09);
        for (let i = 1; i < capacity; ++i) await tick(hmg ? 0.17 : 0.1);
        assert.equal(shots.length, capacity);
        assert.equal(casts, capacity);
        assert.ok(Math.abs(magazine.reloadRemaining - reload) < 1e-6);
        await tick(reload - 0.05);
        assert.equal(shots.length, capacity);
        /** 读档重建弹匣后，最后 0.05 秒仍不能发射。 */
        const restored = rifleMagazine(app, false, smg, hmg);
        restored.restore(magazine.snapshot());
        assert.equal(restored.tryFire(), false);
        await tick(0.06);
        assert.equal(restored.rounds, capacity);
        assert.equal(shots.length, capacity + 1);
        assert.deepEqual(cues, [...Array(capacity).fill(combatData.cityWeapon), 'start', 'ready', combatData.cityWeapon]);
        skill.onSkillSourceUnregistered(source);
        await tick(1);
        await loop;
        return;
    }
    if (shotgun) {
        if(sg){
            /** 增加数量不改变整组扇面，偶数颗时也保持对称。 */
            const width=32*(1+(sg.direction==='SG-06'?-1:1)*0.1*sg.level);
            assert.equal(shots.length,5+sg.level);
            assert.deepEqual(cues, ['shotgun']);
            assert.ok(Math.abs(shots.at(-1)-shots[0]-width)<1e-8);
            assert.ok(Math.abs(shots.reduce((a,b)=>a+b,0))<1e-8);
            assert.ok(Math.abs(cooldowns[0]-0.85/(1+0.1*sg.level))<1e-8);
            assert.equal(magazine.rounds,7);
            skill.onSkillSourceUnregistered(source);
            await tick(1);
            await loop;
            return;
        }
        assert.deepEqual(shots, [-16, -8, 0, 8, 16]);
        assert.equal(magazine.rounds, 7);
        assert.equal(cooldowns[0], 0.85);
        for (let i = 0; i < 7; i++) await tick(0.9);
        assert.equal(shots.length, 40);
        assert.equal(magazine.reloadRemaining, 2);
        await tick(1.9);
        assert.equal(shots.length, 40);
        await tick(0.11);
        assert.equal(shots.length, 45);
        assert.deepEqual(cues, [...Array(8).fill('shotgun'), 'start', 'ready', 'shotgun']);
        assert.equal(magazine.rounds, 7);
        skill.onSkillSourceUnregistered(source);
        await tick(1);
        await loop;
        return;
    }
    assert.deepEqual(shots, [[40, 1]]);
    if (upgraded) {
        await tick(0.07);
        await tick(0.07);
        assert.equal(shots.length,3);
        assert.equal(casts,1);
        assert.ok(Math.abs(cooldowns[0]-0.5/1.5)<1e-8);
        skill.onSkillSourceUnregistered(source);
        await tick(1);
        await loop;
        magazine.restore({rounds:1,reloadRemaining:0});
        magazine.tryFire();
        assert.ok(Math.abs(magazine.reloadRemaining-1.14)<1e-8);
        combatData.cityEntries={level:()=>5};
        const saved=magazine.snapshot();
        magazine.restore(saved);
        assert.ok(Math.abs(magazine.reloadRemaining-1.14)<1e-8);
        return;
    }
    targetX = -100;
    await tick(0.1);
    targetX = 5;
    await tick(0.1);
    assert.deepEqual(shots, [[40, 1], [-40, -1], [0, 1]]);
    assert.equal(casts, 1);
    assert.equal(cooldowns[0], 0.5);
    assert.equal(magazine.rounds, 27);
    magazine.restore({ rounds: 1, reloadRemaining: 0 });
    await tick(0.51);
    assert.equal(shots.length, 4);
    assert.equal(magazine.rounds, 0);
    await tick(0.51);
    await tick(0.95);
    assert.equal(shots.length, 4);
    targetX = null;
    await tick(0.06);
    assert.equal(magazine.rounds, 30);
    assert.deepEqual(cues, [...Array(4).fill('rifle'), 'start', 'ready']);
    assert.equal(shots.length, 4);
    targetX = 150;
    magazine.restore({ rounds: 2, reloadRemaining: 0 });
    await tick(0.11);
    await tick(0.11);
    await tick(0.11);
    assert.equal(shots.length, 6);
    assert.equal(magazine.rounds, 0);
    skill.onSkillSourceUnregistered(source);
    await tick(2);
    assert.deepEqual(cues.slice(-3), ['rifle', 'rifle', 'start']);
    await loop;
    assert.equal(shots.length, 6);
}
