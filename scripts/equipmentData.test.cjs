/** 使用项目锁定的编译器直接测试纯装备数据规则 */
const ts = require('typescript');
/** 读取装备数据源码 */
const fs = require('node:fs');
/** 定位项目源码 */
const path = require('node:path');
/** 运行行为断言 */
const assert = require('node:assert/strict');
/** 源码转译后的模块容器 */
const equipmentModule = { exports: {} };
/** 装备源码文件路径 */
const sourcePath = path.join(__dirname, '../assets/script/model/equipmentData.ts');
/** 转译后的可执行代码 */
const compiled = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
new Function('exports', 'module', compiled)(equipmentModule.exports, equipmentModule);
/** 装备数据类 */
const { EquipmentData } = equipmentModule.exports;
/** 测试装备配置，覆盖六部位、零战力、相同类型和不同战力 */
const table = {};
/** 固定部位类型 */
const types = ['head', 'clothing', 'legs', 'weapon', 'accessory'];
for (let i = 0; i < types.length; i++) {
    table[100 + i] = { key: `equipment_${i}`, name: '测试装备', itemType: types[i], itemPath: 'item/test', grade: 1,
        level: 1, initEnhanceLevel: 0, combat: 10, effectKey: 'equipmentSpecial', effectValue: [1] };
}
table[200] = { ...table[104], combat: 20 };
table[201] = { ...table[104], combat: 30 };
table[202] = { ...table[103], combat: 0 };
/** 装备变化通知次数 */
let notifications = 0;
/** 本轮装备数据 */
const data = new EquipmentData(() => table, () => ++notifications);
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
const restored = new EquipmentData(() => table, () => {});
restored.restore(snapshot);
assert.deepEqual(restored.snapshot(), snapshot);
snapshot.warehouse.length = 0;
assert.deepEqual(restored.warehouse, [201]);
restored.restore(undefined);
assert.deepEqual(restored.snapshot(), { warehouse: [], heroes: {} });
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
const complete = new EquipmentData(() => table, () => {});
for (let i = 0; i < types.length; i++) {
    complete.addItem(100 + i);
}
complete.addItem(104);
complete.equipAll(1);
assert.deepEqual(complete.getSlots(1), [100, 101, 102, 103, 104, 104]);
assert.deepEqual(complete.warehouse, []);
/** 正式装备配置，验证 GM 按配置发放而非固定物品列表 */
const liveTable = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/res/gameConfig/equipmentData.json'), 'utf8'));
/** 正式配置中的装备编号 */
const liveIds = Object.keys(liveTable).map(Number);
/** 批量入库触发的保存及刷新次数 */
let batchNotifications = 0;
/** 批量发放测试数据 */
const batch = new EquipmentData(() => liveTable, () => ++batchNotifications);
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
});
assert.throws(() => invalidBatch.addAllItemsByGm(), /装备编号或类型非法/);
assert.deepEqual(invalidBatch.warehouse, []);
/** GM 预制体序列化节点 */
const gmPrefab = JSON.parse(fs.readFileSync(path.join(__dirname, '../assets/resources/prefab/window/gmWindow.prefab'), 'utf8'));
/** 新按钮必须具有唯一名称以支持 BaseView 自动注册 */
const gmButtons = gmPrefab.filter(node => node.__type__ === 'cc.Node' && node._name === 'btn_3');
assert.equal(gmButtons.length, 1);
assert.equal(gmPrefab[gmButtons[0]._parent.__id__]._name, 'layout_6');
assert.equal(gmButtons[0]._active, true);
console.log('装备数据验证通过：装备交换及存档、GM全部装备入库、重复发放、单次通知、非法配置原子校验和按钮唯一性');
