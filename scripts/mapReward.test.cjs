/** 测试入口和断言工具 */
const test = require('node:test');
const assert = require('node:assert/strict');
/** 提取正式结算方法并读取当前配置 */
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');

/** 使用正式发奖与碎片入账方法，记录金币和角色碎片 */
function createSettlement(mapId) {
    /** 当前配置表 */
    const tables = { mapData: readConfig('mapData'), dropItemData: readConfig('dropItemData'),
        consumableData: readConfig('consumableData'), effectData: readConfig('effectData') };
    /** 实际入账记录 */
    const rewards = [];
    /** 双倍部分是否已经领取 */
    let doubled = false;
    /** 真实方法所需应用依赖 */
    const app = {
        dataConfig: { getTable: name => tables[name] },
        directPlayMgr: { isActive: false },
        combatData: { isBattleFlowActive: true, useCityRifle: true, mapId, battleBuffs: [], settledMapGoldReward: 0, battleMode: 'normal', tryDoubleMapReward() {
            if (doubled) return false;
            doubled = true;
            return true;
        } },
        heroDataSystem: { addHeroFragments: (id, count) => rewards.push({ id, count }) },
        itemRuntimeData: { getItemRuntime(id) {
            /** 当前奖励原始配置 */
            const row = { ...tables.dropItemData, ...tables.consumableData }[id];
            return { itemId: id, itemType: row.itemType, effectList: row.itemType === 'fragment' ? []
                : row.effectId.map((effectId, index) => ({ effectKey: tables.effectData[effectId].effectKey, value: row.effectValue[index] })) };
        } },
    };
    /** 正式用户物品入账方法 */
    const User = extractClass('assets/script/model/userModel.ts', ['addConsumableItem'], { app });
    app.userModel = new User();
    app.userModel.addGold = count => rewards.push({ id: 501, count });
    app.userModel.addPhysical = count => rewards.push({ id: 504, count });
    /** 正式关卡基础及双倍发奖方法 */
    const View = extractClass('assets/script/game/gameView.ts', ['isCityBattleActive', 'grantMapReward', 'doubleMapReward'], { app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' } });
    return { app, view: new View(), rewards, map: tables.mapData[mapId] };
}

test('全部当前关卡通关奖励按配置数量入账，碎片无效果列表也能发放', () => {
    for (const mapId of Object.keys(readConfig('mapData'))) {
        /** 当前关卡正式结算对象 */
        const settlement = createSettlement(Number(mapId));
        settlement.view.grantMapReward();
        assert.deepEqual(settlement.rewards, settlement.map.reward.map((id, index) => ({ id, count: settlement.map.rewardNum[index] })));
        assert.equal(settlement.app.combatData.settledMapGoldReward, settlement.rewards.reduce((sum, item) => sum + item.count, 0));
    }
});

test('关卡双倍奖励再次发放金币及碎片，重复领取不会重复入账', () => {
    /** 第一关结算对象 */
    const settlement = createSettlement(1);
    settlement.view.grantMapReward();
    /** 基础奖励记录 */
    const base = settlement.rewards.slice();
    settlement.view.doubleMapReward();
    settlement.view.doubleMapReward();
    assert.deepEqual(settlement.rewards, [...base, ...base]);
});

test('无尽模式不发放普通关卡双倍奖励', () => {
    /** 切换到无尽模式的结算对象 */
    const settlement = createSettlement(1);
    settlement.app.combatData.battleMode = 'endless';
    settlement.view.doubleMapReward();
    assert.deepEqual(settlement.rewards, []);
});

test('第0关结算展示下一关和双倍入口，完整观看广告后金币翻倍', async () => {
    /** 第0关基础结算与实际发奖记录 */
    const settlement = createSettlement(0);
    settlement.view.grantMapReward(false);
    /** 结算按钮、广告请求与奖励图标更新记录 */
    /** 下一关战力标签对应固定combat/num层级。 */
    const combatLabel = { string: '', color: null };
    const buttons = { btn_1: { active: false, getChildByName() { return { getChildByName: () => ({ getComponent: () => combatLabel }) }; } },
        btn_2: { active: false, getChildByName() { return {}; } } };
    const placements = [];
    const iconUpdates = [];
    Object.assign(settlement.app, { directPlayMgr: { isActive: false }, commonModel: { battleElapsedSecond: 10 },
        sdkMgr: { trackRewardedVideoAdPlacementShow: placement => placements.push(placement), playRewardedVideo: async () => true },
        notification: { emit: () => settlement.view.doubleMapReward() } });
    settlement.app.combatData.settledBattleGoldReward = 0;
    settlement.app.heroDataSystem.getHeroPower = () => ({ totalPower: 200 });
    /** 执行正式结算窗口显示与广告领奖方法 */
    const Window = extractClass('assets/script/game/window/victoryWindow.ts', [
        'addListener', 'refreshNextLevelButtonState', 'getPlayableNextMapId', 'doubleReward',
    ], { app: settlement.app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, RewardedVideoAdPlacement: { GOLD: 4 },
        Label: class {}, Color: class { constructor(r, g, b, a) { Object.assign(this, { r, g, b, a }); } },
        AppEventType: { GAME_DOUBLE_MAP_REWARD_EVENT: 'double' }, GOLD_ITEM_ID: 501 });
    const window = Object.assign(new Window(), { views: { btnLayout: { getChildByName: name => buttons[name] },
        home: { getChildByName: () => ({ getChildByName: () => ({}) }) } },
        bindClickEvent() {}, updateTime() {}, refreshMapReward() {}, setActionButtonInteractable() {},
        _mapGoldRewardIcon: { setData: data => iconUpdates.push(data) } });
    window.addListener();
    assert.equal(buttons.btn_1.active, true);
    assert.equal(combatLabel.string, '200');
    assert.deepEqual({ ...combatLabel.color }, { r: 255, g: 204, b: 0, a: 255 });
    assert.equal(buttons.btn_2.active, true);
    assert.deepEqual(placements, [4]);
    await window.doubleReward();
    assert.deepEqual(settlement.rewards, [{ id: 501, count: 50 }, { id: 501, count: 50 }]);
    assert.equal(buttons.btn_2.active, false);
    assert.deepEqual(iconUpdates, [{ itemId: 501, count: 100, tagText: '关卡奖励' }]);
});

test('第0关下一关选择第1关，体力不足不切换，战力不足确认后仅进入一次', async () => {
    /** 当前教程结算状态与跳转记录 */
    const events = [];
    /** 捕获战力不足确认框，验证取消与确认的入场边界。 */
    let confirmData;
    const app = { directPlayMgr: { isActive: false }, combatData: { mapId: 0, battleMode: 'normal' },
        userModel: { useHeroId: 1, physical: { physical: 14 } }, dataConfig: { getTable: () => readConfig('mapData') },
        heroDataSystem: { getHeroPower: () => ({ totalPower: 199 }) },
        uiMgr: { showTopWindow: () => events.push('体力不足'), showUniqueWindow: async (event, data) => { confirmData = data; } },
        notification: { emit: event => events.push(event) } };
    /** 正式下一关按钮方法 */
    const Window = extractClass('assets/script/game/window/victoryWindow.ts', ['getPlayableNextMapId', 'nextLevel', 'enterNextLevel'], {
        app, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' }, AppEventType: { GAME_RESTART_EVENT: 'restart' }, TipsPopUpConfirmType: { NORMAL: 0 },
    });
    const window = Object.assign(new Window(), { setActionButtonInteractable() {}, closeSelf: () => events.push('关闭结算') });
    assert.equal(window.getPlayableNextMapId(), 1);
    await window.nextLevel();
    assert.equal(app.combatData.mapId, 0);
    assert.deepEqual(events, ['体力不足']);
    app.userModel.physical.physical = 15;
    await window.nextLevel();
    assert.match(confirmData.content, /<color=#FF0000>战力低于关卡推荐值<\/color>/);
    assert.equal(app.combatData.mapId, 0);
    await confirmData.onCancel();
    assert.deepEqual(events, ['体力不足']);
    assert.equal(app.userModel.physical.physical, 15);
    await confirmData.onConfirm();
    await confirmData.onConfirm();
    assert.equal(app.combatData.mapId, 1);
    assert.deepEqual(events, ['体力不足', '关闭结算', 'restart']);
    assert.equal(app.userModel.physical.physical, 15);
});

test('招财猫仅翻倍基础通关奖励，与广告叠加为三份且不能重复领取', () => {
    /** 城市第一关结算对象及真实基础奖励。 */
    const settlement = createSettlement(1);
    const gold = settlement.map.rewardNum[0];
    settlement.app.combatData.battleBuffs.push(20008);
    settlement.view.grantMapReward();
    assert.deepEqual(settlement.rewards, [{ id: 501, count: gold * 2 }]);
    settlement.view.doubleMapReward();
    settlement.view.doubleMapReward();
    assert.deepEqual(settlement.rewards, [{ id: 501, count: gold * 2 }, { id: 501, count: gold }]);
    assert.equal(settlement.app.combatData.settledMapGoldReward, gold * 3);
});

test('未支持的关卡奖励类型仍明确报错', () => {
    /** 使用不受支持物品类型的结算对象 */
    const settlement = createSettlement(1);
    settlement.app.itemRuntimeData.getItemRuntime = () => ({ itemType: 'heal', effectList: [] });
    assert.throws(() => settlement.view.grantMapReward(), /当前关卡额外奖励类型未支持/);
});
