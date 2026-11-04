'use strict';
/** 自动化测试、断言与正式源码提取。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
const { calculateSkillSnapshotDamage } = require('./combatPowerTestHelpers.cjs').loadSource('assets/script/game/battle/damage/damageContracts.ts');
const { createActiveSkillModel } = require('./activeSkillBalanceModel.cjs');
const { stage } = require('./balanceV2.cjs');
/** 正式模型初始化任务，所有用例复用配置缓存。 */
const modelTask = createActiveSkillModel();

test('灵符爆发单枚与一级普通符箓共用85%攻击、暴击继承和进攻快照，首关约两次命中击杀蜘蛛', async () => {
    const model = await modelTask;
    for (const talent of [0, 18]) {
        /** 两档实际首关养成状态。 */
        const player = model.profile(1, talent);
        const burst = model.build(104, player);
        const weapon = model.build(1006, player);
        assert.equal(burst.effect.value, 85);
        assert.equal(burst.damage, weapon.damage);
        assert.deepEqual(burst.effect.skillDamageSnapshot, weapon.effect.skillDamageSnapshot);
        assert.equal(burst.effect.skillDamageSnapshot.critRate, 20);
        assert.equal(burst.effect.skillDamageSnapshot.critDamage, 50);
        assert.ok(Object.isFrozen(burst.effect.skillDamageSnapshot));
        assert.equal(Math.ceil(readConfig('unitData')[110].health / burst.damage), 2);
    }
});

test('惊涛骇浪在无养成首关即可清掉上下半场所有常规生态怪，长冷却与范围按配置执行', async () => {
    const model = await modelTask;
    const player = model.profile(1, 0);
    const wave = model.build(102, player);
    const runtime = stage(1);
    const units = readConfig('unitData');
    assert.equal(wave.config.cooldownByLevel[0], 30);
    assert.equal(wave.config.explosionRadius, 350);
    assert.equal(wave.damage, 850);
    for (const spawnWave of runtime.waveList) {
        for (const entry of spawnWave.enemySpawnList) {
            /** 跳过精英与首领，使用关卡真实生态和波次基础倍率。 */
            const unit = units[entry.enemyId];
            if (unit.unitType !== 'enemy') continue;
            for (const half of [{ health: 1, armor: 1 }, runtime.secondHalfScaling]) {
                const hp = unit.health * spawnWave.baseMultiplier * half.health;
                const armor = unit.armor * spawnWave.baseMultiplier * half.armor;
                assert.ok(model.takenDamage(wave.damage, armor) >= hp, `普通怪${entry.enemyId}没有达到首关清场门槛`);
            }
        }
    }
});

test('金钟罩使用正式施放入口：清理近身蜘蛛、按实际扣血转盾，空放和少目标不削减旧盾', async () => {
    const model = await modelTask;
    for (const level of [1, 6]) {
        const player = model.profile(2, 0);
        const built = model.build(105, player, level);
        const row = readConfig('goldenShield')[level];
        /** 满血蜘蛛实际扣血的转盾上限，不计入溢出伤害。 */
        const expectedShield = 5 * 550 * row.damageToShieldRatio;
        /** 可观察的护盾、无敌和目标列表，节点及特效边界不参与数值判断。 */
        const hero = { damageShieldRemainValue: 0, duration: 0, invincible: 0,
            applyDamageShield(value, duration) { this.damageShieldRemainValue = value; this.duration = duration; },
            startInvincible(value) { this.invincible = value; } };
        let targets = Array.from({ length: 5 }, () => {
            const stats = { currentHp: 550 };
            return { stats, node: { stats } };
        });
        class HeroController {}
        const app = { audioMgr: { playHero2Skill1Clip() {} }, combatData: {
            unitRegistrySystem: { getUnitByNode: node => targets.find(target => target.node === node) || null,
                findTargetsInRangeByWorldPosition(position, camp, radius) {
                assert.equal(camp, 1);
                assert.equal(radius, 150);
                return targets;
            } }, battleEffectSystem: { battleEffect: { applyDamage(effect, node) {
                const damage = model.takenDamage(calculateSkillSnapshotDamage(effect.skillDamageSnapshot, effect.value, 0), 0);
                node.stats.currentHp = Math.max(0, node.stats.currentHp - damage);
                return damage;
            } } },
        } };
        const Golden = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/goldenShield.ts',
            ['cast', 'buildDamageEffect', 'readDamageRadius', 'readInvincibleDurationSeconds', 'readDamageToShieldRatio', 'readShieldDurationSeconds'], { app, HeroController }, true);
        const Base = extractClass('assets/script/game/battle/systems/battleSkillSystem/skill/baseSkillConfig.ts', ['readLevelNumberConfigValue', 'isSkillTargetActive'], { app }, true);
        const skill = Object.assign(new Golden(), { configDamageByLevel: row.damage, configDamageRadius: row.damageRadius,
            configInvincibleDurationSeconds: row.invincibleDurationSeconds, configDamageToShieldRatio: row.damageToShieldRatio,
            configShieldDurationSeconds: row.shieldDurationSeconds, _casterWorldPosition: {},
            readLevelNumberConfigValue: Base.prototype.readLevelNumberConfigValue, isSkillTargetActive: Base.prototype.isSkillTargetActive,
            async ensureEffectPoolRegistered() {},
            getCasterAttributeStats: () => player.stats, buildEffectContext: () => ({}), playExplosionEffect() {}, playInvincibleEffect() {} });
        built.source.casterNode.getComponent = Type => { assert.equal(Type, HeroController); return { heroStatsScript: hero }; };
        const cast = { centerNode: { getWorldPosition() {} } };
        await skill.cast(built.source, cast);
        assert.ok(targets.every(target => target.stats.currentHp === 0));
        assert.equal(hero.damageShieldRemainValue, expectedShield);
        assert.equal(hero.invincible, 1.5);
        assert.equal(hero.duration, -1);
        /** 残血目标只提供实际剩余血量对应的盾，不能按过量伤害重复堆叠。 */
        const injured = { currentHp: 100 };
        targets = [{ stats: injured, node: { stats: injured } }];
        await skill.cast(built.source, cast);
        assert.equal(hero.damageShieldRemainValue, expectedShield);
        targets = [];
        await skill.cast(built.source, cast);
        assert.equal(hero.damageShieldRemainValue, expectedShield);
    }
});

test('狐爷压低上下半场蜘蛛血线，单次不直接击杀，随后一枚普通符箓可以收尾', async () => {
    const model = await modelTask;
    for (const talent of [0, 18]) {
        const player = model.profile(2, talent);
        const fox = model.build(107, player);
        const weapon = model.build(1006, player);
        assert.equal(fox.effect.value, 90);
        assert.equal(fox.config.cooldownByLevel[0], 16);
        assert.equal(fox.config.bounceCount, 1);
        for (const multiplier of [1, readConfig('mapData')[1].secondHalfMultiplier[0]]) {
            const hp = readConfig('unitData')[110].health * multiplier;
            assert.ok(fox.damage < hp);
            assert.ok(fox.damage + weapon.damage >= hp);
        }
    }
});

test('主动技能一星强化兑现既有描述的15%和30%伤害成长，各等级仍按施法攻击力计算', async () => {
    const model = await modelTask;
    const player = model.profile(1, 18);
    for (const [id, increase] of [[104, 1.15], [102, 1.3]]) {
        const first = model.build(id, player);
        const second = model.build(id, player, 2);
        assert.ok(Math.abs(second.damage / first.damage - increase) < 1e-10);
        for (const level of [1, 2, 3, 4, 5, 6]) {
            const result = model.build(id, player, level);
            assert.equal(result.damage, player.stats.attack * result.config.damageByLevel[0] / 100);
            assert.ok(result.config.desc.includes(`${result.effect.value}%攻击力`));
        }
    }
});

test('四个主动技能统一锁定施法时攻击，后续属性变化不反复修改已生成伤害', async () => {
    const model = await modelTask;
    for (const [heroId, id] of [[1, 104], [1, 102], [2, 105], [2, 107]]) {
        for (const level of [1, 2, 3, 4, 5, 6]) {
            const player = model.profile(heroId, 18);
            const result = model.build(id, player, level);
            const original = result.damage;
            player.stats.attack *= 2;
            assert.equal(calculateSkillSnapshotDamage(result.effect.skillDamageSnapshot, result.effect.value, 0), original);
            assert.equal(model.build(id, player, level).damage, original * 2);
        }
    }
});
