/** 将已经取消的局外宝图预使用测试改为兼容迁移验证。 */
const fs = require('node:fs');
const file = 'scripts/treasureLocation.test.cjs';
let source = fs.readFileSync(file, 'utf8');
const begin = source.indexOf("test('宝图重复使用正常扣库存");
const finish = source.indexOf("test('横竖屏", begin);
if (begin < 0 || finish < 0) throw new Error('宝图旧测试边界缺失');
source = source.slice(0, begin) + `test('旧宝图批次按原绑定确认，局外不再预使用，保存异常仍回滚原批次', () => {
    /** 只调用正式账号方法，当前不在对局中。 */
    const User = extractClass('assets/script/model/userModel.ts', ['useTreasureMap', 'acknowledgeTreasureMap'], {
        TREASURE_MAP_ITEM_ID: 20006, app: { combatData: { isBattleFlowActive: false } },
    });
    /** 旧存档已扣除过的宝图批次需要保留至新局确认。 */
    const user = Object.assign(new User(), { _consumableCounts: { 20006: 3 }, _pendingTreasureMapToken: 'legacy-token', saveToLocalCache() {} });
    assert.equal(user.useTreasureMap(), false);
    assert.equal(user._consumableCounts[20006], 3);
    user.acknowledgeTreasureMap('another-battle');
    assert.equal(user._pendingTreasureMapToken, 'legacy-token');
    user.saveToLocalCache = () => { throw new Error('保存失败'); };
    assert.throws(() => user.acknowledgeTreasureMap('legacy-token'), /保存失败/);
    assert.equal(user._pendingTreasureMapToken, 'legacy-token');
    user.saveToLocalCache = () => {};
    user.acknowledgeTreasureMap('legacy-token');
    assert.equal(user._pendingTreasureMapToken, '');
    assert.equal(user.useTreasureMap(), false);
    assert.equal(user._consumableCounts[20006], 3);
});

` + source.slice(finish);
fs.writeFileSync(file, source, 'utf8');
