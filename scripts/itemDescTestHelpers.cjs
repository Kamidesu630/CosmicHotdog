/** 提取正式 UI 管理方法，隔离窗口资源及渲染依赖。 */
const { extractClass } = require('./phase0TestHelpers.cjs');

/** 创建使用真实捕获管理逻辑的 Canvas 测试环境。 */
function createDescriptionUI() {
    /** 当前 Canvas 上的捕获回调。 */
    const listeners = new Map();
    /** 用于场景组件查询的 Canvas 类型。 */
    class Canvas {}
    /** 符合全屏 UI 根节点条件的事件入口。 */
    const root = {
        on(type, callback, owner, capture) {
            if (type !== 'touch-start' || capture !== true) throw new Error('描述必须监听 Canvas 捕获阶段');
            listeners.set(owner, callback);
        },
        off(type, callback, owner, capture) {
            if (capture !== true) throw new Error('移除监听必须保持捕获参数一致');
            listeners.delete(owner);
        },
    };
    /** 只返回实际 Canvas，场景根节点不提供触摸监听。 */
    const director = { getScene: () => ({ getComponentsInChildren: type => {
        if (type !== Canvas) throw new Error('必须查询 Canvas');
        return [{ node: root }];
    } }) };
    /** 执行正式单描述、触摸关闭与同手势抑制逻辑。 */
    const Manager = extractClass('assets/script/framework/manager/uiMgr.ts', [
        'showItemDesc', 'releaseItemDesc', 'onItemDescTouchStart',
    ], { Canvas, director, Node: { EventType: { TOUCH_START: 'touch-start' } } });
    /** 本次测试使用的 UI 管理器。 */
    const manager = new Manager();
    manager._itemDesc = null;
    manager._itemDescTouchRoots = [];
    manager._itemDescDismissTouches = new WeakMap();
    return {
        manager,
        listeners,
        touchStart(touch = {}) {
            /** 同一手势的按下与抬起共用触摸对象。 */
            const event = { touch, propagationStopped: false };
            for (const [owner, callback] of [...listeners]) callback.call(owner, event);
            return event;
        },
    };
}

module.exports = { createDescriptionUI };
