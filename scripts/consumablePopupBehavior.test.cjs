/** 消耗品标签范围与商店装备入场时序回归测试 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 保留正式方法中的父类调用，记录实际开始入场及关闭 */
class PopupBase {
    notifyWindowShowFinished() {}
    showPopUpAnimation() { this.events.push('entrance'); }
    closeImmediately() { this.events.push('closed'); }
}

test('背包使用确认自动显示标签，购买确认仅允许点击显示，关闭后不能补显示', () => {
    /** 正式物品确认窗口方法 */
    const Popup = extractClass('assets/script/game/window/itemPopWindow.ts', ['addListener', 'notifyWindowShowFinished'], {
        Label: class {}, RichText: class {}, ItemIcon: class {},
    });
    Object.setPrototypeOf(Popup.prototype, PopupBase.prototype);
    for (const autoShowDescription of [undefined, false, true]) {
        /** 自动标签调用次数与图标实际初始化数据 */
        let shown = 0;
        let iconData;
        /** 真实窗口结构所需的图标接口 */
        const icon = { initUI(data) { iconData = data; }, showDescription() { shown++; } };
        /** 固定弹窗节点及组件 */
        const views = { item: { getComponent: () => icon } };
        for (const name of ['titleTxt', 'content', 'close', 'touch', 'btn_1', 'btn_2']) {
            views[name] = { getComponent: () => ({}), getChildByName: () => ({}) };
        }
        /** 当前正式弹窗 */
        const popup = Object.assign(new Popup(), { views, _handled: false, bindClickEvent() {} });
        popup.addListener({ itemId: 20012, name: '传送符箓', quantity: 1, autoShowDescription });
        assert.equal(iconData.descriptionEnabled, true);
        popup.notifyWindowShowFinished();
        assert.equal(shown, autoShowDescription === true ? 1 : 0);
        popup._handled = true;
        popup.notifyWindowShowFinished();
        assert.equal(shown, autoShowDescription === true ? 1 : 0);
    }
});

test('背包中六种可使用消耗品均传入自动标签标记，确认前不消耗道具', () => {
    /** 正式消耗品配置与使用调用记录 */
    const table = require('../assets/res/gameConfig/consumableData.json');
    const calls = [];
    /** 当前确认弹窗参数 */
    let popupData;
    /** 正式点击入口依赖 */
    const app = {
        dataConfig: { getTable: () => table },
        userModel: { useBattleBuff: id => calls.push(id), useTreasureMap: () => calls.push(20006) },
        notification: { emit: () => calls.push(20012) },
        uiMgr: { showUniqueWindow(event, data) { popupData = data; return Promise.resolve({}); } },
    };
    /** 使用实际背包点击方法 */
    const Backpack = extractClass('assets/script/game/window/backpackPopWindow.ts', ['onItemClick'], {
        app, TREASURE_MAP_ITEM_ID: 20006, AppEventType: { GAME_ITEM_POP_WINDOW: 'item', BATTLE_EVACUATE_REQUEST: 'evacuate' },
    });
    for (const itemId of [20006, 20008, 20009, 20010, 20011, 20012]) {
        /** 当前物品图标及背包模式 */
        const icon = {};
        const backpack = Object.assign(new Backpack(), {
            _isHome: itemId !== 20012, _itemDataMap: new Map([[icon, { itemId }]]), closeSelf() {},
        });
        backpack.onItemClick(icon);
        assert.equal(popupData.autoShowDescription, true);
        assert.equal(popupData.itemId, itemId);
    }
    assert.deepEqual(calls, []);
});

/** 使用可控加载任务运行正式装备准备及入场方法 */
function createEquipmentPopup(shop = true) {
    /** 手动完成资源加载 */
    let complete;
    const loading = new Promise(resolve => { complete = resolve; });
    /** 准备与展示事件，顺序必须保持数据先于入场 */
    const events = [];
    /** 正式装备窗口方法与跨帧有效性检查 */
    const Popup = extractClass('assets/script/game/window/equipPopWindow.ts', ['addListener', 'showPopUpAnimation'], {
        isValid: node => node.valid,
    });
    Object.setPrototypeOf(Popup.prototype, PopupBase.prototype);
    /** 节点初始缩放与有效状态 */
    const node = { valid: true, setScale(x, y, z) { this.scale = [x, y, z]; } };
    /** 实际弹窗，异步详情准备在此测试中由加载任务驱动 */
    const popup = Object.assign(new Popup(), {
        node, events, _closing: false, _data: shop ? { onConfirm() {} } : { uid: 1 },
        async initializeDetails() { await loading; events.push('setAndLayoutReady'); },
    });
    popup.addListener(popup._data);
    return { popup, node, events, complete };
}

test('商店装备加载及布局尚未完成时不入场，准备完成后才展示', async () => {
    /** 尚在等待资源的商店装备详情 */
    const session = createEquipmentPopup();
    const showing = session.popup.showPopUpAnimation();
    assert.deepEqual(session.node.scale, [0, 0, 0]);
    assert.deepEqual(session.events, []);
    session.complete();
    await showing;
    assert.deepEqual(session.events, ['setAndLayoutReady', 'entrance']);
});

test('商店装备准备期间关闭或销毁窗口，加载完成不能重新入场', async () => {
    for (const state of ['closed', 'destroyed']) {
        /** 正在异步准备的商店详情 */
        const session = createEquipmentPopup();
        const showing = session.popup.showPopUpAnimation();
        if (state === 'closed') session.popup._closing = true;
        else session.node.valid = false;
        session.complete();
        await showing;
        assert.equal(session.events.includes('entrance'), false);
    }
});

test('非商店装备保留原有入场时机', async () => {
    /** 局外或局内已有装备详情，不改变原有交互 */
    const session = createEquipmentPopup(false);
    await session.popup.showPopUpAnimation();
    assert.deepEqual(session.events, ['entrance']);
    session.complete();
    await session.popup.uiReady;
});
