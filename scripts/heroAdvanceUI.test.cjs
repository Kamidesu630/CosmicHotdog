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
const Label = 'cc.Label', Sprite = 'cc.Sprite', Layout = 'cc.Layout', RichText = 'cc.RichText', Animation = 'cc.Animation';

test('启动阶段完成技能索引初始化，错误继续向上传递', async () => {
    /** 使用正式启动流程验证技能配置依赖 */
    const App = extractClass('assets/script/app.ts', ['initializeRuntimeData']);
    /** 启动流程实例 */
    const app = new App();
    /** 已初始化的配置顺序 */
    const initialized = [];
    for (const field of ['_entryRuntimeData', '_equipmentGrowthData', '_combatPowerWeightData',
        '_itemRuntimeData', '_heroRuntimeData', '_skillRuntimeData', '_colorAffixRuntimeData',
        '_weaponEntryRuntimeData', '_gameRulesConfig', '_taskSystem']) {
        app[field] = { async ensureInitialized() { initialized.push(field); } };
    }
    app._userModel = { applyGameRules() {} };
    app.notifyRuntimeDataLoadProgress = () => {};
    await app.initializeRuntimeData();
    assert.equal(initialized.filter(field => field === '_skillRuntimeData').length, 1);
    assert.ok(initialized.indexOf('_skillRuntimeData') > initialized.indexOf('_heroRuntimeData'));
    assert.ok(initialized.indexOf('_skillRuntimeData') < initialized.indexOf('_taskSystem'));
    app._skillRuntimeData.ensureInitialized = async () => { throw new Error('技能索引初始化失败'); };
    await assert.rejects(app.initializeRuntimeData(), /技能索引初始化失败/);
});

test('提前打开英雄窗口时等待技能配置初始化，失败继续向上抛出', async () => {
    /** 技能初始化完成通知 */
    let finishSkillInitialization;
    /** 模拟尚未完成的技能初始化 */
    const skillInitialization = new Promise(resolve => { finishSkillInitialization = resolve; });
    /** 初始化及展示调用顺序 */
    const calls = [];
    /** 明确提供窗口依赖，保留正式初始化方法 */
    const dependencies = { LobbyPage: { heroId: 0, mount: async () => ({}) }, isValid: () => true, app: {
        heroRuntimeData: { async ensureInitialized() { calls.push('英雄数据'); } },
        skillRuntimeData: { async ensureInitialized() { calls.push('技能数据'); await skillInitialization; } },
        loadResMgr: { async loadAsset() { calls.push('加载头像'); return {}; } },
        userModel: { useHeroId: 1 },
    } };
    /** 当前正式初始化方法 */
    const Window = extractClass('assets/script/game/window/heroWindow.ts', ['initializeHeroWindow'], dependencies);
    /** 等待依赖的窗口实例 */
    const window = new Window();
    window.bindPage = () => calls.push('绑定角色页');
    window.selectHero = async () => { calls.push('展示技能'); };
    /** 本次窗口初始化任务 */
    const initialization = window.initializeHeroWindow();
    await Promise.resolve();
    assert.deepEqual(calls, ['英雄数据', '技能数据']);
    finishSkillInitialization();
    await initialization;
    assert.deepEqual(calls, ['英雄数据', '技能数据', '绑定角色页', '展示技能']);
    dependencies.app.skillRuntimeData.ensureInitialized = async () => { throw new Error('技能配置加载失败'); };
    await assert.rejects(window.initializeHeroWindow(), /技能配置加载失败/);
});

/** 从真实预制体构造节点与组件替身，仅替换引擎操作 */
function readPrefab(name) {
    /** 实际序列化内容 */
    const data = JSON.parse(fs.readFileSync(`assets/res/lobby/ui/heroWindow/prefab/window/${name}.prefab`, 'utf8'));
    /** 预制体节点转换 */
    function convert(index, serialized = data, includeChildren = true) {
        /** 当前序列化节点 */
        const source = serialized[index];
        /** 当前节点的预制体关联 */
        const info = serialized[source._prefab.__id__];
        if (info.asset.__uuid__ !== undefined) {
            /** 实际内嵌金光预制体 */
            const nested = JSON.parse(fs.readFileSync('assets/res/lobby/ui/commonWindow/prefab/particle/goldLight.prefab', 'utf8'));
            /** 金光资源标识 */
            const meta = JSON.parse(fs.readFileSync('assets/res/lobby/ui/commonWindow/prefab/particle/goldLight.prefab.meta', 'utf8'));
            assert.equal(info.asset.__uuid__, meta.uuid);
            // 金光只验证根动画，粒子子节点不参与界面交互。
            return convert(nested[0].data.__id__, nested, false);
        }
        /** 当前组件索引 */
        const components = new Map(source._components.map(value => [serialized[value.__id__].__type__, {
            type: serialized[value.__id__]._type, fillType: serialized[value.__id__]._fillType,
            fillStart: serialized[value.__id__]._fillStart, string: '', updateLayout() {},
            plays: 0, play() { assert.ok(serialized[value.__id__]._defaultClip); this.plays++; },
        }]));
        /** 当前测试节点 */
        const node = { name: source._name, active: source._active, children: includeChildren ? source._children.map(value => convert(value.__id__, serialized)) : [],
            getChildByName(name) { return this.children.find(child => child.name === name); },
            getComponent(type) { assert.ok(components.has(type), `预制体组件缺失: ${this.name}/${type}`); return components.get(type); },
            addChild(child) { this.children.push(child); }, clone() { return convert(index, serialized, includeChildren); } };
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
    const Window = extractClass('assets/script/game/window/heroWindow.ts', ['refreshAdvanceState'], {
        Sprite, HERO_MAX_STAR, UITransform: 'cc.UITransform',
        app: { heroRuntimeData: { getHeroRuntime: () => readConfig('heroData')[1] },
            dataConfig: { getTable: readConfig }, heroDataSystem: { getHeroData: () => hero, getNextHeroStarGrowth: () => growth } } });
    /** 从交付布局读取真实层序与位置 */
    const layers = JSON.parse(fs.readFileSync('assets/res/lobby/ui/lobbyArt/03_Character.json', 'utf8')).layers.map(item => ({
        ...item, width: item.w, position: { x: item.x, y: item.y }, getComponent() { return this; },
        setAnchorPoint(x) { this.anchor = x; }, setPosition(x) { this.position.x = x; }, setScale(x) { this.scale = x; },
    }));
    assert.equal(layers[61].id, 'fill');
    assert.equal(layers[63].id, 'btn_gold');
    /** 页内文本、贴图更新替身 */
    const page = { layers, sprite(index, id) { layers[index].id = id; }, text(index, text) { layers[index].text = text; } };
    /** 正式进阶显示方法 */
    const window = Object.assign(new Window(), { heroId: 1, page });
    window.refreshAdvanceState();
    assert.equal(layers[61].anchor, 0);
    assert.equal(layers[61].scale, 0.9);
    assert.equal(layers[63].grayscale, true);
    assert.equal(layers[62].text, '9 / 10');
    assert.equal(layers[64].text, '碎片不足');
    hero.fragmentCount = 10;
    window.refreshAdvanceState();
    assert.equal(layers[63].grayscale, false);
    assert.equal(layers[62].text, '10 / 10');
    assert.equal(layers[64].text, '升阶');
    hero.outGameLevel = 5;
    growth = null;
    window.refreshAdvanceState();
    assert.equal(layers[63].grayscale, true);
    assert.equal(layers[62].text, '已满星');
    assert.equal(layers.slice(7, 12).filter(item => item.id === 'star').length, 5);
});

test('真实成功弹窗预制体显示五颗星、七项属性、中文提示与关闭操作', async () => {
    /** 获得物品音效播放次数 */
    let audioPlays = 0;
    /** 实际界面方法 */
    const Popup = extractClass('assets/script/game/window/heroAdvancePopWindow.ts', ['addListener', 'formatValue'], {
        HERO_MAX_STAR, HERO_STAR_ATTRIBUTES, Label, Sprite, Layout, RichText, Animation, instantiate: node => node.clone(),
        app: { audioMgr: { playGetItemClip() { audioPlays++; } }, heroRuntimeData: { getHeroRuntime: id => readConfig('heroData')[id] } },
    });
    /** 实际成功弹窗 */
    const root = readPrefab('heroPopWindow');
    /** 关闭操作绑定次数 */
    let closeBindings = 0;
    /** 图片路径检查记录 */
    const icons = [];
    /** 图片目录映射 */
    const folders = { tutorial: 'assets/res/battle/tutorial', player: 'assets/res/battle/entity/player', common: 'assets/res/common', equipWindow: 'assets/res/lobby/ui/equipWindow' };
    /** 当前弹窗方法实例 */
    const popup = Object.assign(new Popup(), { views: views(root, ['main_1', 'main_2', 'main_3', 'starLayout', 'goldLight']),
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
        skillUpgrades: [],
        before: { displayAttributes: before }, after: { displayAttributes: after } });
    await Promise.resolve();
    assert.equal(closeBindings, 1);
    assert.equal(audioPlays, 1);
    assert.equal(popup.views.goldLight.getComponent(Animation).plays, 1);
    assert.equal(popup.views.starLayout.children.length, 5);
    assert.ok(popup.views.starLayout.children.every(star => star.getChildByName('img_2').active));
    assert.equal(popup.views.main_1.getChildByName('start').getChildByName('txt').getComponent(Label).string, '角色已进阶至5星');
    /** 实际属性区布局 */
    const layout = popup.views.main_2.getChildByName('list').getChildByName('view').getChildByName('layout');
    assert.equal(layout.getChildByName('stats_2').active, false);
    /** 实际属性展示行 */
    const rows = layout.getChildByName('stats_1').children.filter(row => row.name === 'content_1' && row.active);
    assert.equal(rows.length, 7);
    for (let index = 0; index < rows.length; index++) {
        /** 当前属性百分比单位 */
        const suffix = HERO_STAR_ATTRIBUTES[index].percent ? '%' : '';
        assert.equal(rows[index].getChildByName('txt_1').getComponent(Label).string, `1${suffix}`);
        assert.equal(rows[index].getChildByName('txt_2').getComponent(Label).string, `2${suffix}`);
        assert.equal(rows[index].getChildByName('num'), undefined);
        assert.match(icons[index + 1], /^icon\/icon_attr_.*\/spriteFrame$/);
    }
    assert.equal(layout.getChildByName('stats_1').getChildByName('title').getChildByName('icon'), undefined);
    assert.equal(icons.length, 8);
});

test('进阶属性取整未变化时不创建展示行，累计跨整数后再显示且保留小数数据', async () => {
    /** 执行真实弹窗方法及真实预制体节点访问 */
    const Popup = extractClass('assets/script/game/window/heroAdvancePopWindow.ts', ['addListener', 'formatValue'], {
        HERO_MAX_STAR, HERO_STAR_ATTRIBUTES, Label, Sprite, Layout, Animation, instantiate: node => node.clone(),
        app: { audioMgr: { playGetItemClip() {} }, heroRuntimeData: { getHeroRuntime: () => ({ headPath: 'hero', bundle: 'player' }) } },
    });
    for (const [beforeValue, afterValue, visible] of [[10.2, 10.6, false], [10.6, 11, true], [11, 13.4, true]]) {
        /** 实际创建的图片加载记录 */
        const icons = [];
        /** 每次进阶独立创建的成功弹窗 */
        const popup = Object.assign(new Popup(), {
            views: views(readPrefab('heroPopWindow'), ['main_1', 'main_2', 'main_3', 'starLayout', 'goldLight']),
            spawnWindowBg: async () => {}, closeWindow() {}, bindClickEvent() {},
            async loadSprite(sprite, path) { icons.push(path); },
        });
        /** 保留真实小数的前后属性快照 */
        const before = Object.fromEntries(HERO_STAR_ATTRIBUTES.map(attribute => [attribute.key, beforeValue]));
        const after = Object.fromEntries(HERO_STAR_ATTRIBUTES.map(attribute => [attribute.key, afterValue]));
        popup.addListener({ heroId: 1, star: 1, growth: readConfig('heroStarGrowthData')['100105'],
            skillUpgrades: [], before: { displayAttributes: before }, after: { displayAttributes: after } });
        await Promise.resolve();
        /** 本次实际展示的属性行 */
        const rows = popup.views.main_2.getChildByName('list').getChildByName('view').getChildByName('layout')
            .getChildByName('stats_1').children.filter(row => row.name === 'content_1' && row.active);
        assert.equal(rows.length, visible ? HERO_STAR_ATTRIBUTES.length : 0);
        assert.equal(icons.length, rows.length + 1);
        for (let index = 0; index < rows.length; index++) {
            /** 百分比属性保持原有单位 */
            const suffix = HERO_STAR_ATTRIBUTES[index].percent ? '%' : '';
            assert.equal(rows[index].getChildByName('txt_1').getComponent(Label).string, `${Math.floor(beforeValue)}${suffix}`);
            assert.equal(rows[index].getChildByName('txt_2').getComponent(Label).string, `${Math.floor(afterValue)}${suffix}`);
        }
        assert.ok(Object.values(before).every(value => value === beforeValue));
        assert.ok(Object.values(after).every(value => value === afterValue));
    }
});

test('连续五次进阶弹窗关闭只销毁自身遮罩，保留窗口容器并允许再次打开', async () => {
    /** 正式窗口关闭逻辑 */
    const Popup = extractClass('assets/script/framework/base/baseWindow.ts', ['closeSelf', 'notifyWindowCloseStarted'], { app: { uiMgr: { hideItemDesc() {} } } });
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
        app: { heroDataSystem: { isHeroUnlocked: () => true, advanceHero: () => star < 5 ? { star: ++star } : null },
            heroRuntimeData: { getHeroRuntime: () => ({ heroId: 1 }) },
            uiMgr: { showWindow(event, data) { opening = manager.showWindow(event, data); return opening; } } },
    });
    /** 当前英雄界面 */
    const hero = Object.assign(new Hero(), { heroId: 1, refreshSkillList: async () => {} });
    for (let targetStar = 1; targetStar <= 5; targetStar++) {
        /** 打开弹窗期间的重复点击不再扣费 */
        await Promise.all([hero.onClickAdvanceHero(), hero.onClickAdvanceHero()]);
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

test('一星成功弹窗展示三个技能升级，显示技能名称图标及强化名称描述', async () => {
    /** 正式技能强化数据 */
    const { readHeroStarSkillUpgrades } = require('./combatPowerTestHelpers.cjs').loadSource('assets/script/cfg/heroStarGrowthData.ts');
    /** 正式一星成长配置 */
    const growth = readConfig('heroStarGrowthData')['100101'];
    /** 本次图片路径 */
    const iconPaths = [];
    /** 直接从正式技能拆分表读取二级名称及图标 */
    const skillRuntimeData = { getSkillRuntimeConfig(id, level) {
        /** 对应二级技能行 */
        const row = Object.values(readConfig(readConfig('skillData')[id].table)).find(row => row.skillId === id && row.level === level);
        return { skillName: row.name, iconPath: 'icon/' + row.iconPath };
    } };
    /** 实际弹窗展示方法 */
    const Popup = extractClass('assets/script/game/window/heroAdvancePopWindow.ts', ['addListener', 'formatValue'], {
        HERO_MAX_STAR, HERO_STAR_ATTRIBUTES, Label, Sprite, Layout, RichText, Animation, instantiate: node => node.clone(),
        app: { audioMgr: { playGetItemClip() {} }, skillRuntimeData, heroRuntimeData: { getHeroRuntime: () => ({ headPath: 'hero_1/img/img_common_head', bundle: 'player' }) } },
    });
    /** 使用真实预制体初始化本次弹窗 */
    const popup = Object.assign(new Popup(), { views: views(readPrefab('heroPopWindow'), ['main_1', 'main_2', 'main_3', 'starLayout', 'goldLight']),
        spawnWindowBg: async () => {}, closeWindow() {}, bindClickEvent() {},
        async loadSprite(sprite, path, bundle) { iconPaths.push(path); } });
    /** 属性显示测试数据 */
    const attributes = Object.fromEntries(HERO_STAR_ATTRIBUTES.map(attribute => [attribute.key, 1]));
    popup.addListener({ heroId: 1, star: 1, growth, skillUpgrades: readHeroStarSkillUpgrades(growth),
        before: { displayAttributes: attributes }, after: { displayAttributes: attributes } });
    await Promise.resolve();
    /** 实际克隆的技能强化区 */
    const rows = popup.views.main_2.getChildByName('list').getChildByName('view').getChildByName('layout').children.filter(row => row.name === 'stats_2' && row.active);
    assert.equal(rows.length, 3);
    for (let index = 0; index < rows.length; index++) {
        assert.equal(rows[index].getChildByName('title').getChildByName('txt').getComponent(Label).string,
            skillRuntimeData.getSkillRuntimeConfig(growth.skillId[index], growth.skillLevel[index]).skillName);
        assert.equal(rows[index].getChildByName('content_1').getChildByName('txt').getComponent(Label).string, growth.skillUpgradeName[index]);
        assert.equal(rows[index].getChildByName('content_2').getChildByName('txt').getComponent(Label).string, growth.skillUpgradeDesc[index]);
        /** 预期技能图标路径 */
        const icon = skillRuntimeData.getSkillRuntimeConfig(growth.skillId[index], growth.skillLevel[index]).iconPath;
        assert.ok(iconPaths.includes(icon + '/spriteFrame'));
        assert.ok(fs.existsSync(`assets/res/common/${icon}.png`));
    }
});

test('角色浏览与出战独立，锁定时禁止出战，确认后标签和按钮同步', () => {
    /** 浏览状态和实际存档 */
    const LobbyPage = { heroId: 0 };
    /** 第二角色解锁标记 */
    let unlocked = false;
    /** 出战写入记录 */
    const deployments = [];
    /** 使用项目实际角色配置 */
    const app = { heroRuntimeData: { getHeroRuntime: id => readConfig('heroData')[id] },
        heroDataSystem: { getHeroData: id => ({ unlocked: id === 1 || unlocked }), isHeroUnlocked: id => id === 1 || unlocked,
            canDeployHero: id => id === 1 || unlocked,
            getHeroPreviewAttributes: () => ({ displayAttributes: {} }) },
        userModel: { useHeroId: 1, deployHero(id) { deployments.push(id); this.useHeroId = id; } } };
    /** 正式图层位置 */
    const layers = JSON.parse(fs.readFileSync('assets/res/lobby/ui/lobbyArt/03_Character.json', 'utf8')).layers.map(item => ({
        position: { x: item.x, y: item.y }, setPosition(x, y) { this.position = typeof x === 'number' ? { x, y } : x; },
    }));
    /** 执行正式浏览与出战方法 */
    const Hero = extractClass('assets/script/game/window/heroWindow.ts', ['selectHero', 'onClickUseHero', 'refreshHeroProfileState'], { app, LobbyPage });
    /** 省略独立测试覆盖的技能、升阶内容 */
    const window = Object.assign(new Hero(), { page: { layers, text() {} }, deploy: {}, portrait: { refresh() {} },
        refreshAdvanceState() {}, refreshSkillList() {} });
    window.selectHero(2);
    assert.equal(LobbyPage.heroId, 2);
    assert.equal(layers[22].position.x, layers[26].position.x);
    assert.equal(layers[27].position.x, layers[24].position.x);
    assert.equal(window.deploy.active, false);
    window.onClickUseHero();
    assert.deepEqual(deployments, []);
    unlocked = true;
    window.refreshHeroProfileState();
    assert.equal(window.deploy.active, true);
    window.onClickUseHero();
    window.onClickUseHero();
    window.refreshHeroProfileState();
    assert.deepEqual(deployments, [2]);
    assert.equal(layers[27].position.x, layers[26].position.x);
    assert.equal(window.deploy.active, false);
    window.selectHero(1);
    assert.equal(window.deploy.active, true);
    assert.equal(layers[27].position.x, layers[26].position.x);
});

test('同步出战保存失败回滚两项选择，保存成功后才广播变更事件', () => {
    /** 保存与事件发生顺序 */
    const calls = [];
    /** 使用项目的同步存档方法 */
    const User = extractClass('assets/script/model/userModel.ts', ['deployHero'], {
        AppEventType: { UPDATE_HERO_DISPLAY_EVENT: '展示', UPDATE_HERO_PROFILE_EVENT: '出战' },
        app: { heroDataSystem: { isHeroUnlocked: () => true, canDeployHero: () => true },
            notification: { emit(event) { calls.push(event); } } },
    });
    /** 已有出战选择 */
    const user = Object.assign(new User(), { _useHeroId: 1, _displayHeroId: 1,
        saveToLocalCache() { throw new Error('模拟本地写入失败'); } });
    assert.throws(() => user.deployHero(2), /模拟本地写入失败/);
    assert.deepEqual([user._useHeroId, user._displayHeroId], [1, 1]);
    assert.deepEqual(calls, []);
    user.saveToLocalCache = () => calls.push([user._useHeroId, user._displayHeroId]);
    user.deployHero(2);
    assert.deepEqual(calls, [[2, 2], '展示', '出战']);
});
