/** 文件读取及方法边界替换。 */
const fs = require('node:fs');
/** 本次修改的账号源码。 */
const file = 'assets/script/model/userModel.ts';
let source = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
/** 用下一个方法注释作为精确边界，保留文件其他内容。 */
function replaceMethod(start, end, value) {
    const begin = source.indexOf(start);
    const finish = source.indexOf(end, begin);
    if (begin < 0 || finish < 0) throw new Error('方法边界不存在：' + start);
    source = source.slice(0, begin) + value + '\n\n' + source.slice(finish);
}
replaceMethod('    public useBattleBuff(itemId: number) {', '    /** 成功创建新对局后', `    public useBattleBuff(itemId: number) {
        if (!app.combatData.isBattleFlowActive) return false;
        return app.combatData.useBattleItem(itemId) === 'success';
    }`);
replaceMethod('    public useTreasureMap() {', '    /** 本局快照成功保存后', `    public useTreasureMap() {
        if (!app.combatData.isBattleFlowActive) return false;
        return app.combatData.useBattleItem(TREASURE_MAP_ITEM_ID) === 'success';
    }`);
replaceMethod('    public consumeReviveCoin() {', '    /** 汇总消耗品配置', `    public consumeReviveCoin() {
        return app.combatData.isBattleFlowActive
            ? app.combatData.consumeBattleItem(REVIVE_COIN_ITEM_ID)
            : this.consumeConsumableItem(REVIVE_COIN_ITEM_ID);
    }

    /** 扣除账号已有消耗品，局内新增道具由战斗库存优先处理 */
    public consumeConsumableItem(itemId: number) {
        /** 保存失败时需要恢复的原有数量 */
        const count = this._consumableCounts[itemId];
        if (count === undefined) return false;
        if (count === 1) delete this._consumableCounts[itemId];
        else this._consumableCounts[itemId] = count - 1;
        try { this.saveToLocalCache(); }
        catch (error) { this._consumableCounts[itemId] = count; throw error; }
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
        return true;
    }`);
source = source.replace('return count === undefined ? 0 : count;\n    }\n\n    /** 扣除一枚复活币', 'return (count === undefined ? 0 : count) + (app.combatData.isBattleFlowActive ? app.combatData.getBattlePickupItemCount(REVIVE_COIN_ITEM_ID) : 0);\n    }\n\n    /** 扣除一枚复活币');
source = source.replace('局外预使用增益，不修改当前战斗和旧局存档。', '仅在当前对局使用增益，局外不再预存下场效果。').replace('使用一份宝图，库存和待生效状态在同一份用户快照中保存', '宝图仅能在当前对局使用，立即开启寻宝定位');
fs.writeFileSync(file, source, 'utf8');
