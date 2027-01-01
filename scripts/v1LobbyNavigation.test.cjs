'use strict';
/** 运行正式 LobbyPage.mount、捕获监听和底栏点击；仅模拟引擎节点、布局资源和异步窗口。 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname,'../assets/script/game/window/lobbyPage.ts'),'utf8');
const script = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const tick = () => new Promise(resolve => setImmediate(resolve));
class Node {
    static EventType = { TOUCH_END:'end', NODE_DESTROYED:'destroy' };
    constructor(name) { Object.assign(this,{name,children:[],components:new Map(),events:[],active:true}); }
    addChild(child) { child.setParent(this); }
    setParent(parent) {
        if (this.parent) this.parent.children.splice(this.getSiblingIndex(),1);
        this.parent = parent;
        parent.children.push(this);
    }
    getSiblingIndex() { return this.parent.children.indexOf(this); }
    setSiblingIndex(index) {
        this.parent.children.splice(this.getSiblingIndex(),1);
        this.parent.children.splice(index,0,this);
    }
    addComponent(kind) { const c = new kind(); this.components.set(kind,c); return c; }
    getComponent(kind) { return this.components.get(kind); }
    setPosition(x,y) { this.position = {x,y}; }
    setScale(x,y) { this.scale = {x,y}; }
    on(type,fn,ctx) { if(type==='end') this.events.push(fn.bind(ctx)); }
    once() {}
    tap() {
        const event = {target:this,getUILocation:()=>({subtract:()=>({length:()=>0})}),getUIStartLocation:()=>({})};
        const chain = [];
        for (let n=this;n;n=n.parent) chain.unshift(n);
        for (const node of chain) for (const fn of node.events) {
            fn(event);
            if (event.propagationStopped) return;
        }
    }
}
async function setup(highestClearedMapId = 10, developmentAccess = false) {
    /** 覆盖大厅常驻层及普通弹窗层级。 */
    const windows = new Node('windows'), resident = new Node('resident');
    windows.addChild(resident);
    const pending = [], tips = [], animations = [];
    const names = ['05_Shop','02_Equipment','01_Home','03_Character','04_Talent'];
    const events = {GAME_SHOP_WINDOW:0,GAME_EQUIP_WINDOW:1,GAME_HERO_WINDOW:3,GAME_TALENT_WINDOW:4};
    const cc = {Node, UITransform:class {setContentSize(){}}, UIOpacity:class {}, Sprite:class {static SizeMode={CUSTOM:1}}, Label:class {},
        Mask:class {}, Color:class {}, isValid:n=>!!n && !n.dead, view:{getVisibleSize:()=>({width:750,height:1600}),on(){}},
        Tween:{stopAllByTarget(){}},tween:c=>({to:(duration,props)=>({start(){animations.push(duration);Object.assign(c,props);}})})};
    const app = {audioMgr:{playClickClip(){}},notification:{on(){}},userModel:{highestClearedMapId}, developmentAccess,
        dataConfig:{getTable:()=>require('../assets/res/gameConfig/mapData.json')},
        uiMgr:{residentWindowNode:resident,showTopWindow:(_,msg)=>tips.push(msg),showWindow:async(index,_,animated)=>{
            assert.equal(animated,false);
            const target = await make(index);
            target.uiReady = new Promise(resolve=>target.resolve=resolve);
            pending.push(target);
            return target;
        }}};
    class LobbyHud { constructor(page){this.root=new Node('hud');page.root.addChild(this.root);} refresh(){} }
    const mod = {};
    new Function('require','exports','console',script)(key=>({cc,'../../app':{default:app},'./lobbyHud':{LobbyHud},
        '../../appEventType':{AppEventType:events}})[key],mod,{error(){}});
    const Page = mod.LobbyPage;
    Page.load = async()=>({page:new Page(),layout:{layers:Array.from({length:56},(_,i)=>({
        type:'sprite',id:i===40?'panel':'piece',x:0,y:0,w:750,h:1334,mode:i===0?'cover':'stretch',opacity:1}))}});
    Page.prototype.frame=()=>({originalSize:{width:750,height:1334}});
    Page.prototype.text=()=>{};
    async function make(index) {
        const holder=new Node('holder'),node=new Node(names[index]);
        holder.active=index===2;
        (index===2?resident:windows).addChild(holder);
        holder.addChild(node);
        const owner={node,holder,closeImmediately(){this.isClosing=true;node.dead=true;},
            notifyWindowShowFinished(){this.shown=true;}};
        owner.page=await Page.mount(owner,names[index]);
        owner.body=new Node('business');
        owner.page.root.addChild(owner.body);
        owner.tap=i=>owner.page.layers[41+i*3].tap();
        return owner;
    }
    return {home:await make(2),windows,pending,tips,animations,app,make};
}
test('大厅→装备→角色→训练→商店→大厅：仅内容淡入，导航仍在捕获链顶层',async()=>{
    const {home,pending,animations}=await setup();
    let source=home;
    for(const i of [1,3,4,0]){
        source.tap(i);
        assert.equal(source.page.isSwitching,true);
        await tick();
        const target=pending.shift();
        assert.equal(target.holder.active,false);
        target.resolve(true);
        await tick();
        assert.ok(target.shown && target.holder.active);
        assert.equal(target.body.parent.name,'lobbyContent');
        assert.equal(target.page.root.children.at(-1),target.page.layers[41].parent);
        if(source!==home) assert.ok(source.isClosing && !source.holder.active);
        source=target;
    }
    source.tap(2);
    assert.ok(source.isClosing && !source.holder.active && home.holder.active);
    assert.deepEqual(animations,Array(5).fill(0.16));
});
test('快点去重、乱序完成不覆盖最后选择、真弹窗仍在上方',async()=>{
    const {home,pending,windows,tips}=await setup();
    home.tap(0); home.tap(0); home.tap(4);
    await tick();
    assert.equal(pending.length,2);
    const modal=new Node('confirm');
    windows.addChild(modal);
    pending[1].resolve(true);
    await tick();
    pending[0].resolve(true);
    await tick();
    assert.ok(pending[1].shown && pending[0].isClosing && !pending[0].shown);
    assert.ok(modal.getSiblingIndex()>pending[1].holder.getSiblingIndex());
    assert.equal(tips.length,0);
});
test('点击当前页取消、首屏失败可重试、账号冻结阻止切换',async()=>{
    const {home,pending,tips,app}=await setup();
    home.tap(1);home.tap(2);
    await tick();
    pending[0].resolve(true);
    await tick();
    assert.ok(pending[0].isClosing && !pending[0].shown);
    home.tap(1);
    await tick();
    pending[1].resolve(false);
    await tick();
    assert.ok(!home.page.isSwitching && pending[1].isClosing && tips.length===1);
    home.tap(1);
    await tick();
    app.userModel.trainingWriteBlocked=true;
    pending[2].resolve(true);
    await tick();
    home.tap(3);
    await tick();
    assert.ok(pending[2].isClosing && !pending[2].shown && pending.length===3);
});

test('引导直达页尚未播完旧入场动画就返回大厅：实际引导恢复下一项且展示回调一次',async()=>{
    const {extractClass}=require('./phase0TestHelpers.cjs');
    const {make}=await setup();
    const feature=await make(4);
    feature.holder.active=true;
    const app={uiMgr:{hideItemDesc(){}}};
    /** 正式回调方法及引导等待方法，模拟 Cocos 当前动画尚未完成。 */
    const Base=extractClass('assets/script/framework/base/baseWindow.ts',
        ['notifyWindowShowFinished','notifyWindowCloseStarted','closeImmediately'],{app},true);
    const Tutorial=extractClass('assets/script/game/window/homeNoviceTutorial.ts',
        ['openFeatureWindow','onHomeVisibleChanged','showNextStep'],{isValid:n=>!n.dead},true);
    const tutorial=new Tutorial();
    let next=0, show=0;
    Object.assign(tutorial,{node:{active:true},_homeMain:{activeInHierarchy:true},
        _stepIndex:1,_steps:[{},{}],showCurrentStep(){next++;}});
    function homeVisible(active){
        if(tutorial._homeMain.activeInHierarchy===active)return;
        tutorial._homeMain.activeInHierarchy=active;
        tutorial.onHomeVisibleChanged();
    }
    feature.node.parent.destroy=()=>{feature.node.dead=true;};
    Object.assign(feature,{
        _hasWindowCloseStarted:false,
        _onWindowShowFinished:()=>{show++;homeVisible(false);},
        _onWindowCloseStarted:()=>homeVisible(true),
        notifyWindowShowFinished:Base.prototype.notifyWindowShowFinished,
        notifyWindowCloseStarted:Base.prototype.notifyWindowCloseStarted,
        closeImmediately:Base.prototype.closeImmediately,
    });
    await tutorial.openFeatureWindow({open:async()=>feature});
    assert.equal(tutorial.node.active,false);
    assert.equal(tutorial._waitingForFeature,true);
    feature.tap(2);
    assert.equal(tutorial._waitingForFeature,false);
    assert.equal(tutorial.node.active,true);
    assert.equal(next,1);
    feature.notifyWindowShowFinished(); // 迟到的旧动画回调
    assert.equal(show,1);
    assert.equal(next,1);
});

test('零通关大厅实际点击装备、角色、训练，开发可进入，正式仍检查关卡',async()=>{
    for(const dev of [false,true]) for(const index of [1,3,4]) {
        /** 从零通关主页点击指定底栏。 */
        const {home,pending,tips}=await setup(0,dev);
        home.tap(index);
        await tick();
        if(!dev && index!==1) {
            assert.equal(pending.length,0);
            assert.match(tips[0],/通关/);
            continue;
        }
        assert.equal(tips.length,0);
        assert.equal(pending.length,1);
        pending[0].resolve(true);
        await tick();
        assert.ok(pending[0].shown && pending[0].holder.active);
    }
});
