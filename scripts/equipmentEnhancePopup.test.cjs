/** 行为测试入口 */
const test = require('node:test');
/** 行为断言 */
const assert = require('node:assert/strict');
/** 正式预制体读取 */
const fs = require('node:fs');
/** 项目锁定的编译器 */
const ts = require('typescript');
/** 正式配置和装备计算入口 */
const { loadSource, readConfig, calculatePower } = require('./combatPowerTestHelpers.cjs');
/** 提取装备详情真实交互方法 */
const { extractClass } = require('./phase0TestHelpers.cjs');
/** 真实装备服务 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 真实弹窗事件 */
const { AppEventType } = loadSource('assets/script/appEventType.ts');
/** 真实强化预制体 */
const prefab = JSON.parse(fs.readFileSync('assets/res/lobby/ui/equipWindow/prefab/window/equipEnhancePopWindow.prefab', 'utf8'));
/** 弹窗内已挂载的金光特效及资源编号 */
const goldLight = JSON.parse(fs.readFileSync('assets/res/lobby/ui/commonWindow/prefab/particle/goldLight.prefab', 'utf8'));
/** 金光预制体资源标识 */
const goldLightMeta = JSON.parse(fs.readFileSync('assets/res/lobby/ui/commonWindow/prefab/particle/goldLight.prefab.meta', 'utf8'));
/** 标准物品预制体资源标识，节点序号随编辑器保存变化 */
const itemIconMeta = JSON.parse(fs.readFileSync('assets/res/common/prefab/itemIcon.prefab.meta', 'utf8'));

/** 根据真实序列化节点构建最小界面环境，缺失组件直接报错 */
function createPopup() {
    /** 最小节点及组件容器 */
    class Node {
        /** 子节点 */
        children = [];
        /** 节点组件索引 */
        components = new Map();
        /** 节点生命周期状态 */
        isValid = true;
        addChild(child) { child.parent = this; this.children.push(child); }
        getChildByName(name) { return this.children.find(child => child.name === name); }
        getComponent(type) { assert.ok(this.components.has(type), `${this.name} 缺少组件 ${type}`); return this.components.get(type); }
        addComponent(Type) { const component = new Type(); component.node = this; this.components.set(Type, component); return component; }
    }
    /** 窗口基类保留正式预注册节点的填充规则 */
    class BaseWindow {
        /** 预注册视图 */
        views = {};
        initUI() {
            /** 递归填充已预注册的唯一节点 */
            const visit = node => {
                if (this.views[node.name] === null) this.views[node.name] = node;
                for (const child of node.children) visit(child);
            };
            visit(this.node);
        }
        bindClickEvent(node, callback) { node.click = callback.bind(this); }
    }
    /** 通用背景与关闭动作测试入口 */
    class CommonPopupWindow extends BaseWindow {
        async spawnWindowBg(title, path) { this.background = { title, path }; }
        closeWindow() { this.closed = true; }
    }
    /** 物品组件标识 */
    class ItemIcon {}
    /** 递归还原真实预制体，只为嵌套物品预制体提供标准物品组件 */
    function build(index) {
        /** 当前序列化节点 */
        const data = prefab[index];
        /** 当前界面节点 */
        const node = new Node();
        node.name = data._name;
        node.active = data._active;
        /** 当前节点的预制体关联，按资源标识区分内嵌节点 */
        const info = prefab[data._prefab.__id__];
        if (info.asset.__uuid__ !== undefined) {
            /** 内嵌预制体的节点名覆盖 */
            const instance = prefab[info.instance.__id__];
            node.name = instance.propertyOverrides.map(ref => prefab[ref.__id__]).find(override => override.propertyPath[0] === '_name').value;
        }
        if (info.asset.__uuid__ === itemIconMeta.uuid) {
            node.components.set(ItemIcon, { initUI(data) { this.data = data; } });
            /** 标准物品图标内部也有等级节点，防止误绑定外部强化等级栏 */
            const itemLevel = new Node();
            itemLevel.name = 'level';
            node.addChild(itemLevel);
        } else if (info.asset.__uuid__ === goldLightMeta.uuid) {
            assert.ok(goldLight[goldLight[1]._components.find(ref => goldLight[ref.__id__].__type__ === 'cc.Animation').__id__]._defaultClip);
            node.components.set('cc.Animation', { play() { effects.animations++; } });
        } else if (info.asset.__uuid__ === undefined) {
            for (const ref of data._components) {
                /** 当前序列化组件 */
                const component = prefab[ref.__id__];
                if (component.__type__ === 'cc.Animation') {
                    assert.ok(component._defaultClip, `${node.name} 缺少默认动画`);
                    node.components.set(component.__type__, { plays: 0, play() { this.plays++; } });
                } else if (component.__type__ === 'cc.UITransform') {
                    node.components.set(component.__type__, { height: component._contentSize.height });
                } else {
                    node.components.set(component.__type__, { string: component._string, updateLayout() {} });
                }
            }
            for (const child of data._children) node.addChild(build(child.__id__));
        }
        return node;
    }
    /** 属性模板克隆，保留真实预制体的名称和组件类型 */
    function clone(template) {
        /** 当前克隆节点 */
        const node = new Node();
        node.name = template.name;
        for (const [key, component] of template.components) node.components.set(key, { ...component });
        for (const child of template.children) node.addChild(clone(child));
        return node;
    }
    /** 图标请求记录，验证资源路径确实存在 */
    const resources = [];
    /** 金光根节点动画与获得物品音效的触发次数 */
    const effects = { animations: 0, audio: 0 };
    /** 使用正式配置与评分的装备服务 */
    const equipment = new EquipmentData(() => readConfig('equipmentData'), () => {},
        grade => ({ ...readConfig('equipmentGrowthData')[grade], grade }), calculatePower);
    /** 界面依赖 */
    const app = { userModel: { equipment }, audioMgr: { playGetItemClip() { effects.audio++; } }, loadResMgr: { async loadAsset(path, type, bundle) {
        resources.push({ path, bundle });
        assert.equal(type, 'cc.SpriteFrame');
        assert.ok(fs.existsSync(`assets/res/${bundle}/${path.replace('/spriteFrame', '.png')}`), path);
        return path;
    } } };
    /** 转译后的正式弹窗脚本 */
    const source = ts.transpileModule(fs.readFileSync('assets/script/game/window/equipEnhancePopWindow.ts', 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, experimentalDecorators: true },
    }).outputText;
    /** 已声明的引擎与应用依赖 */
    const dependencies = {
        cc: { _decorator: { ccclass: () => Type => Type }, instantiate: clone, isValid: node => node.isValid,
            Animation: 'cc.Animation', Label: 'cc.Label', Layout: 'cc.Layout', Sprite: 'cc.Sprite', SpriteFrame: 'cc.SpriteFrame', UITransform: 'cc.UITransform' },
        '../../app': { default: app }, '../../framework/base/baseWindow': { BaseWindow },
        '../common/itemIcon': { ItemIcon }, './commonPopupWindow': { CommonPopupWindow },
    };
    /** 正式脚本导出容器 */
    const container = { exports: {} };
    new Function('require', 'module', 'exports', source)(name => {
        assert.ok(name in dependencies, name);
        return dependencies[name];
    }, container, container.exports);
    /** 待展示窗口 */
    const popup = new container.exports.EquipEnhancePopWindow();
    popup.node = build(1);
    return { popup, resources, equipment, ItemIcon, effects };
}

test('真实预制体展示多属性、百分比、单件战力及品质，确定按钮关闭', async () => {
    /** 正式装备配置 */
    const rows = Object.entries(readConfig('equipmentData'));
    /** 六种属性覆盖情况 */
    const seen = new Set();
    for (let grade = 1; grade <= 5; grade++) {
        for (const [id, row] of rows.filter(([, row]) => row.grade === grade)) {
            /** 当前独立弹窗 */
            const { popup, resources, equipment, ItemIcon, effects } = createPopup();
            /** 当前装备配置编号 */
            const itemId = Number(id);
            popup.initUI({ itemId, beforeLevel: 1, afterLevel: 2 });
            await Promise.resolve();
            assert.deepEqual(popup.background, { title: null, path: 'prefab/windowEquipBg' });
            assert.equal(popup.node.getChildByName('level').getChildByName('txt_1').getComponent('cc.Label').string, '+1');
            assert.equal(popup.node.getChildByName('level').getChildByName('txt_2').getComponent('cc.Label').string, '+2');
            assert.equal(popup.node.getChildByName('level').getComponent('cc.Animation').plays, 1);
            assert.equal(popup.views.combat.getComponent('cc.Animation').plays, 1);
            assert.equal(popup.views.name.getChildByName('txt').getComponent('cc.Label').string, row.name);
            assert.equal(popup.views.name.getChildByName('txt').getChildByName('grade').getComponent('cc.Sprite').spriteFrame, `icon/img_item_grade_mini_${grade}/spriteFrame`);
            assert.deepEqual(popup.views.item.getChildByName('item').getComponent(ItemIcon).data, { itemId, enhanceLevel: 2 });
            /** 强化前后的正式属性 */
            const before = equipment.getItemAttributes({ itemId, enhanceLevel: 1 });
            /** 强化后正式属性 */
            const after = equipment.getItemAttributes({ itemId, enhanceLevel: 2 });
            /** 实际可见的克隆属性行 */
            const visible = popup.views.main_1.getChildByName('layout').getChildByName('baseAttr').children.filter(node => node.name === 'content_1' && node.active);
            assert.equal(visible.length, after.length);
            for (let index = 0; index < after.length; index++) {
                seen.add(after[index].key);
                /** 当前行的数值显示，百分比按百分点展示 */
                const percent = after[index].key === 'critRate' || after[index].key === 'critDamage';
                /** 格式化后的旧值与新值 */
                const format = value => `${value}${percent ? '%' : ''}`;
                assert.ok(Number.isInteger(before[index].value));
                assert.ok(Number.isInteger(after[index].value));
                assert.ok(Number.isInteger(after[index].value - before[index].value));
                /** 当前行内的指定文本 */
                const label = name => visible[index].getChildByName('mask').getChildByName(name).getComponent('cc.Label').string;
                assert.equal(label('num_1'), format(before[index].value));
                assert.equal(label('num_2'), `${format(after[index].value)}（+${format(after[index].value - before[index].value)}）`);
                assert.equal(visible[index].getComponent('cc.Animation').plays, 1);
            }
            /** 正式评分计算结果 */
            const oldPower = equipment.getItemPower({ itemId, enhanceLevel: 1 }).totalPower;
            /** 强化后正式评分 */
            const newPower = equipment.getItemPower({ itemId, enhanceLevel: 2 }).totalPower;
            assert.equal(popup.views.combat.getChildByName('icon').getChildByName('title').getChildByName('num_1').getComponent('cc.Label').string, `${oldPower}`);
            assert.equal(popup.views.combat.getChildByName('num_2').getComponent('cc.Label').string, `${newPower}（+${newPower - oldPower}）`);
            assert.equal(resources.length, after.length + 1);
            assert.deepEqual(effects, { animations: 1, audio: 1 });
            assert.equal(popup.views.goldLight, popup.node.getChildByName('goldLight'));
            popup.views.config.getChildByName('btn').click();
            assert.equal(popup.closed, true);
        }
    }
    assert.equal(seen.size, 6);
});

test('初始化时同步播放内嵌金光及音效，不请求特效资源或新增金光节点', () => {
    /** 使用已有金光节点的强化弹窗 */
    const { popup, effects, resources } = createPopup();
    /** 初始化前的内嵌金光节点 */
    const effect = popup.node.getChildByName('goldLight');
    popup.initUI({ itemId: 605, beforeLevel: 1, afterLevel: 2 });
    assert.equal(popup.views.goldLight, effect);
    assert.equal(popup.node.children.filter(node => node.name === 'goldLight').length, 1);
    assert.deepEqual(effects, { animations: 1, audio: 1 });
    assert.ok(resources.every(resource => !resource.path.includes('goldLight')));
});

test('读取实例副本生成升级前后快照，弹窗加载期间连点不重复强化', async () => {
    /** 控制弹窗加载完成时机 */
    let complete;
    /** 实际强化次数 */
    let enhances = 0;
    /** 成功弹窗接收到的快照 */
    let snapshot;
    /** 模拟真实服务的实例副本读取行为 */
    const item = { uid: 1, itemId: 605, enhanceLevel: 5 };
    /** 本次异步打开任务 */
    const opening = new Promise(resolve => { complete = resolve; });
    /** 本次应用依赖 */
    const app = { userModel: {
        equipment: { getInstance: () => ({ ...item }) },
        enhanceEquipment: () => { enhances++; item.enhanceLevel++; return 'SUCCESS'; },
    }, uiMgr: { showUniqueWindow: (event, data) => {
        assert.equal(event, AppEventType.GAME_EQUIP_ENHANCE_POP_WINDOW);
        snapshot = data;
        return opening;
    } } };
    /** 正式装备详情交互方法 */
    const Detail = extractClass('assets/script/game/window/equipPopWindow.ts', ['equipment', 'onEnhance'], { app, AppEventType });
    /** 当前装备详情 */
    const detail = Object.assign(new Detail(), { _ready: true, _openingEnhance: false, _data: { uid: 1 } });
    /** 首次点击 */
    const first = detail.onEnhance();
    await detail.onEnhance();
    assert.equal(enhances, 1);
    assert.deepEqual(snapshot, { itemId: 605, beforeLevel: 5, afterLevel: 6 });
    item.enhanceLevel = 9;
    assert.equal(snapshot.afterLevel, 6);
    complete();
    await first;
    assert.equal(detail._openingEnhance, false);
});

test('满级、金币不足和材料不足沿用提示，不打开成功弹窗', async () => {
    for (const [result, message] of [['MAX_LEVEL', '装备已达到最高等级'], ['INSUFFICIENT_GOLD', '勾玉不足'], ['INSUFFICIENT_MATERIAL', '强化材料不足']]) {
        /** 失败提示记录 */
        const tips = [];
        /** 当前失败场景应用入口 */
        const app = { userModel: { equipment: { getInstance: () => ({ itemId: 605, enhanceLevel: 5 }) },
            enhanceEquipment: () => result }, uiMgr: {
            showUniqueWindow() { assert.fail('失败时不应打开成功弹窗'); },
            async showTopWindow(event, text) { tips.push({ event, text }); },
        } };
        /** 正式交互方法 */
        const Detail = extractClass('assets/script/game/window/equipPopWindow.ts', ['equipment', 'onEnhance'], { app, AppEventType });
        /** 当前装备详情 */
        const detail = Object.assign(new Detail(), { _ready: true, _openingEnhance: false, _data: { uid: 1 } });
        await detail.onEnhance();
        assert.deepEqual(tips, [{ event: AppEventType.GAME_TIPS_WINDOW, text: message }]);
        assert.equal(detail._openingEnhance, false);
    }
});

test('装备背景明确使用无标题模式，保留关闭和遮罩交互；普通背景缺标题仍报错', () => {
    /** 真实装备背景，确认其没有通用标题节点 */
    const background = JSON.parse(fs.readFileSync('assets/res/lobby/ui/commonWindow/prefab/windowEquipBg.prefab', 'utf8'));
    assert.equal(background.some(node => node._name === 'titleTxt'), false);
    for (const name of ['touch', 'close', 'btn']) assert.ok(background.some(node => node._name === name));
    /** 正式背景组件的初始化与关闭逻辑 */
    const Background = extractClass('assets/script/game/window/comWindowBg.ts', ['addListener', 'onClickClose'], { Label: 'cc.Label' });
    /** 当前背景组件 */
    const view = new Background();
    /** 关闭按钮节点 */
    const closeButton = {};
    /** 遮罩节点 */
    const touch = {};
    /** 关闭回调触发次数 */
    let closed = 0;
    view.views = { titleTxt: null, close: { getChildByName: name => {
        assert.equal(name, 'btn');
        return closeButton;
    } }, touch };
    view.bindClickEvent = (node, callback) => { node.click = callback.bind(view); };
    view.addListener({ title: null, closeCallback: () => { closed++; } });
    closeButton.click();
    touch.click();
    assert.equal(closed, 2);
    assert.throws(() => view.addListener({ title: '普通弹窗', closeCallback() {} }), TypeError);
});
