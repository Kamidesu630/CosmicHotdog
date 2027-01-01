/** 测试入口、行为断言及正式方法提取 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 使用实际展示方法收集图标数据，隔离引擎绘制 */
function displayRewards(mapGold, battleGold, items, equipment = [], isSweep = false) {
    /** 当前结算数据及图标输出 */
    const app = { combatData: { settledMapGoldReward: mapGold, settledBattleGoldReward: battleGold,
        getBattleBackpackItems: () => items, battleEquipment: { getAllInstances: () => equipment }, isSweep },
        directPlayMgr: { isActive: false } };
    /** 本次生成的图标展示数据 */
    const shown = [];
    /** 固定列表结构与布局组件 */
    const node = { active: true, getChildByName() { return this; }, getComponent() { return { updateLayout() {} }; } };
    /** 正式结算窗口展示逻辑 */
    const Window = extractClass('assets/script/game/window/victoryWindow.ts', ['refreshMapReward'], { app, Layout: class {}, GOLD_ITEM_ID: 501 });
    /** 窗口实例仅替换图标绘制 */
    const window = Object.assign(new Window(), { views: { reward: node },
        addRewardItem(list, template, data) { shown.push(data); return data; } });
    window.refreshMapReward();
    return shown;
}

test('无局内拾取只展示通关金币，不生成零金币图标', () => {
    assert.deepEqual(displayRewards(120, 0, []), [{ itemId: 501, count: 120, tagText: '关卡奖励' }]);
});

test('通关与拾取金币分别展示，装备逐件保留强化等级，道具保留数量', () => {
    /** 本局实际带出的金币、装备和道具 */
    const items = [{ itemId: 501, count: 30 }, { itemId: 601, count: 1, enhanceLevel: 2 },
        { itemId: 601, count: 1, enhanceLevel: 2 }, { itemId: 505, count: 3 }];
    assert.deepEqual(displayRewards(120, 30, items), [{ itemId: 501, count: 120, tagText: '关卡奖励' }, ...items]);
});

test('撤离只展示带出物品，无金币拾取时也不显示金币', () => {
    /** 无金币但有装备的撤离背包 */
    const items = [{ itemId: 601, count: 1, enhanceLevel: 1 }];
    assert.deepEqual(displayRewards(0, 0, items), items);
    assert.deepEqual(displayRewards(0, 0, []), []);
    assert.deepEqual(displayRewards(0, 30, [{ itemId: 501, count: 30 }]), [{ itemId: 501, count: 30 }]);
});

test('普通与无尽结算均逐件展示临时装备，正式装备不列入奖励且扫荡不重复展示', () => {
    /** 同编号装备拥有不同随机属性，分别位于局内仓库和穿戴槽。 */
    const equipment = [
        { uid: 1, itemId: 601, enhanceLevel: 2 },
        { uid: 2, itemId: 30041, enhanceLevel: 1, temporary: true, baseValues: [100],
            weaponFeatures: [{ key: 'test', value: 1 }], weaponDamageBonusPercent: 28 },
        { uid: 3, itemId: 30041, enhanceLevel: 1, temporary: true, baseValues: [120],
            weaponFeatures: [{ key: 'test', value: 2 }], weaponDamageBonusPercent: 32 },
    ];
    /** 本局剩余消耗品和材料。 */
    const items = [{ itemId: 20008, count: 2 }, { itemId: 20004, count: 3 }];
    /** 普通与无尽共用结算界面，奖励逐件显示且保留实例属性数据。 */
    const expected = [...items, ...equipment.slice(1).map(item => ({ ...item, count: 1 }))];
    assert.deepEqual(displayRewards(0, 0, items, equipment), expected);
    assert.deepEqual(displayRewards(120, 0, items, equipment), [
        { itemId: 501, count: 120, tagText: '关卡奖励' }, ...expected,
    ]);
    /** 扫荡已带有装备展示快照，不再追加局内实例。 */
    const sweepItems = [...items, { itemId: 30041, count: 1, enhanceLevel: 1 }];
    assert.deepEqual(displayRewards(0, 0, sweepItems, equipment, true), sweepItems);
});

test('胜利结算已暂停时取消传送回调，避免通关与撤离重复结算', () => {
    /** 已进入胜利结算的战斗状态 */
    const app = { combatData: { gameOverReason: '', battlePauseSystem: { hasReason: reason => reason === 'victory' } } };
    /** 正式结算状态判断 */
    const View = extractClass('assets/script/game/gameView.ts', ['isBattleSettlementStarting'], {
        app, GameOverReason: { NONE: '' }, BattlePauseReason: { GAME_OVER: 'over', VICTORY: 'victory' },
    });
    assert.equal(new View().isBattleSettlementStarting(), true);
});

test('广告补发分别刷新两项金币，招财猫通关累计三份，撤离不会补发通关奖励', async () => {
    for (const mapGold of [0, 120, 240]) {
        /** 金币入账与两项图标的最新展示数量 */
        const counts = { gained: 0, battle: 30, map: mapGold };
        /** 广告与地图补发使用的结算数据 */
        const app = { directPlayMgr: { isActive: false }, combatData: { settledBattleGoldReward: 30, settledMapGoldReward: mapGold },
            sdkMgr: { playRewardedVideo: async () => true }, userModel: { addGold: count => counts.gained += count },
            notification: { emit() { if (mapGold > 0) app.combatData.settledMapGoldReward += 120; } } };
        /** 正式广告奖励处理方法 */
        const Window = extractClass('assets/script/game/window/victoryWindow.ts', ['canDoubleReward', 'doubleReward'], { CitySettlement: { ready: true },
            app, GOLD_ITEM_ID: 501, AppEventType: {}, RewardedVideoAdPlacement: { GOLD: 'gold' },
        });
        /** 广告奖励按钮节点 */
        const button = { active: true };
        /** 两项图标按实际生成条件提供，撤离不提供通关图标 */
        const window = Object.assign(new Window(), { isValid: true, _isActionProcessing: false, views: { btnLayout: { getChildByName: () => button } },
            _battleGoldRewardIcon: { setData: data => counts.battle = data.count },
            _mapGoldRewardIcon: mapGold === 0 ? null : { setData(data) {
                counts.map = data.count;
                assert.equal(data.tagText, '关卡奖励');
            } } });
        await window.doubleReward();
        assert.deepEqual(counts, { gained: 30, battle: 60, map: mapGold === 0 ? 0 : mapGold + 120 });
        assert.equal(button.active, false);
        assert.equal(window._isActionProcessing, false);
    }
});
