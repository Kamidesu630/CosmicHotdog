'use strict';
/** 测试、断言、配置摘要和正式计算入口。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
const { extractClass } = require('./phase0TestHelpers.cjs');
const baseline = require('./fixtures/combatScaleBaseline.json');
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
const { CharacterAttributeState } = loadSource('assets/script/game/battle/attribute/characterAttributeState.ts');

test('全部运行表符合十倍换算与技能成长调整清单，其他配置保持基线', () => {
    /** 按固定文件顺序重建完整配置，避免只抽查几个经济字段。 */
    const configs = {};
    for (const file of fs.readdirSync('assets/res/gameConfig').filter(file => file.endsWith('.json')).sort()) configs[file.slice(0, -5)] = readConfig(file.slice(0, -5));
    for (const change of baseline.changes) {
        if (change.field === null) {
            assert.deepEqual(configs[change.table][change.id], change.after, `${change.table}.${change.id}`);
            configs[change.table][change.id] = '允许换算的固定数值';
            continue;
        }
        assert.deepEqual(configs[change.table][change.id][change.field], change.after, `${change.table}.${change.id}.${change.field}`);
        configs[change.table][change.id][change.field] = '允许换算的固定数值';
    }
    assert.equal(crypto.createHash('sha256').update(JSON.stringify(configs)).digest('hex'), baseline.protectedConfigSha256);
});

test('五把灰武器逐级实际增加攻击，预览、穿戴、保存恢复与费用一致', () => {
    /** 正式装备与成长数据。 */
    const table = readConfig('equipmentData');
    const growth = readConfig('equipmentGrowthData');
    for (const [id, row] of Object.entries(table).filter(([, row]) => row.itemType === 'weapon' && row.grade === 1)) {
        /** 独立装备实例及本次余额。 */
        const equipment = new EquipmentData(() => table, () => {}, grade => ({ ...growth[grade], grade }), calculatePower);
        const [item] = equipment.addItem(Number(id));
        let gold = 10000;
        equipment.equip(1, item.uid);
        for (const [index, attack] of [40, 42, 44, 47, 49].entries()) {
            assert.equal(equipment.getAttributes(item.uid)[0].value, attack);
            assert.equal(equipment.getHeroAttributes(1).attack, attack);
            if (index < 4) {
                assert.equal(equipment.getEnhanceCost(item.uid), Math.ceil(100 * 1.1 ** index));
                assert.equal(equipment.getEnhancePreview(item.uid).attributes[0].value, [42, 44, 47, 49][index]);
                assert.equal(equipment.enhance(item.uid, gold, cost => { gold -= cost; }), 'SUCCESS');
            }
        }
        /** 旧实例只保存编号与等级，新配置不会在重复读档时再次放大。 */
        const resumed = new EquipmentData(() => table, () => {}, grade => ({ ...growth[grade], grade }), calculatePower);
        resumed.restore(equipment.snapshot());
        assert.equal(resumed.getHeroAttributes(1).attack, 49);
        resumed.restore(resumed.snapshot());
        assert.equal(resumed.getHeroAttributes(1).attack, 49);
    }
});

test('护甲常数与最低有效伤害同步换算，免伤与护盾只结算一次', () => {
    /** 从正式属性字段确认运行时常数，再执行正式承伤方法。 */
    const source = fs.readFileSync('assets/script/game/entity/common/battleAttributeStats.ts', 'utf8');
    const armorConstant = Number(source.match(/protected armorConstant\s*=\s*(\d+)/)[1]);
    assert.equal(armorConstant, 1000);
    const Damage = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['calculateTakenDamage'], {}, true);
    const stats = Object.assign(new Damage(), { armorConstant, armor: 500, damageReductionPercent: 20 });
    assert.equal(stats.calculateTakenDamage(1500), 800);
    /** 只隔离引擎通知，低伤害、无伤害与护盾吸收执行真实角色入口。 */
    const app = { combatData: { isSunriseVictoryPending: false, battleBuffs: [] }, notification: { emit() {} } };
    const Hero = extractClass('assets/script/game/entity/hero/heroStats.ts', ['takeDamage'], { app, AppEventType: {} }, true);
    const hero = Object.assign(new Hero(), { _isDead: false, _damageBlockerMap: new Map(), isInvincibleActive: () => false,
        calculateTakenDamage: damage => damage / 2, consumeDamageShield: damage => damage,
        applyHealthDamage: damage => damage, playHeroHurtAudio() {} });
    assert.equal(hero.takeDamage(1), 10);
    assert.equal(hero.takeDamage(0), 0);
    hero.consumeDamageShield = () => 0;
    assert.equal(hero.takeDamage(100), 0);
});

test('跨量纲技能转伤匹配十倍伤害，按血量与护甲转伤不重复换算', () => {
    for (const name of ['boomerang', 'orbitalCannon', 'iceArmor']) {
        /** 正式技能配置，按原始字段与换算后的字段比较量纲。 */
        const rows = readConfig(name);
        for (const [id, row] of Object.entries(rows)) {
            if (name === 'boomerang') assert.equal(row.moveSpeedToDamageRatio, baseline.changes.find(change => change.table === name && change.id === id).before * 10);
            if (name === 'orbitalCannon') assert.equal(row.experienceBonusDamageRatio, baseline.changes.find(change => change.table === name && change.id === id).before * 10);
            if (name === 'iceArmor') assert.ok(Number.isFinite(row.armorEntryDamageScale) && Number.isFinite(row.maxHpEntryDamageScale));
        }
    }
    /** 统一施法快照计算仍使用原百分比系数。 */
    const { calculateSkillSnapshotDamage } = loadSource('assets/script/game/battle/damage/damageContracts.ts');
    const snapshot = { attack: 30, specialDamage: 12, bonusPercent: 20, critRate: 20, critDamage: 50, rangeScale: 1 };
    assert.ok(Math.abs(calculateSkillSnapshotDamage({ ...snapshot, attack: 300, specialDamage: 120 }, 150, 0)
        - calculateSkillSnapshotDamage(snapshot, 150, 0) * 10) < 1e-9);
});

test('自然回血保留旧取整粒度，天赋与星级不会因尺度换算额外增强续航', () => {
    /** 扩大后的英雄基础值及小额固定恢复来源。 */
    const state = new CharacterAttributeState({ attack: 300, armor: 50, maxHp: 5000, moveSpeed: 150, critRate: 20, critDamage: 50,
        pickupRange: 250, hpRegen: 10, attackInterval: 0, attackRange: 0, skillRange: 0 });
    state.begin('outGameUpgrade', 1);
    state.add('hpRegen', 'FLAT', 8);
    state.end();
    assert.equal(state.get('hpRegen'), 10);
    state.add('hpRegen', 'FLAT', 2);
    assert.equal(state.get('hpRegen'), 20);
});

test('旧续局按剩余生命换算一次，Boss、支线精英与普通/无尽模式均不改经济和出生倍率', async () => {
    /** 正式迁移与校验入口，执行时不依赖引擎。 */
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts', ['migrateCombatValues', 'validateSnapshot'], {}, true);
    for (const battleMode of ['normal', 'endless']) {
        /** 旧版原始存档，包括需要保留的时间、经验、金币和出生倍率。 */
        const snapshot = { battleMode, heroHp: 250, battleGoldGain: 77, heroExperience: 20, battleElapsedSeconds: 100,
            bosses: { entries: [{ hp: 400, baseMultiplier: 2, spawnScaling: { health: 1.5, attack: 1.2, armor: 1, speed: 1, experience: 1 } }], spawnCounts: [] },
            sideQuests: { entries: [{ targetState: { hp: 60 } }, {}] } };
        const save = new Save();
        assert.equal(save.migrateCombatValues(snapshot), true);
        assert.equal(snapshot.heroHp, 2500);
        assert.equal(snapshot.bosses.entries[0].hp, 4000);
        assert.equal(snapshot.sideQuests.entries[0].targetState.hp, 600);
        assert.equal(snapshot.battleGoldGain, 77);
        assert.equal(snapshot.heroExperience, 20);
        assert.equal(snapshot.battleElapsedSeconds, 100);
        assert.equal(snapshot.bosses.entries[0].baseMultiplier, 2);
        assert.equal(snapshot.bosses.entries[0].spawnScaling.health, 1.5);
        assert.equal(save.migrateCombatValues(snapshot), false);
        assert.equal(snapshot.heroHp, 2500);
        assert.equal(snapshot.bosses.entries[0].hp, 4000);
    }
    await assert.rejects(new Save().validateSnapshot({ combatValueScale: 2 }), /战斗数值尺度不兼容/);
});
