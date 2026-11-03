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
    /** 共用坐标及节点替身，模拟非零父级平移和缩放。 */
    const { UITransform, Vec3, TestNode } = descriptionUI;
    class Widget { updateAlignment() {} }
    /** 测试配置表 */
    const tables = {
        equipmentData: { 101: { itemPath: 'item/equipA', grade: 1, itemType: 'head' }, 102: { itemPath: 'item/equipB', grade: 5, itemType: 'amulet' } },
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
        Component, Sprite, Label, UITransform, Widget, Vec3,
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
    const baseWindow = load('assets/script/framework/base/baseWindow.ts', { cc, './baseView': baseView, '../../app': { default: app } });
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
            /** 展开真实的嵌套预制体并应用实例名称和显隐覆盖 */
            const info = serializedObjects[serialized._prefab.__id__];
            assert.ok(['0e1e8214-e56a-4d83-a9bf-df2ea1bdf2cf', '118e1163-482e-452d-a167-d33409c91774'].includes(info.asset.__uuid__));
            /** 当前嵌套节点 */
            const node = build(1, info.asset.__uuid__ === '118e1163-482e-452d-a167-d33409c91774' ? common : descriptionPrefab);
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
        /** 已恢复组件绑定的当前节点 */
        const node = new TestNode(serialized._name);
        node.getChildByName = name => node.children.find(child => child.name === name);
        node.active = serialized._active;
        node.components = components;
        if (serialized._lpos !== undefined) node.position = new Vec3(serialized._lpos.x, serialized._lpos.y, serialized._lpos.z);
        if (serialized._lscale !== undefined) node.scale = new Vec3(serialized._lscale.x, serialized._lscale.y, serialized._lscale.z);
        if (components.has(UITransform)) {
            components.get(UITransform).node = node;
            components.get(UITransform).anchorY = serializedObjects[serialized._components.find(ref => serializedObjects[ref.__id__].__type__ === 'cc.UITransform').__id__]._anchorPoint.y;
        }
        for (const ref of serialized._children) node.addChild(build(ref.__id__, serializedObjects));
        node.click = async (event = { touch: {}, propagationStopped: false }) => {
            descriptionUI.touchStart(event.touch);
            node.emit('touch-end', event);
            await flush();
        };
        if (components.has(description.ItemDesc)) components.get(description.ItemDesc).node = node;
        return node;
    }
    descriptionUI.setDescriptionFactory(() => {
        /** 真实描述预制体和真实组件，仅由公共 UI 层创建一次。 */
        const node = build(1, descriptionPrefab);
        return { node, component: node.getComponent(description.ItemDesc) };
    });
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

test('关卡奖励标签在普通物品复用及清空后隐藏', () => {
    /** 当前通用物品图标 */
    const { icon } = createContext();
    icon.setData({ itemId: 501, count: 120, tagText: '关卡奖励' });
    assert.equal(icon.views.tag.active, true);
    assert.equal(icon._tagLabel.string, '关卡奖励');
    icon.setData({ itemId: 501, count: 30 });
    assert.equal(icon.views.tag.active, false);
    assert.equal(icon._tagLabel.string, '');
    icon.setData({ itemId: 501, tagText: '关卡奖励' });
    icon.showEmpty();
    assert.equal(icon.views.tag.active, false);
    assert.equal(icon._tagLabel.string, '');
});

test('数量和强化等级按需显示，相同物品不重复请求图片', async () => {
    /** 当前图标与图片请求 */
    const { icon, requests } = createContext();
    icon.setData({ itemId: 101, count: 2, enhanceLevel: 3 });
    icon.setData({ itemId: 101, count: 4, enhanceLevel: 5 });
    assert.equal(requests.length, 4);
    assert.equal(icon._levelLabel.string, 'Lv.5');
    assert.equal(icon._countLabel.string, 'x4');
    assert.equal(icon.views.countText.active, true);
    requests.forEach(request => request.resolve(request.url));
    await flush();
    icon.setData({ itemId: 101 });
    assert.equal(requests.length, 4);
    assert.equal(icon.views.level.active, false);
    assert.equal(icon.views.count.active, false);
    icon.setData({ itemId: 501, count: 10 });
    assert.equal(icon.views.grade.active, false);
    assert.equal(requests.length, 5);
});

test('过期请求、清空和异步销毁不会覆盖当前图标', async () => {
    /** 当前图标与图片请求 */
    const { icon, requests } = createContext();
    icon.setData({ itemId: 101 });
    icon.setData({ itemId: 102 });
    requests.slice(4).forEach(request => request.resolve(request.url));
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, 'item/equipB/spriteFrame');
    assert.equal(icon._typeIcon.spriteFrame, 'icon/icon_item_type_6/spriteFrame');
    assert.equal(icon._typeBackground.spriteFrame, 'icon/bg_item_type_5/spriteFrame');
    requests.slice(0, 4).forEach(request => request.resolve(request.url));
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, 'item/equipB/spriteFrame');
    assert.equal(icon._typeIcon.spriteFrame, 'icon/icon_item_type_6/spriteFrame');
    icon.setData({ itemId: 501 });
    icon.showEmpty();
    requests[8].resolve('旧图片');
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, null);
    assert.equal(icon.views.icon.active, false);
    assert.equal(icon.views.type.active, false);
    assert.equal(icon._typeBackground.spriteFrame, null);
    assert.equal(icon._typeIcon.spriteFrame, null);
    icon.setData({ itemId: 501 });
    icon.node.valid = false;
    requests[9].resolve('已销毁节点的图片');
    await flush();
    assert.equal(icon._iconSprite.spriteFrame, null);
});

test('装备显示部位与品级，覆盖品级后刷新底图，非装备隐藏部位', async () => {
    /** 当前图标和待完成资源请求 */
    const { icon, requests } = createContext();
    icon.setData({ itemId: 101 });
    assert.equal(icon.views.type.active, true);
    requests.forEach(request => request.resolve(request.url));
    await flush();
    assert.equal(icon._typeIcon.spriteFrame, 'icon/icon_item_type_1/spriteFrame');
    assert.equal(icon._typeBackground.spriteFrame, 'icon/bg_item_type_1/spriteFrame');
    icon.setData({ itemId: 101, grade: 3 });
    requests.slice(4).forEach(request => request.resolve(request.url));
    await flush();
    assert.equal(icon._typeBackground.spriteFrame, 'icon/bg_item_type_3/spriteFrame');
    icon.setData({ itemId: 501 });
    assert.equal(icon.views.type.active, false);
    requests[8].resolve(requests[8].url);
    await flush();
    assert.equal(icon._typeIcon.spriteFrame, null);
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

test('公共图标、六个装备槽和仓库模板的固定节点均能由 BaseView 解析', () => {
    /** 序列化图标脚本标识 */
    const type = 'ca13deotS9OBpGDhUyei94y';
    for (const objects of [common, equipment]) {
        /** 根据实际组件绑定定位图标 */
        const indices = objects.filter(object => object.__type__ === type).map(object => object.node.__id__)
            .concat(objects.filter(object => object.__type__ === 'cc.PrefabInfo' && object.asset.__uuid__ === '118e1163-482e-452d-a167-d33409c91774').map(object => object.root.__id__));
        assert.equal(indices.length, objects === common ? 1 : 7);
        for (const index of indices) {
            /** 当前图标与公共描述管理器 */
            const { icon, descriptionUI } = createContext(objects, index);
            assert.equal(icon.views.icon.active, false);
            assert.equal(icon.views.count.active, false);
            assert.equal(icon.views.itemDesc, undefined);
            assert.equal(descriptionUI.instanceCount, 0);
            icon.setSelected(true);
            assert.equal(icon.views.scele.active, true);
        }
        assert.equal(objects.some(object => object.__type__ === 'cc.PrefabInfo' && object.asset && object.asset.__uuid__ === '0e1e8214-e56a-4d83-a9bf-df2ea1bdf2cf'), false);
    }
});

test('物品点击共用唯一描述，重复点击收起，跨物品更新文本且不累加高度', async () => {
    /** 共用同一 UI 管理器的两个物品图标 */
    const { icon, createIcon, descriptionUI } = createContext();
    const other = createIcon();
    icon.setData({ itemId: 501 });
    await icon.node.click();
    assert.equal(descriptionUI.description._nameLabel.string, '勾玉');
    assert.equal(descriptionUI.description._background.height, 144);
    assert.equal(descriptionUI.description.node.parent, descriptionUI.layer);
    assert.deepEqual(descriptionUI.description.node.position, new descriptionUI.Vec3(0, 50, 0));
    await icon.node.click();
    assert.equal(descriptionUI.description.node.active, false);
    await icon.node.click();
    assert.equal(descriptionUI.description.node.active, true);
    other.setData({ itemId: 20001 });
    await other.node.click();
    assert.equal(descriptionUI.description._nameLabel.string, '姜世梅碎片');
    assert.equal(descriptionUI.description._background.height, 167);
    assert.equal(descriptionUI.manager._itemDescOwner, other.node);
    assert.equal(descriptionUI.instanceCount, 1);
    assert.equal(descriptionUI.loadCount, 1);
    icon.setData({ itemId: 101 });
    await icon.node.click();
    assert.equal(descriptionUI.description.node.active, false);
});

test('图标默认顶部和专用锚点均按世界坐标定位，描述不继承按钮缩放', async () => {
    /** 支持真实父级平移和缩放换算的测试环境 */
    const { icon, descriptionUI } = createContext();
    const { TestNode, Vec3 } = descriptionUI;
    /** 模拟滚动蒙版内的图标父容器 */
    const masked = new TestNode('maskedContent');
    masked.position = new Vec3(100, 200, 0);
    masked.scale = new Vec3(0.5, 0.5, 1);
    masked.addChild(icon.node);
    icon.node.position = new Vec3(20, 30, 0);
    descriptionUI.layer.position = new Vec3(10, 20, 0);
    descriptionUI.layer.scale = new Vec3(2, 2, 1);
    icon.setData({ itemId: 20001 });
    await icon.node.click();
    assert.deepEqual(descriptionUI.description.node.position, new Vec3(50, 110, 0));
    assert.equal(descriptionUI.description.node.isChildOf(masked), false);
    /** 独立于按钮动画的特殊界面定位节点 */
    const anchor = new TestNode('descriptionAnchor');
    anchor.position = new Vec3(300, 400, 0);
    icon.setData({ itemId: 20001, descriptionAnchor: anchor });
    descriptionUI.manager.hideItemDesc();
    await icon.node.click();
    assert.deepEqual(descriptionUI.description.node.position, new Vec3(145, 190, 0));
    assert.deepEqual(descriptionUI.description.node.scale, new Vec3(1, 1, 1));
});

test('物品复用、清空、来源销毁和窗口关闭均能清理描述，不依赖 onDisable', async () => {
    /** 当前物品和公共管理器 */
    const { icon, descriptionUI } = createContext();
    icon.setData({ itemId: 501 });
    await icon.node.click();
    icon.setData({ itemId: 20001 });
    assert.equal(descriptionUI.description.node.active, false);
    await icon.node.click();
    icon.showEmpty();
    assert.equal(descriptionUI.description.node.active, false);
    icon.setData({ itemId: 501 });
    await icon.node.click();
    icon.node.destroy();
    assert.equal(descriptionUI.description.node.active, false);
    assert.equal(descriptionUI.listenerCount, 0);
});

test('任意触摸隐藏描述且不拦截事件，同编号新手势可以重新展开', async () => {
    /** 当前物品及 Canvas 捕获入口 */
    const { icon, descriptionUI } = createContext();
    icon.setData({ itemId: 20001 });
    await icon.node.click({ touch: { id: 0 }, propagationStopped: false });
    await icon.node.click({ touch: { id: 0 }, propagationStopped: false });
    assert.equal(descriptionUI.description.node.active, false);
    await icon.node.click({ touch: { id: 0 }, propagationStopped: false });
    assert.equal(descriptionUI.description.node.active, true);
    /** 弹窗外空白触摸仍应继续传播 */
    const event = descriptionUI.touchStart();
    assert.equal(event.propagationStopped, false);
    assert.equal(descriptionUI.description.node.active, false);
    assert.equal(descriptionUI.listenerCount, 0);
});

test('商店列表禁用描述，购买详情默认允许，模板隐藏和改父级无需初始化描述', async () => {
    /** 允许推迟初始化的图标环境 */
    const { icon, createIcon, descriptionUI } = createContext();
    const detail = createIcon(false);
    detail.node.active = false;
    detail.node.active = true;
    detail.initUI({ itemId: 20001 });
    icon.setData({ itemId: 20001, descriptionEnabled: false });
    await icon.node.click();
    assert.equal(descriptionUI.instanceCount, 0);
    await detail.node.click();
    assert.equal(descriptionUI.description.node.active, true);
    detail.setData({ itemId: 20001, descriptionEnabled: false });
    assert.equal(descriptionUI.description.node.active, false);
    await detail.node.click();
    assert.equal(descriptionUI.description.node.active, false);
});
