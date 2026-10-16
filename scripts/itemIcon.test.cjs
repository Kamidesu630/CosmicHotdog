/** 验证通用图标的异步复用、展示数据与预制体绑定 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const test = require('node:test');
/** 使用正式 UI 捕获管理逻辑。 */
const { createDescriptionUI } = require('./itemDescTestHelpers.cjs');

/** 项目根目录 */
const root = path.resolve(__dirname, '..');
/** 公共物品预制体 */
const common = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/common/prefab/itemIcon.prefab'), 'utf8'));
/** 图标与签到共用的描述预制体 */
const descriptionPrefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/common/prefab/itemDesc.prefab'), 'utf8'));
/** 装备界面预制体 */
const equipment = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/lobby/ui/equipWindow/prefab/window/equipWindow.prefab'), 'utf8'));

/** 为正式脚本提供独立的节点、资源及配置环境 */
function createContext(objects = common, index = 1) {
    /** 当前测试的公共 UI 触摸入口。 */
    const descriptionUI = createDescriptionUI();
    /** 等待测试手动完成的图片请求 */
    const requests = [];
    /** 捕获真实异常日志 */
    const errors = [];
    /** 测试用组件基类 */
    class Component {}
    /** 测试用品质和图标组件 */
    class Sprite { spriteFrame = null; }
    /** 测试用文本组件 */
    class Label {
        /** 当前显示的文本 */
        string = '';
        /** 预制体配置的文本行高 */
        lineHeight = 0;
        updateRenderData() {
            this.transform.height = this.baseHeight + (Math.max(1, Math.ceil(this.string.length / 9)) - 1) * 23;
        }
    }
    /** 测试用节点尺寸及名称对齐组件 */
    class UITransform {}
    class Widget { updateAlignment() {} }
    /** 测试配置表 */
    const tables = {
        equipmentData: { 101: { itemPath: 'item/equipA', grade: 1 }, 102: { itemPath: 'item/equipB', grade: 5 } },
        dropItemData: { 501: { itemPath: 'item/gold', name: '勾玉', desc: '通用货币，可用于购买与养成。' } },
        consumableData: { 20001: { itemPath: 'item/fragment', name: '姜世梅碎片', desc: '凝聚姜世梅力量的碎片，可用于角色进阶。' } },
    };
    /** 测试应用依赖 */
    const app = {
        uiMgr: descriptionUI.manager,
        notification: { targetOff() {} },
        dataConfig: { getTable: name => tables[name] },
        loadResMgr: { loadAsset: url => new Promise((resolve, reject) => requests.push({ url, resolve, reject })) },
    };
    /** 正式脚本所需引擎接口 */
    const cc = {
        Component, Sprite, Label, UITransform, Widget,
        Node: { EventType: { TOUCH_END: 'touch-end' } }, SpriteFrame: class {},
        _decorator: { ccclass: () => target => target },
        isValid: node => node.valid,
    };
    /** 使用项目编译器加载正式脚本，复用真实的视图解析逻辑 */
    function load(relative, dependencies) {
        /** 转译后的模块 */
        const module = { exports: {} };
        /** 正式脚本转译结果 */
        const source = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {
            compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
        }).outputText;
        new Function('require', 'module', 'exports', 'console', source)(name => {
            if (!(name in dependencies)) throw new Error(`测试依赖未声明：${name}`);
            return dependencies[name];
        }, module, module.exports, { error: (...args) => errors.push(args) });
        return module.exports;
    }
    /** 正式视图基类 */
    const baseView = load('assets/script/framework/base/baseView.ts', { cc, '../../app': { default: app } });
    /** 正式窗口基类 */
    const baseWindow = load('assets/script/framework/base/baseWindow.ts', { cc, './baseView': baseView });
    /** 正式共用描述组件，测试不替换描述展示逻辑 */
    const description = load('assets/script/game/common/itemDesc.ts', { cc, '../../framework/base/baseWindow': baseWindow, '../../app': { default: app } });
    /** 描述预制体中实际绑定的脚本标识 */
    const descriptionType = descriptionPrefab[1]._components.map(ref => descriptionPrefab[ref.__id__].__type__).find(type => !type.startsWith('cc.'));
    /** 正式物品组件 */
    const { ItemIcon } = load('assets/script/game/common/itemIcon.ts', { cc, '../../app': { default: app }, '../../framework/base/baseWindow': baseWindow, './itemDesc': description });
    /** 按预制体结构建立测试节点，组件缺失会立即抛错 */
    function build(nodeIndex, serializedObjects = objects) {
        /** 当前序列化节点 */
        const serialized = serializedObjects[nodeIndex];
        if (serialized._components === undefined) {
            /** 展开真实的嵌套描述预制体并应用实例名称和显隐覆盖 */
            const info = serializedObjects[serialized._prefab.__id__];
            assert.equal(info.asset.__uuid__, '0e1e8214-e56a-4d83-a9bf-df2ea1bdf2cf');
            /** 当前嵌套描述节点 */
            const node = build(1, descriptionPrefab);
            for (const ref of serializedObjects[info.instance.__id__].propertyOverrides) {
                /** 当前实例的属性覆盖 */
                const override = serializedObjects[ref.__id__];
                if (override.propertyPath[0] === '_name') node.name = override.value;
                if (override.propertyPath[0] === '_active') node.active = override.value;
            }
            return node;
        }
        /** 当前固定组件集合 */
        const components = new Map();
        for (const ref of serialized._components) {
            /** 当前序列化组件类型 */
            const type = serializedObjects[ref.__id__].__type__;
            if (type === 'cc.Sprite') components.set(Sprite, new Sprite());
            if (type === 'cc.Label') components.set(Label, Object.assign(new Label(), { lineHeight: serializedObjects[ref.__id__]._lineHeight }));
            if (type === 'cc.UITransform') components.set(UITransform, Object.assign(new UITransform(), serializedObjects[ref.__id__]._contentSize));
            if (type === 'cc.Widget') components.set(Widget, new Widget());
            if (type === descriptionType) components.set(description.ItemDesc, new description.ItemDesc());
        }
        if (components.has(Label)) {
            components.get(Label).transform = components.get(UITransform);
            components.get(Label).baseHeight = components.get(UITransform).height;
        }
        /** 节点上已绑定的点击事件 */
        const listeners = [];
        /** 已恢复组件绑定的当前节点 */
        const node = {
            name: serialized._name, active: serialized._active, valid: true,
            children: serialized._children.map(ref => build(ref.__id__, serializedObjects)),
            getComponent: type => components.get(type),
            on: (type, callback, owner) => listeners.push(event => callback.call(owner, event)),
            click: (event = { touch: {}, propagationStopped: false }) => {
                descriptionUI.touchStart(event.touch);
                listeners.forEach(callback => callback(event));
            },
            setPosition(x, y, z) { this.position = { x, y, z }; },
        };
        if (components.has(description.ItemDesc)) components.get(description.ItemDesc).node = node;
        return node;
    }
    /** 当前测试图标 */
    function createIcon(initialize = true) {
        /** 使用同一个脚本类，以验证全局单气泡 */
        const icon = new ItemIcon();
        icon.node = build(index);
        if (initialize) icon.initUI();
        return icon;
    }
    return { icon: createIcon(), createIcon, requests, errors, descriptionUI, BaseWindow: baseWindow.BaseWindow };
}

/** 等待正式异步图片更新完成 */
const flush = () => new Promise(resolve => setImmediate(resolve));

test('数量和强化等级按需显示，相同物品不重复请求图片', async () => {
    /** 当前图标与图片请求 */
    const { icon, requests } = createContext();
    icon.setData({ itemId: 101, count: 2, enhanceLevel: 3 });
    icon.setData({ itemId: 101, count: 4, enhanceLevel: 5 });
    assert.equal(requests.length, 2);
    assert.equal(icon._levelLabel.string, 'Lv.5');
    assert.equal(icon._countLabel.string, 'x4');
    assert.equal(icon.views.countText.active, true);
    requests.forEach(request => request.resolve(request.url));
    await flush();
    icon.setData({ itemId: 101 });
    assert.equal(requests.length, 2);
    assert.equal(icon.views.level.active, false);
    assert.equal(icon.views.count.active, false);
    icon.setData({ itemId: 501, count: 10 });
    assert.equal(icon.views.grade.active, false);
    assert.equal(requests.length, 3);
});

test('过期请求、清空和异步销毁不会覆盖当前图标', async () => {
    /** 当前图标与图片请求 */
    const { icon, requests } = createContext();
    icon.setData({ itemId: 101 });
    icon.setData({ itemId: 102 });
    requests.slice(2).forEach(request => request.resolve(request.url));
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, 'item/equipB/spriteFrame');
    requests.slice(0, 2).forEach(request => request.resolve(request.url));
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, 'item/equipB/spriteFrame');
    icon.setData({ itemId: 501 });
    icon.showEmpty();
    requests[4].resolve('旧图片');
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, null);
    assert.equal(icon.views.icon.active, false);
    icon.setData({ itemId: 501 });
    icon.node.valid = false;
    requests[5].resolve('已销毁节点的图片');
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, null);
});

test('非法编号显式报错，资源失败输出错误且允许重试', async () => {
    /** 当前图标、请求及异常日志 */
    const { icon, requests, errors } = createContext();
    assert.throws(() => icon.setData({ itemId: -1 }), /物品编号非法/);
    assert.throws(() => icon.setData({ itemId: 999 }), /物品配置不存在/);
    icon.setData({ itemId: 501 });
    requests[0].reject(new Error('测试加载失败'));
    await flush();
    assert.equal(errors.length, 1);
    assert.match(errors[0][0], /itemId=501/);
    icon.setData({ itemId: 501 });
    requests[1].resolve('重试图片');
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, '重试图片');
});

test('公共预制体和六个装备槽均绑定组件，固定节点可由真实 BaseView 解析', () => {
    /** 序列化脚本组件类型 */
    const type = 'ca13deotS9OBpGDhUyei94y';
    for (const objects of [common, equipment]) {
        /** 从实际脚本绑定查找图标，避免预制体节点增减导致固定下标过期 */
        const indices = objects.filter(object => object.__type__ === type).map(object => object.node.__id__);
        assert.equal(indices.length, objects === common ? 1 : 6);
        for (const index of indices) {
            assert.equal(objects[index]._components.filter(ref => objects[ref.__id__].__type__ === type).length, 1);
            /** 当前预制体节点对应的图标 */
            const { icon } = createContext(objects, index);
            assert.equal(icon.views.icon.active, false);
            assert.equal(icon.views.count.active, false);
            assert.equal(icon.views.itemDesc.active, false);
            icon.setSelected(true);
            assert.equal(icon.views.scele.active, true);
        }
    }
    assert.ok(equipment.some(object => object._name === 'warehouseContent'));
    assert.ok(equipment.some(object => object.value === 'warehouseItem'));
});

test('非装备再次点击隐藏，再次展开不累加高度，切换时保持唯一气泡', () => {
    /** 共用全局显示状态的两个图标 */
    const { icon, createIcon } = createContext();
    /** 用于切换显示的第二个图标 */
    const other = createIcon();
    icon.setData({ itemId: 501 });
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, true);
    assert.equal(icon._description._nameLabel.string, '勾玉');
    assert.equal(icon._description._content.string, '通用货币，可用于购买与养成。');
    assert.equal(icon._description._background.height, 144);
    assert.deepEqual(icon.views.itemDesc.position, { x: 0, y: 50, z: 0 });
    icon.initUI({ itemId: 501 });
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, false);
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, true);
    assert.equal(icon._description._background.height, 144);
    other.setData({ itemId: 20001 });
    other.node.click();
    assert.equal(icon.views.itemDesc.active, false);
    assert.equal(other.views.itemDesc.active, true);
    icon.setData({ itemId: 101 });
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, false);
    assert.equal(other.views.itemDesc.active, false);
});

test('气泡随物品切换、空槽、界面隐藏和销毁关闭，重新点击可再次显示', () => {
    /** 当前测试图标 */
    const { icon } = createContext();
    icon.setData({ itemId: 501 });
    icon.node.click();
    icon.setData({ itemId: 20001 });
    assert.equal(icon.views.itemDesc.active, false);
    icon.node.click();
    assert.equal(icon._description._background.height, 167);
    icon.showEmpty();
    assert.equal(icon.views.itemDesc.active, false);
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, false);
    icon.setData({ itemId: 501 });
    icon.node.click();
    icon.onDisable();
    assert.equal(icon.views.itemDesc.active, false);
    icon.node.click();
    assert.equal(icon._description._background.height, 144);
    icon.onDisable();
    icon.onDestroy();
    assert.equal(icon.views.itemDesc.active, false);
});

test('嵌套图标的描述节点不会抢占宿主窗口的名称和内容绑定', () => {
    /** 共用真实视图解析逻辑的图标与窗口基类 */
    const { icon, BaseWindow } = createContext();
    /** 位于物品图标之后的宿主窗口节点，复现购买弹窗的遍历顺序 */
    const name = { name: 'name', children: [] };
    /** 宿主窗口自己的购买说明节点 */
    const content = { name: 'content', children: [] };
    /** 预注册名称和内容的宿主窗口 */
    const window = new BaseWindow();
    window.views['name'] = null;
    window.views['content'] = null;
    window.node = { children: [icon.node, name, content] };
    window.initUI();
    assert.equal(window.views['name'], name);
    assert.equal(window.views['content'], content);
});

test('任意触摸关闭描述且不阻止传播，下一次图标点击可以重新展开', () => {
    /** 当前图标及公共捕获入口 */
    const { icon, descriptionUI } = createContext();
    icon.setData({ itemId: 501 });
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, true);
    /** 未命中物品的空白触摸 */
    const event = descriptionUI.touchStart();
    assert.equal(event.propagationStopped, false);
    assert.equal(icon.views.itemDesc.active, false);
    assert.equal(descriptionUI.listeners.size, 0);
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, true);
});

test('同编号的新手势可以重新展开，窗口失活时释放捕获监听', () => {
    /** 当前图标和 Canvas 捕获环境 */
    const { icon, descriptionUI } = createContext();
    icon.setData({ itemId: 20001 });
    icon.node.click({ touch: { id: 0 }, propagationStopped: false });
    assert.equal(icon.views.itemDesc.active, true);
    icon.node.click({ touch: { id: 0 }, propagationStopped: false });
    assert.equal(icon.views.itemDesc.active, false);
    assert.equal(descriptionUI.listeners.size, 0);
    icon.node.click({ touch: { id: 0 }, propagationStopped: false });
    assert.equal(icon.views.itemDesc.active, true);
    icon._description.onDisable();
    assert.equal(descriptionUI.listeners.size, 0);
    assert.equal(descriptionUI.manager._itemDesc, null);
});

test('背包重挂节点及商店隐藏模板可先触发失活，初始化后仍正常显示和清理描述', () => {
    /** 允许推迟初始化的真实图标测试环境 */
    const { createIcon, descriptionUI } = createContext();
    /** 尚未执行界面初始化的模板图标 */
    const icon = createIcon(false);
    assert.equal(icon._initialized, false);
    assert.doesNotThrow(() => icon.onDisable());
    assert.doesNotThrow(() => icon.onDisable());
    icon.initUI({ itemId: 20001 });
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, true);
    assert.equal(descriptionUI.listeners.size, 1);
    icon.onDisable();
    assert.equal(icon.views.itemDesc.active, false);
    assert.equal(descriptionUI.listeners.size, 0);
});

test('商店列表可关闭描述，购买详情默认允许，复用时关闭已展开气泡', () => {
    /** 模拟列表和购买详情的独立图标 */
    const { icon, createIcon } = createContext();
    /** 购买确认中的物品图标 */
    const detail = createIcon();
    icon.setData({ itemId: 20001, descriptionEnabled: false });
    icon.node.click();
    assert.equal(icon.views.itemDesc.active, false);
    detail.setData({ itemId: 20001 });
    detail.node.click();
    assert.equal(detail.views.itemDesc.active, true);
    detail.setData({ itemId: 20001, descriptionEnabled: false });
    assert.equal(detail.views.itemDesc.active, false);
    detail.node.click();
    assert.equal(detail.views.itemDesc.active, false);
});
