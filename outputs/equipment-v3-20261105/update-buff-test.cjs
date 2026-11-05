/** 旧版预使用测试更新为明确的迁移兼容行为。 */
const fs = require('node:fs');
const file = 'scripts/balanceV2.test.cjs';
let source = fs.readFileSync(file, 'utf8');
const start = source.indexOf("test('v2下场增益重复使用");
const end = source.indexOf("test('v2旧8槽", start);
if (start < 0 || end < 0) throw new Error('旧版增益测试边界不存在');
source = source.slice(0,start) + `test('v3局外不再预使用增益，旧待生效记录按原批次消费且存储失败回滚', () => {
    /** 仅迁移已经在旧版本扣过库存的增益，局外不能再产生新记录。 */
    const app = { combatData: { isBattleFlowActive: false } };
    const User = extractClass('assets/script/model/userModel.ts', ['useBattleBuff', 'consumePendingBattleBuffs'], { app });
    const user = Object.assign(new User(), { _consumableCounts: { 20009: 3 }, _pendingBattleBuffs: [20009], saveToLocalCache() {} });
    assert.equal(user.useBattleBuff(20009), false);
    assert.equal(user._consumableCounts[20009], 3);
    assert.deepEqual(user._pendingBattleBuffs, [20009]);
    user.saveToLocalCache = () => { throw new Error('保存失败'); };
    assert.throws(() => user.consumePendingBattleBuffs([20009]), /保存失败/);
    assert.deepEqual(user._pendingBattleBuffs, [20009]);
    user.saveToLocalCache = () => {};
    user.consumePendingBattleBuffs([20009]);
    assert.deepEqual(user._pendingBattleBuffs, []);
    assert.equal(user._consumableCounts[20009], 3);
});

` + source.slice(end);
fs.writeFileSync(file,source,'utf8');
