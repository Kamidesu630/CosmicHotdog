/** 验证通用图标的异步复用、展示数据与预制体绑定 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const test = require('node:test');

/** 项目根目录 */
const root = path.resolve(__dirname, '..');
/** 公共物品预制体 */
const common = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/common/prefab/itemIcon.prefab'), 'utf8'));
/** 装备界面预制体 */
const equipment = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/lobby/ui/equipWindow/prefab/window/equipWindow.prefab'), 'utf8'));

/** 为正式脚本提供独立的节点、资源及配置环境 */
function createContext(objects = common, index = 1) {
    /** 等待测试手动完成的图片请求 */
    const requests = [];
    /** 捕获真实异常日志 */
    const errors = [];
    /** 测试用组件基类 */
    class Component {}
    /** 测试用品质和图标组件 */
    class Sprite { spriteFrame = null; }
    /** 测试用文本组件 */
    class Label { string = ''; }
    /** 测试配置表 */
    const tables = {
        equipmentData: { 101: { itemPath: 'item/equipA', grade: 1 }, 102: { itemPath: 'item/equipB', grade: 5 } },
        dropItemData: { 501: { itemPath: 'item/gold' } },
        consumableData: {},
    };
    /** 测试应用依赖 */
    const app = {
        dataConfig: { getTable: name => tables[name] },
        loadResMgr: { loadAsset: url => new Promise((resolve, reject) => requests.push({ url, resolve, reject })) },
    };
    /** 正式脚本所需引擎接口 */
    const cc = {
        Component, Sprite, Label, SpriteFrame: class {},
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
    /** 正式物品组件 */
    const { ItemIcon } = load('assets/script/game/common/itemIcon.ts', { cc, '../../app': { default: app }, '../../framework/base/baseWindow': baseWindow });
    /** 按预制体结构建立测试节点，组件缺失会立即抛错 */
    function build(nodeIndex) {
        /** 当前序列化节点 */
        const serialized = objects[nodeIndex];
        /** 当前固定组件集合 */
        const components = new Map();
        for (const ref of serialized._components) {
            /** 当前序列化组件类型 */
            const type = objects[ref.__id__].__type__;
            if (type === 'cc.Sprite') components.set(Sprite, new Sprite());
            if (type === 'cc.Label') components.set(Label, new Label());
        }
        return {
            name: serialized._name, active: serialized._active, valid: true,
            children: serialized._children.map(ref => build(ref.__id__)),
            getComponent: type => components.get(type),
        };
    }
    /** 当前测试图标 */
    const icon = new ItemIcon();
    icon.node = build(index);
    icon.initUI();
    return { icon, requests, errors };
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
    assert.equal(icon._countLabel.string, '4');
    assert.equal(icon.views.countText.active, true);
    requests.forEach(request => request.resolve(request.url));
    await flush();
    icon.setData({ itemId: 101 });
    assert.equal(requests.length, 2);
    assert.equal(icon.views.level.active, false);
    assert.equal(icon.views.countText.active, false);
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
    for (const [objects, indices] of [[common, [1]], [equipment, [48, 118, 188, 264, 334, 404]]]) {
        for (const index of indices) {
            assert.equal(objects[index]._components.filter(ref => objects[ref.__id__].__type__ === type).length, 1);
            /** 当前预制体节点对应的图标 */
            const { icon } = createContext(objects, index);
            assert.equal(icon.views.icon.active, false);
            assert.equal(icon.views.countText.active, false);
            icon.setSelected(true);
            assert.equal(icon.views.scele.active, true);
        }
    }
    assert.equal(equipment[623]._name, 'warehouseContent');
    assert.equal(equipment[627].value, 'warehouseItem');
});
