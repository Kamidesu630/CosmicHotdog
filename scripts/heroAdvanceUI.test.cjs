/** 测试运行入口 */
const test = require('node:test');
/** 严格断言 */
const assert = require('node:assert/strict');
/** 预制体读取 */
const fs = require('node:fs');
/** 正式界面方法提取及配置 */
const { extractClass, readConfig } = require('./phase0TestHelpers.cjs');
/** 正式成长字段 */
const { HERO_STAR_ATTRIBUTES, HERO_MAX_STAR } = require('./combatPowerTestHelpers.cjs').loadSource('assets/script/cfg/heroStarGrowthData.ts');
/** 明确的组件类型替身 */
const Label = 'cc.Label', Sprite = 'cc.Sprite', Layout = 'cc.Layout', RichText = 'cc.RichText';

/** 从真实预制体构造节点与组件替身，仅替换引擎操作 */
function readPrefab(name) {
    /** 实际序列化内容 */
    const data = JSON.parse(fs.readFileSync(`assets/res/lobby/ui/heroWindow/prefab/window/${name}.prefab`, 'utf8'));
    /** 预制体节点转换 */
    function convert(index) {
        /** 当前序列化节点 */
        const source = data[index];
        /** 当前组件索引 */
        const components = new Map(source._components.map(value => [data[value.__id__].__type__, { string: '', updateLayout() {} }]));
        /** 当前测试节点 */
        const node = { name: source._name, active: source._active, children: source._children.map(value => convert(value.__id__)),
            getChildByName(name) { return this.children.find(child => child.name === name); },
            getComponent(type) { assert.ok(components.has(type), `预制体组件缺失: ${this.name}/${type}`); return components.get(type); },
            addChild(child) { this.children.push(child); }, clone() { return convert(index); } };
        return node;
    }
    return convert(1);
}

/** 按真实自动节点注册方式取首次出现的节点 */
function views(root, names) {
    /** 注册节点索引 */
    const result = {};
    function walk(node) { if (names.includes(node.name) && result[node.name] === undefined) result[node.name] = node; node.children.forEach(walk); }
    walk(root);
    return result;
}

test('真实进阶界面在碎片不足、可进阶及满星时更新按钮与进度', () => {
    /** 当前角色存档 */
    const hero = { unlocked: true, outGameLevel: 0, fragmentCount: 9 };
    /** 当前下一星配置 */
    let growth = { fragmentCost: 10 };
    /** 正式界面方法 */
    const Window = extractClass('assets/script/game/window/heroWindow.ts', ['refreshAdvanceState'], { Label,
        app: { heroDataSystem: { getHeroData: () => hero, getNextHeroStarGrowth: () => growth } } });
    /** 实际预制体节点 */
    const root = readPrefab('heroWindow');
    /** 碎片区及按钮区 */
    const registered = views(root, ['upgrading']);
    /** 碎片展示节点 */
    const fragment = registered.upgrading.getChildByName('hero');
    /** 按钮展示节点 */
    const buttons = registered.upgrading.getChildByName('btn');
    /** 初始化实际界面方法所需缓存 */
    const window = Object.assign(new Window(), { _selectedHeroId: 1, _starImages: Array.from({ length: 5 }, () => ({ active: false })),
        _fragmentBar: fragment.getChildByName('bar').getComponent(Sprite), _fragmentNum: fragment.getChildByName('num').getComponent(Label),
        _advanceButton: buttons.getChildByName('confirm'), _advanceDisable: buttons.getChildByName('disable') });
    window.refreshAdvanceState();
    assert.equal(window._advanceButton.active, false);
    assert.equal(window._fragmentNum.string, '9/10');
    assert.equal(window._fragmentBar.fillRange, 0.9);
    hero.fragmentCount = 10;
    window.refreshAdvanceState();
    assert.equal(window._advanceButton.active, true);
    assert.equal(window._advanceDisable.active, false);
    hero.outGameLevel = 5;
    growth = null;
    window.refreshAdvanceState();
    assert.equal(window._advanceButton.active, false);
    assert.equal(window._fragmentNum.string, '已满星');
    assert.equal(window._starImages.filter(value => value.active).length, 5);
});

test('真实成功弹窗预制体显示五颗星、七项属性、中文提示与关闭操作', async () => {
    /** 实际界面方法 */
    const Popup = extractClass('assets/script/game/window/heroAdvancePopWindow.ts', ['addListener', 'formatValue'], {
        HERO_MAX_STAR, HERO_STAR_ATTRIBUTES, Label, Sprite, Layout, RichText, instantiate: node => node.clone(),
        app: { heroRuntimeData: { getHeroRuntime: () => ({ headPath: 'hero_1/img/img_common_head', bundle: 'player' }) } },
    });
    /** 实际成功弹窗 */
    const root = readPrefab('heroPopWindow');
    /** 关闭操作绑定次数 */
    let closeBindings = 0;
    /** 图片路径检查记录 */
    const icons = [];
    /** 图片目录映射 */
    const folders = { player: 'assets/res/battle/entity/player', common: 'assets/res/common', equipWindow: 'assets/res/lobby/ui/equipWindow' };
    /** 当前弹窗方法实例 */
    const popup = Object.assign(new Popup(), { views: views(root, ['main_1', 'main_2', 'main_3', 'starLayout']),
        spawnWindowBg: async () => {}, closeWindow() {}, bindClickEvent: () => closeBindings++,
        async loadSprite(sprite, path, bundle) {
            assert.ok(fs.existsSync(`${folders[bundle]}/${path.replace('/spriteFrame', '.png')}`), `图标资源缺失: ${bundle}/${path}`);
            icons.push(path);
        } });
    /** 显示用完整属性 */
    const before = Object.fromEntries(HERO_STAR_ATTRIBUTES.map(attribute => [attribute.key, 1]));
    /** 进阶后显示用完整属性 */
    const after = Object.fromEntries(HERO_STAR_ATTRIBUTES.map(attribute => [attribute.key, 2]));
    popup.addListener({ heroId: 1, star: 5, growth: readConfig('heroStarGrowthData')['100105'],
        before: { displayAttributes: before }, after: { displayAttributes: after } });
    await Promise.resolve();
    assert.equal(closeBindings, 1);
    assert.equal(popup.views.starLayout.children.length, 5);
    assert.ok(popup.views.starLayout.children.every(star => star.getChildByName('img_2').active));
    assert.equal(popup.views.main_1.getChildByName('start').getChildByName('txt').getComponent(Label).string, '角色已进阶至5星');
    /** 实际属性区布局 */
    const layout = popup.views.main_2.getChildByName('layout');
    assert.equal(layout.getChildByName('stats_2').active, false);
    /** 实际属性展示行 */
    const rows = layout.getChildByName('stats_1').children.filter(row => row.name === 'content_1' && row.active);
    assert.equal(rows.length, 7);
    assert.equal(rows[0].getChildByName('num').getComponent(RichText).string, '<color=#ffffff>1→</color><color=#ff9900>2</color>');
    assert.equal(icons.length, 8);
});

test('连续五次进阶弹窗关闭只销毁自身遮罩，保留窗口容器并允许再次打开', async () => {
    /** 正式窗口关闭逻辑 */
    const Popup = extractClass('assets/script/framework/base/baseWindow.ts', ['closeSelf', 'notifyWindowCloseStarted']);
    /** 引擎节点生命周期替身 */
    class WindowNode {
        constructor(name) { this.name = name; this.children = []; this.isValid = true; }
        addChild(child) { child.parent = this; this.children.push(child); }
        getChildByName(name) { return this.children.find(child => child.name === name); }
        setPosition() {}
        addComponent(Type) {
            /** 当前弹窗实例 */
            const popup = Object.assign(new Type(), { node: this, _hasWindowCloseStarted: false,
                _onWindowShowFinished: null, _onWindowCloseStarted: null,
                initUI(data) { this.data = data; }, notifyWindowShowFinished() {} });
            return popup;
        }
        destroy() {
            this.isValid = false;
            for (const child of this.children) child.destroy();
            if (this.parent !== undefined) this.parent.children = this.parent.children.filter(child => child !== this);
        }
    }
    /** 顶层容器及正常窗口容器 */
    const top = new WindowNode('topWindowNode');
    /** 正常窗口容器 */
    const normal = new WindowNode('windowNode');
    normal.addChild(new WindowNode('windowClickMask'));
    /** 实际窗口管理器创建方法 */
    const Manager = extractClass('assets/script/framework/manager/uiMgr.ts', ['showWindow', 'getWindowRequestVersion'], {
        instantiate: source => new WindowNode(source.name), Vec3: class Vec3 {},
    });
    /** 本次弹窗配置 */
    const config = { bundleName: 'heroWindow', script: Popup };
    /** 管理器依赖边界 */
    const manager = Object.assign(new Manager(), { windowNode: normal, topWindowNode: top,
        _windowRequestVersionMap: {}, windowConfig: { getWindowConfig: () => config },
        preloadMissingBundlesIfNeed: async () => {},
        loadWindowPrefab: async () => ({ config, prefab: { name: 'heroPopWindow' } }),
        bindStartMainCoverWindow() {}, reportPageShow() {} });
    /** 最新弹窗创建任务 */
    let opening;
    /** 测试进阶星级 */
    let star = 0;
    /** 正式进阶点击入口 */
    const Hero = extractClass('assets/script/game/window/heroWindow.ts', ['onClickAdvanceHero'], {
        AppEventType: { GAME_HERO_ADVANCE_POP_WINDOW: 'advance' },
        app: { heroDataSystem: { advanceHero: () => star < 5 ? { star: ++star } : null },
            uiMgr: { showWindow(event, data) { opening = manager.showWindow(event, data); return opening; } } },
    });
    /** 当前英雄界面 */
    const hero = Object.assign(new Hero(), { _selectedHeroId: 1 });
    for (let targetStar = 1; targetStar <= 5; targetStar++) {
        hero.onClickAdvanceHero();
        /** 实际创建的弹窗 */
        const popup = await opening;
        assert.equal(popup.data.star, targetStar);
        assert.equal(popup.node.parent.parent, normal);
        popup.closeSelf();
        assert.equal(normal.isValid, true);
        assert.equal(top.isValid, true);
        assert.equal(normal.children.length, 1);
        assert.equal(popup.node.isValid, false);
    }
    /** 满星前最后一次创建任务 */
    const lastOpening = opening;
    hero.onClickAdvanceHero();
    assert.equal(opening, lastOpening);
});
