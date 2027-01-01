'use strict';
/** 正式路网与技能源码加载。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { load, root, extractClass } = require('./phase0TestHelpers.cjs');
const layout = load('assets/script/game/battle/systems/mapGeneration/cityRoadLayout.ts');
/** 从真实存档恢复已选词条和当前一轮的三张牌。 */
const { CityEntrySession } = load('assets/script/game/battle/ui/EntrySelect/cityEntrySession.ts');
function airborneEntries(levels, choices = [], version = 6) {
    return supportEntries(1, levels, choices, version);
}

/** 陆战队默认沿用第八版测试档，轰炸成长使用第九版。 */
function marineEntries(levels, choices = [], version = 8) {
    return supportEntries(2, levels, choices, version);
}

/** 按角色恢复一份独立的升级记录。 */
function supportEntries(hero, levels, choices, version) {
    /** 每级对应一次已消费的升级机会。 */
    const total = levels.reduce((sum, pair) => sum + pair[1], 0);
    /** 可选地保留一轮待选，用于验证施放后的升级。 */
    const pending = choices.length ? 1 : 0;
    return CityEntrySession.restore(hero, 'rifle', 1 + total + pending, {
        version, hero, weapon: 'rifle', startLevel: 1, total, pending, levels, choices,
    });
}
const moduleText = ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/game/battle/systems/cityAirstrike.ts'), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

/** 仅替换画布、战场查询和效果下游。 */
function setup() {
    /** 固定种子的真实路网。 */
    const roads = new layout.CityRoadLayout(648);
    const center = roads.junction(0, 0);
    /** 单位、判定中心和实际进入效果系统的值。 */
    const enemies = [], impacts = [], hits = [];
    const hero = { node: { worldPosition: { x: 0, y: 0 } }, stats: { attack: 300 } };
    /** 独立记录每次支援提交，不按命中单位计数。 */
    const cues = [];
    const app = { audioMgr: { playSupportCast(kind) { cues.push(kind); } }, combatData: {
        playerCollisionSystem: { cityRoads: roads }, heroData: hero,
        worldRoot: { effectRoot: { layer: 1, addChild() {} } },
        unitRegistrySystem: {
            getUnitByNode(node) { assert.equal(node, hero.node); return { campId: 1 }; },
            findTargetsInRangeByWorldPosition(p, camp, radius) {
                assert.equal(camp, 1);
                if (radius === 128) impacts.push([p.x, p.y]);
                return enemies.filter(({ node: { worldPosition: v } }) => Math.hypot(v.x - p.x, v.y - p.y) <= radius);
            },
        },
        battleEffectSystem: { applyEffectList([effect], context, node, runtime) {
            assert.equal(context.casterNode, hero.node);
            assert.equal(runtime.node, node);
            assert.equal(effect.effectKey, 'damage');
            hits.push(effect.value);
        } },
    } };
    /** 引擎向量和节点替身。 */
    class Vec3 { constructor(x,y){this.set(x,y);} set(x, y) { Object.assign(this, { x, y }); } }
    class Node {
        setWorldPosition(p) { this.worldPosition = { ...p }; }
        addComponent() { return { node: this, clear(){}, circle(){}, stroke(){}, fill(){}, moveTo(){}, lineTo(){} }; }
        destroy() {}
    }
    const exports = {};
    new Function('require', 'exports', moduleText)(name => {
        if (name === 'cc') return { Vec3, Node, Color: class {}, isValid: Boolean };
        if (name.endsWith('/app')) return { default: app };
        if (name.endsWith('cityRoadLayout')) return layout;
        if (name.endsWith('cityBarrageView')) return { CityBarrageView: class {
            draw(...args) { this.active = true; this.last = args; }
            destroy() { this.active = false; }
        } };
        throw Error(name);
    }, exports);
    /** 仅跳过实际绘制。 */
    const strike = new exports.CityAirstrike();
    strike.draw = () => {};
    /** 独立扫射对象，跳过图形渲染。 */
    const strafe = new exports.CityStrafe();
    strafe.draw = () => {};
    function add(x, y) { enemies.push({ unitId: enemies.length + 1, node: { worldPosition: { x, y } } }); }
    return { strike, strafe, add, center, impacts, hits, hero, app, enemies, cues, support:exports,
        CityNaval:exports.CityNaval, NAVAL:exports.NAVAL, BARRAGE:exports.BARRAGE };
}

test('空袭按道路选轴，十字路口取密集方向，无敌时待命，自动选点不超300', () => {
    /** 真实路口与两个方向的直路。 */
    const { strike, add, center: { x, y } } = setup();
    assert.equal(strike.axis(x - 1080, y), 'x');
    assert.equal(strike.axis(x, y + 1080), 'y');
    assert.equal(strike.autoTarget(x, y), null);
    add(x, y + 250); add(x, y - 250); add(x + 180, y);
    assert.equal(strike.axis(x, y), 'y');
    add(x + 524, y); add(x + 540, y); add(x + 625, y);
    const target = strike.autoTarget(x, y);
    assert.deepEqual(target, { x: x + 300, y });
    assert.equal(strike.axis(target.x, target.y), 'x');
});

test('四次爆点不截断，跨帧不漏判，锁定释放时攻击，销毁时不补发', () => {
    /** 爆点与命中记录。 */
    const { strike, add, impacts, hits, hero } = setup();
    add(0, 588);
    strike.cast(0, 300, 'y');
    hero.stats.attack = 900;
    strike.tick(0.5);
    assert.equal(impacts.length, 0);
    strike.tick(0.1);
    assert.equal(impacts.length, 1);
    strike.tick(2);
    strike.tick(2);
    assert.deepEqual(impacts, [[0, 12], [0, 204], [0, 396], [0, 588]]);
    assert.deepEqual(hits, [600]);
    strike.cast(0, 0, 'x');
    strike.destroy();
    strike.tick(3);
    assert.equal(impacts.length, 4);
});

/** 只编译正式战斗模型的空袭字段与读写器，避开引擎初始化。 */
function supportModel() {
    /** 按成员名提取，保留 getter 与 setter。 */
    const source = ts.createSourceFile('combatData.ts',
        fs.readFileSync(path.join(root, 'assets/script/model/combatData.ts'), 'utf8'), ts.ScriptTarget.Latest, true);
    const model = source.statements.find(n => ts.isClassDeclaration(n) && n.name.text === 'CombatData');
    const keys = ['airstrikeReadyAt', 'airstrikeCooldown', 'hasCityAirstrike', 'airstrikeRemaining', 'strafeRemaining', 'strafeReadyAt', 'strafeCooldown', 'hasNavalSupport',
        'airstrikeCastCooldown', 'strafeCastCooldown'];
    const members = model.members.filter(m => m.name && keys.includes(m.name.getText(source)));
    const js = ts.transpileModule('class Model {' + members.map(m => m.getText(source)).join('\n') + '}',
        { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText;
    return new Function(js + ';return new Model()')();
}

test('职业隔离，战斗停表与读档不重置空袭，150 秒边界只允许一次释放', () => {
    /** 正式冷却、施放与模式分支。 */
    const data = Object.assign(supportModel(), { isBattleFlowActive: true, battleTimeSystem: { elapsedSeconds: 5 } });
    /** 空袭在暂停与冷却时均不发声。 */
    const cues = [];
    const app = { combatData: data, commonModel: {gameStatus:true}, battleSaveSystem: {hasPendingResume:false},
        audioMgr: { playSupportCast(kind) { cues.push(kind); } } };
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts',
        ['strikeReady', 'launchAirstrike'], {app, citySupportCooldown:setup().support.citySupportCooldown}, true);
    /** 模拟技能效果接收端。 */
    let casts = 0;
    const panel = Object.assign(new Panel(), {strike:{cast(){casts++;}}});
    for (const [useCityRifle, cityHeroId] of [[false,1],[true,0],[true,2]]) {
        Object.assign(data, {useCityRifle, cityHeroId});
        assert.equal(panel.strikeReady(), false);
    }
    data.cityHeroId = 1;
    app.battleSaveSystem.hasPendingResume = true;
    assert.equal(panel.strikeReady(), false);
    app.battleSaveSystem.hasPendingResume = false;
    app.commonModel.gameStatus = false;
    panel.launchAirstrike(0,0,'x');
    assert.equal(casts, 0);
    app.commonModel.gameStatus = true;
    panel.launchAirstrike(0,0,'x');
    panel.launchAirstrike(0,0,'x');
    assert.equal(casts, 1);
    assert.deepEqual(cues, ['airstrike']);
    assert.equal(data.airstrikeRemaining, 150);
    data.battleTimeSystem.elapsedSeconds += 35;
    /** 以新时钟恢复余量。 */
    const saved = JSON.parse(JSON.stringify({airstrikeRemaining:data.airstrikeRemaining}));
    data.battleTimeSystem.elapsedSeconds = 1000;
    data.airstrikeRemaining = saved.airstrikeRemaining;
    assert.equal(data.airstrikeRemaining, 115);
    data.battleTimeSystem.elapsedSeconds = 1114.99;
    assert.equal(panel.strikeReady(), false);
    data.battleTimeSystem.elapsedSeconds = 1115;
    assert.equal(panel.strikeReady(), true);
    data.airstrikeRemaining = 200;
    assert.equal(data.airstrikeRemaining, 150);
    data.airstrikeRemaining = -10;
    assert.equal(data.airstrikeRemaining, 0);
});

test('扫射从选点起向前延伸，边界不重复命中，零方向和越界不消耗', () => {
    /** 含角色至起点之间、起点、分段边界、末端及范围外目标。 */
    const { strafe, add, hits, hero } = setup();
    assert.equal(strafe.cast(0, 0), false);
    assert.equal(strafe.cast(301, 0), false);
    for (const [x,y] of [[100,0],[299,0],[300,0],[380,64],[780,0],[781,0],[460,65]]) add(x,y);
    assert.equal(strafe.cast(300,0), true);
    hero.node.worldPosition.x = -700;
    strafe.tick(0.1);
    assert.equal(hits.length,0);
    strafe.tick(0.1);
    assert.deepEqual(hits,[450,450]);
    strafe.tick(2);
    assert.deepEqual(hits,[450,450,450]);
});

test('扫射自动选点仅取有效方向，斜向与手动共用判定，退出后停止结算', () => {
    /** 斜向目标位于选点圆外。 */
    const { strafe, add, hits } = setup();
    assert.equal(strafe.autoTarget(0,0),null);
    add(0,0);
    assert.equal(strafe.autoTarget(0,0),null);
    add(-420,560);
    const start = strafe.autoTarget(0,0);
    assert.deepEqual(start,{x:-180,y:240});
    strafe.cast(start.x,start.y);
    strafe.tick(2);
    assert.deepEqual(hits,[450]);
    strafe.cast(start.x,start.y);
    strafe.destroy();
    strafe.tick(2);
    assert.equal(hits.length,1);
});

test('扫射冷却与空袭相互独立，零方向不扣冷却，续局按剩余战斗时间恢复', () => {
    /** 正式技能面板及模型。 */
    const {strafe} = setup();
    const data = Object.assign(supportModel(), {useCityRifle:true,cityHeroId:1,isBattleFlowActive:true,battleTimeSystem:{elapsedSeconds:8}});
    /** 零方向不能播放扫射。 */
    const cues = [];
    const app = {combatData:data,commonModel:{gameStatus:true},battleSaveSystem:{hasPendingResume:false},
        audioMgr: { playSupportCast(kind) { cues.push(kind); } } };
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts',['strikeReady','launchStrafe'],
        {app, citySupportCooldown:setup().support.citySupportCooldown},true);
    const panel = Object.assign(new Panel(),{strafe});
    data.airstrikeRemaining = 150;
    panel.launchStrafe(0,0);
    assert.equal(data.strafeRemaining,0);
    panel.launchStrafe(0,200);
    assert.deepEqual(cues, ['strafe']);
    assert.equal(data.strafeRemaining,20);
    assert.equal(data.airstrikeRemaining,150);
    data.battleTimeSystem.elapsedSeconds += 6;
    const saved = data.strafeRemaining;
    data.battleTimeSystem.elapsedSeconds = 30;
    data.strafeRemaining = saved;
    assert.equal(data.strafeRemaining,14);
    assert.equal(panel.strikeReady(true),false);
    data.battleTimeSystem.elapsedSeconds = 44;
    assert.equal(panel.strikeReady(true),true);
    assert.equal(panel.strikeReady(),false);
    data.cityHeroId = 2;
    assert.equal(panel.strikeReady(true),false);
});

/** 使用正式职业判断、舰炮控制器和快照读取逻辑，时钟由用例推进。 */
function navalBattle() {
    /** 场景和角色数据。 */
    const env = setup();
    const {app, CityNaval, NAVAL} = env;
    const data = app.combatData = Object.assign(supportModel(), app.combatData, {
        useCityRifle:true, cityHeroId:2, isBattleFlowActive:true, cityAutoSupport:false,
        battleTimeSystem:{elapsedSeconds:10}, navalSupport:null, cityEntries:new CityEntrySession(2,'rifle'),
    });
    app.commonModel = {gameStatus:true};
    app.battleSaveSystem = {hasPendingResume:false};
    /** 捕获坏档告警，避免混淆正常回归输出。 */
    const warnings = [];
    const Save = extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',
        ['readNavalSupport'], {app,NAVAL,BARRAGE:env.BARRAGE,console:{warn:msg=>warnings.push(msg)}}, true);
    const save = new Save();
    const naval = new CityNaval();
    /** 保存按钮的实际倒计时，检查施放当帧与临界值。 */
    const button = {refreshCooldown(progress,seconds){this.progress=progress;this.seconds=seconds;}};
    function tick(now, system=naval) {
        data.battleTimeSystem.elapsedSeconds = now;
        system.tick(button);
    }
    return {...env,data,naval,save,tick,button,warnings};
}

test('舰炮锁定固定圆心，每秒重查单位，15 秒结束，75 秒才可再次使用', () => {
    /** 起点在选点边界，两个单位分处覆盖圈内外。 */
    const {data,naval,hero,enemies,add,hits,button,tick} = navalBattle();
    add(510,0); add(511,0);
    naval.cast(301,0);
    assert.equal(data.navalSupport,null);
    naval.cast(300,0);
    tick(10);
    assert.equal(button.seconds,75);
    assert.equal(button.progress,1);
    assert.deepEqual(hits,[240]);
    hero.node.worldPosition.x = -500;
    hero.stats.attack = 900;
    enemies[0].node.worldPosition.x = 520;
    tick(11);
    assert.equal(hits.length,1);
    enemies[1].node.worldPosition.x = 300;
    naval.cast(-400,0);
    tick(24.99);
    assert.equal(data.navalSupport.x,300);
    assert.equal(data.navalSupport.next,15);
    assert.equal(hits.length,14);
    assert.ok(hits.every(value=>value===240));
    assert.ok(naval.view);
    tick(25);
    assert.equal(naval.view,null);
    assert.equal(button.seconds,60);
    tick(84.99);
    assert.equal(naval.ready(),false);
    tick(85);
    assert.equal(naval.ready(),true);
    assert.equal(button.seconds,0);
    naval.cast(-400,0);
    tick(85);
    assert.equal(data.navalSupport.next,1);
    assert.equal(button.seconds,75);
});

test('舰炮中途存退及最后一秒恢复不重复落点，暂停、过场、加载时不推进', () => {
    /** 读档时替换控制器，以检查特效可以从空节点重建。 */
    const {data,app,naval,save,CityNaval,add,hits,tick,button} = navalBattle();
    add(0,0);
    naval.cast(0,0);
    tick(12.7);
    assert.equal(hits.length,3);
    naval.destroy();
    const snapshot = JSON.parse(JSON.stringify({navalSupport:data.navalSupport,battleElapsedSeconds:12.7}));
    data.navalSupport = save.readNavalSupport(snapshot);
    const restored = new CityNaval();
    tick(12.7,restored);
    assert.equal(hits.length,3);
    assert.equal(button.seconds,72.3);
    for (const [obj,key,val] of [[app.commonModel,'gameStatus',false],[data,'isBattleTransitionPlaying',true],
        [app.battleSaveSystem,'hasPendingResume',true]]) {
        obj[key]=val;
        tick(13,restored);
        assert.equal(hits.length,3);
        obj[key]=!val;
    }
    tick(24.5,restored);
    assert.equal(snapshot.navalSupport.next,3);
    assert.equal(hits.length,15);
    restored.destroy();
    const finalSecond = new CityNaval();
    tick(24.5,finalSecond);
    assert.ok(finalSecond.view);
    tick(25,finalSecond);
    assert.equal(finalSecond.view,null);
    assert.equal(hits.length,15);
});

test('舰炮仅首关陆战队启用，自动支援无目标待命，密集目标优先，切回手动不打断', () => {
    /** 正式自动选点与职业判断。 */
    const {data,naval,add,hits,tick,cues} = navalBattle();
    data.cityAutoSupport = true;
    for (const [useCityRifle,cityHeroId] of [[false,2],[true,0],[true,1]]) {
        Object.assign(data,{useCityRifle,cityHeroId});
        assert.equal(naval.ready(),false);
        naval.cast(0,0);
        assert.equal(data.navalSupport,null);
    }
    data.cityHeroId=2;
    tick(10);
    assert.equal(data.navalSupport,null);
    add(-200,0);add(310,0);add(340,0);add(390,0);
    tick(10.25);
    assert.equal(data.navalSupport.x,300);
    assert.equal(hits.length,3);
    data.cityAutoSupport=false;
    tick(11.25);
    assert.equal(hits.length,6);
    tick(85.25);
    assert.equal(naval.ready(),true);
    data.cityAutoSupport=true;
    tick(85.26);
    assert.equal(data.navalSupport.start,85.26);
    assert.deepEqual(cues, ['naval','naval']);
});

test('舰炮兼容缺字段旧档，非法序号、时间、坐标及伤害仅丢弃该支援状态', () => {
    /** 独立检验持久化输入，不触发其他读档流程。 */
    const {save,warnings} = navalBattle();
    assert.equal(save.readNavalSupport({}),null);
    assert.equal(warnings.length,0);
    const valid = {x:100,y:200,start:2,next:2,damage:10};
    for (const bad of [{next:-1e30},{next:1.5},{next:16},{next:5},{start:5},{start:-1},
        {x:Infinity},{y:NaN},{damage:-1},{damage:null}]) {
        assert.equal(save.readNavalSupport({navalSupport:{...valid,...bad},battleElapsedSeconds:3.1}),null);
    }
    assert.equal(warnings.length,10);
    assert.equal(save.readNavalSupport({navalSupport:valid,battleElapsedSeconds:18}).next,15);
    assert.equal(save.readNavalSupport({navalSupport:valid,battleElapsedSeconds:4}).next,2);
});

test('地毯式轰炸以选点为圆心，落地时仅覆盖一次，光点不重复叠伤', () => {
    /** 同一条直线上的圆边界内外目标。 */
    const {CityNaval,data,hero,add,hits,tick,button} = navalBattle();
    const barrage = new CityNaval(true);
    add(660,0); add(661,0); add(300,0);
    barrage.cast(301,0);
    assert.equal(data.barrageSupport,undefined);
    barrage.cast(300,0);
    tick(10,barrage);
    assert.equal(button.seconds,180);
    assert.deepEqual(barrage.barrageView.last,[300,0,360,0,0.45,1.35,9]);
    hero.node.worldPosition.x = -100;
    hero.stats.attack = 1;
    tick(10.44,barrage);
    assert.equal(hits.length,0);
    tick(10.46,barrage);
    assert.deepEqual(hits,[900,900]);
    tick(11,barrage);
    tick(11.36,barrage);
    assert.equal(barrage.barrageView.active,false);
    assert.equal(hits.length,2);
    assert.equal(data.barrageSupport.next,1);
});

test('陆战队两项支援同时可用，各自冷却，75秒与180秒分别解锁', () => {
    /** 只推进真实战斗时钟。 */
    const {CityNaval,data,naval,tick,button,cues} = navalBattle();
    const barrage = new CityNaval(true);
    barrage.cast(0,0);
    assert.equal(naval.ready(),true);
    naval.cast(0,0);
    tick(85,naval);
    tick(85,barrage);
    assert.equal(button.seconds,105);
    assert.equal(naval.ready(),true);
    naval.cast(0,0);
    tick(189.99,barrage);
    assert.equal(barrage.ready(),false);
    tick(190,barrage);
    assert.equal(barrage.ready(),true);
    barrage.cast(1,0);
    assert.equal(data.barrageSupport.start,190);
    assert.equal(data.navalSupport.start,85);
    assert.deepEqual(cues, ['barrage','naval','naval','barrage']);
});

test('轰炸落地前暂停及续局补足一次，结算后恢复与过期旧档不重放', () => {
    /** 以不同控制器和序列化快照模拟中途退出。 */
    const {CityNaval,data,app,save,add,hits,tick,cues} = navalBattle();
    const first = new CityNaval(true);
    add(1,1);
    first.cast(1,1);
    tick(10.2,first);
    app.commonModel.gameStatus=false;
    first.tick({});
    first.destroy();
    const snap = JSON.parse(JSON.stringify({barrageSupport:data.barrageSupport,battleElapsedSeconds:10.2}));
    data.barrageSupport=save.readNavalSupport(snap,true);
    const second = new CityNaval(true);
    app.commonModel.gameStatus=true;
    tick(10.2,second);
    assert.equal(hits.length,0);
    tick(10.6,second);
    assert.equal(hits.length,1);
    assert.equal(snap.barrageSupport.next,0);
    data.barrageSupport=save.readNavalSupport({barrageSupport:data.barrageSupport,battleElapsedSeconds:10.6},true);
    tick(11,new CityNaval(true));
    assert.equal(hits.length,1);
    /** 恰好到期的旧快照不可重放，已显示的效果也应回收。 */
    data.barrageSupport=save.readNavalSupport({...snap,battleElapsedSeconds:11.35},true);
    assert.equal(data.barrageSupport.next,1);
    tick(11.35,second);
    assert.equal(second.barrageView.active,false);
    assert.equal(hits.length,1);
    assert.equal(save.readNavalSupport({...snap,battleElapsedSeconds:14},true).next,1);
    assert.equal(save.readNavalSupport({...snap,barrageSupport:{...snap.barrageSupport,next:1}},true),null);
    assert.equal(save.readNavalSupport({navalSupport:snap.barrageSupport},true),null);
    assert.deepEqual(cues, ['barrage']);
});

test('地毯式轰炸仅限首关陆战队，自动优先选密集区域，停表和过场不释放', () => {
    /** 缺目标、旧模式和释放时机隔离。 */
    const {CityNaval,data,add,tick,hits,cues} = navalBattle();
    const barrage = new CityNaval(true);
    data.cityAutoSupport=true;
    tick(10,barrage);
    assert.equal(data.barrageSupport,undefined);
    add(-450,0); add(500,0); add(570,0);
    for (const [useCityRifle,cityHeroId] of [[false,2],[true,0],[true,1]]) {
        Object.assign(data,{useCityRifle,cityHeroId});
        tick(11,barrage);
        assert.equal(barrage.ready(),false);
    }
    data.cityHeroId=2;
    data.isBattleTransitionPlaying=true;
    tick(11,barrage);
    assert.equal(data.barrageSupport,undefined);
    data.isBattleTransitionPlaying=false;
    tick(11,barrage);
    assert.equal(data.barrageSupport.x,300);
    data.cityAutoSupport=false;
    tick(13,barrage);
    assert.deepEqual(cues, ['barrage']);
    assert.equal(hits.length,2);
});

test('爆炸升级同步更新选点预览，选点上限、爆点间距和扫射矩形不扩大', () => {
    /** 收集实际预览的几何指令。 */
    const { support, data, NAVAL, BARRAGE } = navalBattle();
    /** 真实选点区域绘制方法。 */
    const Aim = extractClass('assets/script/game/battle/ui/battleCommon/citySupportAim.ts', ['refreshZone'],
        { ...support, Color:class {} }, true);
    /** 圆心与半径，矩形的起点和尺寸。 */
    const circles = [], rects = [];
    /** 仅记录绘图指令，不依赖 Cocos 画布。 */
    const strip = { clear(){circles.length=rects.length=0;}, stroke(){}, moveTo(){}, lineTo(){}, fill(){},
        circle(...args){circles.push(args);}, rect(...args){rects.push(args);} };
    /** 在一次瞄准过程中提升半径。 */
    const aim = Object.assign(new Aim(), {axis:()=>'x',strip,circle:null});
    aim.refreshZone();
    assert.deepEqual(rects,[[-416,-128,832,256]]);
    data.cityEntries=airborneEntries([['common-07',5]]);
    aim.refreshZone();
    assert.equal(support.CITY_SUPPORT_RADIUS,300);
    assert.deepEqual(rects,[[-480,-192,960,384]]);
    assert.deepEqual(circles.slice(0,4),[-288,-96,96,288].map(x=>[x,0,192]));
    data.cityEntries=airborneEntries([['common-07',5],['airstrike-01',1]]);
    aim.refreshZone();
    assert.deepEqual(rects,[[-576,-192,1152,384]]);
    assert.deepEqual(circles.slice(0,5),[-384,-192,0,192,384].map(x=>[x,0,192]));
    data.cityEntries=airborneEntries([['common-07',5],['airstrike-01',1],['airstrike-02',5]]);
    aim.refreshZone();
    assert.deepEqual(rects,[[-672,-288,1344,576]]);
    assert.deepEqual(circles.slice(0,5),[-384,-192,0,192,384].map(x=>[x,0,288]));
    for (const config of [NAVAL,BARRAGE]) {
        Object.assign(new Aim(),{axis:()=>'x',strip,circle:config}).refreshZone();
        assert.deepEqual(circles[0],[0,0,config.radius*1.5]);
    }
    Object.assign(new Aim(),{axis:null,strip,circle:null}).refreshZone();
    assert.deepEqual(rects,[[0,-64,480,128]]);
});

test('空降兵仅扩大空袭爆炸，冷却和伤害锁定施放时数值，后续升级不回溯', () => {
    /** 正式冷却模型和角色正在执行的两项技能。 */
    const { data, app, support, strike, strafe, add, hits } = navalBattle();
    data.cityHeroId=1;
    data.cityEntries=airborneEntries([['common-07',2],['common-08',4]]);
    /** 使用完整施放方法，冷却起点为第十秒。 */
    const Panel = extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts',
        ['strikeReady','launchAirstrike','launchStrafe'], {app,citySupportCooldown:support.citySupportCooldown}, true);
    /** 两类支援共用英雄，定向扫射避开空袭边缘样本。 */
    const panel=Object.assign(new Panel(),{strike,strafe});
    add(-288,153); add(-288,154); add(64,200); add(65,200);
    panel.launchAirstrike(0,0,'x');
    panel.launchStrafe(0,100);
    assert.equal(data.airstrikeCastCooldown,120);
    assert.equal(data.strafeCastCooldown,16);
    data.cityEntries=airborneEntries([['common-07',5],['common-08',5]]);
    data.battleTimeSystem.elapsedSeconds=13;
    assert.equal(data.airstrikeRemaining,117);
    assert.equal(data.strafeRemaining,13);
    strike.tick(3);
    strafe.tick(3);
    assert.deepEqual(hits,[600,450]);
    data.battleTimeSystem.elapsedSeconds=130;
    panel.launchAirstrike(0,0,'x');
    panel.launchStrafe(0,100);
    assert.equal(data.airstrikeRemaining,112.5);
    assert.equal(data.strafeRemaining,15);
});

test('陆战队自动选点使用新半径，冷却、落区与伤害经过两次读档均不重复强化', () => {
    for (const barrage of [false,true]) {
        /** 两种圆形支援分别在强化后的边界放置单位。 */
        const {data,CityNaval,save,tick,button,hits,add,NAVAL,BARRAGE} = navalBattle();
        /** 本轮释放配置。 */
        const config=barrage?BARRAGE:NAVAL;
        /** 两技能使用独立的施放记录。 */
        const key=barrage?'barrageSupport':'navalSupport';
        /** 冷却缩短两级，爆炸扩大两级。 */
        const radius=config.radius*1.2;
        data.cityEntries=marineEntries([['common-07',2],['common-08',2]]);
        data.cityAutoSupport=true;
        add(300+radius,0); add(301+radius,0);
        tick(10,new CityNaval(barrage));
        assert.equal(data[key].x,300);
        assert.equal(data[key].radius,radius);
        assert.equal(button.seconds,config.cooldown*0.9);
        assert.equal(button.progress,1);
        data.cityAutoSupport=false;
        data.cityEntries=marineEntries([['common-07',5],['common-08',5]]);
        for (const now of [10.1,10.2]) {
            /** 完整序列化后恢复，不共享原对象。 */
            const snapshot=JSON.parse(JSON.stringify({[key]:data[key],battleElapsedSeconds:now}));
            data[key]=save.readNavalSupport(snapshot,barrage);
            assert.equal(data[key].cooldown,config.cooldown*0.9);
            assert.equal(data[key].radius,radius);
        }
        /** 再次加载后的第一个有效更新。 */
        const restored=new CityNaval(barrage);
        tick(10.6,restored);
        assert.deepEqual(hits,[barrage?900:240]);
        if(barrage)assert.equal(restored.barrageView.last[2],radius);
        tick(10+config.cooldown*0.9,restored);
        assert.equal(restored.ready(),true);
        restored.cast(0,0);
        assert.equal(data[key].cooldown,config.cooldown*0.75);
        assert.equal(data[key].radius,config.radius*1.5);
    }
});

test('缺少施放倍率的旧档保留基础冷却，异常半径或冷却不能越过当前成长上限', () => {
    /** 旧存档的基础效果不被读档时获得的成长反向修改。 */
    const {data,save,button,tick,warnings,add,hits}=navalBattle();
    data.cityEntries=marineEntries([['common-07',2],['common-08',2]]);
    /** 释放点处于英雄脚下。 */
    const navalSupport={start:10,x:0,y:0,next:0,damage:240};
    data.navalSupport=save.readNavalSupport({navalSupport,battleElapsedSeconds:10});
    add(211,0);
    tick(10);
    assert.equal(button.seconds,75);
    assert.deepEqual(hits,[]);
    assert.equal(warnings.length,0);
    for (const [radius,cooldown] of [[253,75],[210,67],[210,undefined],[NaN,75],[210,Infinity]]) {
        /** 异常倍率按旧档恢复，不丢弃尚未完成的施放记录。 */
        const state=save.readNavalSupport({navalSupport:{...navalSupport,radius,cooldown},battleElapsedSeconds:10});
        assert.equal(state.radius,undefined);
        assert.equal(state.cooldown,undefined);
        assert.equal(state.start,10);
    }
    assert.equal(warnings.length,5);
});

test('空袭奇偶居中，飞行中加点下轮生效，自动选点覆盖最外圈',()=>{
    /** 真实逐点查询与原路口。 */
    const {app,strike,impacts,add,center:{x,y}}=setup();
    /** 先持有五个爆点，再选择第六个。 */
    const entries=app.combatData.cityEntries=airborneEntries([['airstrike-01',1]],['airstrike-01','airstrike-02','airstrike-03']);
    strike.cast(0,0,'x');
    assert.ok(entries.choose('airstrike-01'));
    strike.tick(5);
    assert.deepEqual(impacts.splice(0),[-384,-192,0,192,384].map(v=>[v,0]));
    strike.cast(0,0,'y');
    strike.tick(5);
    assert.deepEqual(impacts,[-480,-288,-96,96,288,480].map(v=>[0,v]));
    app.combatData.cityEntries=airborneEntries([['airstrike-01',5],['airstrike-02',5],['common-07',5]]);
    add(x+300+768+288,y);
    assert.deepEqual(strike.autoTarget(x,y),{x:x+300,y});
    strike.cast(x+300,y,'x');
    strike.tick(5);
    assert.equal(strike.impacts,9);
    assert.equal(strike.radius,288);
    assert.equal(strike.view,null);
});

test('空袭专属冷却与通用相乘，同帧续局不误判，扫射仍按通用下限验档',async()=>{
    /** 使用真实职业与战斗时钟，隔离非支援恢复步骤。 */
    const {data,app,support,strike,strafe,warnings}=navalBattle();
    data.cityHeroId=1;
    data.cityEntries=airborneEntries([['common-08',5],['airstrike-03',5]]);
    data.battleTimeSystem.elapsedSeconds=200.1;
    /** 通过原技能面板提交一次施放。 */
    const Panel=extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts',
        ['strikeReady','launchAirstrike'],{app,citySupportCooldown:support.citySupportCooldown},true);
    Object.assign(new Panel(),{strike,strafe}).launchAirstrike(0,0,'x');
    assert.equal(data.airstrikeCastCooldown,84.375);
    assert.equal(data.strafeRemaining,0);
    /** 快照的剩余时间因浮点误差略高于完整时长。 */
    const snapshot={battleElapsedSeconds:200.1,airstrikeCastCooldown:data.airstrikeCastCooldown,
        airstrikeRemaining:data.airstrikeRemaining,strafeCastCooldown:15,strafeRemaining:0};
    assert.ok(snapshot.airstrikeRemaining>84.375);
    /** 复用正式存档恢复入口。 */
    const save=supportSave(data,app,warnings,snapshot);
    data.airstrikeCastCooldown=150;
    await save.restorePendingBattle();
    assert.equal(data.airstrikeCastCooldown,84.375);
    assert.equal(data.airstrikeRemaining,snapshot.airstrikeRemaining);
    assert.equal(data.strafeCastCooldown,15);
    assert.deepEqual(warnings,[]);
    save._pendingSnapshot={...snapshot,airstrikeRemaining:10,airstrikeCastCooldown:84,strafeCastCooldown:14};
    await save.restorePendingBattle();
    assert.equal(data.airstrikeCastCooldown,150);
    assert.equal(data.airstrikeRemaining,10);
    assert.equal(data.strafeCastCooldown,20);
    assert.equal(warnings.length,2);
});

/** 替换非支援步骤，保留真实时钟、职业判断和读档校验。 */
function supportSave(data,app,warnings,snapshot) {
    data.battleTimeSystem.restoreElapsedSeconds=function(t){this.elapsedSeconds=t};
    Object.assign(data,{mapId:1,battleMode:0,useCityRifle:true,dropRegistrySystem:{treasureLocation:{rebaseRestoredTime(){}}},setBattleGoldGain(){},
        initializeAffixRerollRemainCount(){},initializeEntrySelectAdRemainCount(){},
        enemySpawnSystems:{resumeFromSaveWave(){}},commonBattleHUD:{restoreSideQuests(){}}});
    app.notification={emit(){}};
    /** 只提取实际读档入口。 */
    const Save=extractClass('assets/script/game/globalSystem/battleSaveSystem.ts',['restorePendingBattle','cancelResume'],
        {app,BattleMode:{NORMAL:0},AppEventType:{},console:{warn:m=>warnings.push(m)}},true);
    return Object.assign(new Save(),{_pendingSnapshot:snapshot,canStartCityBattle:()=>true,restoreHeroBuild(){},clearSave(){}});
}

test('扫射瞄准中升级立即重绘矩形和六段箭头，自动选点仍从三百处开始', () => {
    /** 单局内选择长度，通用爆炸半径不影响扫射。 */
    const {app, support, strafe, add, hits} = setup();
    /** 读入最后一级长度升级。 */
    const session = app.combatData.cityEntries = airborneEntries(
        [['common-07',5],['strafe-02',4]], ['strafe-01','strafe-02','strafe-03'], 7);
    /** 正式选点绘制方法，记录每次重绘的矩形和箭头。 */
    const Aim = extractClass('assets/script/game/battle/ui/battleCommon/citySupportAim.ts',
        ['refreshZone'], {...support, Color:class {}}, true);
    /** 箭头顶点与外框。 */
    const tips = [], rects = [];
    /** 画布仅记录几何指令。 */
    const strip = {clear(){tips.length=rects.length=0;},stroke(){},moveTo(){},circle(){},fill(){},
        lineTo(x,y){if (y===0) tips.push(x);},rect(...args){rects.push(args);}};
    /** 只使用扫射矩形分支。 */
    const aim = Object.assign(new Aim(), {axis:null, strip, circle:null});
    aim.refreshZone();
    assert.deepEqual(rects, [[0,-64,672,128]]);
    add(1021,0); add(1020,0);
    assert.equal(strafe.autoTarget(0,0), null);
    assert.ok(session.choose('strafe-02'));
    aim.refreshZone();
    assert.deepEqual(rects, [[0,-64,720,128]]);
    assert.deepEqual(tips.slice(0,6), [70,190,310,430,550,670]);
    assert.equal(support.strafeLength(), 720);
    assert.deepEqual(strafe.autoTarget(0,0), {x:300,y:0});
    assert.equal(strafe.cast(301,0), false);
    assert.equal(strafe.cast(300,0), true);
    add(420,64); add(420,65); add(299,0);
    strafe.tick(2);
    assert.deepEqual(hits, [450,450]);
});

test('扫射施放锁定长度与伤害，途中升级仅下轮生效，满级不扩宽、不重复命中', () => {
    /** 两次途中升级分别跨过长度和伤害上限。 */
    const {app, strafe, add, hits, support} = setup();
    /** 四级长度的末端为九百七十二，五级为一千零二十。 */
    const session = app.combatData.cityEntries = airborneEntries(
        [['strafe-01',4],['strafe-02',4]], ['strafe-01','strafe-02','strafe-03'], 7);
    add(0,972); add(0,973); add(64,1020); add(65,1020); add(0,1021);
    assert.ok(strafe.cast(0,300));
    assert.ok(session.choose('strafe-02'));
    strafe.tick(2);
    assert.deepEqual(hits.splice(0), [630]);
    app.combatData.cityEntries = airborneEntries(session.snapshot().levels, ['strafe-01','common-01','strafe-03'], 7);
    assert.ok(strafe.cast(0,300));
    assert.ok(app.combatData.cityEntries.choose('strafe-01'));
    strafe.tick(2);
    assert.deepEqual(hits.splice(0), [630,630,630]);
    assert.ok(strafe.cast(0,300));
    strafe.tick(2);
    assert.deepEqual(hits, [675,675,675]);
    assert.equal(support.airstrikeCount(), 4);
    assert.equal(support.cityBlastRadius(support.STRIKE), 128);
});

test('扫射专属冷却与通用相乘，途中升级不回溯，同帧读档与空袭分别验档', async () => {
    /** 使用正式职业、时钟、技能和选牌。 */
    const {data,app,support,strike,strafe,warnings}=navalBattle();
    data.cityHeroId=1;
    data.cityEntries=airborneEntries([['common-08',5],['strafe-03',4]],['strafe-01','strafe-02','strafe-03'],7);
    /** 原技能面板使用两条独立冷却。 */
    const Panel=extractClass('assets/script/game/battle/ui/battleCommon/skillPanel.ts',
        ['strikeReady','launchAirstrike','launchStrafe'],{app,citySupportCooldown:support.citySupportCooldown},true);
    /** 先验证上一轮仍为十二秒。 */
    const panel=Object.assign(new Panel(),{strike,strafe});
    data.battleTimeSystem.elapsedSeconds=0;
    panel.launchStrafe(0,100);
    assert.ok(data.cityEntries.choose('strafe-03'));
    assert.ok(Math.abs(data.strafeRemaining-12)<1e-8);
    strafe.tick(2);
    data.battleTimeSystem.elapsedSeconds=12.1;
    panel.launchStrafe(0,100);
    panel.launchAirstrike(0,0,'x');
    assert.equal(data.strafeCastCooldown,11.25);
    assert.equal(data.airstrikeCastCooldown,112.5);
    /** 同帧浮点余量与完整冷却按各技能独立保存。 */
    const snapshot={battleElapsedSeconds:data.battleTimeSystem.elapsedSeconds,airstrikeCastCooldown:data.airstrikeCastCooldown,
        airstrikeRemaining:data.airstrikeRemaining,strafeCastCooldown:data.strafeCastCooldown,strafeRemaining:data.strafeRemaining};
    assert.ok(snapshot.strafeRemaining>11.25);
    /** 恢复时覆盖当前临时值。 */
    const save=supportSave(data,app,warnings,snapshot);
    data.strafeCastCooldown=20;
    data.strafeRemaining=0;
    await save.restorePendingBattle();
    assert.equal(data.strafeCastCooldown,11.25);
    assert.equal(data.strafeRemaining,snapshot.strafeRemaining);
    assert.equal(data.airstrikeCastCooldown,112.5);
    assert.deepEqual(warnings,[]);
    save._pendingSnapshot={...snapshot,airstrikeRemaining:10,airstrikeCastCooldown:112,strafeRemaining:7,strafeCastCooldown:11};
    await save.restorePendingBattle();
    assert.equal(data.strafeCastCooldown,20);
    assert.ok(Math.abs(data.strafeRemaining-7)<1e-8);
    assert.equal(data.airstrikeCastCooldown,150);
    assert.ok(Math.abs(data.airstrikeRemaining-10)<1e-8);
    assert.equal(warnings.length,2);
});

test('舰炮集中圈随通用半径缩放并按右上左下轮转，外圈维持基础单次伤害', () => {
    /** 满级外半径 315，集中半径 157.5，偏移 31.5。 */
    const {data, naval, add, hits, tick} = navalBattle();
    data.cityEntries = marineEntries([['common-07',5],['naval-01',5]]);
    naval.cast(100,-50);
    add(289,-50); add(100,139); add(-89,-50); add(100,-239);
    add(290,-50); add(415,-50); add(416,-50);
    for (let i = 0; i < 5; i++) {
        /** 集中边界内的一位目标加成，外圈边界内其余五位基础伤害。 */
        const expected = [240,240,240,240,240,240];
        expected[i % 4] = 360;
        tick(10+i);
        assert.deepEqual(hits.splice(0), expected);
    }
});

test('舰炮三种选牌在施放途中均不改写本轮，下一轮才启用新的集中、次数或冷却', () => {
    for (const id of ['naval-01','naval-02','naval-03']) {
        /** 从初始效果施放，实际提交一次选择。 */
        const {data, naval, add, hits, tick, button} = navalBattle();
        data.cityEntries = marineEntries([], ['naval-01','naval-02','naval-03']);
        naval.cast(0,0);
        assert.ok(data.cityEntries.choose(id));
        add(190,0);
        tick(10);
        assert.equal(button.seconds,75);
        tick(25);
        assert.deepEqual(hits.splice(0),Array(15).fill(240));
        tick(84.999);
        assert.equal(naval.ready(),false);
        tick(85);
        assert.equal(naval.ready(),true);
        naval.cast(0,0);
        tick(85);
        assert.equal(button.seconds,id === 'naval-03' ? 71.25 : 75);
        assert.deepEqual(hits,[id === 'naval-01' ? 264 : 240]);
        tick(100);
        assert.equal(hits.length,id === 'naval-02' ? 18 : 15);
    }
});

test('舰炮每级多三次，十五秒内均匀结算，跨帧不漏判，最后一次之后只保留表现', () => {
    for (let level = 1; level <= 5; level++) {
        /** 真实升级等级和本轮结算上限。 */
        const {data, naval, add, hits, tick, save} = navalBattle();
        /** 从基础十五次线性增长。 */
        const count = 15 + 3 * level;
        data.cityEntries = marineEntries([['naval-02',level]]);
        add(0,0);
        naval.cast(0,0);
        assert.equal(data.navalSupport.count,count);
        tick(10);
        assert.equal(hits.length,1);
        tick(10 + 15/count - 0.0001);
        assert.equal(hits.length,1);
        tick(10 + 15/count);
        assert.equal(hits.length,2);
        /** 同帧读档不得把浮点尾差误当作超前结算。 */
        const restored = save.readNavalSupport({navalSupport:data.navalSupport,battleElapsedSeconds:10 + 15/count});
        assert.equal(restored.next,2);
        tick(25 - 15/count - 0.0001);
        assert.equal(hits.length,count-1);
        tick(24.999);
        assert.equal(hits.length,count);
        assert.ok(naval.view);
        tick(25);
        assert.equal(naval.view,null);
        tick(30);
        assert.equal(hits.length,count);
    }
});

test('舰炮强化连续存读保留轮转、已结算序号和独立冷却，轰炸仍只吃通用成长', () => {
    /** 真实施放、序列化与重新创建控制器。 */
    const {data, naval, save, CityNaval, add, hits, tick, button, warnings} = navalBattle();
    data.cityEntries = marineEntries([['common-08',5],['naval-01',5],['naval-02',5],['naval-03',5]]);
    /** 同时施放轰炸，在同一区域只结算一次。 */
    const barrage = new CityNaval(true);
    add(126,0);
    barrage.cast(0,0);
    naval.cast(0,0);
    tick(10.5,barrage);
    assert.deepEqual(hits.splice(0),[900]);
    assert.equal(data.barrageSupport.cooldown,135);
    tick(11.5);
    assert.deepEqual(hits,[360,240,240,240]);
    /** 连续两次在同一秒恢复，下一轮从右侧重新开始。 */
    let active = naval;
    for (let i = 0; i < 2; i++) {
        active.destroy();
        /** 持久化不共享对象引用。 */
        const snapshot = JSON.parse(JSON.stringify({battleElapsedSeconds:11.5,navalSupport:data.navalSupport}));
        data.navalSupport = save.readNavalSupport(snapshot);
        active = new CityNaval();
        tick(11.5,active);
        assert.equal(data.navalSupport.next,4);
        assert.equal(data.navalSupport.cooldown,42.1875);
        assert.equal(button.seconds,40.6875);
        assert.equal(hits.length,4);
    }
    tick(12,active);
    assert.equal(hits[4],360);
    tick(25,active);
    assert.equal(hits.length,30);
    assert.equal(hits.filter(value=>value===360).length,8);
    tick(52.1874,active);
    assert.equal(active.ready(),false);
    tick(52.1875,active);
    assert.equal(active.ready(),true);
    assert.equal(barrage.ready(),false);
    assert.deepEqual(warnings,[]);
});

test('舰炮缺少成长字段的旧快照不追补，非法组合、超等级和超前序号只拒绝本技能', () => {
    /** 当前成长不可倒灌进旧施放。 */
    const {data, naval, save, add, hits, tick, warnings} = navalBattle();
    data.cityEntries = marineEntries([['naval-01',2],['naval-02',2]]);
    /** 有原始半径和冷却的旧版记录。 */
    const old = {x:0,y:0,start:10,next:0,damage:240,radius:210,cooldown:75};
    data.navalSupport = save.readNavalSupport({navalSupport:old,battleElapsedSeconds:10});
    add(0,0);
    tick(25,naval);
    assert.deepEqual(hits,Array(15).fill(240));
    /** 当前等级允许的上限为两级集中、二十一次。 */
    const valid = {...old,focus:2,count:21};
    assert.equal(save.readNavalSupport({navalSupport:valid,battleElapsedSeconds:25}).next,21);
    assert.equal(save.readNavalSupport({navalSupport:valid,battleElapsedSeconds:12.2}).next,3);
    assert.deepEqual(warnings,[]);
    /** 持久化受损场景只跳过异常的舰炮记录。 */
    const bad = [{focus:undefined},{count:undefined},{focus:-1},{focus:1.5},{focus:3},{count:14},
        {count:16},{count:24},{count:null},{next:2}];
    for (const patch of bad) {
        assert.equal(save.readNavalSupport({navalSupport:{...valid,...patch},battleElapsedSeconds:10.1}),null);
    }
    assert.equal(warnings.length,bad.length);
    assert.equal(save.readNavalSupport({barrageSupport:{...old,radius:360,cooldown:180},battleElapsedSeconds:10},true).next,0);
});


test('舰炮瞄准随集中等级刷新首个高亮圈，相同参数不重绘，轰炸不显示集中圈', () => {
    /** 真实支援定义与预览方法。 */
    const {data, support, NAVAL, BARRAGE} = navalBattle();
    const Aim = extractClass('assets/script/game/battle/ui/battleCommon/citySupportAim.ts',
        ['refreshZone'], {...support, Color:class {}}, true);
    /** 记录绘制的圆和重绘次数。 */
    const circles = [];
    let updates = 0;
    /** 仅替换画布。 */
    const strip = {clear(){updates++; circles.length=0;}, stroke(){}, fill(){}, moveTo(){}, lineTo(){},
        circle(...args){circles.push(args);}};
    /** 同一次选点过程中先选择一级集中，再切换至满级。 */
    const aim = Object.assign(new Aim(), {axis:()=>'x', strip, circle:NAVAL});
    data.cityEntries = marineEntries([], ['naval-01','naval-02','naval-03']);
    aim.refreshZone();
    assert.deepEqual(circles, [[0,0,210],[0,0,15]]);
    assert.ok(data.cityEntries.choose('naval-01'));
    aim.refreshZone();
    assert.deepEqual(circles, [[0,0,210],[NAVAL.offset(210,1),0,105],[0,0,15]]);
    assert.ok(Math.abs(circles[1][0]-88.2)<1e-8);
    aim.refreshZone();
    assert.equal(updates,2);
    data.cityEntries = marineEntries([['naval-01',5]]);
    aim.refreshZone();
    assert.equal(updates,3);
    assert.ok(Math.abs(circles[1][0]-21)<1e-8);
    data.cityEntries = marineEntries([['naval-01',5],['common-07',5]]);
    aim.refreshZone();
    assert.deepEqual(circles, [[0,0,315],[NAVAL.offset(315,5),0,157.5],[0,0,15]]);
    Object.assign(new Aim(), {axis:()=>'x', strip, circle:BARRAGE}).refreshZone();
    assert.deepEqual(circles, [[0,0,540],[0,0,15]]);
});

test('轰炸三种选牌在施放后不追溯，下一轮分别增加数量、范围或缩短冷却', () => {
    for (const id of ['barrage-01','barrage-02','barrage-03']) {
        /** 第九版正式成长记录，在首轮聚能途中选择。 */
        const {data, CityNaval, add, hits, tick, button} = navalBattle();
        data.cityEntries = marineEntries([], ['barrage-01','barrage-02','barrage-03'], 9);
        /** 选点边界和基础范围外的单位。 */
        const barrage = new CityNaval(true);
        add(660,0); add(696,0);
        barrage.cast(300,0);
        assert.ok(data.cityEntries.choose(id));
        tick(10,barrage);
        assert.deepEqual(barrage.barrageView.last,[300,0,360,0,0.45,1.35,9]);
        assert.equal(button.seconds,180);
        tick(10.6,barrage);
        assert.deepEqual(hits.splice(0),[900]);
        tick(189.99,barrage);
        assert.equal(barrage.ready(),false);
        tick(190,barrage);
        barrage.cast(300,0);
        tick(190,barrage);
        assert.equal(button.seconds,id === 'barrage-03' ? 171 : 180);
        assert.equal(barrage.barrageView.last[6],id === 'barrage-01' ? 10 : 9);
        assert.ok(Math.abs(data.barrageSupport.radius-(id === 'barrage-02' ? 396 : 360))<1e-8);
        tick(191,barrage);
        assert.deepEqual(hits,id === 'barrage-02' ? [900,900] : [id === 'barrage-01' ? 1000 : 900]);
    }
});

test('轰炸满级连续读档保留锁定伤害和冷却，临界帧落地仅一次，结算后不重放', () => {
    /** 施放前已获得所有轰炸、通用半径和冷却等级。 */
    const {data, CityNaval, save, hero, add, hits, tick, button, warnings} = navalBattle();
    data.cityEntries = marineEntries([['common-07',5],['common-08',5],['barrage-01',5],['barrage-02',5],['barrage-03',5]], [], 9);
    /** 连续换控制器模拟退出和恢复。 */
    let barrage = new CityNaval(true);
    add(810,0); add(811,0);
    barrage.cast(0,0);
    hero.stats.attack = 900;
    tick(10,barrage);
    assert.equal(data.barrageSupport.barrageCount,14);
    assert.equal(data.barrageSupport.damage,1400);
    assert.equal(button.seconds,101.25);
    for (const now of [10.1,10.2,10.4499,10.45,10.45,10.8,11.5]) {
        /** 本帧先读档再执行技能更新，包括同帧已结算的快照。 */
        const snapshot = JSON.parse(JSON.stringify({battleElapsedSeconds:now,barrageSupport:data.barrageSupport}));
        barrage.destroy();
        data.barrageSupport = save.readNavalSupport(snapshot,true);
        barrage = new CityNaval(true);
        tick(now,barrage);
        assert.equal(data.barrageSupport.damage,1400);
        assert.equal(data.barrageSupport.cooldown,101.25);
        assert.equal(data.barrageSupport.radius,810);
        if (now<11.35) assert.equal(barrage.barrageView.last[6],14);
        assert.deepEqual(hits,now<10.45 ? [] : [1400]);
    }
    tick(111.249,barrage);
    assert.equal(barrage.ready(),false);
    tick(111.25,barrage);
    assert.equal(barrage.ready(),true);
    assert.deepEqual(warnings,[]);
});

test('轰炸预览随专属范围更新，自动选点命中最外沿，不改变舰炮和选点上限', () => {
    /** 选点和命中共用正式技能参数。 */
    const {data, support, NAVAL, BARRAGE, naval, CityNaval, tick, add, hits} = navalBattle();
    data.cityEntries = marineEntries([['common-07',5],['common-08',5],['barrage-01',5],['barrage-02',4],['barrage-03',5]],
        ['barrage-02','naval-01','naval-02'],9);
    /** 实际瞄准方法与画布记录。 */
    const Aim = extractClass('assets/script/game/battle/ui/battleCommon/citySupportAim.ts',
        ['refreshZone'], {...support, Color:class {}}, true);
    /** 只记录圆心和半径。 */
    const circles = [];
    /** 选点画布替身。 */
    const strip = {clear(){circles.length=0;}, stroke(){}, fill(){}, moveTo(){}, lineTo(){},
        circle(...args){circles.push(args);}};
    /** 同一轮选点途中升级范围。 */
    const aim = Object.assign(new Aim(), {axis:()=>'x', strip, circle:BARRAGE});
    aim.refreshZone();
    assert.ok(Math.abs(circles[0][2]-756)<1e-8);
    assert.ok(data.cityEntries.choose('barrage-02'));
    aim.refreshZone();
    assert.deepEqual(circles,[[0,0,810],[0,0,15]]);
    Object.assign(new Aim(),{axis:()=>'x',strip,circle:NAVAL}).refreshZone();
    assert.deepEqual(circles,[[0,0,315],[0,0,15]]);
    naval.cast(0,0);
    assert.equal(data.navalSupport.cooldown,56.25);
    assert.equal(data.navalSupport.count,15);
    assert.equal(data.navalSupport.damage,240);
    /** 边界外无目标时不消耗，命中时按真实增强范围。 */
    const barrage = new CityNaval(true);
    data.cityAutoSupport=true;
    add(1111,0);
    tick(10,barrage);
    assert.equal(data.barrageSupport,undefined);
    add(1110,0);
    tick(10.25,barrage);
    assert.equal(data.barrageSupport.x,300);
    tick(10.8,barrage);
    assert.deepEqual(hits,[1400]);
});

test('旧档轰炸沿用九个光点，数量越级、非整数及技能串档被拒绝', () => {
    /** 读档时已经具有更高等级，也不重算历史伤害。 */
    const {data, CityNaval, save, add, hits, tick, warnings} = navalBattle();
    data.cityEntries = marineEntries([['barrage-01',2]],[],9);
    /** 无数量字段的旧施放记录。 */
    const old = {start:10,x:0,y:0,next:0,damage:900,radius:360,cooldown:180};
    data.barrageSupport = save.readNavalSupport({barrageSupport:old,battleElapsedSeconds:10},true);
    /** 使用实际恢复的技能运行一次。 */
    const barrage = new CityNaval(true);
    add(0,0);
    tick(10,barrage);
    assert.equal(barrage.barrageView.last[6],9);
    tick(10.6,barrage);
    assert.deepEqual(hits,[900]);
    assert.deepEqual(warnings,[]);
    for (const barrageCount of [8,9.5,12,15,null]) {
        assert.equal(save.readNavalSupport({barrageSupport:{...old,barrageCount},battleElapsedSeconds:10},true),null);
    }
    assert.equal(save.readNavalSupport({navalSupport:{...old,barrageCount:9,radius:210,cooldown:75},battleElapsedSeconds:10}),null);
    assert.equal(warnings.length,6);
});


test('轰炸九至十四个光点逐级更新，聚能和闪光位置一一对应，回到九个时无残留', () => {
    /** 加载实际绘制逻辑，预先放入画布以跳过节点创建。 */
    const code = ts.transpileModule(fs.readFileSync(path.join(root,'assets/script/game/battle/systems/cityBarrageView.ts'),'utf8'),
        {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
    /** 独立加载视图导出。 */
    const exports = {};
    new Function('require','exports',code)(name=>name==='cc' ? {Color:class {}} : {default:{}},exports);
    /** 同一个实例多次施放，记录聚能和闪光中心。 */
    const trails = [], flashes = [];
    /** 仅替换画布以及单个光点的绘制指令。 */
    const view = Object.assign(new exports.CityBarrageView(), {
        view:{clear(){},circle(){},stroke(){},fill(){}},
        trail(g,x,y){trails.push([x,y]);},flash(g,x,y){flashes.push([x,y]);},
    });
    for (const count of [9,10,11,12,13,14,9]) {
        view.draw(100,50,360,0.2,0.45,1.35,count);
        view.draw(100,50,360,0.45,0.45,1.35,count);
        assert.equal(trails.length,count);
        assert.equal(flashes.length,count);
        assert.equal(new Set(trails.map(point=>point.join(','))).size,count);
        assert.deepEqual(trails.sort(),flashes.sort());
        trails.length=flashes.length=0;
    }
});
