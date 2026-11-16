/** 验证真实虚拟列表的重绑索引、逐帧节流和数据缩减。 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { cc, VerticalVirtualList } = require('./virtualListTestHelpers.cjs');

test('全量重绑后正反向增量滚动，索引和节点始终一一对应', () => {
    /** 可控帧末回调及固定尺寸的列表节点。 */
    const owner = new cc.Component();
    const scrollNode = new cc.Node('scroll');
    const scroll = scrollNode.addComponent(cc.ScrollView);
    scroll.view = new cc.Node('view');
    scroll.view.addComponent(cc.UITransform).setContentSize(300, 300);
    const content = new cc.Node('content');
    content.addComponent(cc.UITransform).setContentSize(300, 300);
    const template = new cc.Node('item');
    template.addComponent(cc.UITransform).setContentSize(300, 100);
    content.addChild(template);
    /** 实际发生的渲染记录。 */
    let renders = 0;
    const list = new VerticalVirtualList(owner, { scrollView: scroll, contentNode: content, templateNode: template,
        itemStepHeight: 100, paddingTop: 0, itemLocalX: 0, bufferCount: 2,
        initItemNode() {}, renderItem(node, item) { node.item = item; renders++; } });
    list.setDataList(Array.from({ length: 100 }, (_, index) => index));
    for (const rowIndex of [3, 4, 5, 0, 20, 19, 18, 2, 3, 95, 94, 0]) {
        scroll.scrollToOffset(new cc.Vec2(0, rowIndex * 100));
        owner.flush();
        assert.equal(list._dataIndexNodeMap.size, 5);
        for (let index = rowIndex; index < rowIndex + 5; index++) {
            /** 每一条可见数据必须有唯一节点，且节点上的实际渲染一致。 */
            const node = list._dataIndexNodeMap.get(index);
            assert.equal(node.item, index);
            assert.equal(list._nodeDataIndexMap.get(node), index);
        }
        list.setDataList(Array.from({ length: 100 }, (_, index) => index));
    }
    /** 同一帧多次滚动只安排一次刷新，未跨行时不重画。 */
    renders = 0;
    for (const offset of [10, 20, 30]) scroll.scrollToOffset(new cc.Vec2(0, offset));
    assert.equal(owner.callbacks.length, 1);
    owner.flush();
    assert.equal(renders, 0);
    scroll.scrollToOffset(new cc.Vec2(0, 9000));
    owner.flush();
    list.setDataList([700]);
    assert.equal(scroll.getScrollOffset().y, 0);
    assert.equal(list._dataIndexNodeMap.get(0).item, 700);
    assert.equal(list._itemNodePool.filter(node => node.active).length, 1);
    list.setDataList([]);
    owner.flush();
    assert.equal(list._dataIndexNodeMap.size, 0);
    assert.equal(list._itemNodePool.filter(node => node.active).length, 0);
});
