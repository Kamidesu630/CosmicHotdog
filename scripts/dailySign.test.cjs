/** 测试运行入口 */
const test = require('node:test');
/** 行为断言 */
const assert = require('node:assert/strict');
/** 源码和正式配置读取 */
const { loadSource, readConfig } = require('./combatPowerTestHelpers.cjs');
/** 正式签到数据模型 */
const { DailySignData } = loadSource('assets/script/model/dailySignData.ts');
/** 源码方法提取，避免启动完整引擎 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 文件读取入口 */
const fs = require('node:fs');
/** 项目路径解析 */
const path = require('node:path');

test('每天仅领一次，禁止跳领，漏签保留累计进度，七天结束', () => {
    /** 实际发出的奖励列表 */
    const granted = [];
    /** 使用正式七天奖励表的签到数据 */
    const sign = new DailySignData(() => readConfig('dailySignData'), (itemId, count) => granted.push([itemId, count]));
    /** 受控本地日期 */
    let today = new Date(2026, 9, 15).getTime();
    Object.defineProperty(sign, 'today', { get: () => today });
    assert.equal(sign.getStatus(1), 'claimable');
    assert.equal(sign.claim(2), null);
    for (let day = 1; day <= 7; day++) {
        assert.equal(sign.claim(day).day, day);
        assert.equal(sign.getStatus(day), 'claimed');
        assert.equal(sign.claim(day), null);
        if (day < 7) {
            assert.equal(sign.getStatus(day + 1), 'locked');
            // 第三天前漏签三天，仍然领取累计第三天。
            today += (day === 2 ? 4 : 1) * 86400000;
            assert.equal(sign.getStatus(day + 1), 'claimable');
        }
    }
    today += 86400000;
    assert.equal(sign.getStatus(1), 'claimed');
    assert.equal(sign.claim(7), null);
    assert.deepEqual(granted, [[501, 100], [20005, 1], [501, 600], [40001, 1], [40002, 1], [40003, 1], [20001, 10]]);
});

test('保存时包含本次进度，恢复后防止重领，回拨日期不会额外发奖', () => {
    /** 发奖时保存的签到快照 */
    let saved;
    /** 保存与发奖共用同一条同步链路 */
    const sign = new DailySignData(() => readConfig('dailySignData'), () => { saved = sign.snapshot(); });
    sign.claim(1);
    assert.equal(saved.claimedDays, 1);
    assert.equal(saved.lastClaimDate, sign.today);
    /** 重新登录恢复的签到模型 */
    const restored = new DailySignData(() => readConfig('dailySignData'), () => assert.fail('不能重复发奖'));
    restored.restore(saved);
    assert.equal(restored.claim(1), null);
    assert.equal(restored.claim(2), null);
    Object.defineProperty(restored, 'today', { get: () => saved.lastClaimDate - 86400000 });
    assert.equal(restored.claim(2), null);
    saved.claimedDays = 7;
    assert.equal(restored.snapshot().claimedDays, 1);
    restored.restore(undefined);
    assert.deepEqual(restored.snapshot(), { claimedDays: 0, lastClaimDate: 0 });
});

test('发奖失败明确抛出并恢复领取资格，损坏配置和存档明确报错', () => {
    /** 发奖入口异常的签到模型 */
    const sign = new DailySignData(() => readConfig('dailySignData'), () => { throw new Error('发奖失败'); });
    assert.throws(() => sign.claim(1), /发奖失败/);
    assert.equal(sign.getStatus(1), 'claimable');
    assert.equal(sign.snapshot().claimedDays, 0);
    for (const snapshot of [null, { claimedDays: 8, lastClaimDate: sign.today }, { claimedDays: 1, lastClaimDate: 0 }]) {
        assert.throws(() => sign.restore(snapshot), /签到存档非法/);
    }
    assert.throws(() => sign.claim(8), /签到天数非法/);
    /** 缺少一天的外部配置 */
    const table = readConfig('dailySignData');
    delete table[7];
    assert.throws(() => new DailySignData(() => table, () => {}).claim(1), /签到配置必须为七天/);
});

test('真实用户发奖方法将金币、装备和碎片路由到项目现有入口', () => {
    /** 项目发奖入口调用记录 */
    const grants = [];
    /** 配置及角色碎片入口 */
    const app = { dataConfig: { getTable: readConfig }, heroDataSystem: { addHeroFragments: (...args) => grants.push(['fragment', ...args]) } };
    /** 正式用户模型中的签到发奖方法 */
    const User = extractClass('assets/script/model/userModel.ts', ['grantDailySignReward', 'addConsumableItem'], { app, AppEventType: { UPDATE_HERO_PROFILE_EVENT: 'inventory' } });
    /** 待核验的发奖用户 */
    const user = new User();
    // 纯业务用例隔离异步上传，上传完整性由云存档集成测试验证。
    user.requestItemCloudSave = () => {};
    user._consumableCounts = {};
    user.saveToLocalCache = () => {};
    app.notification = { emit() {} };
    user.addGold = (...args) => grants.push(['gold', ...args]);
    user.equipment = { addItem: (...args) => grants.push(['equipment', ...args]) };
    for (const row of Object.values(readConfig('dailySignData'))) user.grantDailySignReward(row.rewardIds, row.rewardCounts);
    assert.deepEqual(grants, [['gold', 100, '每日签到'], ['gold', 600, '每日签到'], ['equipment', 40001, 1], ['equipment', 40002, 1], ['equipment', 40003, 1], ['fragment', 20001, 10]]);
    assert.equal(user._consumableCounts[20005], 1);
});

test('普通消耗品叠加保存，保存失败回滚数量和购买扣费，旧存档恢复为空库存', () => {
    /** 正式配置及库存刷新通知记录 */
    const events = [];
    /** 本次库存测试的应用依赖 */
    const app = { dataConfig: { getTable: readConfig }, notification: { emit: event => events.push(event) } };
    /** 使用正式发放、购买及外部存档校验方法 */
    const User = extractClass('assets/script/model/userModel.ts', [
        'addConsumableItem', 'purchaseDailyShopGoods', 'cloneConsumableCounts',
    ], { app, AppEventType: { UPDATE_HERO_PROFILE_EVENT: 'inventory', GAME_UPDATE_GOLD: 'gold' } });
    /** 当前测试用户 */
    const user = new User();
    // 纯业务用例隔离异步上传，上传完整性由云存档集成测试验证。
    user.requestItemCloudSave = () => {};
    user._consumableCounts = user.cloneConsumableCounts(undefined);
    user._gold = 1000;
    user.saveToLocalCache = () => {};
    user.addConsumableItem(20003, 2);
    user.addConsumableItem(20003, 3);
    assert.equal(user._consumableCounts[20003], 5);
    assert.deepEqual(events, ['inventory', 'inventory']);
    /** 与用户运行时状态隔离的库存快照 */
    const snapshot = user.cloneConsumableCounts(user._consumableCounts);
    snapshot[20003] = 8;
    assert.equal(user._consumableCounts[20003], 5);
    user.saveToLocalCache = () => { throw new Error('库存保存失败'); };
    assert.throws(() => user.purchaseDailyShopGoods(20003, 2, 100), /库存保存失败/);
    assert.equal(user._gold, 1000);
    assert.equal(user._consumableCounts[20003], 5);
    assert.equal(events.length, 2);
    assert.throws(() => user.addConsumableItem(20003, -1), /发放数据非法/);
    assert.throws(() => user.addConsumableItem(99999, 1), /发放数据非法/);
    for (const data of [null, [], { 20003: -1 }, { 20003: 1.5 }, { invalid: 1 }]) {
        assert.throws(() => user.cloneConsumableCounts(data), /库存存档非法/);
    }
});

test('窗口三态及七天流光动画随领取和跨日正确切换', () => {
    /** 使用真实数据模型的窗口应用依赖 */
    const app = { userModel: { dailySign: new DailySignData(() => readConfig('dailySignData'), () => {}) }, uiMgr: { hideItemDesc() {} } };
    /** 真实窗口刷新方法 */
    const Window = extractClass('assets/script/game/window/dailyCheckInWindow.ts', ['refreshStatus', 'hideTips'], {
        app, Color: { WHITE: '#FFFFFF', BLACK: '#000000' },
    });
    /** 待核验的七天窗口 */
    const window = new Window();
    window._claimableColor = '#FFEB00';
    window._openTips = null;
    window._days = Array.from({ length: 7 }, (_, index) => {
        /** 当前槽位的流光图片和动画播放次数 */
        const image = { spriteFrame: 'lockedLight' };
        const mask = { node: { active: false, getChildByName: () => ({ getComponent: () => image }) },
            plays: 0, stops: 0, play() { this.plays++; }, stop() { this.stops++; } };
        return { isEquipment: index >= 1 && index <= 5,
        button: {}, locked: {}, claimable: {}, claimed: {},
        day: {}, icon: {}, num: {}, check: {}, stats: {}, mask, image };
    });
    window.refreshStatus();
    /** 初始可领取的第一天 */
    const first = window._days[0];
    /** 尚未开启的第二天 */
    const second = window._days[1];
    /** 第七天与普通奖励一致，未开启时不显示流光 */
    const seventh = window._days[6];
    assert.equal(first.mask.node.active, true);
    assert.equal(first.mask.plays, 1);
    assert.equal(second.mask.node.active, false);
    assert.equal(second.mask.plays, 0);
    assert.equal(seventh.mask.node.active, false);
    assert.equal(seventh.image.spriteFrame, 'lockedLight');
    window.refreshStatus();
    assert.equal(first.mask.plays, 1);
    assert.equal(seventh.mask.plays, 0);
    assert.equal(first.claimable.active, true);
    assert.equal(first.button.interactable, true);
    assert.equal(first.stats.string, '待领取');
    assert.equal(first.stats.color, '#000000');
    assert.equal(first.day.color, '#FFEB00');
    assert.equal(second.locked.active, true);
    assert.equal(second.stats.string, '未开启');
    assert.equal(second.stats.color, '#FFFFFF');
    app.userModel.dailySign.claim(1);
    window.refreshStatus();
    assert.equal(first.claimable.active, false);
    assert.equal(first.claimed.active, true);
    assert.equal(first.check.active, true);
    assert.equal(first.button.interactable, true);
    assert.equal(first.stats.string, '已领取');
    assert.equal(first.day.color, '#FFFFFF');
    assert.equal(first.stats.color, '#FFFFFF');
    assert.equal(first.mask.node.active, false);
    assert.equal(first.mask.stops, 1);
    assert.equal(seventh.mask.plays, 0);
    assert.equal(second.button.interactable, true);
    /** 次日本地零点 */
    const tomorrow = app.userModel.dailySign.today + 86400000;
    Object.defineProperty(app.userModel.dailySign, 'today', { get: () => tomorrow });
    window.refreshStatus();
    assert.equal(second.claimable.active, true);
    assert.equal(second.stats.string, '待领取');
    assert.equal(second.mask.node.active, true);
    assert.equal(second.mask.plays, 1);
    app.userModel.dailySign.restore({ claimedDays: 6, lastClaimDate: tomorrow - 86400000 });
    window.refreshStatus();
    assert.equal(seventh.mask.node.active, true);
    assert.equal(seventh.image.spriteFrame, 'lockedLight');
    assert.equal(seventh.mask.plays, 1);
    app.userModel.dailySign.claim(7);
    window.refreshStatus();
    assert.equal(seventh.mask.node.active, false);
    assert.equal(seventh.mask.stops, 1);
});

test('待领取点击发奖，未开启及已领取点击切换共用描述且不打开装备弹窗', async () => {
    /** 共用描述环境。 */
    const ui = require('./itemDescTestHelpers.cjs').createDescriptionUI();
    /** 实际发奖记录 */
    const grants = [];
    /** 打开的窗口和初始化数据 */
    const opened = [];
    /** 正式装备配置 */
    const equipmentTable = readConfig('equipmentData');
    /** 复用正式签到模型的窗口依赖 */
    const app = {
        userModel: {
            dailySign: new DailySignData(() => readConfig('dailySignData'), (...args) => grants.push(args)),
            equipment: { getRow: id => equipmentTable[id] },
        },
        notification: { emit() {} },
        uiMgr: ui.manager,
    };
    app.uiMgr.showUniqueWindow = (event, data) => { opened.push({ event, data }); return Promise.resolve(); };
    /** 实际领取和详情分支 */
    const Window = extractClass('assets/script/game/window/dailyCheckInWindow.ts', ['onClickReward', 'claim', 'hideTips'], {
        app, AppEventType: { GAME_EQUIP_POP_WINDOW: 'detail', GAME_GET_ITEM_WINDOW: 'reward' },
    });
    /** 待核验窗口 */
    const window = new Window();
    window.node = new ui.TestNode('dailyCheckInWindow');
    ui.root.addChild(window.node);
    window._days = app.userModel.dailySign.rewards.map(reward => {
        /** 当前奖励配置及独立定位节点。 */
        const table = reward.rewardIds === 501 ? 'dropItemData' : equipmentTable[reward.rewardIds] !== undefined ? 'equipmentData' : 'consumableData';
        const row = readConfig(table)[reward.rewardIds];
        const node = new ui.TestNode('reward');
        const anchor = new ui.TestNode('anchor');
        window.node.addChild(node);
        node.addChild(anchor);
        anchor.setPosition(reward.day * 30, 75, 0);
        return { description: { name: row.name, desc: row.desc }, button: { node }, descriptionAnchor: anchor };
    });
    window.refreshStatus = () => window.hideTips();
    /** 等待实际描述加载和展示。 */
    const click = async day => { window.onClickReward(day); await new Promise(resolve => setImmediate(resolve)); };
    await click(2);
    assert.equal(ui.description.node.active, true);
    assert.equal(ui.description.data.name, window._days[1].description.name);
    assert.equal(ui.description.node.position.x, 60);
    assert.equal(opened.length, 0);
    assert.equal(grants.length, 0);
    await click(7);
    assert.equal(ui.description.data.name, window._days[6].description.name);
    await click(7);
    assert.equal(ui.description.node.active, false);
    assert.equal(opened.length, 0);
    app.userModel.dailySign.restore({ claimedDays: 1, lastClaimDate: app.userModel.dailySign.today - 86400000 });
    await click(2);
    assert.deepEqual(grants, [[20005, 1]]);
    assert.deepEqual(opened[0], { event: 'reward', data: { items: [{ itemId: 20005, count: 1 }] } });
    await click(2);
    assert.equal(opened.length, 1);
    assert.equal(grants.length, 1);
    assert.equal(ui.description.node.active, true);
    await click(1);
    assert.equal(opened.length, 1);
    assert.equal(ui.description.data.name, window._days[0].description.name);
    window.hideTips();
    assert.equal(ui.description.node.active, false);
    assert.equal(ui.listenerCount, 0);
});

test('描述渲染器按实际换行增高，重复使用不累计高度', () => {
    /** 描述背景和内容尺寸 */
    const background = { height: 119 };
    const contentSize = { height: 28.98 };
    /** 名称文本 */
    const name = { string: '' };
    /** 本次描述实际渲染后的高度 */
    let contentHeight = 28.98;
    /** 富文本由节点激活时的引擎生命周期同步排版 */
    const content = { string: '', lineHeight: 23 };
    /** 通过组件类型区分内容文本和尺寸 */
    class Label {}
    /** 富文本组件类型 */
    class RichText {}
    class UITransform {}
    /** 正式描述初始化与显示方法 */
    const Tips = extractClass('assets/script/game/common/itemDesc.ts', ['addListener', 'show', 'hide'], {
        Label, RichText, UITransform, Node: { EventType: { TOUCH_END: 'touch-end' } },
    });
    /** 当前描述实例 */
    const tips = new Tips();
    tips.node = {
        /** 模拟节点激活时同步更新富文本尺寸 */
        set active(value) { this._active = value; if (value) contentSize.height = contentHeight; },
        get active() { return this._active; },
        getComponent: () => background,
        setScale(x, y, z) { this.scale = { x, y, z }; },
    };
    tips.views = {
        itemDescName: {
            position: { x: 0, y: 75, z: 0 },
            setPosition(x, y, z) { this.position = { x, y, z }; },
            getComponent(type) {
                assert.equal(type, Label);
                return name;
            },
        },
        itemDescContent: { getComponent: type => type === RichText ? content : contentSize },
    };
    tips.addListener({ name: '角色碎片', desc: '三行物品描述' });
    assert.equal(name.string, '角色碎片');
    assert.equal(content.string, '<color=#1D0D27><b>三行物品描述</b></color>');
    assert.equal(tips.node.active, false);
    tips.show();
    assert.equal(tips.node.active, true);
    assert.equal(background.height, 119);
    assert.equal(tips.views.itemDescName.position.y, 75);
    assert.deepEqual(tips.node.scale, { x: 1, y: 1, z: 1 });
    contentHeight = 51.98;
    tips.show();
    assert.equal(background.height, 142);
    assert.equal(tips.views.itemDescName.position.y, 98);
    contentHeight = 74.98;
    tips.show();
    assert.equal(background.height, 165);
    assert.equal(tips.views.itemDescName.position.y, 121);
    // 模拟渲染小数差异和旧展示状态，重新展示仍按基准值计算。
    contentHeight = 75.2;
    background.height = 999;
    tips.views.itemDescName.position.y = 999;
    tips.node.setScale(0.5, 0.5, 1);
    tips.show();
    assert.equal(background.height, 165);
    assert.equal(tips.views.itemDescName.position.y, 121);
    assert.deepEqual(tips.node.scale, { x: 1, y: 1, z: 1 });
    tips.show();
    assert.equal(background.height, 165);
    assert.equal(tips.views.itemDescName.position.y, 121);
    tips.addListener({ name: '勾玉', desc: '单行描述' });
    assert.equal(content.string, '<color=#1D0D27><b>单行描述</b></color>');
    contentHeight = 28.98;
    tips.show();
    assert.equal(background.height, 119);
    assert.equal(tips.views.itemDescName.position.y, 75);
    tips.hide();
    assert.equal(tips.node.active, false);
    tips.addListener({ name: '增益药剂', desc: '攻击提升12.5%，持续30秒，可使用2次。' });
    assert.equal(content.string, '<color=#1D0D27><b>攻击提升<color=#CA5100>12.5%</color>，持续<color=#CA5100>30</color>秒，可使用<color=#CA5100>2</color>次。</b></color>');
});

test('启动页签到红点随领取立即隐藏、次日恢复，七天领完隐藏且不干扰任务红点', () => {
    /** 使用真实签到模型的启动页依赖 */
    const app = {
        userModel: { dailySign: new DailySignData(() => readConfig('dailySignData'), () => {}) },
        taskSystem: { hasClaimableTaskReward: () => true },
    };
    /** 正式红点刷新方法 */
    const Home = extractClass('assets/script/game/window/startWindow.ts', ['refreshDailySignRedPoint', 'refreshTaskRedPoint'], { app });
    /** 启动页实例 */
    const home = new Home();
    /** 独立的任务红点 */
    const taskRed = { active: false };
    home._dailySignRed = { active: false };
    home.page = { layers: { 26: taskRed } };
    home.refreshDailySignRedPoint();
    assert.equal(home._dailySignRed.active, true);
    /** 正式领取方法触发启动页刷新事件 */
    app.notification = { emit: event => { assert.equal(event, 'signChanged'); home.refreshDailySignRedPoint(); } };
    app.uiMgr = { async showUniqueWindow() {} };
    /** 实际签到领取入口 */
    const Window = extractClass('assets/script/game/window/dailyCheckInWindow.ts', ['claim'], {
        app, AppEventType: { UPDATE_DAILY_SIGN_EVENT: 'signChanged', GAME_GET_ITEM_WINDOW: 'reward' },
    });
    /** 待领取的签到窗口 */
    const window = new Window();
    window.refreshStatus = () => {};
    window.claim(1);
    assert.equal(home._dailySignRed.active, false);
    home.refreshTaskRedPoint();
    assert.equal(taskRed.active, true);
    assert.equal(home._dailySignRed.active, false);
    /** 下一个自然日 */
    const tomorrow = app.userModel.dailySign.today + 86400000;
    Object.defineProperty(app.userModel.dailySign, 'today', { get: () => tomorrow });
    home.refreshDailySignRedPoint();
    assert.equal(home._dailySignRed.active, true);
    app.userModel.dailySign.restore({ claimedDays: 7, lastClaimDate: tomorrow - 86400000 });
    home.refreshDailySignRedPoint();
    assert.equal(home._dailySignRed.active, false);
});

test('每次启动首次进入主页有奖励才自动弹出，返回主页不重复弹出', async () => {
    /** 今日领取情况，覆盖待领取、今日已领和七天结束 */
    for (const claimedDays of [0, 1, 7]) {
        /** 主页加载与签到弹窗调用顺序 */
        const calls = [];
        /** 当前用户签到模型 */
        const sign = new DailySignData(() => readConfig('dailySignData'), () => {});
        if (claimedDays > 0) sign.restore({ claimedDays, lastClaimDate: sign.today });
        /** 启动流程依赖，仍执行正式主页初始化方法 */
        const app = {
            userModel: { dailySign: sign }, combatData: {}, battleSaveSystem: { cancelResume() {} },
            uiMgr: {
                showLoadingGameWindow() {}, completeLoadingGameWindow() {},
                showResidenWindow: async event => { calls.push(event); },
                showUniqueWindow: async event => { calls.push(event); },
            },
        };
        /** 正式主页入口 */
        const Game = extractClass('assets/script/game/gameView.ts', ['initHome'], {
            app, BattleMode: { NORMAL: 'normal' },
            AppEventType: { GAME_STARTGAME_WINDOW: 'home', GAME_DAILY_CHECK_IN_WINDOW: 'sign' },
        });
        /** 当前启动实例 */
        const game = new Game();
        game._hasCheckedDailySign = false;
        game.reportHeroPowerChange = () => {};
        game.closeBattleSettingWindow = () => {};
        game.invalidateBattleSettingRequest = () => {};
        game.exitCurrentBattleAndClearObjectPools = async () => {};
        game.preloadStartWindowHeroResources = async () => {};
        game.startHomeWindowWarmup = () => {};
        await game.initHome(true);
        assert.deepEqual(calls, claimedDays === 0 ? ['home', 'sign'] : ['home']);
        await game.initHome();
        assert.equal(calls.filter(event => event === 'sign').length, claimedDays === 0 ? 1 : 0);
    }
});

test('签到预制体保留原名子节点且层级组件匹配，首页入口存在', () => {
    /** 待检查的预制体内容 */
    const prefab = JSON.parse(fs.readFileSync(path.resolve(__dirname,
        '../assets/res/lobby/ui/dailyCheckInWindow/prefab/window/dailyCheckInWindow.prefab'), 'utf8'));
    /** 实际固定节点列表 */
    const nodes = prefab.filter(row => row.__type__ === 'cc.Node');
    for (let day = 1; day <= 7; day++) {
        /** 当前天数的唯一格子节点 */
        const contents = nodes.filter(node => node._name === `content_${day}`);
        assert.equal(contents.length, 1, `content_${day}`);
        /** 格子下保留原名的根容器 */
        const root = contents[0]._children.map(ref => prefab[ref.__id__]).find(node => node._name === 'root');
        /** 当前格子内部节点，按实际层级获取 */
        const children = root._children.map(ref => prefab[ref.__id__]);
        /** 定位节点直接属于按钮，脱离缩放目标。 */
        const anchor = contents[0]._children.map(ref => prefab[ref.__id__]).find(node => node._name === `dailySignDescAnchor_${day}`);
        assert.ok(anchor);
        assert.equal(prefab[anchor._parent.__id__], contents[0]);
        assert.equal(prefab[root._parent.__id__], contents[0]);
        assert.equal(anchor._components.length, 0);
        assert.equal(children.some(node => node._name === anchor._name), false);
        assert.equal(prefab.some(row => row.asset && row.asset.__uuid__ === '0e1e8214-e56a-4d83-a9bf-df2ea1bdf2cf'), false);
        for (const name of ['locked', 'claimable', 'claimed', 'day', 'icon', 'num', 'check', 'stats', 'mask']) {
            assert.equal(children.filter(node => node._name === name).length, 1, `content_${day}/root/${name}`);
        }
        /** 流光独立于三态背景，初始隐藏并使用手动播放的循环动画 */
        const mask = children.find(node => node._name === 'mask');
        const animation = mask._components.map(ref => prefab[ref.__id__]).find(component => component.__type__ === 'cc.Animation');
        assert.equal(prefab[mask._parent.__id__], root);
        assert.equal(mask._active, false);
        assert.equal(animation.playOnLoad, false);
        /** 前六天与第七天分别使用对应尺寸的流光动画 */
        const clipPath = path.resolve(__dirname, `../assets/res/lobby/ui/dailyCheckInWindow/anim/dailyCheckInAnim_${day === 7 ? 2 : 1}.anim`);
        const clip = JSON.parse(fs.readFileSync(clipPath, 'utf8'));
        const meta = JSON.parse(fs.readFileSync(`${clipPath}.meta`, 'utf8'));
        assert.equal(animation._defaultClip.__uuid__, meta.uuid);
        assert.equal(clip[0].wrapMode, 2);
        for (const name of ['day', 'num', 'stats']) {
            /** 文本固定节点 */
            const node = children.find(node => node._name === name);
            assert.ok(node._components.some(ref => prefab[ref.__id__].__type__ === 'cc.Label'));
        }
    }
    /** 新首页中任务与签到的按钮、图标及独立红点 */
    const home = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/lobby/ui/lobbyArt/01_Home.json'), 'utf8'));
    assert.deepEqual(home.layers.slice(24, 27).map(layer => layer.id), ['tile', 'quest', 'dot']);
    assert.deepEqual(home.layers.slice(29, 32).map(layer => layer.id), ['tile', 'calendar', 'dot']);
    /** 首页实际预制体 */
    const start = JSON.parse(fs.readFileSync(path.resolve(__dirname,
        '../assets/res/lobby/ui/startWindow/prefab/window/startWindow.prefab'), 'utf8'));
    assert.equal(start.filter(row => row.__type__ === 'cc.Node' && row._name === 'dailyCheckIn').length, 1);
});
