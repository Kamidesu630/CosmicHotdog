'use strict';
/** 行为断言与测试入口。 */
const assert = require('node:assert/strict');
const { test } = require('node:test');
/** 正式源码编译和文件读取。 */
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
/** 项目根目录。 */
const root = path.resolve(__dirname, '..');

/** 编译正式模块，仅替换引擎和应用依赖。 */
function loadSource(relative, dependencies = {}) {
    /** 编译后的正式源码。 */
    const code = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    /** 模块导出容器。 */
    const container = { exports: {} };
    new Function('require', 'exports', 'module', code)(name => {
        if (!Object.hasOwn(dependencies, name)) throw new Error(`测试缺少模块依赖: ${name}`);
        return dependencies[name];
    }, container.exports, container);
    return container.exports;
}

/** 引擎向量替身，仅供战斗数据初始化和重置。 */
class Vec3 {
    set() {}
}

/** 创建彼此隔离的战斗、装备与事件环境。 */
function createContext() {
    /** 使用正式静态配置。 */
    const tables = Object.fromEntries(['equipmentData', 'equipmentGrowthData', 'dropItemData'].map(name => [
        name, JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8')),
    ]));
    /** 存档写入次数。 */
    let saves = 0;
    /** 正式装备服务。 */
    const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
    /** 局外装备仓库。 */
    const equipment = new EquipmentData(() => tables.equipmentData, () => saves++,
        grade => tables.equipmentGrowthData[grade],
        attributes => ({ totalPower: Object.values(attributes).reduce((sum, value) => sum + value, 0) }));
    /** 应用依赖替身。 */
    const app = {
        userModel: { equipment, physical: 0, addPhysical(count) { this.physical += count; } },
        dataConfig: { getTable: name => tables[name] },
        commonModel: { gameStatus: true },
        notification: { emit() {} },
    };
    /** 正式战斗数据。 */
    const { CombatData } = loadSource('assets/script/model/combatData.ts', { cc: { Vec3 }, '../app': { default: app } });
    /** 正式暂停管理器。 */
    const pauseModule = loadSource('assets/script/game/battle/systems/battlePauseSystem.ts', {
        '../../../app': { default: app }, '../../../appEventType': { AppEventType: { GAME_START: 'start', GAME_PAUSE: 'pause' } },
    });
    return { app, combat: new CombatData(), equipment, saves: () => saves, ...pauseModule };
}

test('金币固定首格、消耗品叠加、装备逐件暂存且胜利前不入库', () => {
    /** 当前测试会话。 */
    const { combat, equipment, saves } = createContext();
    combat.addBattleBackpackItem(505, 2);
    combat.addBattleEquipment(507, 2);
    combat.addBattleBackpackItem(505, 3);
    assert.equal(equipment.getWarehouseInstances().length, 0);
    assert.equal(saves(), 0);
    assert.deepEqual(combat.getBattleBackpackItems().map(item => [item.itemId, item.count]), [[505, 5], [507, 1], [507, 1]]);
    combat.addBattleGoldGain(7);
    assert.deepEqual(combat.getBattleBackpackItems()[0], { itemId: 501, count: 7 });
    assert.equal(equipment.getItemPower({ itemId: 507, enhanceLevel: 1 }).totalPower > 0, true);
});

test('胜利只发放装备与体力一次，装备批量入库仅写一次存档', () => {
    /** 当前测试会话。 */
    const { combat, equipment, app, saves } = createContext();
    combat.addBattleEquipment(507, 30);
    combat.addBattleBackpackItem(505, 4);
    combat.settleBattleBackpack();
    combat.settleBattleBackpack();
    assert.equal(equipment.getWarehouseInstances().length, 30);
    assert.equal(new Set(equipment.getWarehouseInstances().map(item => item.uid)).size, 30);
    assert.equal(app.userModel.physical, 4);
    assert.equal(saves(), 1);
});

test('背包续关快照隔离，恢复后继续叠加，失败重置不发放', () => {
    /** 当前测试会话。 */
    const first = createContext();
    first.combat.addBattleEquipment(507, 1);
    first.combat.addBattleBackpackItem(505, 2);
    /** 序列化后的续关数据。 */
    const snapshot = JSON.parse(JSON.stringify(first.combat.getBattleBackpackSaveData()));
    /** 恢复的独立战斗会话。 */
    const resumed = createContext();
    resumed.combat.restoreBattleBackpack(snapshot);
    resumed.combat.addBattleBackpackItem(505, 3);
    assert.equal(snapshot[1].count, 2);
    assert.equal(resumed.combat.getBattleBackpackItems()[1].count, 5);
    resumed.combat.resetBattleRuntimeState();
    assert.deepEqual(resumed.combat.getBattleBackpackItems(), []);
    assert.equal(resumed.equipment.getWarehouseInstances().length, 0);
    assert.equal(resumed.app.userModel.physical, 0);
    assert.throws(() => resumed.combat.restoreBattleBackpack([{ itemId: 505, count: -1 }]));
    assert.throws(() => resumed.combat.restoreBattleBackpack([{ itemId: 505, count: 1 }, { itemId: 505, count: 1 }]));
});

test('关闭背包只移除自己的暂停来源，设置暂停仍保留', () => {
    /** 当前测试会话。 */
    const { app, BattlePauseSystem, BattlePauseReason } = createContext();
    /** 正式暂停状态管理器。 */
    const pause = new BattlePauseSystem();
    pause.pause(BattlePauseReason.SETTING);
    pause.pause(BattlePauseReason.BACKPACK);
    pause.resume(BattlePauseReason.BACKPACK);
    assert.equal(app.commonModel.gameStatus, false);
    assert.equal(pause.hasReason(BattlePauseReason.SETTING), true);
    pause.resume(BattlePauseReason.SETTING);
    assert.equal(app.commonModel.gameStatus, true);
});

test('旧续关存档中的经验和回血条目不进入背包及后续存档', () => {
    /** 当前测试会话。 */
    const { combat } = createContext();
    combat.restoreBattleBackpack([
        { itemId: 502, count: 12 },
        { itemId: 503, count: 3 },
        { itemId: 504, count: 4 },
        { itemId: 505, count: 2 },
        { itemId: 507, count: 1, enhanceLevel: 1 },
    ]);
    assert.deepEqual(combat.getBattleBackpackItems().map(item => item.itemId), [505, 507]);
    assert.deepEqual(combat.getBattleBackpackSaveData().map(item => item.itemId), [505, 507]);
});
