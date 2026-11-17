'use strict';
/** 行为测试入口 */
const { test } = require('node:test');
/** 行为断言 */
const assert = require('node:assert/strict');
/** 正式模块与配置读取 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 仅提取真实方法，隔离引擎资源 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式实例服务 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 正式随机池与校验入口 */
const { rollWeaponFeatures, validateWeaponFeatures, rollWeaponDamageBonus } = loadSource('assets/script/model/weaponEquipmentFeatures.ts');
/** 装备配置 */
const table = readConfig('equipmentData');
/** 成长配置 */
const growth = readConfig('equipmentGrowthData');
/** 技能路径 */
const skillRoot = 'assets/script/game/battle/systems/battleSkillSystem/skill/';

/** 独立实例服务，使用正式评分和成长 */
function createEquipment() {
    return new EquipmentData(() => table, () => {}, grade => ({ ...growth[grade], grade }), calculatePower);
}

/** 正式基础和进化武器索引 */
async function createWeapon(loadout) {
    /** 正式词条运行时服务 */
    const { WeaponEntryRuntimeData } = loadSource('assets/script/cfg/weaponEntryRuntimeData.ts');
    /** 正式配置读取边界 */
    const runtime = new WeaponEntryRuntimeData({ async ensureLoaded() {}, getTable: readConfig });
    await runtime.ensureInitialized();
    /** 正式武器绑定，隔离任务通知 */
    const { HeroWeapon } = loadSource('assets/script/game/entity/hero/heroWeapon.ts', { weaponEntryRuntimeData: runtime });
    return { weapon: new HeroWeapon(loadout), runtime };
}

test('25件武器覆盖五个品类和五种品质，槽数、固定特性和资源路径完整', () => {
    /** 全部正式武器 */
    const weapons = Object.entries(table).filter(([, row]) => row.itemType === 'weapon');
    assert.equal(weapons.length, 25);
    for (const [id, row] of weapons) {
        /** 获得后实际实例 */
        const equipment = createEquipment();
        const [item] = equipment.addItem(Number(id));
        assert.equal(equipment.getWeaponFeatureDescriptions(item).length, row.grade);
        assert.equal(item.weaponFeatures === undefined ? 0 : item.weaponFeatures.length, Math.max(0, row.grade - 2));
        assert.equal(row.weaponEffectValues.length, row.grade === 1 ? 0 : 1);
        assert.equal(row.effectValue[0], 40);
        assert.ok(require('node:fs').existsSync(`assets/res/common/${row.itemPath}.png`));
    }
    for (let grade = 1; grade <= 5; grade++) assert.equal(weapons.filter(([, row]) => row.grade === grade).length, 5);
});

test('随机特性不重复、不再抽伤害提升，专属仅在所属品类和品质解锁', () => {
    assert.deepEqual(rollWeaponFeatures(1006, 3, () => 0), [{ key: 'cooldown', value: 10 }]);
    assert.deepEqual(rollWeaponFeatures(1006, 5, () => 0), [
        { key: 'cooldown', value: 10 }, { key: 'critDamage', value: 10 }, { key: 'critRate', value: 5 },
    ]);
    for (const entry of [1001, 1002, 1005, 1006, 1009]) {
        for (let grade = 3; grade <= 5; grade++) {
            for (let index = 0; index < 100; index++) {
                /** 正式生成的随机槽，排除固定第二槽伤害效果 */
                const features = rollWeaponFeatures(entry, grade, Math.random);
                validateWeaponFeatures(features, entry, grade);
                assert.equal(new Set(features.map(feature => feature.key)).size, features.length);
                assert.equal(features.some(feature => feature.key === 'damage'), false);
            }
        }
    }
    assert.throws(() => validateWeaponFeatures([{ key: 'runeCount', value: 1 }], 1001, 3), /非法/);
    assert.throws(() => validateWeaponFeatures([{ key: 'cooldown', value: 10.5 }], 1006, 3), /非法/);
    assert.throws(() => validateWeaponFeatures([{ key: 'cooldown', value: 21 }], 1006, 3), /非法/);
    assert.throws(() => validateWeaponFeatures([], 1006, 5), /数量非法/);
});

test('GM全部装备的五把橙武必带两条本品类专属，保留五槽且存档不重抽', () => {
    /** 各品类应固定携带的紫色与橙色专属 */
    const exclusiveKeys = {
        1006: ['runeCount', 'runeScatter'], 1001: ['missileCount', 'missileBurst'],
        1002: ['lightningJump', 'lightningNoDecay'], 1005: ['swordSpeed', 'swordCount'],
        1009: ['mirrorSpeed', 'mirrorRange'],
    };
    /** GM生成和重登后的真实实例服务 */
    const equipment = createEquipment();
    equipment.addAllItemsByGm();
    const resumed = createEquipment();
    resumed.restore(JSON.parse(JSON.stringify(equipment.snapshot())));
    /** 重登后的五把橙色武器 */
    const weapons = resumed.snapshot().warehouse.filter(item => table[item.itemId].itemType === 'weapon' && table[item.itemId].grade === 5);
    assert.equal(weapons.length, 5);
    for (const item of weapons) {
        /** 当前品类的专属键和实际随机槽 */
        const expected = exclusiveKeys[table[item.itemId].weaponOptionId];
        const keys = item.weaponFeatures.map(feature => feature.key);
        assert.equal(keys.length, 3);
        assert.equal(new Set(keys).size, 3);
        for (const key of expected) assert.ok(keys.includes(key));
        assert.equal(keys.filter(key => ['cooldown', 'critDamage', 'critRate'].includes(key)).length, 1);
        assert.equal(resumed.getWeaponFeatureDescriptions(item).length, 5);
        validateWeaponFeatures(item.weaponFeatures, table[item.itemId].weaponOptionId, 5);
        assert.deepEqual(item, equipment.snapshot().warehouse.find(original => original.uid === item.uid));
    }
});

test('低数值权重更高，专属种类出现概率低于通用种类', () => {
    /** 按均匀网格枚举随机输入，避免概率测试偶发失败 */
    const values = new Map();
    const kinds = new Map();
    for (let index = 0; index < 660; index++) {
        /** 种类取最低值，数值遍历完整概率轴 */
        let calls = 0;
        const feature = rollWeaponFeatures(1006, 3, () => calls++ % 2 === 0 ? 0 : (index + 0.5) / 660)[0];
        values.set(feature.value, (values.get(feature.value) || 0) + 1);
        /** 种类遍历橙色概率轴 */
        let kindCalls = 0;
        const kind = rollWeaponFeatures(1006, 5, () => kindCalls++ % 2 === 0 ? (index + 0.5) / 660 : 0)[0].key;
        kinds.set(kind, (kinds.get(kind) || 0) + 1);
    }
    for (let value = 10; value < 20; value++) assert.ok(values.get(value) > values.get(value + 1));
    assert.ok(kinds.get('runeCount') < kinds.get('cooldown'));
    assert.ok(kinds.get('runeScatter') < kinds.get('cooldown'));
});

test('随机槽贯穿拾取、穿戴、胜利入库与重登，返回副本不能改写存档', () => {
    /** 正式账号与局内临时装备服务 */
    const account = createEquipment();
    const battle = account.createBattleCopy(1, () => {});
    /** 固定随机输入获得可验证的橙色特性 */
    const reward = battle.rollReward(30041, 'monster', () => 0);
    const [item] = battle.addRewardItems([reward], true);
    battle.equip(1, item.uid);
    account.commitBattle(1, battle);
    /** 落盘后重建服务 */
    const resumed = createEquipment();
    resumed.restore(JSON.parse(JSON.stringify(account.snapshot())));
    const equipped = resumed.getSlotInstances(1)[3];
    assert.deepEqual(equipped.weaponFeatures, reward.weaponFeatures);
    assert.deepEqual(equipped.baseValues, reward.baseValues);
    equipped.weaponFeatures[0].value = 20;
    assert.equal(resumed.getSlotInstances(1)[3].weaponFeatures[0].value, 10);
    const descriptions = resumed.getWeaponFeatureDescriptions(resumed.getSlotInstances(1)[3]);
    assert.equal(descriptions.length, 5);
    assert.equal(descriptions.filter(text => text.includes('冷却缩短10%')).length, 1);
    resumed.validateBaseValues(resumed.getSlotInstances(1)[3]);
    assert.throws(() => resumed.validateBaseValues({ itemId: 30041, weaponFeatures: [{ key: 'unknown', value: 10 }] }), /非法/);
});

test('兼容旧版已锁定的重复效果，其他武器隔离，换装清除旧效果', async () => {
    /** 两条同名随机增伤和一条暴击率 */
    const { weapon, runtime } = await createWeapon({ entryId: 1006, skillDamageBonusPercent: 20,
        features: [{ key: 'damage', value: 15 }, { key: 'damage', value: 20 }, { key: 'critRate', value: 10 }] });
    for (const entry of runtime.weaponEntryRuntimeList) {
        /** 当前是否属于符箓技能族 */
        const bound = entry.entryId === 1006 || entry.sourceWeaponEntryId === 1006;
        assert.equal(weapon.equipmentEffects.has(entry.skillId), bound);
        if (bound) {
            assert.equal(weapon.skillDamageBonuses.get(entry.skillId), 55);
            assert.equal(weapon.equipmentEffects.get(entry.skillId).critRate, 10);
        }
    }
    weapon.setEquipmentLoadout({ entryId: 1002, skillDamageBonusPercent: 20 });
    assert.equal(weapon.equipmentEffects.has(1006), false);
    assert.equal(weapon.equipmentEffects.get(1002).critRate, undefined);
    weapon.setEquipmentLoadout({ entryId: 0, skillDamageBonusPercent: 0 });
    assert.equal(weapon.equipmentEffects.size, 0);
});

test('对应技能冷却直接缩短，飞弹百分比与词条合并后统一向下取整', () => {
    /** 执行正式属性方法 */
    const Methods = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['buildActiveSkillCooldown', 'buildSkillCountValue'],
        { hasSkillRuntimeAffectedEntryId: () => false }, true);
    /** 仅1001技能有装备效果 */
    const host = Object.assign(new Methods(), { readSkillModifiers: () => ({ flat: 0, percent: 0 }),
        getEntryEffectValue: () => 0, readSkillCoefficient: () => 0.2,
        readWeaponEquipmentEffect: (id, key) => id === 1001 && (key === 'cooldown' || key === 'missileCount') ? 20 : 0 });
    assert.equal(host.buildActiveSkillCooldown(10, { skillId: 1001 }), 8);
    assert.equal(host.buildActiveSkillCooldown(10, { skillId: 1006 }), 10);
    assert.equal(host.buildSkillCountValue({ skillId: 1001 }, 9), 10);
    assert.equal(host.buildSkillCountValue({ skillId: 1006 }, 9), 9);
    host.readSkillModifiers = () => ({ flat: 1, percent: 10 });
    assert.equal(host.buildSkillCountValue({ skillId: 1001 }, 9), 13);
});

test('技能属性自建配置保留真实技能编号，避免冷却与飞弹修正查到零编号', () => {
    /** 正式属性配置构建入口 */
    const Methods = extractClass(skillRoot + 'baseSkillConfig.ts', ['buildBaseAttributeSkillConfig'], {}, true);
    const host = Object.assign(new Methods(), { _runtimeSkillId: 1001, configAffectedAttrIdList: [], configAffectedEntryIdList: [],
        configCooldownByLevel: [], configDamageByLevel: [], getSkillIsUpgrade: () => true, getSkillCastMode: () => 'auto' });
    assert.equal(host.buildBaseAttributeSkillConfig().skillId, 1001);
});

test('启用的两个商店池均覆盖新增15件武器，源配置和运行时配置一致', () => {
    /** 商店正式配置 */
    const shop = Object.values(readConfig('shopGoodsPoolData'));
    for (let grade = 3; grade <= 5; grade++) for (let type = 1; type <= 5; type++) {
        /** 按现有编号规律生成的正式武器ID */
        const id = 30000 + (grade - 1) * 10 + type;
        for (const pool of [100, 300]) assert.ok(shop.some(row => row.poolId === pool && row.itemId === id && row.enabled === 1));
    }
    for (const name of ['equipmentData', 'shopGoodsPoolData']) {
        assert.deepEqual(readConfig(name), JSON.parse(require('node:fs').readFileSync(`配置表_程序/gameConfig/${name}.json`, 'utf8')));
    }
});

test('符箓基础和进化主弹逐颗判定扩散，扩散弹不会递归触发', async () => {
    for (const [file, spawn] of [['runeStrike.ts', 'spawnRuneStrikeBullet'], ['runeStrikePierce.ts', 'spawnRuneStrikePierceBullet']]) {
        /** 保留正式主弹循环，隔离资源与时间等待 */
        const stats = { readWeaponEquipmentEffect: (_id, key) => key === 'runeCount' ? 1 : key === 'runeScatter' ? 100 : 0 };
        const app = { combatData: { unitRegistrySystem: { getUnitByNode: () => ({ stats }) } } };
        const Methods = extractClass(skillRoot + file, file === 'runeStrike.ts' ? ['castSingleCycle', 'castScatter'] : ['castSingleCycle'], { app }, true);
        /** 本轮发射记录，未传方向偏移的是主弹 */
        const offsets = [];
        const host = Object.assign(new Methods(), { configProjectileCount: 1, configProjectileInterval: 0, configWaveInterval: 0,
            configScatterAngle: 20, getAttributeStats: value => value, buildProjectileCount: value => value,
            buildWaveCount: () => 1, buildEffectList: () => [], buildProjectileInterval: () => 0, buildWaveInterval: () => 0,
            buildLockedTargetData: () => null, readLevelNumberConfigValue: () => 1, waitForSeconds: async () => true,
            [spawn]: async (...args) => offsets.push(args[5] === undefined ? 0 : args[5]) });
        await host.castSingleCycle({ skillId: 1006, skillLevel: 1 });
        assert.deepEqual(offsets, [0, -10, 10, 0, -10, 10]);
    }
});

test('咒灵力爆发模式保留全部弹丸并移除波次间等待，普通模式保持间隔', async () => {
    for (const burst of [0, 1]) {
        /** 固定施法者属性与无目标轰炸模式 */
        const stats = { readWeaponEquipmentEffect: () => burst };
        const app = { audioMgr: { playRocketStormCastClip() {} }, combatData: { unitRegistrySystem: { getUnitByNode: () => ({ stats }) } } };
        const Methods = extractClass(skillRoot + 'rocketStorm.ts', ['castWeaponSkill'], { app }, true);
        /** 实际发射与等待次数 */
        let shots = 0;
        let waits = 0;
        const host = Object.assign(new Methods(), { ensureProjectilePoolRegistered: async () => {}, getAttributeStats: value => value,
            readLevelNumberConfigValue: () => 3, buildWaveCount: value => value, buildProjectileCount: () => 2,
            buildWaveInterval: () => 1, buildEffectList: () => [], buildEffectContext: () => ({}),
            buildAutoCastResult: () => ({ targetNode: null }), buildProjectileResult: () => ({}),
            spawnRocketBullet: async () => { shots++; }, waitForSeconds: async () => { waits++; return true; } });
        await host.castWeaponSkill({ skillId: 1001 }, { targetNode: null });
        assert.equal(shots, 6);
        assert.equal(waits, burst > 0 ? 0 : 2);
    }
});

test('五雷法额外跳跃参与施放，无衰减使用原始伤害效果', async () => {
    /** 一次施法中的结算伤害 */
    const hits = [];
    const stats = { buildSkillDamageEffect: () => ({ value: 100 }) };
    const app = { audioMgr: { playChainLightningClip() {} }, combatData: {
        unitRegistrySystem: { getUnitByNode: () => ({ stats, unitId: 1 }) },
        battleEffectSystem: { applyEffectList: effects => hits.push(effects[0].value) } } };
    const Methods = extractClass(skillRoot + 'chainLightning.ts', ['castWeaponSkill', 'buildJumpEffectList', 'buildJumpCount'], { app }, true);
    const host = Object.assign(new Methods(), { _previousTargetWorldPosition: { set() {} }, _currentTargetWorldPosition: {},
        getAttributeStats: value => value, readLevelNumberConfigValue: () => 2,
        buildJumpRadius: () => 100, buildJumpInterval: () => 0, resolveFirstTargetNode: () => ({}),
        isSkillTargetActive: () => true, ensureCastLightPoolRegistered() {}, playCastLightEffect: async () => {},
        readCasterWorldPosition() {}, readUnitWorldPosition() {}, playLightningEffect: async () => {},
        findNextJumpTarget: () => ({}), readEquipmentFeature: () => 1 });
    stats.buildSkillCountValue = (_config, count) => count;
    stats.readWeaponEquipmentEffect = () => 1;
    await host.castWeaponSkill({ skillId: 1002, skillLevel: 1, skillRuntimeConfig: {} }, {});
    assert.deepEqual(hits, [100, 100, 100]);
});

test('辟邪剑额外剑数与转速参与持续武器重建判断', () => {
    /** 实际剑数及换装重建入口 */
    const app = { combatData: { unitRegistrySystem: { getUnitByNode: () => ({ stats }) } } };
    const Methods = extractClass(skillRoot + 'orbitSword.ts', ['buildSwordCount', 'hasSwordConfigChanged'], { app }, true);
    const host = Object.assign(new Methods(), { _rotateSpeed: 100, _equipmentRotateSpeed: 120, _castEquipmentVersion: 2,
        buildSwordCount: Methods.prototype.buildSwordCount,
        getAttributeStats: value => value, readLevelNumberConfigValue: () => 2, buildHitDiameter: () => 50 });
    /** 对应武器叠加两条转速和一条剑数 */
    const stats = { weaponEquipmentVersion: 2, buildSkillCountValue: (_config, count) => count,
        readWeaponEquipmentEffect: (_id, key) => key === 'swordCount' ? 1 : key === 'swordSpeed' ? 20 : 0 };
    const source = { skillId: 1005, skillRuntimeConfig: { skillId: 1005 } };
    assert.equal(host.buildSwordCount(source, stats, 2), 3);
    stats.readWeaponEquipmentEffect = (_id, key) => key === 'swordSpeed' ? 20 : 0;
    assert.equal(host.buildSwordCount(source, stats, 2), 2);
    assert.equal(host.hasSwordConfigChanged(source, 2, 50), false);
    stats.weaponEquipmentVersion++;
    assert.equal(host.hasSwordConfigChanged(source, 2, 50), true);
});

test('飞镜速度和射程在实际生成弹丸时生效，命中半径不随射程放大', async () => {
    /** 对象池返回的实际弹丸参数 */
    const bullet = { initBullet() {} };
    const node = { setWorldPosition() {} };
    const app = { objectPoolManager: { spawnAndInit: async () => node },
        combatData: { worldRoot: { bulletRoot: {} } }, audioMgr: { playBoomerangCastClip() {} } };
    const Methods = extractClass(skillRoot + 'boomerang.ts', ['spawnBoomerangBullet'], { app }, true);
    const host = Object.assign(new Methods(), { configIsAdvancedWeapon: true, configSearchRange: 100,
        configProjectileHitRadius: 10, configProjectileFlySpeed: 200, configScatterProjectileFlyDistance: 100,
        configScatterProjectileHitRadius: 5, _casterWorldPosition: {}, buildProjectilePoolKey: () => 'mirror',
        readCasterWorldPosition() {}, getBulletScript: () => bullet, readDamageRangeScale: () => 1,
        buildBaseProjectileHitRadius: value => value, buildBaseSearchRange: value => value, buildFlySpeed: value => value,
        buildProjectileVisualScale: () => 1, readEquipmentFeature: () => 20 });
    await host.spawnBoomerangBullet({ skillId: 1009 }, {}, [], {}, { x: 1, y: 0 }, 1, { projectileCount: 1 });
    assert.equal(bullet.flySpeed, 240);
    assert.equal(bullet.flyDistance, 120);
    assert.equal(bullet.hitRadius, 10);
});

test('实际施法快照合并定向伤害、暴击率与暴击伤害，其他武器不获得加成', () => {
    /** 保留真实属性快照与英雄定向增伤方法 */
    const Base = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['buildSkillDamageEffect'], {}, true);
    const Hero = extractClass('assets/script/game/entity/hero/heroStats.ts', ['buildSkillDamageEffect'], {}, true);
    Object.setPrototypeOf(Hero.prototype, Base.prototype);
    /** 固定基础进攻属性，特性仅绑定符箓 */
    const hero = Object.assign(new Hero(), { _characterAttributes: null, _skillDamageAddPercent: 0,
        _timedEffectModifiers: { skillDamageAddPercent: 0 }, attack: 100,
        _weaponSkillDamageBonuses: new Map([[1006, 55]]), buildSkillCritRate: () => 5,
        buildSkillCritDamage: () => 150, buildSkillRangeValue: () => 1,
        readWeaponEquipmentEffect: (id, key) => id !== 1006 ? 0 : key === 'critRate' ? 10 : key === 'critDamage' ? 20 : 0 });
    assert.deepEqual(hero.buildSkillDamageEffect({ skillId: 1006 }, 80).skillDamageSnapshot,
        { attack: 100, bonusPercent: 55, critRate: 15, critDamage: 170, rangeScale: 1 });
    assert.deepEqual(hero.buildSkillDamageEffect({ skillId: 1002 }, 80).skillDamageSnapshot,
        { attack: 100, bonusPercent: 0, critRate: 5, critDamage: 150, rangeScale: 1 });
});

test('第二槽绿20，蓝20至25、紫20至30、橙20至35，显示战斗与存档保持同值', () => {
    for (const [grade, maximum] of [[3, 25], [4, 30], [5, 35]]) {
        assert.equal(rollWeaponDamageBonus(grade, () => 0), 20);
        assert.equal(rollWeaponDamageBonus(grade, () => 0.999999), maximum);
        /** 最高数值武器及独立库存实例 */
        const equipment = createEquipment();
        const reward = equipment.rollReward(30000 + (grade - 1) * 10 + 1, 'monster', () => 0.999999);
        const [item] = equipment.addRewardItems([reward]);
        equipment.equip(1, item.uid);
        assert.equal(item.weaponDamageBonusPercent, maximum);
        assert.equal(equipment.getWeaponLoadout(1).skillDamageBonusPercent, maximum);
        assert.ok(equipment.getWeaponFeatureDescriptions(item)[1].includes(`提升${maximum}%`));
        /** 胜利提交和重登保持同一条第二槽效果 */
        const battle = equipment.createBattleCopy(1, () => {});
        equipment.commitBattle(1, battle);
        const resumed = createEquipment();
        resumed.restore(JSON.parse(JSON.stringify(equipment.snapshot())));
        assert.equal(resumed.getSlotInstances(1)[3].weaponDamageBonusPercent, maximum);
        assert.equal(resumed.getWeaponLoadout(1).skillDamageBonusPercent, maximum);
    }
    assert.equal(rollWeaponDamageBonus(2, () => { throw new Error('绿色不得随机第二槽'); }), 20);
});
