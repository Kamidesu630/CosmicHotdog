'use strict';
/** 使用正式方法，仅替换引擎、窗口管理及外部通知。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 开发入口涉及的窗口事件。 */
const AppEventType = { GAME_EQUIP_WINDOW: '装备', GAME_TALENT_WINDOW: '训练', GAME_HERO_WINDOW: '角色',
    GAME_TIPS_WINDOW: '锁定', GAME_EQUIP_POP_WINDOW: '装备详情' };

test('开发开关仅在开发构建、普通入口、显式启用时生效', () => {
    for (const DEV of [false, true, undefined, 'true']) for (const enabled of [true, false]) {
        /** 实际应用入口的读取逻辑。 */
        const App = extractClass('assets/script/app.ts', ['developmentAccess'], { DEV, ENABLE_DEVELOPMENT_ACCESS: enabled }, true);
        for (const isActive of [false, true]) {
            /** 直玩不得受普通开发构建开关影响。 */
            const app = Object.assign(new App(), { _directPlayMgr: { isActive } });
            assert.equal(app.developmentAccess, DEV === true && enabled && !isActive);
        }
    }
});

test('零通关下大厅、备战页使用相同门槛，试用不连弹引导也不写引导标记', async () => {
    for (const developmentAccess of [true, false, undefined, 1]) {
        /** 冻结账号进度，确保窗口不得擅自改写。 */
        const opened = [];
        const app = { developmentAccess, userModel: Object.freeze({ highestClearedMapId: 0 }),
            dataConfig: { getTable: readConfig }, uiMgr: {
                async showWindow(event) { opened.push(event); }, showTopWindow(event) { opened.push(event); },
            } };
        /** 使用正式锁定逻辑和首页、备战页入口。 */
        const LobbyPage = extractClass('assets/script/game/window/lobbyPage.ts', ['isLocked'], { app }, true);
        LobbyPage.unlock = { hero: 3, stats: 2 };
        const deps = { app, AppEventType, LobbyPage };
        const Home = extractClass('assets/script/game/window/startWindow.ts',
            ['openShopAttributeWindow', 'openHeroWindow', 'openEquipWindow', 'openIndependentWindow',
                'showFeatureUnlockTip', 'showFeatureTutorials'], deps, true);
        const Prep = extractClass('assets/script/game/window/battlePrepWindow.ts', ['onClickChange'], deps, true);
        const home = Object.assign(new Home(), { consumeOpenActionClick: () => true, page: {} });
        home.openEquipWindow();
        await Promise.resolve();
        home.openHeroWindow();
        await Promise.resolve();
        home.openShopAttributeWindow();
        await Promise.resolve();
        Object.assign(new Prep(), { consumeOpenActionClick: () => true }).onClickChange();
        assert.deepEqual(opened, developmentAccess === true ? ['装备', '角色', '训练', '角色'] : ['装备', '锁定', '锁定', '锁定']);
        if (developmentAccess === true) {
            // 即使正常门槛已满足，也不应以试用名义写引导或加载弹窗。
            app.userModel = Object.freeze({ highestClearedMapId: 3 });
            await home.showFeatureTutorials();
            await home.showFeatureTutorials();
        }
    }
});

test('角色试用可从装备页穿脱已有装备，正式锁定时详情不绑定穿脱', () => {
    /** 真实装备仓库及一件头部装备。 */
    const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
    const rows = readConfig('equipmentData'), growth = readConfig('equipmentGrowthData');
    const itemId = Number(Object.keys(rows).find(id => rows[id].itemType === 'head'));
    const equipment = new EquipmentData(() => rows, () => {}, grade => ({ ...growth[grade], grade }), calculatePower);
    equipment.addItem(itemId);
    const { uid } = equipment.getWarehouseInstances()[0];
    /** 详情请求和动作的模拟节点。 */
    let details;
    const app = { uiMgr: { async showWindow(event, data) { assert.equal(event, '装备详情'); details = data; } } };
    const Heroes = extractClass('assets/script/game/entity/hero/heroDataSystem.ts', ['isHeroUnlocked', 'canDeployHero'], { app }, true);
    app.heroDataSystem = Object.assign(new Heroes(), { _userModel: { heroList: [{ heroId: 2, unlocked: false }] } });
    const Equip = extractClass('assets/script/game/window/equipWindow.ts', ['onItemClick'], { app, AppEventType }, true);
    const Pop = extractClass('assets/script/game/window/equipPopWindow.ts', ['bindEquipmentActions'], { app, Button: {} }, true);
    for (const access of [false, true]) {
        app.developmentAccess = access;
        Object.assign(new Equip(), { _heroId: 2, _isBattle: false, equipment }).onItemClick({ uid });
        assert.equal(details.hideEquip, !access);
        /** 只有穿脱两个按钮需要保留回调。 */
        const buttons = { btn_1: { getComponent: () => ({}) }, btn_2: { getComponent: () => ({}) } };
        const other = { getChildByName() { return this; }, getComponent: () => ({}) };
        const pop = Object.assign(new Pop(), { equipment, _ready: true, closeWindow() {},
            views: { equip: { getChildByName: name => buttons[name] }, main_3: other, decomposeButton: other },
            bindClickEvent(button, action) { button.action = action; } });
        pop.bindEquipmentActions(details);
        if (!access) {
            assert.equal(buttons.btn_1.action, undefined);
            assert.equal(buttons.btn_2.action, undefined);
            continue;
        }
        buttons.btn_1.action();
        assert.equal(equipment.getSlotInstances(2)[0].uid, uid);
        assert.deepEqual(equipment.warehouse, []);
        buttons.btn_2.action();
        assert.equal(equipment.getSlotInstances(2)[0], null);
        assert.deepEqual(equipment.warehouse, [itemId]);
    }
});

test('试用角色可见出战按钮，进阶区不可误领任务或消费碎片', async () => {
    /** 使用正式配置，省略与操作无关的属性展示。 */
    const app = { developmentAccess: true, userModel: { useHeroId: 1 }, dataConfig: { getTable: readConfig },
        heroRuntimeData: { getHeroRuntime: id => readConfig('heroData')[id] } };
    const Heroes = extractClass('assets/script/game/entity/hero/heroDataSystem.ts',
        ['isHeroUnlocked', 'canDeployHero', 'getHeroData'], { app }, true);
    const profile = Object.freeze({ heroId: 2, unlocked: false, outGameLevel: 0, fragmentCount: 100 });
    app.heroDataSystem = Object.assign(new Heroes(), { _userModel: { heroList: [profile] },
        getHeroPreviewAttributes: () => ({ displayAttributes: {} }), getNextHeroStarGrowth: () => ({ fragmentCost: 10 }) });
    /** 以轻量节点接收真实方法的出战、进阶区状态。 */
    const layers = Array.from({ length: 65 }, () => ({ position: { x: 1, y: 1 }, width: 10, setAnchorPoint() {},
        setPosition() {}, setScale() {}, getComponent() { return this; } }));
    const Hero = extractClass('assets/script/game/window/heroWindow.ts',
        ['refreshHeroProfileState', 'refreshAdvanceState', 'onClickAdvanceHero'],
        { app, HERO_MAX_STAR: 5, Sprite: {}, UITransform: {} }, true);
    const win = Object.assign(new Hero(), { heroId: 2, deploy: {}, portrait: { refresh() {} },
        page: { layers, sprite() {}, text(index, value) { layers[index].text = value; } } });
    win.refreshHeroProfileState();
    assert.equal(win.deploy.active, true);
    assert.equal(layers[63].grayscale, true);
    assert.equal(layers[64].text, '试用中');
    await win.onClickAdvanceHero();
    app.userModel.useHeroId = 2;
    win.refreshHeroProfileState();
    assert.equal(win.deploy.active, false);
    assert.equal(profile.unlocked, false);
});
