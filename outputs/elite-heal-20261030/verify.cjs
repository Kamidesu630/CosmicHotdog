'use strict';
/** 隔离导表输出并执行正式掉落、回血方法。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { extractClass, readConfig } = require('../../scripts/phase0TestHelpers.cjs');
/** 当前正式配置及待验证的导表目录。 */
const root = process.cwd();
const outputPath = path.join(__dirname, 'exported');
fs.mkdirSync(outputPath, { recursive: true });
global.Editor = { Dialog: { info() {}, warn() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
require('../../extensions/excel-to-json-plugin/dist/main.cjs').methods['convert-files']({
    files: ['物品表.xlsx', '怪物表.xlsx'].map(file => path.join(root, '配置表_程序', file)), outputPath, generateTypes: false,
});
for (const name of ['dropItemData', 'dropPoolItemData', 'unitData']) {
    /** 表格导出、程序源配置与游戏资源应完全一致。 */
    const exported = JSON.parse(fs.readFileSync(path.join(outputPath, name + '.json'), 'utf8'));
    const source = JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', name + '.json'), 'utf8'));
    assert.deepEqual(exported, source, name);
    assert.deepEqual(exported, readConfig(name), name);
}
/** 使用当前配置建立正式死亡掉落方法的依赖。 */
const pools = readConfig('dropPoolItemData');
const units = Object.values(readConfig('unitData'));
const items = readConfig('dropItemData');
const app = { combatData: { mapId: 1 }, itemRuntimeData: { getDropPoolRuntime(id) {
    const pool = pools[id];
    return { entryList: pool.itemId.map((itemId, index) => ({ itemId, weight: pool.weight[index], count: pool.count[index] })) };
} } };
const Stats = extractClass('assets/script/game/entity/unit/unitStats.ts', ['buildDropResultList'], {
    app, getEnemyJadeReward: () => 5, Math: { random() { throw new Error('必掉物品不应依赖随机数'); } },
}, true);
for (const unit of units.filter(unit => unit.unitType === 'elites')) {
    /** 每个精英均追加一份回血，既有三个掉落依旧产出。 */
    const drops = Stats.prototype.buildDropResultList.call({ isBossUnit: () => false, unitController: { unitType: 'elites' } }, unit.dropPoolId);
    assert.deepEqual(drops.map(drop => drop.itemId), [501, 502, 506, 507]);
    assert.equal(drops.find(drop => drop.itemId === 507).count, 1);
}
assert.equal(items['503'].effectValue[0], 50);
assert.deepEqual(pools['103'].itemId, [501, 502, 506]);
assert.deepEqual(pools['101'].itemId, [502]);
/** 正式回血公式验证最大生命百分比和生命上限截断。 */
const Effect = extractClass('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', ['applyHealPercent'], {}, true);
const Attribute = extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['heal'], {}, true);
const hero = { maxHealth: 200, _currentHealth: 50, healByHealItemPickup(amount) { Attribute.prototype.heal.call(this, amount); } };
Object.defineProperty(hero, 'currentHp', { get() { return this._currentHealth; }, set(value) { this._currentHealth = value; } });
for (const [before, expected] of [[50, 100], [190, 200]]) {
    hero.currentHp = before;
    Effect.prototype.applyHealPercent.call({ getHeroStats: () => hero }, { value: items['507'].effectValue[0] }, {}, { isHealItemPickup: true });
    assert.equal(hero.currentHp, expected);
}
console.log('配置表与两处JSON一致；全部精英必掉一个25%回血；原有掉落与50%回血保留；回血量及上限验证通过。');
