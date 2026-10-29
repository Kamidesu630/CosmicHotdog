'use strict';
/** 测试、断言及正式源码执行器。 */
const test=require('node:test');
const assert=require('node:assert/strict');
const {extractClass,readConfig}=require('./phase0TestHelpers.cjs');

/** 运行真实地图弹丸预加载，使用空对象池复现首次进入战斗。 */
function createPreloader(overrides={}){
    /** 模拟资源加载完成后才可使用的对象池注册信息。 */
    const configs=new Map();
    const calls=[];
    const app={dataConfig:{getTable:name=>Object.hasOwn(overrides,name)?overrides[name]:readConfig(name)},objectPoolManager:{
        async registerConfigByPath(...args){await Promise.resolve();configs.set(args[0],args);calls.push(args);}}};
    const Init=extractClass('assets/script/game/battle/systems/mapInitSystems.ts',[
        '_collectBattleBulletDataList','_pushBulletDataById','_preloadBattleBulletPools','_buildHitEffectFallbackConfigMap','_mergeHitEffectConfig','_readRequiredStringField',
    ],{app,PoolCapacityPolicy:{REUSE_OLDEST:'reuseOldest'},resolveMapDropSpawnType:id=>id>=400&&id<500?'building':'enemy'});
    return {app,configs,calls,init:Object.assign(new Init(),{_mapData:readConfig('mapData')[1]})};
}

test('原始波次仅蜘蛛时仍注册生态及GM远程怪的复用弹丸和命中特效，按键去重',async()=>{
    /** 不含任何远程怪的原始波次，动态生成巫婆仍必须可发射。 */
    const wave={1:{enemyId:[110]}};
    const battle=createPreloader({spawnWaveData1:wave});
    battle.init._mapData={spawnWave:'spawnWaveData1'};
    const tasks=[];
    battle.init._preloadBattleBulletPools(tasks);
    await Promise.all(tasks);
    assert.equal(battle.calls.filter(args=>args[0]==='bullet_1').length,1);
    assert.equal(battle.calls.filter(args=>args[0]==='bullet_2').length,1);
    assert.equal(battle.calls.filter(args=>args[0]==='bullet_3').length,1);
    assert.equal(battle.calls.filter(args=>args[0]==='bullet_1_hit').length,1);
    /** Boss 技能独立弹丸和普通远程怪弹丸分别注册，命中特效按配置复用 */
    const bossRow=readConfig('bulletData')[2];
    assert.equal(battle.configs.get(bossRow.key)[1],bossRow.prefab);
    assert.equal(battle.configs.get(bossRow.key)[4],bossRow.bundle);
    assert.equal(battle.configs.get(bossRow.key)[5],bossRow.scriptName);
    const row=readConfig('bulletData')[1];
    assert.equal(battle.configs.get(row.key)[1],row.prefab);
    assert.equal(battle.configs.get(row.key)[4],row.bundle);
    assert.equal(battle.configs.get(row.key)[5],row.scriptName);
    assert.equal(battle.configs.get(row.hitKey)[1],row.hitPrefab);
    /** 原远程发射方法使用注册好的键，不增加临时加载或新弹丸资源。 */
    const Shot=extractClass('assets/script/game/entity/unit/unitRangedAttack.ts',['_spawnSingleBullet'],{app:battle.app,RADIAN_TO_DEGREE:180/Math.PI});
    let spawned=0;
    battle.app.objectPoolManager.spawnAndInit=async key=>{
        assert.ok(battle.configs.has(key),'对象池配置不存在: '+key);
        spawned++;
        return {active:false,setWorldPosition(){}};
    };
    const shot=Object.assign(new Shot(),{_bulletData:row,_fireWorldPosition:{},_targetWorldPosition:{},
        _rotateDirection2D:direction=>direction,_initializeBulletNode(){}});
    battle.app.combatData={worldRoot:{bulletRoot:{}}};
    await shot._spawnSingleBullet({x:1,y:0},0,{},{});
    assert.equal(spawned,1);
});

test('全部40关均覆盖所有单位远程弹丸，地图事件建筑弹丸仍被保留',()=>{
    /** 当前全部配置使用的单位弹丸编号。 */
    const units=readConfig('unitData');
    const required=new Set(Object.values(units).filter(row=>row.useBulletId>0).map(row=>readConfig('bulletData')[row.useBulletId].key));
    const battle=createPreloader();
    for(const map of Object.values(readConfig('mapData'))){
        battle.init._mapData=map;
        const keys=new Set(battle.init._collectBattleBulletDataList().map(entry=>entry.bulletData.key));
        assert.ok(keys.has('bullet_2'));
        assert.ok(keys.has('bullet_3'));
        for(const key of required)assert.ok(keys.has(key));
    }
    /** 建筑使用独立弹丸，不能因单位依赖改造而漏掉。 */
    const bullet={...readConfig('bulletData')[1],key:'buildingBullet'};
    const events=createPreloader({unitData:{110:{useBulletId:0}},bulletData:{2:bullet},buildingData:{401:{useBulletId:2}},
        eventWave:{1:{enemyId:[110],eventPool:[401]}}});
    events.init._mapData={spawnWave:'eventWave'};
    assert.deepEqual(events.init._collectBattleBulletDataList().map(entry=>entry.bulletData.key),['buildingBullet']);
});

test('单位引用不存在的弹丸时在预加载阶段明确报错',()=>{
    /** 不在波次内的单位依赖错误同样要提前暴露。 */
    const battle=createPreloader({unitData:{104:{useBulletId:999}}});
    assert.throws(()=>battle.init._collectBattleBulletDataList(),/单位 unitId=104.*关联子弹配置不存在/);
});
