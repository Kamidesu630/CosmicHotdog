/** 验证背包滚动、图标复用与异步描述展示之间的交互。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');
const { createDescriptionUI } = require('./itemDescTestHelpers.cjs');

test('背包开始滑动关闭旧描述，惯性事件不取消新描述，图标复用仍清理旧内容', async () => {
    /** 使用正式描述管理器的独立界面。 */
    const ui = createDescriptionUI();
    /** 测试中用于查找固定组件的类型。 */
    class ScrollView { static EventType = { SCROLL_BEGAN: 'scroll-began', SCROLLING: 'scrolling' }; }
    class Layout {}
    class ItemIcon {}
    class ComWindowBg {}
    /** 按背包初始化要求提供固定节点和组件。 */
    const backpack = new ui.TestNode('backpack');
    const content = new ui.TestNode('content');
    const icon = new ui.TestNode('item');
    const view = new ui.TestNode('view');
    const windowBg = new ui.TestNode('windowBg');
    ui.root.addChild(backpack);
    backpack.addChild(content);
    content.addChild(icon);
    /** 滚动组件与预制体尺寸。 */
    const scroll = { node: backpack, view, scrollToTop() {} };
    backpack.components.set(ScrollView, scroll);
    content.components.set(ui.UITransform, Object.assign(new ui.UITransform(content), {
        setAnchorPoint() {},
    }));
    view.components.set(ui.UITransform, new ui.UITransform(view));
    icon.components.set(ui.UITransform, Object.assign(new ui.UITransform(icon), {
        contentSize: { width: 100, height: 100 },
    }));
    icon.components.set(ItemIcon, { setData() {} });
    content.components.set(Layout, { paddingLeft: 0, paddingRight: 0, paddingTop: 0, spacingX: 0, spacingY: 0 });
    windowBg.getChildByName = () => ({ addComponent: () => ({ initUI() {} }) });
    /** 背包正式初始化与隐藏描述方法。 */
    const Window = extractClass('assets/script/game/window/backpackPopWindow.ts', ['addListener', 'hideItemDescription'], {
        app: { uiMgr: ui.manager }, ScrollView, Layout, ItemIcon, ComWindowBg,
        Node: class extends ui.TestNode {
            addComponent() { return { setContentSize() {} }; }
        },
        UITransform: ui.UITransform,
    });
    /** 截取正式配置，以模拟虚拟行反复绑定不同数据。 */
    let listConfig;
    const window = Object.assign(new Window(), {
        node: backpack,
        views: { backpack, content, item: icon, windowBg, tips: new ui.TestNode('tips') },
        _itemDataMap: new Map(),
        closeWindow() {},
        initializeBackpackControls() {},
        refreshItems() {},
        createVerticalVirtualList(config) { listConfig = config; return {}; },
    });
    window.addListener({ pauseSystem: {} });
    assert.equal(window.views.tips.active, true);
    /** 已显示描述及其来源请求。 */
    const request = { owner: icon, worldPosition: new ui.Vec3(), name: '消耗品', desc: '物品说明' };
    assert.equal(await ui.manager.showItemDesc(request), true);
    backpack.emit(ScrollView.EventType.SCROLL_BEGAN);
    assert.equal(ui.description.node.active, false);
    for (let cycle = 0; cycle < 4; cycle++) {
        /** 模拟滑动后复用回顶部，再点击消耗品。 */
        listConfig.renderItem(icon.parent, [{ itemId: 20001, count: 1 }]);
        const opening = ui.manager.showItemDesc(request);
        backpack.emit(ScrollView.EventType.SCROLLING);
        assert.equal(await opening, true);
        assert.equal(ui.description.node.active, true);
        /** 同一图标改绑为装备时，旧消耗品描述必须立即收起。 */
        listConfig.renderItem(icon.parent, [{ itemId: 101, enhanceLevel: 1 }]);
        assert.equal(ui.description.node.active, false);
    }
});
