/** 使用项目锁定的编译器直接测试纯装备数据规则 */
const ts = require('typescript');
/** 读取装备数据源码 */
const fs = require('node:fs');
/** 定位项目源码 */
const path = require('node:path');
/** 运行行为断言 */
const assert = require('node:assert/strict');
/** 统一正式评分入口 */
const { calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 源码转译后的模块容器 */
const equipmentModule = { exports: {} };
/** 装备源码文件路径 */
const sourcePath = path.join(__dirname, '../assets/script/model/equipmentData.ts');
/** 转译后的可执行代码 */
const compiled = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
new Function('require', 'exports', 'module', compiled)(name => {
    if (name === './weaponEquipmentFeatures') return require('./combatPowerTestHelpers.cjs').loadSource('assets/script/model/weaponEquipmentFeatures.ts');
    if (name !== './combatPowerCalculator') throw new Error(`未声明的装备测试依赖: ${name}`);
    return require('./combatPowerTestHelpers.cjs').loadSource('assets/script/model/combatPowerCalculator.ts');
}, equipmentModule.exports, equipmentModule);
/** 装备数据类 */
const { EquipmentData } = equipmentModule.exports;
/** 正式品质成长参数 */
const growthTable = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/res/gameConfig/equipmentGrowthData.json'), 'utf8'));
/** 测试共用品质成长读取入口 */
const getGrowth = grade => ({ ...growthTable[grade], grade });
/** 测试装备配置，覆盖六部位、零战力、相同类型和不同战力 */
const table = {};
/** 固定部位类型 */
const types = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];
for (let i = 0; i < types.length; i++) {
    table[100 + i] = { key: `equipment_${i}`, name: '测试装备', desc: '测试装备说明', itemType: types[i], itemPath: 'item/test', grade: 1,
        initEnhanceLevel: 1, effectKey: 'attack', effectValue: [2] };
}
table[200] = { ...table[105], effectValue: [4] };
table[201] = { ...table[104], effectValue: [6] };
table[202] = { ...table[103], effectValue: [0] };
/** 装备变化通知次数 */
let notifications = 0;
/** 本轮装备数据 */
const data = new EquipmentData(() => table, () => ++notifications, getGrowth, calculatePower);
assert.deepEqual(data.getSlots(1), [0, 0, 0, 0, 0, 0]);
data.addItem(103, 2);
assert.equal(data.exchange(1, 0, 0), false);
assert.deepEqual(data.warehouse, [103, 103]);
assert.equal(data.exchange(1, 3, 0), true);
assert.deepEqual(data.warehouse, [103]);
assert.equal(data.exchange(2, 3, 0), true);
assert.deepEqual(data.getSlots(1), [0, 0, 0, 103, 0, 0]);
assert.deepEqual(data.getSlots(2), [0, 0, 0, 103, 0, 0]);
assert.deepEqual(data.warehouse, []);
data.addItem(202);
assert.equal(data.equipAll(1), false);
assert.deepEqual(data.warehouse, [202]);
assert.equal(data.equipAll(3), true);
assert.equal(data.getSlots(3)[3], 202);
data.addItem(104);
data.addItem(200);
data.addItem(201);
/** 一键装备前的通知次数 */
const beforeAuto = notifications;
assert.equal(data.equipAll(1), true);
assert.equal(notifications, beforeAuto + 1);
assert.deepEqual(data.getSlots(1).slice(4), [201, 200]);
assert.deepEqual(data.warehouse, [104]);
assert.equal(data.equipAll(1), false);
assert.equal(data.getCombat(1), 60);
assert.equal(data.exchange(1, 4, 0), true);
assert.deepEqual(data.warehouse, [201]);
assert.equal(data.getSlots(1)[4], 104);
/** 独立存档副本 */
const snapshot = data.snapshot();
/** 从存档恢复的数据 */
const restored = new EquipmentData(() => table, () => {}, getGrowth, calculatePower);
restored.restore(snapshot);
assert.deepEqual(restored.snapshot(), snapshot);
snapshot.warehouse.length = 0;
assert.deepEqual(restored.warehouse, [201]);
restored.restore(undefined);
assert.deepEqual(restored.snapshot(), { version: 2, nextUid: 1, warehouse: [], heroes: {} });
assert.throws(() => restored.restore({ warehouse: [-1], heroes: {} }), /存档装备编号非法/);
assert.throws(() => restored.restore({ warehouse: [], heroes: { 1: [103] } }), /装备槽数量非法/);
assert.throws(() => restored.restore({ warehouse: [], heroes: { '01': [0, 0, 0, 0, 0, 0] } }), /存档角色键非法/);
restored.restore({ warehouse: [], heroes: { 1: [103, 0, 0, 0, 0, 0] } });
assert.throws(() => restored.getSlots(1), /槽位类型不匹配/);
assert.throws(() => data.addItem(999), /装备编号或类型非法/);
assert.throws(() => data.addItem(103, 0), /数量非法/);
assert.throws(() => data.exchange(1, 6, 0), /装备槽索引非法/);
assert.throws(() => data.exchange(1, 3, 99), /仓库索引非法/);
/** 各部位完整自动装备场景 */
const complete = new EquipmentData(() => table, () => {}, getGrowth, calculatePower);
for (let i = 0; i < types.length; i++) {
    complete.addItem(100 + i);
}

complete.equipAll(1);
assert.deepEqual(complete.getSlots(1), [100, 101, 102, 103, 104, 105]);
assert.deepEqual(complete.warehouse, []);
/** 正式装备配置，验证 GM 按配置发放而非固定物品列表 */
const liveTable = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/res/gameConfig/equipmentData.json'), 'utf8'));
/** 正式配置中的装备编号 */
const liveIds = Object.keys(liveTable).map(Number);
/** 批量入库触发的保存及刷新次数 */
let batchNotifications = 0;
/** 批量发放测试数据 */
const batch = new EquipmentData(() => liveTable, () => ++batchNotifications, getGrowth, calculatePower);
batch.addItem(liveIds[0]);
assert.equal(batch.addAllItemsByGm(), liveIds.length);
assert.deepEqual(batch.warehouse, [liveIds[0], ...liveIds]);
assert.equal(batchNotifications, 2);
assert.equal(batch.addAllItemsByGm(), liveIds.length);
assert.deepEqual(batch.warehouse, [liveIds[0], ...liveIds, ...liveIds]);
assert.equal(batchNotifications, 3);
assert.deepEqual(batch.getSlots(1), [0, 0, 0, 0, 0, 0]);
/** 畸形配置不应导致前面的合法装备部分入库 */
const invalidBatch = new EquipmentData(() => ({ ...liveTable, 9999: { ...liveTable[liveIds[0]], itemType: 'invalid' } }), () => {
    throw new Error('非法配置不得触发保存');
}, getGrowth, calculatePower);
assert.throws(() => invalidBatch.addAllItemsByGm(), /装备编号或类型非法/);
assert.deepEqual(invalidBatch.warehouse, []);
/** GM 预制体序列化节点 */
const gmPrefab = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/resources/prefab/window/gmWindow.prefab'), 'utf8'));
/** 新按钮必须具有唯一名称以支持 BaseView 自动注册 */
const gmButtons = gmPrefab.filter(node => node.__type__ === 'cc.Node' && node._name === 'btn_3');
assert.equal(gmButtons.length, 1);
assert.equal(gmPrefab[gmButtons[0]._parent.__id__]._name, 'layout_6');
assert.equal(gmButtons[0]._active, true);
/** 独立强化测试使用正式配置与成长参数 */
const enhanced = new EquipmentData(() => liveTable, () => {}, getGrowth, calculatePower);
enhanced.addItem(30001, 2);
/** 同种装备的两件独立实例 */
const [first, second] = enhanced.getWarehouseInstances();
assert.notEqual(first.uid, second.uid);
/** 强化前后余额与扣费次数 */
let gold = 10000;
/** 金币消耗回调累计次数 */
let charges = 0;
/** 本次单件强化扣费入口 */
const charge = cost => { gold -= cost; charges++; };
assert.equal(enhanced.enhance(first.uid, 99, charge), 'INSUFFICIENT_GOLD');
assert.equal(charges, 0);
assert.equal(enhanced.getInstance(first.uid).enhanceLevel, 1);
assert.equal(enhanced.getAttributes(first.uid)[0].value, 40);
assert.equal(enhanced.enhance(first.uid, gold, charge), 'SUCCESS');
assert.equal(gold, 9900);
assert.equal(enhanced.getEnhanceCost(first.uid), Math.ceil(100 * 1.1));
assert.equal(enhanced.getInstance(second.uid).enhanceLevel, 1);
assert.equal(enhanced.getAttributes(first.uid)[0].value, 42.4);
enhanced.equip(1, first.uid);
assert.equal(enhanced.getSlotInstances(1)[3].uid, first.uid);
assert.equal(enhanced.getHeroAttributes(1).attack, 42.4);
enhanced.unequip(1, first.uid);
assert.equal(enhanced.getInstance(first.uid).enhanceLevel, 2);
assert.equal(enhanced.getSlots(1)[3], 0);
/** 扣费异常必须显式传播且恢复强化等级 */
assert.throws(() => enhanced.enhance(first.uid, gold, () => { throw new Error('扣费失败'); }), /扣费失败/);
assert.equal(enhanced.getInstance(first.uid).enhanceLevel, 2);
for (let level = 2; level < 5; level++) assert.equal(enhanced.enhance(first.uid, gold, charge), 'SUCCESS');
assert.equal(charges, 4);
assert.ok(Math.abs(enhanced.getAttributes(first.uid)[0].value - 50.4990784) < 1e-9);
/** 满级前的最终余额 */
const maxGold = gold;
assert.equal(enhanced.enhance(first.uid, gold, charge), 'MAX_LEVEL');
assert.equal(gold, maxGold);
assert.equal(enhanced.getEnhanceCost(first.uid), null);
/** 重载后强化等级及稳定编号仍然保留 */
const reloaded = new EquipmentData(() => liveTable, () => {}, getGrowth, calculatePower);
reloaded.restore(enhanced.snapshot());
assert.equal(reloaded.getInstance(first.uid).enhanceLevel, 5);
assert.equal(reloaded.getInstance(second.uid).enhanceLevel, 1);
/** 旧版零级存档清空装备，恢复后可正常发放并再次保存 */
const zeroLevelSave = enhanced.snapshot();
zeroLevelSave.warehouse[0].enhanceLevel = 0;
assert.equal(reloaded.restore(zeroLevelSave), true);
assert.deepEqual(reloaded.snapshot(), { version: 2, nextUid: 1, warehouse: [], heroes: {} });
reloaded.addItem(30001);
assert.equal(reloaded.getWarehouseInstances()[0].enhanceLevel, 1);
assert.equal(reloaded.restore(reloaded.snapshot()), false);
/** 已穿戴的零级装备同样清理，避免启动后查询角色属性再次失败 */
const equippedZeroSave = enhanced.snapshot();
equippedZeroSave.heroes[1] = [null, null, null, equippedZeroSave.warehouse.shift(), null, null];
equippedZeroSave.heroes[1][3].enhanceLevel = 0;
assert.equal(reloaded.restore(equippedZeroSave), true);
assert.deepEqual(reloaded.getSlots(1), [0, 0, 0, 0, 0, 0]);
/** 零级兼容不掩盖其他非法字段，也不修改恢复前的合法状态 */
const invalidZeroSave = enhanced.snapshot();
invalidZeroSave.warehouse[0].enhanceLevel = 0;
invalidZeroSave.warehouse[1].enhanceLevel = -1;
assert.throws(() => reloaded.restore(invalidZeroSave), /存档实例非法/);
assert.deepEqual(reloaded.snapshot(), { version: 2, nextUid: 1, warehouse: [], heroes: {} });
/** 重复实例引用必须报错 */
const duplicateSave = enhanced.snapshot();
duplicateSave.warehouse.push({ ...duplicateSave.warehouse[0] });
assert.throws(() => reloaded.restore(duplicateSave), /编号重复/);
/** 旧存档在配置尚未加载时可以先恢复和导出 */
let configReady = false;
/** 旧编号存档的延迟迁移测试 */
const migrated = new EquipmentData(() => {
    assert.equal(configReady, true);
    return liveTable;
}, () => {}, getGrowth, calculatePower);
migrated.restore({ warehouse: [30001, 30001], heroes: { 1: [0, 0, 0, 0, 665, 681] } });
assert.deepEqual(migrated.snapshot().warehouse, [30001, 30001]);
configReady = true;
assert.equal(new Set([...migrated.getWarehouseInstances(), ...migrated.getSlotInstances(1).filter(item => item !== null)].map(item => item.uid)).size, 4);
/** 项链和护符各自替换对应槽位，旧实例回到仓库 */
migrated.addItem(666, 2);
migrated.addItem(682);
/** 两件新项链的稳定编号 */
const necklaces = migrated.getWarehouseInstances().filter(item => item.itemId === 666);
/** 新护符实例 */
const amulet = migrated.getWarehouseInstances().find(item => item.itemId === 682);
migrated.equip(1, necklaces[0].uid);
migrated.equip(1, amulet.uid);
assert.equal(migrated.getSlotInstances(1)[4].uid, necklaces[0].uid);
assert.equal(migrated.getSlotInstances(1)[5].uid, amulet.uid);
migrated.equip(1, necklaces[1].uid);
assert.equal(migrated.getSlotInstances(1)[4].uid, necklaces[1].uid);
assert.equal(migrated.getSlotInstances(1)[5].uid, amulet.uid);
assert.ok(migrated.getWarehouseInstances().some(item => item.uid === necklaces[0].uid));/** 多属性必须等长，属性计算不静默截断 */
const multipleTable = { ...liveTable, 601: { ...liveTable[601], effectKey: ['maxHp', 'armor'], effectValue: [30, 2] } };
/** 双属性装备测试服务 */
const multiple = new EquipmentData(() => multipleTable, () => {}, getGrowth, calculatePower);
multiple.addItem(601);
assert.deepEqual(multiple.getAttributes(multiple.getWarehouseInstances()[0].uid), [{ key: 'maxHp', value: 30 }, { key: 'armor', value: 2 }]);
multipleTable[601].effectValue = [30];
assert.throws(() => multiple.getRow(601), /装备配置非法/);
/** 小数属性覆盖六种属性及跨整数边界的强化提升 */
const roundedTable = { 601: { ...liveTable[601],
    effectKey: ['attack', 'armor', 'maxHp', 'moveSpeed', 'critRate', 'critDamage'],
    effectValue: [3.9, 2.8, 30.2, 1.9, 5.9, 10.8] } };
/** 实际属性、预览及战力保留相同的小数精度 */
const rounded = new EquipmentData(() => roundedTable, () => {}, getGrowth, calculatePower);
rounded.addItem(601);
/** 待强化装备编号 */
const roundedUid = rounded.getWarehouseInstances()[0].uid;
/** 强化前保留小数的实际属性 */
const roundedBefore = rounded.getAttributes(roundedUid);
assert.deepEqual(roundedBefore.map(attribute => attribute.value), [3.9, 2.8, 30.2, 1.9, 5.9, 10.8]);
/** 强化预览使用相同的最终属性与评分 */
const roundedPreview = rounded.getEnhancePreview(roundedUid);
/** 手工核对的强化后数值 */
const expectedFractionalValues = [4.134, 2.968, 32.012, 2.014, 6.254, 11.448];
roundedPreview.attributes.forEach((attribute, index) => assert.ok(Math.abs(attribute.value - expectedFractionalValues[index]) < 1e-9));
assert.equal(rounded.enhance(roundedUid, 10000, () => {}), 'SUCCESS');
assert.deepEqual(rounded.getAttributes(roundedUid), roundedPreview.attributes);
assert.ok(rounded.getAttributes(roundedUid).every((attribute, index) => attribute.value > roundedBefore[index].value));
assert.deepEqual(rounded.getPower(roundedUid), roundedPreview.power);
rounded.equip(1, roundedUid);
assert.deepEqual(rounded.getHeroAttributes(1), Object.fromEntries(roundedPreview.attributes.map(attribute => [attribute.key, attribute.value])));
console.log('装备数据验证通过：交换与存档、GM发放、独立强化、金币不足、满级、异常传播、旧存档迁移、饰品替换、多属性校验与浮点强化');


