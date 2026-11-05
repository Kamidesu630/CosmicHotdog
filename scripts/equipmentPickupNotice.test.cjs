/** 正式方法提取与测试断言入口 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 最小装备配置与战力查询依赖 */
const app = { userModel: { equipment: { getRow: id => ({ name: `装备${id}` }), getPower: uid => ({ totalPower: uid * 10 }) } } };
/** 测试中的文本组件标识 */
const Label = class {};
/** 正式面板提交给引擎的缓动序列 */
let tweens;
/** 停止真实目标的模拟缓动，验证提前点击取消弹出回调 */
const Tween = { stopAllByTarget(node) { for (const animation of tweens) if (animation.node === node) animation.stopped = true; } };
/** 保留回调执行时机，让测试主动推进动画 */
function tween(node) {
    /** 当前缓动参数 */
    const animation = { node, stopped: false, to(duration, data, options) { this.duration = duration; this.position = data.position; this.easing = options.easing; return this; }, call(callback) { this.callback = callback; return this; }, start() { tweens.push(this); }, finish() { if (!this.stopped) { node.setPosition(this.position); this.callback(); } } };
    return animation;
}
/** 实际提示队列、倒计时和点击响应方法 */
const NoticeMethods = extractClass('assets/script/game/battle/ui/battleCommon/equipmentPickupNotice.ts', ['enqueue', 'showNext', 'tickCountdown', 'refreshTips', 'closeCurrent'], {
    app, Label, Tween, tween, NOTICE_MOVE_DURATION: 0.3, NOTICE_DISPLAY_SECONDS: 3,
});

/** 构建可观察展示内容与定时回调的面板 */
function createNotice() {
    tweens = [];
    /** 面板方法载体与可见文字 */
    const notice = new NoticeMethods();
    const labels = { name: { string: '' }, power: { string: '' }, tips: { string: '' } };
    Object.assign(notice, {
        _queue: [], _isShowing: false, _isClosing: false,
        _shownPosition: { x: 0, y: -13.065, z: 0 }, _hiddenPosition: { x: 256, y: -13.065, z: 0 },
        node: { active: false }, views: { root: { setPosition(value) { this.position = value; } } },
        _itemIcon: { setData(value) { notice.icon = value; } },
        schedule(callback, interval) { assert.equal(interval, 1); this.timer = callback; },
        unschedule() { this.timer = null; },
    });
    for (const [key, label] of Object.entries(labels)) notice.views[key] = { getComponent: () => label };
    return { notice, labels };
}

test('多件装备按队列展示，弹出后倒计时3、2、1、0，收起后才展示下一件', () => {
    /** 两件独立入库的装备 */
    const { notice, labels } = createNotice();
    notice.enqueue([{ uid: 1, itemId: 507, enhanceLevel: 1 }, { uid: 2, itemId: 508, enhanceLevel: 2 }]);
    assert.equal(notice.node.active, true);
    assert.equal(labels.name.string, '装备507');
    assert.equal(labels.power.string, '装备战力10');
    assert.equal(labels.tips.string, '3秒后自动关闭');
    assert.deepEqual(notice.icon, { itemId: 507, enhanceLevel: 1 });
    assert.equal(notice.timer, undefined);
    assert.equal(tweens[0].position.x, 0);
    assert.equal(tweens[0].position.y, -13.065);
    assert.equal(tweens[0].easing, 'quadOut');
    tweens[0].finish();
    notice.tickCountdown();
    assert.equal(labels.tips.string, '2秒后自动关闭');
    notice.tickCountdown();
    assert.equal(labels.tips.string, '1秒后自动关闭');
    notice.tickCountdown();
    assert.equal(labels.tips.string, '0秒后自动关闭');
    assert.equal(notice.timer, null);
    assert.equal(labels.name.string, '装备507');
    assert.equal(tweens[1].position.x, 256);
    assert.equal(tweens[1].position.y, -13.065);
    assert.equal(tweens[1].easing, 'quadOut');
    tweens[1].finish();
    assert.equal(labels.name.string, '装备508');
    assert.equal(labels.power.string, '装备战力20');
    assert.equal(labels.tips.string, '3秒后自动关闭');
});

test('弹出中点击可提前收起，重复点击不跳过下一件，空队列隐藏提示', () => {
    const { notice, labels } = createNotice();
    notice.enqueue([{ uid: 1, itemId: 507, enhanceLevel: 1 }]);
    notice.closeCurrent();
    notice.closeCurrent();
    assert.equal(tweens.length, 2);
    assert.equal(tweens[0].stopped, true);
    tweens[0].finish();
    assert.equal(notice.timer, null);
    notice.enqueue([{ uid: 2, itemId: 508, enhanceLevel: 1 }]);
    assert.equal(labels.name.string, '装备507');
    tweens[1].finish();
    assert.equal(labels.name.string, '装备508');
    notice.closeCurrent();
    tweens[3].finish();
    assert.equal(notice.node.active, false);
    assert.equal(notice._queue.length, 0);
    assert.equal(notice._isShowing, false);
});

test('入库返回每件真实装备实例的副本，提示不会改写仓库数据', () => {
    /** 真实装备新增方法 */
    const EquipmentMethods = extractClass('assets/script/model/equipmentData.ts', ['addItem', 'copyInstance']);
    const equipment = new EquipmentMethods();
    Object.assign(equipment, { _state: { warehouse: [] }, ensureMigrated() {}, getRow() {}, _onChanged() {}, createInstance(itemId) { return { uid: this._state.warehouse.length + 1, itemId, enhanceLevel: 1 }; } });
    const items = equipment.addItem(507, 2);
    assert.deepEqual(items.map(item => item.uid), [1, 2]);
    items[0].enhanceLevel = 99;
    assert.equal(equipment._state.warehouse[0].enhanceLevel, 1);
});
