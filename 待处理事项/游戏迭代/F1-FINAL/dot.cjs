'use strict';
/** 本机临时预览，仅使用独立浏览器上下文。 */
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require(process.env.USERPROFILE+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright');
/** 不带参数从空档开始，辅助档只写入本次新会话。 */
const [mode='fresh',check]=process.argv.slice(2),origin='http://localhost:7456';
assert.ok(['fresh','rifle','shotgun'].includes(mode));
assert.equal(fs.realpathSync.native(__dirname).replaceAll('\\','/'),'G:/svn/cocosGame/BiohazardSquad/待处理事项/游戏迭代/F1-FINAL');
async function launch(){
    /** 每次独占日志目录。 */
    const dir=__dirname+'/dot-'+mode+'-'+require('node:crypto').randomUUID();
    fs.mkdirSync(dir);
    console.log(dir);
    /** 仅自检使用无头窗口。 */
    const browser=await chromium.launch({channel:'msedge',headless:check==='check',args:['--disable-background-networking','--force-device-scale-factor=0.8','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost']});
    /** 记录拦截与脚本异常，不导出账号数据。 */
    const events=[];
    try{
        const ctx=await browser.newContext({viewport:{width:750,height:894},serviceWorkers:'block',acceptDownloads:false});
        assert.deepEqual(await ctx.storageState(),{cookies:[],origins:[]});
        await ctx.routeWebSocket('**/*',ws=>{events.push(['socket',new URL(ws.url()).origin]);return ws.close()});
        await ctx.route('**/*',r=>{
            /** 仅本地预览读取。 */
            const req=r.request(),url=new URL(req.url());
            if(url.pathname==='/socket.io/')return r.fulfill({status:204});
            if(['GET','HEAD'].includes(req.method())&&(url.origin===origin||['data:','blob:'].includes(url.protocol)))return r.continue();
            events.push(['blocked',req.method(),url.origin,url.pathname]);
            return r.abort();
        });
        const page=await ctx.newPage();
        page.on('pageerror',e=>events.push(['error',e.message]));
        page.on('requestfailed',r=>events.push(['failed',new URL(r.url()).pathname,r.failure().errorText]));
        if(mode!=='fresh'){
            /** 已完成教程的模拟账号，初始英雄，无训练，无通关。 */
            const seed=JSON.parse(new Map(require('../L1-03B/隔离样本.json')).get('fixture:user:snapshot'));
            Object.assign(seed,{hasCompletedTutorial:true,hasCompletedFirstGameEntry:true,hasClosedTutorialHelp:true,homeTutorialCompletedMask:7,hasReportedTutorialStart:true,hasReportedTutorialFinish:true});
            Object.assign(seed.progress,{cityLoadout:mode,useHeroId:1,displayHeroId:1,clearedMapIdList:[],mapHighestUnlockedLevelRecord:{forest:1},gold:300});
            delete seed.progress.training;
            await page.addInitScript(snapshot=>{
                if(location.origin!=='http://localhost:7456'||localStorage.getItem('cosmic_hotdog:user:snapshot'))return;
                localStorage.setItem('cosmic_hotdog:saveControl:epoch','1');
                localStorage.setItem('cosmic_hotdog:user:snapshot',JSON.stringify(snapshot));
            },seed);
        }
        await page.goto(origin+'/');
        const canvas=page.locator('#GameCanvas');
        await canvas.waitFor();
        /** 以实际窗口就绪为准，避免慢机仍停留在加载画面。 */
        const ready=async name=>page.waitForFunction(target=>{
            if(!window.cc||!cc.director.getScene())return false;
            const active=cc.director.getScene().getComponentsInChildren(cc.Component).filter(c=>c.node.activeInHierarchy);
            return active.some(c=>c.constructor===cc.js.getClassByName(target))&&!active.some(c=>c.node.name==='loadingGameWindow');
        },name,{timeout:150000});
        /** 等预览器完成初始化再切换尺寸，避免首轮渲染沿用旧宽度。 */
        if((await canvas.boundingBox()).width!==390){
            await page.waitForFunction(()=>window.cc&&cc.director.getScene()&&cc.director.getScene().getChildByName('Canvas'),null,{timeout:120000});
            await page.locator('#view-select').click();
            await page.locator('li[data-device="Apple iPhone 12; 13; 14; 12/13 Pro"]').click();
        }
        await ready(mode==='fresh'?'BattleCommon':'startWindow');
        await page.waitForFunction(()=>Math.abs(cc.view.getVisibleSize().height-844*750/390)<2,null,{timeout:30000});
        await page.waitForTimeout(3000);
        const box=await canvas.boundingBox();
        events.push(box);
        assert.equal(box.width,390);
        assert.equal(Math.round(box.height),844);
        fs.writeFileSync(dir+'/start.png',await page.screenshot({clip:box}),{flag:'wx'});
        console.log('本机独立窗口已就绪，关闭窗口结束。',mode);
        if(check==='mouse'&&mode!=='fresh'){
            /** 专用自检参数，鼠标关闭签到后从大厅进备战，不改游戏数据。 */
            const click=async(x,y,ms)=>{
                await page.mouse.click(box.x+x,box.y+y);
                await page.waitForTimeout(ms);
            };
            await click(330,285,1200);
            await click(195,510,1000);
            await ready('battlePrepWindow');
            await page.waitForTimeout(1200);
            fs.writeFileSync(dir+'/prep.png',await page.screenshot({clip:box}),{flag:'wx'});
            assert.ok(await page.evaluate(()=>cc.director.getScene().getComponentsInChildren(cc.Component).some(c=>c.node.activeInHierarchy&&c.node.name==='battlePrepWindow')));
        }else if(check!=='check')await page.waitForEvent('close',{timeout:0});
    }finally{
        await browser.close();
        fs.writeFileSync(dir+'/events.json',JSON.stringify(events,null,2),{flag:'wx'});
    }
}
launch().catch(e=>{console.error(e);process.exitCode=1});
