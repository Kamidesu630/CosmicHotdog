/** 测试入口、断言及正式管理器测试环境。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { createDescriptionUI } = require('./itemDescTestHelpers.cjs');
/** 提取窗口管理器保留的正式转发入口。 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 可控制完成时机的首次资源请求。 */
function deferred() {
    /** 外部完成和失败入口。 */
    let resolve;
    let reject;
    /** 等待中的资源任务。 */
    const promise = new Promise((done, fail) => { resolve = done; reject = fail; });
    return { promise, resolve, reject };
}

/** 构造挂在窗口下的物品展示请求。 */
function request(ui, name, parent = ui.root) {
    /** 本次来源节点。 */
    const owner = new ui.TestNode(name);
    parent.addChild(owner);
    return { owner, name, desc: name, worldPosition: new ui.Vec3(10, 20, 0) };
}

test('uiMgr 只转发请求和关闭所属描述，保留返回任务及加载错误', async () => {
    /** 正式转发入口与独立管理器。 */
    const Facade = extractClass('assets/script/framework/manager/uiMgr.ts', ['showItemDesc', 'hideItemDesc']);
    const ui = createDescriptionUI();
    const facade = Object.assign(new Facade(), { _itemDescMgr: ui.manager });
    const data = request(ui, 'item');
    assert.equal(await facade.showItemDesc(data), true);
    facade.hideItemDesc(data.owner);
    assert.equal(ui.description.node.active, false);
    assert.equal(ui.listenerCount, 0);
    /** 下层失败时仍返回原任务，不截断错误链。 */
    const failed = Promise.reject(new Error('资源加载失败'));
    facade._itemDescMgr = { showItemDesc: () => failed };
    assert.equal(facade.showItemDesc(data), failed);
    await assert.rejects(failed, /资源加载失败/);
});

test('等待资源期间承载层变化，展示时取得当前容器', async () => {
    /** 等待中的资源与当前承载层回调。 */
    const resource = deferred();
    const ui = createDescriptionUI({ load: () => resource.promise });
    const opening = ui.manager.showItemDesc(request(ui, 'item'));
    /** 模拟场景切换后重新提供承载层。 */
    const nextLayer = new ui.TestNode('nextOverlay');
    nextLayer.components.set(ui.UITransform, new ui.UITransform(nextLayer));
    ui.root.addChild(nextLayer);
    ui.manager._getParent = () => nextLayer;
    resource.resolve({});
    assert.equal(await opening, true);
    assert.equal(ui.description.node.parent, nextLayer);
});

test('加载期间切换物品只展示最后一次请求，共享一次加载和实例', async () => {
    /** 延迟资源、管理器和两个竞争请求。 */
    const resource = deferred();
    const ui = createDescriptionUI({ load: () => resource.promise });
    const first = ui.manager.showItemDesc(request(ui, 'first'));
    const data = request(ui, 'second');
    const second = ui.manager.showItemDesc(data);
    data.worldPosition.set(999, 999, 0);
    resource.resolve({});
    assert.deepEqual(await Promise.all([first, second]), [false, true]);
    assert.equal(ui.loadCount, 1);
    assert.equal(ui.instanceCount, 1);
    assert.equal(ui.description.data.name, 'second');
    assert.equal(ui.description.node.position.x, 10);
    assert.equal(ui.listenerCount, 1);
});

test('首次加载期间触摸、关闭窗口、销毁来源或隐藏来源均取消迟到展示', async () => {
    for (const action of ['touch', 'close', 'destroy', 'inactive']) {
        /** 当前取消场景的资源、窗口及请求。 */
        const resource = deferred();
        const ui = createDescriptionUI({ load: () => resource.promise });
        const window = new ui.TestNode('window');
        ui.root.addChild(window);
        const data = request(ui, action, window);
        const opening = ui.manager.showItemDesc(data);
        if (action === 'touch') assert.equal(ui.touchStart().propagationStopped, false);
        if (action === 'close') ui.manager.hideItemDesc(window);
        if (action === 'destroy') data.owner.destroy();
        if (action === 'inactive') data.owner.active = false;
        resource.resolve({});
        assert.equal(await opening, false);
        assert.equal(ui.description.node.active, false);
        assert.equal(ui.listenerCount, 0);
        assert.equal(ui.manager._itemDescOwner, null);
    }
});

test('加载失败继续抛错并清理监听，后续请求可重新加载', async () => {
    /** 可失败的首次加载和同一物品。 */
    let fail = true;
    const ui = createDescriptionUI({ load: () => fail ? Promise.reject(new Error('资源失败')) : Promise.resolve({}) });
    const data = request(ui, 'item');
    await assert.rejects(ui.manager.showItemDesc(data), /资源失败/);
    assert.equal(ui.listenerCount, 0);
    assert.equal(ui.manager._itemDescOwner, null);
    fail = false;
    assert.equal(await ui.manager.showItemDesc(data), true);
    assert.equal(ui.loadCount, 2);
    assert.equal(ui.instanceCount, 1);
});

test('隐藏仅作用于所属窗口，旧来源销毁不关闭新物品，场景销毁后重新创建', async () => {
    /** 两个不同窗口及各自物品。 */
    const ui = createDescriptionUI();
    const first = request(ui, 'first');
    const second = request(ui, 'second');
    await ui.manager.showItemDesc(first);
    await ui.manager.showItemDesc(second);
    first.owner.destroy();
    ui.manager.hideItemDesc(first.owner);
    assert.equal(ui.description.node.active, true);
    ui.manager.hideItemDesc(ui.root);
    assert.equal(ui.description.node.active, false);
    ui.description.node.destroy();
    assert.equal(await ui.manager.showItemDesc(second), true);
    assert.equal(ui.instanceCount, 2);
    assert.equal(ui.description.node.parent, ui.layer);
});
