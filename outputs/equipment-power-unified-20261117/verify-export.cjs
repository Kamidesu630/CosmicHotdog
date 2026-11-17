/** 验证源表实际导出，保留所有原有配置与顺序 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 独立验证输出目录 */
const target = path.resolve('outputs/equipment-power-unified-20261117/exported');
fs.mkdirSync(target, { recursive: true });
global.Editor = { Dialog: { info() {}, warn: console.warn, error(title, message) { throw new Error(title + ':' + message); } } };
require('../../extensions/excel-to-json-plugin/dist/main.cjs').methods['convert-files']({files:[path.resolve('配置表_程序/物品表.xlsx')],outputPath:target,generateTypes:false});
/** 十三项评分权重必须与运行时完全一致 */
const exported = JSON.parse(fs.readFileSync(path.join(target,'combatPowerWeightData.json'),'utf8'));
const runtime = JSON.parse(fs.readFileSync('assets/res/gameConfig/combatPowerWeightData.json','utf8'));
assert.deepEqual(exported, runtime);
assert.deepEqual(exported, JSON.parse(fs.readFileSync('配置表_程序/gameConfig/combatPowerWeightData.json','utf8')));
/** 同一源表中的其他正式配置不应被修改 */
for (const name of ['equipmentData','equipmentSetData','equipmentGrowthData','equipmentEnhanceMaterialData']) {
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(target,name+'.json'),'utf8')),JSON.parse(fs.readFileSync('assets/res/gameConfig/'+name+'.json','utf8')));
}
console.log('十三项权重导出一致，装备、套装、成长和材料配置未被改动。');
