'use strict';
/** 复用正式英雄、战斗效果和统一属性计算环境。 */
const { createBattle, close } = require('./phase1CharacterAttribute.test.cjs');
/** 纯数据模块及项目根目录。 */
const { load, root } = require('./phase0TestHelpers.cjs');
/** 本局候选池。 */
const { CityEntryPool } = load('assets/script/game/battle/ui/EntrySelect/cityEntryPool.ts');
/** 测试与数值断言。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
/** 读取和编译真实自动射击方法。 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

/** 继承角色基础属性的自动技能快照。 */
const config = { skillId: 1006, castMode: 'auto', affectedAttrIdList: [1],
    affectedAttrKeyList: [], affectedEntryIdList: [], rangeCoefficient: 1 };

/** 等权池抽取指定选项，模拟选择成功后的属性刷新。 */
function select(hero, pool, id) {
    /** 候选项所在区间。 */
    const ids = pool.candidates();
    assert.ok(ids.includes(id));
    assert.equal(pool.draw(() => (ids.indexOf(id) + 0.5) / ids.length)[0], id);
    assert.ok(pool.choose(id));
    hero.refreshCityEntry(id);
}

test('六组通用属性按等级派生，血量不额外回复，刷新与重建不累加', () => {
    /** 真实英雄与反馈记录。 */
    const { hero, app, healthEvents } = createBattle();
    hero.initHeroAttribute();
    /** 无城市词条的对照值。 */
    const base = [hero.maxHealth, hero.armor, hero.speed, hero.currentCritRate, hero.currentCritDamage, hero.pickupRadius];
    /** 护甲应进入真实承伤公式。 */
    const beforeHit = hero.calculateTakenDamage(100);
    /** 空降兵移动被动与新词条相乘。 */
    const pool = app.combatData.cityEntries = new CityEntryPool(1, 'rifle');
    app.combatData.cityHeroId = 1;
    hero.currentHp = 60;
    healthEvents.length = 0;
    for (let level = 1; level <= 5; level++) {
        for (let i = 1; i <= 6; i++) select(hero, pool, 'common-0' + i);
        close(hero.maxHealth, base[0] * (1 + 0.1 * level));
        close(hero.currentHp, 60);
        assert.equal(healthEvents.length, level);
        close(hero.armor, base[1] + level * 10);
        assert.ok(hero.calculateTakenDamage(100) < beforeHit);
        close(hero.speed, base[2] * 1.15 * (1 + 0.05 * level));
        close(hero.currentCritRate, base[3] + 3 * level);
        close(hero.currentCritDamage, base[4] + 10 * level);
        close(hero.pickupRadius, base[5] * (1 + 0.1 * level));
        /** 暴击不能同时通过角色面板和发射快照重复叠加。 */
        const snapshot = hero.buildSkillDamageEffect(config, 100).skillDamageSnapshot;
        close(snapshot.critRate, hero.currentCritRate);
        close(snapshot.critDamage, hero.currentCritDamage);
    }
    /** 重新初始化仍取当前等级，重复刷新不修改上限。 */
    hero.initHeroAttribute();
    hero.refreshCityEntry('common-01');
    close(hero.maxHealth, base[0] * 1.5);
    close(hero.armor, base[1] + 50);
    close(hero.speed, base[2] * 1.15 * 1.25);
    app.combatData.cityEntries = null;
    app.combatData.cityHeroId = 0;
    hero.initHeroAttribute();
    assert.deepEqual([hero.maxHealth, hero.armor, hero.speed, hero.currentCritRate, hero.currentCritDamage, hero.pickupRadius], base);
});

/** 使用正式弹丸发射方法，只替换场景、弹池和索敌。 */
function castOnce(app, hero) {
    /** 正式脚本转译结果。 */
    const source = fs.readFileSync(path.join(root, 'assets/script/game/battle/systems/battleSkillSystem/skill/runeStrike.ts'), 'utf8');
    const compiled = ts.transpileModule(source, { compilerOptions: {
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS, experimentalDecorators: true,
    } }).outputText;
    /** 仅提供本用例使用的方向数据。 */
    class Vec3 {
        static subtract(out) { out.set(1, 0, 0); }
        set(x, y, z) { Object.assign(this, { x, y, z }); }
        lengthSqr() { return 1; }
    }
    /** 保留城市射击实现，将外部应用替换为本次测试环境。 */
    const out = {};
    new Function('require', 'exports', compiled)(name => {
        if (name === 'cc') return { Vec3, _decorator: { ccclass: () => cls => cls } };
        if (name.endsWith('/app')) return { default: app };
        if (name.endsWith('/baseWeaponSkillConfig')) return { BaseWeaponSkillConfig: class {} };
        return {};
    }, out);
    /** 本次只允许击发一次。 */
    const skill = Object.assign(new out.RuneStrike(), {
        _rifleController: { aimRifleAt() {} }, getAttributeStats: stats => stats,
        isAutoCastLoopActive: () => true, readLevelNumberConfigValue: () => 100,
    });
    /** 记录实际装入每颗弹丸的近远伤害。 */
    const bullets = [];
    app.combatData.worldRoot = { bulletRoot: {} };
    app.audioMgr = { playCityShot() {}, playReloadStart() {} };
    app.objectPoolManager = {
        spawnAndInit: () => ({ setWorldPosition() {}, getComponent: () => ({}) }),
        getCachedScript: () => ({ initBullet() { bullets.push(this); } }),
    };
    return async () => {
        bullets.length = 0;
        app.combatData.heroData = { weapon: { magazine: { rounds: 1, tryFire() { this.rounds--; return true; } } } };
        await skill.castRifleBurst({ skillId: 1006, casterNode: hero.node, skillRuntimeConfig: config, skillLevel: 1, campId: 1 });
        return bullets.slice();
    };
}

test('四枪近远弹实际发射快照只放大直接伤害，独立攻击值与其他技能系数不变', async () => {
    /** 正式弹丸与效果上下文。 */
    const { hero, app, system } = createBattle();
    hero.initHeroAttribute();
    /** 单次投射与基础属性对照。 */
    const cast = castOnce(app, hero);
    const attack = hero.attack;
    const baseline = hero.buildSkillDamageEffect(config, 70);
    /** 复用正式命中结算，固定非暴击以比较直接伤害。 */
    function directDamage(bullet) {
        /** 当轮发射时生成的实际伤害效果。 */
        const effect = bullet.skillEffectList[0];
        return system.battleEffect.buildDamageResult(effect.value, bullet.skillEffectContext,
            { ...effect.skillDamageSnapshot, critRate: 0 }, 0).damage;
    }
    for (const weapon of ['rifle', 'shotgun', 'smg', 'hmg']) {
        app.combatData.cityWeapon = weapon;
        /** 陆战队单局。 */
        const pool = app.combatData.cityEntries = new CityEntryPool(2, weapon);
        /** 升级前的实弹。 */
        const before = await cast();
        assert.equal(before.length, weapon === 'shotgun' ? 5 : 1);
        for (let level = 1; level <= 5; level++) {
            select(hero, pool, 'projectile-01');
            /** 等级不作用于施放后的旧弹，也不改变基础攻击。 */
            const after = await cast();
            close(hero.attack, attack);
            assert.deepEqual(hero.buildSkillDamageEffect(config, 70), baseline);
            for (const sourceType of ['cityAirstrike', 'cityStrafe', 'cityNaval', 'cityBarrage']) {
                assert.deepEqual(system.battleEffect.buildDamageResult(70, { sourceType }, undefined, 0),
                    { damage: 70, isCritical: false });
            }
            for (const bullet of after) {
                close(bullet.skillEffectList[0].value, before[0].skillEffectList[0].value * (1 + 0.1 * level));
                close(directDamage(bullet), directDamage(before[0]) * (1 + 0.1 * level));
                if (weapon === 'shotgun') close(bullet.farEffects[0].value, bullet.skillEffectList[0].value * 0.4);
            }
        }
    }
});
