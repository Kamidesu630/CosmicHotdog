/** 行为断言 */
const assert = require('node:assert/strict');
/** 正式评分与配置 */
const { loadSource, readConfig, buildCombatPowerWeights, calculateCombatPower, calculatePower, weights } = require('./combatPowerTestHelpers.cjs');
/** 角色快照与单位归一化 */
const { buildHeroPowerSnapshot, cooldownSpeedToReduction } = loadSource('assets/script/model/heroPowerSnapshot.ts');
assert.equal(calculatePower({ attack: 20, maxHp: 100, critRate: 2 }).totalPower, 150);
assert.equal(calculatePower({ attack: 30, maxHp: 150, critRate: 2 }).totalPower, 210);
assert.equal(calculatePower({ critRate: 5 }).totalPower, 75);
assert.equal(calculatePower({ attack: 0.06, maxHp: 1.5 }).totalPower, 1);
assert.equal(calculatePower({ attack: -20, maxHp: 100 }).totalPower, 0);
assert.equal(calculatePower({ attack: 20, armor: -5 }).totalPower, 80);
assert.equal(calculateCombatPower({ attack: 20 }, weights, 25).totalPower, 125);
assert.throws(() => calculatePower({ unknown: 1 }), /未知属性/);
for (const value of [NaN, Infinity, undefined]) assert.throws(() => calculatePower({ attack: value }), /属性值非法/);
/** 输入冻结后评分仍可运行，证明没有写入输入 */
const frozen = Object.freeze({ attack: 20, maxHp: 100, critRate: 2 });
assert.equal(calculatePower(frozen).totalPower, 150);
/** 每项权重独立验证，防止十三项配置错位 */
const expectedWeights = { attack: 5, armor: 4, critRate: 15, critDamage: 8, maxHp: 0.2, moveSpeed: 2,
    skillRange: 8, duration: 6, cooldownReduce: 20, projectileCount: 100, expGain: 5, pickupRange: 1, skillCooldown: 15 };
for (const [key, expected] of Object.entries(expectedWeights)) assert.equal(calculatePower({ [key]: 10 }).attributePower, expected * 10);
/** 已读取的权重配置副本 */
const weightTable = readConfig('combatPowerWeightData');
for (const field of ['key', 'unit', 'weight']) {
    /** 非法字段测试值 */
    const value = field === 'key' ? 'armor' : field === 'unit' ? 'seconds' : Infinity;
    assert.throws(() => buildCombatPowerWeights({ ...weightTable, 1001: { ...weightTable[1001], [field]: value } }), /战力权重非法/);
}
/** 缺失权重不能用零值代替 */
const missing = { ...weightTable };
delete missing[1001];
assert.throws(() => buildCombatPowerWeights(missing), /十三项/);
/** 初始角色和六种装备固定属性 */
const base = Object.freeze({ attack: 20, armor: 5, maxHp: 500, moveSpeed: 150, critRate: 20, critDamage: 50, pickupRange: 250 });
/** 初始空装备属性快照 */
const emptyEquipment = Object.freeze({ attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 });
assert.equal(calculatePower(buildHeroPowerSnapshot(base, emptyEquipment, []).powerAttributes).totalPower, 1070);
/** 装备攻击、暴击及暴伤叠加后再应用局外比例 */
const snapshot = buildHeroPowerSnapshot(base, { ...emptyEquipment, attack: 20, critRate: 90, critDamage: 15 }, [
    { key: 'addAttackPct', value: 50 }, { key: 'addCritDamagePct', value: 20 },
    { key: 'addCooldownReducePct', value: 100 }, { key: 'addSkillCooldownPct', value: 100 },
    { key: 'addPickupRangePct', value: 20 },
]);
assert.equal(snapshot.attack, 60);
assert.equal(snapshot.powerAttributes.critRate, 100);
assert.equal(snapshot.powerAttributes.critDamage, 28);
assert.equal(snapshot.powerAttributes.cooldownReduce, 50);
assert.equal(snapshot.powerAttributes.skillCooldown, 25);
assert.equal(snapshot.powerAttributes.pickupRange, 300);
assert.equal(cooldownSpeedToReduction(100), 50);
assert.throws(() => cooldownSpeedToReduction(-100), /冷却速度/);
for (const key of ['addCooldownReduce', 'addDuration', 'addSkillRange', 'addExpGain']) {
    assert.throws(() => buildHeroPowerSnapshot(base, emptyEquipment, [{ key, value: 1 }]), /缺少评分基准/);
}
assert.throws(() => buildHeroPowerSnapshot(base, emptyEquipment, [{ key: 'addProjectileCountPct', value: 5 }]), /基础数量/);
assert.throws(() => buildHeroPowerSnapshot(base, emptyEquipment, [{ key: 'unknown', value: 1 }]), /未支持/);
/** 实际装备成长与预览链路 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 正式成长表 */
const growth = readConfig('equipmentGrowthData');
/** 正式装备表 */
const equipmentTable = readConfig('equipmentData');
/** 装备变化通知次数 */
let changes = 0;
/** 当前装备服务 */
const equipment = new EquipmentData(() => equipmentTable, () => changes++, grade => growth[grade], calculatePower);
equipment.addItem(522);
/** 已创建的普通桃木剑 */
const sword = equipment.getWarehouseInstances()[0];
assert.equal(equipment.getPower(sword.uid).totalPower, 15);
/** 强化预览前的存档与通知次数 */
const saveBefore = equipment.snapshot();
/** 通知计数基准 */
const changesBefore = changes;
/** 下一等级候选结果 */
const preview = equipment.getEnhancePreview(sword.uid);
assert.equal(preview.enhanceLevel, 2);
assert.equal(preview.power.totalPower, 16);
assert.equal(preview.attributes[0].value, 3.12);
assert.deepEqual(equipment.snapshot(), saveBefore);
assert.equal(changes, changesBefore);
equipment.equip(1, sword.uid);
equipment.addItem(531);
/** 已创建的传说饰品，检查品质没有重复相乘 */
const accessory = equipment.getWarehouseInstances()[0];
assert.equal(equipment.getPower(accessory.uid).totalPower, 120);
for (let level = 1; level < 5; level++) equipment.enhance(sword.uid, 99999, () => {});
assert.equal(equipment.getEnhancePreview(sword.uid), null);
/** 多属性减益抵消与同名属性合并 */
const mixedTable = { 507: { ...equipmentTable[507], effectKey: ['attack', 'armor', 'attack'], effectValue: [20, -5, 1] } };
/** 含负属性的装备评分服务 */
const mixed = new EquipmentData(() => mixedTable, () => {}, grade => growth[grade], calculatePower);
mixed.addItem(507);
assert.equal(mixed.getPower(mixed.getWarehouseInstances()[0].uid).totalPower, 85);
/** 应用入口替身，角色汇总仍使用实际源码与正式配置 */
const app = {
    dataConfig: { getTable: readConfig },
    combatPowerWeightData: { calculate: calculatePower },
    effectRuntimeData: { getEffectRuntime: id => readConfig('effectData')[id] },
};
/** 角色汇总系统 */
const { HeroDataSystem } = loadSource('assets/script/game/entity/hero/heroDataSystem.ts', app);
/** 独立的角色购买等级 */
const heroLevels = { 1: [], 2: [] };
/** 实际装备数据与角色永久养成数据 */
const user = { talent: { effects: [] }, equipment, useHeroId: 1, heroList: [1, 2].map(heroId => ({ heroId, unlocked: true, attributeUpgradeList: heroLevels[heroId] })),
    unlockedExtraShopUpgradeEntryKeyList: [] };
/** 角色基础配置读取 */
const heroRuntime = { getHeroRuntime: id => ({ ...readConfig('heroData')[id], defaultUnlocked: true }) };
/** 角色总战力服务 */
const heroes = new HeroDataSystem(user, heroRuntime);
/** 第一名角色最终快照 */
const equippedPreview = heroes.getHeroPreviewAttributes(1);
assert.equal(equippedPreview.attack, 23.48);
assert.equal(heroes.getHeroPower(1).totalPower, 1087);
assert.equal(heroes.getHeroPower(2).totalPower, 1160);
heroLevels[1].push({ entryKey: 'attack', level: 1 });
assert.equal(heroes.getHeroPreviewAttributes(1).attack, 23.48 * 1.01);
assert.equal(heroes.getHeroPower(1).totalPower, 1089);
assert.equal(heroes.getHeroPower(2).totalPower, 1160);
equipment.unequip(1, sword.uid);
assert.equal(heroes.getHeroPreviewAttributes(1).attack, 20.2);
assert.equal(heroes.getHeroPower(1).totalPower, 1071);
/** 全局外成长包含未评分项目，体魄只在其它项目满级后生效 */
const shop = readConfig('shopUpgradeData');
user.unlockedExtraShopUpgradeEntryKeyList = Object.values(shop).map(row => row.entryKey);
heroLevels[1].splice(0);
for (const row of Object.values(shop)) heroLevels[1].push({ entryKey: row.entryKey, level: Object.keys(readConfig(row.upgradeTable)).length });
assert.ok(Number.isFinite(heroes.getHeroPower(1).totalPower));
assert.ok(heroes.getHeroPower(1).totalPower > 1071);
console.log('战力验证通过：十三项权重、150/210样例、负贡献、精度、显式错误、单位转换、预览不写存档、角色养成和穿脱不重复评分');
