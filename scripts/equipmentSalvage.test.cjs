/** 测试入口 */
const test = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 正式纯数据模块与配置读取 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 提取正式界面和用户模型方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 正式装备数据类 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 正式事件定义 */
const { AppEventType } = loadSource('assets/script/appEventType.ts');

/** 建立使用正式数据逻辑的用户与保存记录 */
function createUser() {
    /** 当前测试独立使用的装备配置 */
    const table = readConfig('equipmentData');
    /** 正式品质成长配置 */
    const growth = readConfig('equipmentGrowthData');
    /** 每次保存时的金币和装备快照 */
    const saves = [];
    /** 已发送事件 */
    const events = [];
    /** 当前订阅的装备详情刷新回调 */
    const listeners = new Map();
    /** 是否模拟本地保存失败 */
    let failSave = false;
    /** 正式材料费用计算，使用已初始化的配置快照 */
    const MaterialCosts = extractClass('assets/script/cfg/equipmentGrowthData.ts', ['getEnhanceMaterialCosts']);
    /** 与实际强化扣料共用的规则 */
    const materialCosts = Object.assign(new MaterialCosts(), {
        _isReady: true, _materialRules: Object.values(readConfig('equipmentEnhanceMaterialData')),
    });
    /** 当前测试依赖 */
    const app = {
        dataConfig: { getTable: readConfig },
        equipmentGrowthData: materialCosts,
        gameRulesConfig: { salvageMultiplier: readConfig('gameRules')[1].salvageMultiplier,
            salvageUnenhancedMultiplier: readConfig('gameRules')[1].salvageUnenhancedMultiplier },
        notification: {
            on(type, handler, target) { listeners.set(target, { type, handler }); },
            off(type, handler, target) { listeners.delete(target); },
            emit(type) {
                events.push(type);
                for (const [target, listener] of listeners) {
                    if (listener.type === type) listener.handler.call(target);
                }
            },
        },
    };
    /** 直接使用正式用户模型的分解事务 */
    const User = extractClass('assets/script/model/userModel.ts', ['getEquipmentSalvageGold', 'decomposeEquipment'], { app, AppEventType });
    /** 本次测试用户 */
    const user = new User();
    user._gold = 10000;
    user.reportIaaItemChange = () => {};
    user.equipment = new EquipmentData(() => table, () => {
        if (failSave) throw new Error('测试保存失败');
        saves.push({ gold: user._gold, equipment: user.equipment.snapshot() });
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }, grade => ({ ...growth[grade], grade }), calculatePower);
    app.userModel = user;
    return { user, app, table, saves, events, setFailSave(value) { failSave = value; } };
}

test('所有橙色装备按总价值百分之七点五回收，覆盖未强化、强化及实际分解', () => {
    /** 正式用户及装备配置。 */
    const { user, app, table } = createUser();
    /** 强化材料的正式物品价格配置。 */
    const materials = readConfig('consumableData');
    for (const [id, row] of Object.entries(table)) {
        if (row.grade !== 5) continue;
        user.equipment.addItem(Number(id));
        /** 本次待回收的橙色装备实例。 */
        const item = user.equipment.getWarehouseInstances().at(-1);
        assert.equal(user.getEquipmentSalvageGold(item.uid), row.itemType === 'weapon' ? 61875 : 49500);
        /** 实际强化时扣除的勾玉。 */
        let goldSpent = 0;
        /** 目标等级对应的材料折价。 */
        const materialGold = app.equipmentGrowthData.getEnhanceMaterialCosts(row.initEnhanceLevel + 1)
            .reduce((sum, cost) => sum + cost.count * materials[String(cost.itemId)].price, 0);
        assert.equal(user.equipment.enhance(item.uid, 100000000, cost => goldSpent += cost), 'SUCCESS');
        /** 强化装备基础价格、强化勾玉与材料折价统一按百分之七点五结算。 */
        const expected = Math.floor((row.price + goldSpent + materialGold) * 0.075);
        assert.equal(user.getEquipmentSalvageGold(item.uid), expected);
        /** 实际分解前的余额，用于确认发放与报价一致。 */
        const beforeGold = user._gold;
        assert.equal(user.decomposeEquipment(item.uid), expected);
        assert.equal(user._gold, beforeGold + expected);
    }
    for (const [id, row] of Object.entries(table)) {
        if (row.grade === 5) continue;
        user.equipment.addItem(Number(id));
        /** 其他品质仍使用未强化回收配置。 */
        const item = user.equipment.getWarehouseInstances().at(-1);
        assert.equal(user.getEquipmentSalvageGold(item.uid), Math.floor(row.price * app.gameRulesConfig.salvageUnenhancedMultiplier / 100));
    }
});

test('正式规则读取回收百分比，允许小数，缺失或超出百分比范围直接报错', async () => {
    /** 正式规则字段读取与校验方法 */
    const Rules = extractClass('assets/script/game/battle/config/gameRulesConfig.ts', ['ensureInitialized', 'readIntegerRule', 'salvageMultiplier', 'salvageUnenhancedMultiplier'], {
        BATTLE_ENTRY_SLOT_CAPACITY: 6, BATTLE_WEAPON_SLOT_CAPACITY: 5,
    });
    for (const field of ['salvageMultiplier', 'salvageUnenhancedMultiplier']) {
        for (const value of [20, 15, 12.5, 0, 100, undefined, -1, 101, NaN]) {
            /** 本轮规则配置 */
            const table = readConfig('gameRules');
            table['1'][field] = value;
            /** 使用本轮配置的规则实例 */
            const rules = new Rules();
            rules._dataConfig = { getTable: () => table };
            if (Number.isFinite(value) && value >= 0 && value <= 100) {
                await rules.ensureInitialized();
                assert.equal(rules[field], value);
            } else {
                await assert.rejects(rules.ensureInitialized(), /回收百分比非法/);
            }
        }
    }
});

test('一键卸下只处理当前角色，保留实例与等级，统一保存一次，空槽不重复保存', () => {
    /** 测试用户与保存记录 */
    const { user, saves } = createUser();
    user.equipment.addItem(601, 2);
    user.equipment.addItem(617);
    /** 当前角色的头部实例 */
    const head = user.equipment.getWarehouseInstances()[0];
    user.equipment.equip(1, head.uid);
    user.equipment.enhance(head.uid, 100000, () => {});
    user.equipment.equip(2, user.equipment.getWarehouseInstances()[0].uid);
    user.equipment.equip(1, user.equipment.getWarehouseInstances()[0].uid);
    /** 卸下前的当前角色实例 */
    const equipped = user.equipment.getSlotInstances(1).filter(item => item !== null);
    /** 卸下前另一角色的完整装备槽 */
    const otherHero = user.equipment.getSlotInstances(2);
    /** 卸下前保存次数 */
    const before = saves.length;
    assert.equal(user.equipment.unequipAll(1), true);
    assert.equal(saves.length, before + 1);
    assert.deepEqual(user.equipment.getSlotInstances(1), Array(6).fill(null));
    assert.deepEqual(user.equipment.getSlotInstances(2), otherHero);
    assert.deepEqual(user.equipment.getWarehouseInstances(), equipped);
    assert.equal(user.equipment.unequipAll(1), false);
    assert.equal(saves.length, before + 1);
});

test('报价不改数据，分解仓库实例与金币一起保存，同配置其他实例保留且不能重复领取', () => {
    /** 本次用户与保存记录 */
    const { user, saves } = createUser();
    user.equipment.addItem(601, 2);
    /** 同配置的两个独立实例 */
    const [item, other] = user.equipment.getWarehouseInstances();
    /** 确认前完整存档 */
    const before = user.equipment.snapshot();
    assert.equal(user.getEquipmentSalvageGold(item.uid), 198);
    assert.deepEqual(user.equipment.snapshot(), before);
    /** 分解前保存次数 */
    const saveCount = saves.length;
    assert.equal(user.decomposeEquipment(item.uid), 198);
    assert.equal(user._gold, 10198);
    assert.equal(saves.length, saveCount + 1);
    assert.equal(saves.at(-1).gold, 10198);
    assert.deepEqual(saves.at(-1).equipment.warehouse, [other]);
    assert.throws(() => user.decomposeEquipment(item.uid), /装备实例不存在/);
    assert.equal(user._gold, 10198);
    /** 重新读取存档后的装备数据 */
    const reloaded = createUser().user.equipment;
    reloaded.restore(saves.at(-1).equipment);
    assert.deepEqual(reloaded.getWarehouseInstances(), [other]);
});

test('累计逐级强化勾玉和材料定价后统一折现，免费初始等级不计费，重载后报价一致', () => {
    /** 本次强化与分解上下文 */
    const { user, app, table } = createUser();
    table['605'].initEnhanceLevel = 3;
    user.equipment.addItem(605);
    /** 本次待强化装备 */
    const item = user.equipment.getWarehouseInstances()[0];
    /** 按真实强化扣费入口累计的勾玉 */
    let goldSpent = 0;
    /** 按真实材料规则累计的材料数量 */
    let materialSpent = 0;
    /** 未强化时仅回收装备基础价格 */
    assert.equal(user.getEquipmentSalvageGold(item.uid), Math.floor(table['605'].price * 0.15));
    while (user.equipment.getInstance(item.uid).enhanceLevel < 8) {
        /** 当前实际强化的目标等级 */
        const targetLevel = user.equipment.getInstance(item.uid).enhanceLevel + 1;
        materialSpent += app.equipmentGrowthData.getEnhanceMaterialCosts(targetLevel).reduce((sum, cost) => sum + cost.count, 0);
        assert.equal(user.equipment.enhance(item.uid, 1000000, cost => goldSpent += cost), 'SUCCESS');
        assert.equal(user.getEquipmentSalvageGold(item.uid), Math.floor((table['605'].price + goldSpent
            + materialSpent * readConfig('consumableData')['20004'].price) * 0.2));
    }
    /** 累计基础价格、强化勾玉和材料价值后的预期回收量 */
    const expected = Math.floor((table['605'].price + goldSpent + materialSpent * readConfig('consumableData')['20004'].price) * 0.2);
    /** 报价前的完整装备快照 */
    const snapshot = user.equipment.snapshot();
    assert.equal(user.getEquipmentSalvageGold(item.uid), expected);
    assert.deepEqual(user.equipment.snapshot(), snapshot);
    /** 重载后的独立用户，沿用相同装备初始等级配置 */
    const reloaded = createUser();
    reloaded.table['605'].initEnhanceLevel = 3;
    reloaded.user.equipment.restore(snapshot);
    assert.equal(reloaded.user.getEquipmentSalvageGold(item.uid), expected);
    assert.equal(user.decomposeEquipment(item.uid), expected);
    assert.equal(user._gold, 10000 + expected);
});

test('分解已穿戴装备清空所属槽位，百分比支持小数和零，非法配置不删除物品', () => {
    /** 本次测试上下文 */
    const { user, app, table, events } = createUser();
    user.equipment.addItem(601);
    /** 待分解装备 */
    const item = user.equipment.getWarehouseInstances()[0];
    user.equipment.equip(2, item.uid);
    table['601'].price = 1001;
    app.gameRulesConfig.salvageUnenhancedMultiplier = 12.5;
    assert.equal(user.getEquipmentSalvageGold(item.uid), 125);
    assert.equal(user.equipment.getSalvageGold(item.uid, 29), 290);
    for (const percent of [-1, 101, NaN]) assert.throws(() => user.equipment.getSalvageGold(item.uid, percent), /比例非法/);
    table['601'].price = -1;
    assert.throws(() => user.decomposeEquipment(item.uid), /价格或比例非法/);
    assert.equal(user.equipment.getSlotInstances(2)[0].uid, item.uid);
    table['601'].price = 1001;
    app.gameRulesConfig.salvageUnenhancedMultiplier = 0;
    events.length = 0;
    assert.equal(user.decomposeEquipment(item.uid), 0);
    assert.equal(user.equipment.getSlotInstances(2)[0], null);
    assert.equal(user._gold, 10000);
    assert.deepEqual(events, [AppEventType.UPDATE_HERO_PROFILE_EVENT]);
});

test('本地保存失败时恢复仓库或已穿戴实例及金币，错误向上传递', () => {
    for (const equipped of [false, true]) {
        /** 本次独立用户及保存故障开关 */
        const { user, setFailSave } = createUser();
        user.equipment.addItem(601, 2);
        /** 待分解实例 */
        const item = user.equipment.getWarehouseInstances()[0];
        if (equipped) user.equipment.equip(1, item.uid);
        /** 分解前存档 */
        const before = user.equipment.snapshot();
        setFailSave(true);
        assert.throws(() => user.decomposeEquipment(item.uid), /测试保存失败/);
        assert.deepEqual(user.equipment.snapshot(), before);
        assert.equal(user._gold, 10000);
    }
});

/** 建立正式详情方法和确认弹窗方法组成的交互测试 */
async function openConfirmation() {
    /** 本次测试上下文 */
    const context = createUser();
    context.user.equipment.addItem(601);
    /** 独立装备编号 */
    const uid = context.user.equipment.getWarehouseInstances()[0].uid;
    /** 当前创建的确认参数 */
    let confirmData;
    /** 弹窗创建次数 */
    let openCount = 0;
    context.app.uiMgr = { async showUniqueWindow(event, data) { openCount++; confirmData = data; return {}; } };
    /** 确认按钮类型 */
    const TipsPopUpConfirmType = { NORMAL: 0, REWARDED_AD: 1 };
    /** 使用正式分解方法的详情页类 */
    const Detail = extractClass('assets/script/game/window/equipPopWindow.ts', ['onDecompose', 'confirmDecompose'], {
        app: context.app, AppEventType, TipsPopUpConfirmType, isValid: node => node.valid,
    });
    /** 当前详情页 */
    const detail = new Detail();
    Object.assign(detail, { _ready: true, _openingDecompose: false, _data: { heroId: 1, uid }, node: { valid: true }, closed: false });
    detail.closeWindow = () => { detail.closed = true; };
    detail.refresh = () => context.user.equipment.getInstance(uid);
    context.app.notification.on(AppEventType.UPDATE_HERO_PROFILE_EVENT, detail.refresh, detail);
    await Promise.all([detail.onDecompose(), detail.onDecompose()]);
    assert.equal(openCount, 1);
    assert.equal(confirmData.title, '确认分解');
    assert.equal(confirmData.salvageGold, 198);
    /** 使用正式确认与取消方法的弹窗类 */
    const Tips = extractClass('assets/script/game/window/tipsPopUpWindow.ts', ['initWindow', 'onClickConfirm', 'onClickCancel', 'onClickClose'], { Label: 'Label', RichText: 'RichText', TipsPopUpConfirmType });
    /** 当前确认弹窗 */
    const tips = new Tips();
    tips.views = {};
    for (const name of ['titleTxt', 'content', 'content_2', 'txt_2', 'btn_2', 'btn_3', 'tips']) tips.views[name] = { getComponent() { return this; } };
    tips.closeSelf = () => {};
    tips._data = confirmData;
    tips._isActionProcessing = false;
    tips.initWindow(confirmData);
    assert.equal(tips.views.content.active, false);
    assert.equal(tips.views.content_2.active, true);
    assert.equal(tips.views.txt_2.string, 'x198');
    return { ...context, tips, detail, uid };
}

test('确认前不删除，取消或关闭不回收，关闭动画期间确认不会分解', async () => {
    for (const action of ['onClickCancel', 'onClickClose']) {
        /** 当前确认流程 */
        const { user, tips, uid } = await openConfirmation();
        assert.equal(user._gold, 10000);
        assert.equal(user.equipment.getInstance(uid).uid, uid);
        await tips[action]();
        await tips.onClickConfirm();
        assert.equal(user.equipment.getInstance(uid).uid, uid);
        assert.equal(user._gold, 10000);
    }
});

test('确认只分解一次，删除前解除详情刷新监听，原有普通内容模式保留', async () => {
    /** 当前确认流程 */
    const { user, tips, detail, uid } = await openConfirmation();
    await Promise.all([tips.onClickConfirm(), tips.onClickConfirm()]);
    assert.equal(user._gold, 10198);
    assert.throws(() => user.equipment.getInstance(uid), /装备实例不存在/);
    assert.equal(detail.closed, true);
    tips.initWindow({ title: '提示', content: '原有内容', confirmType: 0 });
    assert.equal(tips.views.content.active, true);
    assert.equal(tips.views.content.string, '<b><color=#000000>原有内容</color></b>');
    assert.equal(tips.views.content_2.active, false);
    assert.equal(tips.views.tips.active, false);
});

