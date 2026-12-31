'use strict';
/** 载入原工程命中逻辑和状态函数，仅替换引擎与下游记录。 */
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), ts = require('typescript');
const { root, extractClass } = require('./phase0TestHelpers.cjs');

/** 测试用位置。 */
class Vec3 {
    constructor() { this.set(0, 0, 0); }
    set(x, y, z) {
        if (typeof x === 'object') Object.assign(this, x);
        else Object.assign(this, { x, y, z });
    }
}

/** 正式线段查询。 */
const Registry = extractClass('assets/script/game/battle/systems/unitRegistrySystem.ts',
    ['findFirstHitTargetByBulletSegment','_getRuntimeSegmentHitProgress','_getSegmentHitProgress'], {Vec3}, true);
/** 保持生产实现的常量、命中回调和回收操作。 */
function compile(file) {
    return ts.transpileModule(fs.readFileSync(path.join(root, 'assets/script/game', file), 'utf8'), {
        compilerOptions:{experimentalDecorators:true, target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}
    }).outputText;
}
/** 正式组件脚本。 */
const primary = compile('weapon/bullet/primaryBullet.ts'), status = compile('battle/systems/cityRifleStatus.ts');
/** 多颗弹丸共享同一份只读快照。 */
const near = Object.freeze([Object.freeze({effectKey:'damage',value:100})]);
/** 远距快照同样禁止原地改写。 */
const far = Object.freeze([Object.freeze({effectKey:'damage',value:40})]);

/** 构造一组游戏目标。 */
function setup(weapon='shotgun') {
    /** 目标在横轴上的间距为十。 */
    const targets = Array.from({length:7}, (_,i)=>({
        unitId:i+1, campId:2, unitType:'enemy', hitShape:null, node:i+1, stats:{isDead:false},
        controller:{unitData:{key:'city_zombie_110',unitType:'enemy'}},
        body:{getWorldPosition:p=>p.set((i+1)*10,0,0)}
    }));
    /** 记录命中和击退，不允许出现点燃。 */
    const hits = [], pushes = [];
    /** 仅替代场景查询、回收和效果下游。 */
    const app = {combatData:{cityWeapon:weapon,useCityRifle:true,autoPlay:{sources:new Set()},
        unitRegistrySystem:Object.assign(new Registry(),{
            getUnitsNearTargetWorldBounds:()=>targets, _isRuntimeTargetable:()=>true, getUnit:id=>targets[id-1]
        }),
        battleEffectSystem:{
            applyDamageOverTime(){assert.fail('霰弹不能点燃');},
            applyKnockbackEffect(direction,distance,time,id){pushes.push([id,distance,time]);}
        }},objectPoolManager:{recycle(){}}};
    /** 状态与弹丸使用同一应用对象。 */
    const effects = {}, output = {};
    new Function('exports','require',status)(effects,()=>({default:app}));
    /** 引擎依赖。 */
    const imports = {
        cc:{Vec3,_decorator:{ccclass:()=>cls=>cls}},
        '../../../app':{default:app},'../base/bulletBase':{bulletBase:class {constructor(){this.views={};}}},
        '../../battle/systems/cityRifleStatus':effects,
    };
    new Function('exports','require','Math',primary)(output,k=>imports[k],
        Object.assign(Object.create(Math),{random:()=>assert.fail('固定追加目标数不应消耗随机数')}));
    /** 投入独立弹丸，复用近远参数。 */
    function spawn(pierce,push,falloffDistance=20) {
        /** 只替代动画和最终伤害记录。 */
        const bullet = Object.assign(new output.PrimaryBullet(),{
            [weapon==='hmg'?'cityMgHit':'cityShotgunHit']:{pierce,push},skillEffectList:near,farEffects:far,falloffDistance,
            _isFlying:true,hitRadius:1,campId:1,damageRange:0,node:{setWorldPosition(){}},
            applyDamageToRuntime(unit){hits.push([unit.unitId,this.skillEffectList[0].value]);},
            canApplyDamageToRuntime:unit=>!unit.stats.isDead,
            playHitEffectAtWorldPosition(){},playHero1AttackHitSoundIfNeeded(){},
            playHitEffectAtCurrentPosition(){},unregisterProjectileFrameTask(){},
        });
        bullet.views.img={};
        return {bullet,step(x){bullet._worldPosition.set(x,0,0);bullet.processFrameTask(0.1);}};
    }
    return {targets,hits,pushes,spawn};
}

test('霰弹穿透按各命中点判定远近，边界仍属近距，跨帧不重击，其他弹丸不继承衰减',()=>{
    /** 一发命中四个单位，另一次首目标直接在远区。 */
    const {hits,spawn}=setup();
    /** 跨帧移动的第一颗弹丸。 */
    const first=spawn(3,0);
    first.step(10);
    first.step(10);
    first.step(70);
    assert.deepEqual(hits,[[1,100],[2,80],[3,25.6],[4,25.6*0.8]]);
    assert.equal(first.bullet.cityShotgunHit,null);
    assert.equal(first.bullet.cityPiercedIds,null);
    assert.equal(first.bullet.farEffects,null);
    spawn(1,0,5).step(70);
    spawn(0,0).step(70);
    assert.deepEqual(hits.slice(4),[[1,40],[2,32],[1,100]]);
});

for(const weapon of ['shotgun','hmg']) test(weapon+'满级最多追加五个不同目标，精英、首领、关底精英及死亡目标免疫击退',()=>{
    /** 仅第一和第六个单位满足普通丧尸击退条件。 */
    const {targets,hits,pushes,spawn}=setup(weapon);
    targets[1].controller.unitData.unitType='elites';
    targets[2].controller.unitData.unitType='boss';
    targets[3].controller.unitData.isStageVictoryElite=true;
    targets[4].stats.isDead=true;
    spawn(5,5).step(75);
    assert.deepEqual(hits.map(h=>h[0]),[1,2,3,4,5,6]);
    assert.deepEqual(pushes,[[1,40,0.12],[6,40,0.12]]);
    spawn(0,1).step(75);
    assert.deepEqual(pushes.at(-1),[1,8,0.12]);
});
