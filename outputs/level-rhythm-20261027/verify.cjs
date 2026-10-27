'use strict';
/** 文件、路径、断言和保护目录摘要工具。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
/** 验证默认读取正式导表器的隔离产物，绝不读取旧运行表作为新关卡。 */
process.env.LEVEL_CONFIG_DIR = path.join(__dirname, 'generated-json');
const { read, loader, sourceModel, growth, tier, root } = require('./model.cjs');
const helpers = require('../../scripts/phase0TestHelpers.cjs');
/** 本轮设计记录与旧配置。 */
const plan = JSON.parse(fs.readFileSync(path.join(__dirname, 'plan.json'), 'utf8'));
const before = name => JSON.parse(fs.readFileSync(path.join(__dirname, 'backup/gameConfig', name + '.json'), 'utf8'));
const cache = new Map();
const table = name => { if (!cache.has(name)) cache.set(name, read(name)); return cache.get(name); };
const Stage = loader(table);
const Baseline = loader(before);
const units = table('unitData');
/** 正式受伤公式，按真实护甲计算接触伤害，免疫护盾不纳入理论值。 */
const Incoming = helpers.extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['calculateTakenDamage'], {}, true);
/** 当前Boss技能解锁与环形弹幕等级，使用正式成长函数。 */
const { getBrideSkillProgress } = helpers.load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
/** 汇总真实加载后的配置，不手写第二套生态或集群计算。 */
function summarize(id, Type, maps) {
    /** 正式运行时、静态地图以及统计容器。 */
    const instance = Object.assign(new Type(), { _mapId: id, _battleMode: 'normal' });
    instance.buildSpawnRuntime();
    const runtime = instance._currentStageRuntime;
    const map = maps[id];
    const row = { id, seconds: runtime.plannedDuration, waves: runtime.waveList.length, daytime: map.daytime,
        ordinary: 0, elite: 0, boss: 0, clusterPulses: 0, clusterDirections: 0, maxBurst: 0,
        eliteTimeline: [], bossTimeline: [], phases: Array(10).fill(0), ehp: Array(10).fill(0),
        phaseExperience: Array(10).fill(0),secondHalfEhp: 0, experience: 0, clearJade: map.rewardNum[0] };
    for (const wave of runtime.waveList) {
        if (wave.isClusterWave) { row.clusterPulses++; row.clusterDirections += wave.clusterCount; row.maxBurst = Math.max(row.maxBurst, wave.totalCount); }
        assert.equal(wave.totalCount, wave.enemySpawnList.reduce((sum, entry) => sum + entry.count, 0), `波预算 ${id}/${wave.wave}`);
        for (const entry of wave.enemySpawnList) {
            /** 当前实际怪种，含加载器按波次编号替换的精英。 */
            const unit = units[entry.enemyId];
            assert.ok(unit, `怪物缺失 ${id}/${entry.enemyId}`);
            assert.ok(Number.isSafeInteger(entry.count) && entry.count > 0);
            row[unit.unitType === 'boss' ? 'boss' : unit.unitType === 'elites' ? 'elite' : 'ordinary'] += entry.count;
            if (unit.unitType !== 'enemy') {
                const half = wave.startTime >= row.seconds / 2 ? unit.unitType === 'boss' ? runtime.secondHalfBossScaling : runtime.secondHalfScaling : { health:1,armor:1,attack:1 };
                const summary = { at: wave.startTime, id: entry.enemyId, count: entry.count, multiplier: wave.baseMultiplier,
                    ehp: unit.health * wave.baseMultiplier * half.health * (1 + unit.armor * wave.baseMultiplier * half.armor / 100),
                    rawContact: unit.attack * wave.baseMultiplier * half.attack };
                (unit.unitType === 'boss' ? row.bossTimeline : row.eliteTimeline).push(summary);
            }
            if (wave.isClusterWave) assert.equal(unit.canCluster, true, `禁用集群怪 ${id}/${entry.enemyId}`);
            for (let number = 0; number < entry.count; number++) {
                /** 与生成间隔一致的实际出生时刻和所属节奏段。 */
                const at = wave.startTime + number * entry.spawnInterval;
                assert.ok(at < row.seconds, `超时生成 ${id}/${wave.wave}`);
                if (unit.unitType !== 'enemy') continue;
                const phase = Math.min(9, Math.floor(at / row.seconds * 10));
                const half = at >= row.seconds / 2 ? runtime.secondHalfScaling : { health:1, armor:1, experience:1 };
                const ehp = unit.health * wave.baseMultiplier * half.health * (1 + unit.armor * wave.baseMultiplier * half.armor / 100);
                row.phases[phase]++;
                row.ehp[phase] += ehp;
                if (at >= row.seconds / 2) row.secondHalfEhp += ehp;
                const experience = table('dropItemData')[502].effectValue[0] * unit.experienceDropMultiplier * half.experience * .7;
                row.experience += experience;
                row.phaseExperience[phase] += experience;
            }
        }
    }
    row.expectedKills = Math.round(row.ordinary * .7);
    row.expectedLevel = 1;
    /** 经验只统计70%击杀并拾取，不假定100%清场，也不改经验源数值。 */
    let remaining = row.experience;
    while (row.expectedLevel < 100 && remaining >= table('expData')[row.expectedLevel].needExp) remaining -= table('expData')[row.expectedLevel++].needExp;
    row.enemyBoxes = row.elite + row.boss;
    row.guaranteedEnemyJade = row.elite * Math.ceil(id / 10) * 5 + row.boss * (Math.ceil(id / 10) * 5 + 5);
    return row;
}
/** 全200关读取和完整结构约束。 */
const stages = [];
const baseline = [];
const maps = table('mapData');
const oldMaps = before('mapData');
const signatures = new Map();
for (let id = 1; id <= 200; id++) {
    /** 当前关卡与变更前对应数据。 */
    const row = summarize(id, Stage, maps);
    const old = summarize(id, Baseline, oldMaps);
    stages.push(row); baseline.push(old);
    if (id <= 10) {
        assert.equal(row.seconds, old.seconds);
        assert.deepEqual(table(`spawnWaveData${id}`), before(`spawnWaveData${id}`), `前十关波次不变 ${id}`);
        continue;
    }
    /** 设计约束与正式导表后的数值分别核对，避免两位小数舍入掩盖偏差。 */
    const target = plan.design[id - 11];
    assert.equal(maps[id].spawnWave, `spawnWaveData${id}`);
    assert.equal(row.seconds, target.duration);
    assert.ok(row.seconds >= stages[id - 2].seconds && row.seconds <= 900);
    assert.equal(row.elite, target.eliteCount);
    assert.equal(row.boss, target.bossCount);
    assert.ok(row.boss <= 2);
    assert.ok(!row.daytime || row.boss === 1);
    assert.ok(row.maxBurst <= 100, `单次集群过大 ${id}`);
    assert.ok(row.eliteTimeline.every(entry => entry.count <= 3));
    assert.ok(Math.abs(row.secondHalfEhp / (row.seconds / 2) / target.targetLoad - 1) < .055, `负荷舍入偏差 ${id}`);
    assert.equal(row.clearJade + row.guaranteedEnemyJade, old.clearJade + old.guaranteedEnemyJade, `固定勾玉总量 ${id}`);
    assert.deepEqual(maps[id].reward, [501]);
    assert.equal(maps[id].physical, oldMaps[id].physical);
    /** 持续波完全覆盖全局，末波非集群，且绝不在结算前突然断刷。 */
    const ordinary = Object.values(table(maps[id].spawnWave)).filter(wave => !wave.bossWave && !wave.isClusterWave && wave.enemyId[0] === 110);
    assert.equal(ordinary[0].startTime, 0);
    for (let index = 1; index < ordinary.length; index++) assert.equal(ordinary[index].startTime, ordinary[index - 1].startTime + ordinary[index - 1].duration);
    assert.equal(ordinary.at(-1).startTime, row.seconds - 30);
    assert.equal(ordinary.at(-1).duration, 30);
    /** 记录重复时间结构供复核，而不是把数值微差当作独立节奏。 */
    const signature = JSON.stringify(Object.values(table(maps[id].spawnWave)).map(wave => [wave.startTime,wave.duration,wave.isClusterWave,wave.clusterWave,wave.bossWave,units[wave.enemyId[0]].unitType]));
    if (!signatures.has(signature)) signatures.set(signature, []);
    signatures.get(signature).push(id);
}
/** 同章相邻关不能只是复制模板。 */
assert.ok(signatures.size >= 180, `独立时间结构不足 ${signatures.size}`);
assert.equal(stages[179].seconds, 900);
/** 玩家成长下的Boss战时、精英考核和普通怪压力，不使用展示战力估算。 */
const combat = [];
for (const id of [1,10,20,30,40,50,60,80,100,120,150,151,170,180,199,200]) {
    for (const scenario of ['零局外','正常散件','额外养成','偏弱构筑','强势构筑']) {
        /** 三组真实属性输入，不将签到套视为必备。 */
        const currentTier = scenario === '零局外' ? { name: scenario, star:0,talent:0,upgrade:0,grade:1,enhance:1,fullGear:false }
            : scenario === '额外养成' ? { ...tier(id), star:Math.min(5,tier(id).star+1),talent:Math.min(100,tier(id).talent+20) } : tier(id);
        const build = growth.builds[scenario==='偏弱构筑'?0:scenario==='强势构筑'?2:1];
        const player = growth.player(currentTier, build);
        const crowd = growth.output(player, build, 0, false).crowd;
        const single = growth.output(player, build, 0, false).single;
        const bossSingle = growth.output(player, build, 0, true).single;
        const incoming = Object.assign(new Incoming(), { armor:player.state.get('armor'),armorConstant:100,damageReductionPercent:player.state.get('damageReduction') });
        const row = stages[id - 1];
        /** 用局内升级预算估计最早成型阶段，额外宝箱词条不作为必得升级。 */
        const buildBudget = build.weapons.length*build.level+build.attack+build.crit+build.cooldown;
        const experienceNeeded = Array.from({length:buildBudget},(_,index)=>table('expData')[index+1].needExp).reduce((sum,value)=>sum+value,0);
        let accumulated = 0;
        const maturityPhase = row.phaseExperience.findIndex(value=>{accumulated+=value;return accumulated>=experienceNeeded;});
        const maturityUpperBound = maturityPhase===-1?null:(maturityPhase+1)*row.seconds/10;
        const bosses = row.bossTimeline.map(entry => {
            /** 每种已解锁技能的单次命中和预警，不把全弹命中混同单发伤害。 */
            const progress = getBrideSkillProgress(maps[id].bossLevel);
            const skills = progress.skills.map(skillId => {
                const rows = Object.values(table(table('enemySkillData')[skillId].table));
                const skill = rows.find(value=>value.skillId===skillId&&value.level===(skillId===108?progress.barrageLevel:1));
                assert.ok(skill, `Boss技能缺失 ${id}/${skillId}`);
                return { skillId,reaction:skill.reaction,cooldown:skill.cooldown,
                    oneHit:Math.max(1,incoming.calculateTakenDamage(skill.damage*entry.rawContact/units[301].attack)) };
            });
            return { ...entry, ttk:entry.ehp / bossSingle,available:row.seconds-entry.at,
                contact:Math.max(1,incoming.calculateTakenDamage(entry.rawContact)),skills };
        });
        if (scenario === '正常散件' && id > 10 && row.daytime) for (const boss of bosses) assert.ok(boss.ttk < boss.available * .7, `Boss战斗窗口不足 ${id}`);
        combat.push({ id,scenario,tier:currentTier,build,buildBudget,maturityUpperBound,attack:player.state.get('attack'),hp:player.state.get('maxHp'),armor:player.state.get('armor'),
            crowd,single,bossSingle,latePressure:row.secondHalfEhp/(row.seconds/2)/crowd,peakPressure:Math.max(...row.ehp)/(row.seconds/10)/crowd,
            eliteSeconds:row.eliteTimeline.map(entry=>({at:entry.at,id:entry.id,ttk:entry.ehp/single})),bosses,
            twoBossSingleHitOverlap:bosses.length===2?bosses.reduce((sum,boss)=>sum+Math.max(...boss.skills.map(skill=>skill.oneHit)),0):null });
    }
}
/** 固定种子复用正式宝箱、装备、强化扣费和商店抽样，对比有无签到套及补给情景。 */
const economicModel = sourceModel('balanceV2.cjs', '\nmodule.exports.economy = economy;');
const economy = [];
for (const [games, sign] of [[12,false],[12,true],[16,false],[16,true]]) {
    console.log(`经济仿真：${games}局/日，签到套${sign}，每组200个账号`);
    economy.push({ games,sign,before:economicModel.economy(baseline,games,sign,200),after:economicModel.economy(stages,games,sign,200) });
}
/** 演示目录与所有业务脚本逐文件校验，新增输出不在此范围。 */
const protectedBefore = JSON.parse(fs.readFileSync(path.join(__dirname,'protected-before.json'),'utf8'));
const changedProtected = Object.entries(protectedBefore).filter(([relative,hash])=>crypto.createHash('sha256').update(fs.readFileSync(path.join(root,relative))).digest('hex')!==hash).map(([relative])=>relative);
assert.deepEqual(changedProtected, [], '演示目录或业务脚本发生变化，需核查并保留用户并行修改');
/** 汇总原始数据与报告，模型是静态压力与供给估算，不宣称引擎实测胜率。 */
const summary = { stages,baseline,combat,economy,uniqueTimelines:signatures.size,repeatedTimelines:[...signatures.values()].filter(ids=>ids.length>1),
    protectedFiles:Object.keys(protectedBefore).length,protectedUnchanged:true,
    limitations:['70%有效命中、70%普通怪击杀拾取、每局探索2箱均为模型假设。','成型四武器4级不代表开局DPS；白天Boss均在38%～44%阶段后登场。',
        '经济假设全部推进成功、满活跃领取；随机装备供给不保证按节点齐套或满强化。','双Boss只用于黑夜生存，单局最多投放两只，不依赖脚本动态限流。',
        '未改业务脚本，开局50秒固定蜘蛛以及按波次编号替换精英仍保留。','未同步运行目录，因此尚未进行新配置引擎试玩和双Boss表现/结算回归。'] };
fs.writeFileSync(path.join(__dirname,'validation.json'),JSON.stringify(summary,null,2)+'\n','utf8');
fs.writeFileSync(path.join(__dirname,'关卡对照.csv'),'\uFEFF关卡,时长秒,波次数,普通怪数,精英数,Boss数,集群次数,集群方向总数,预计等级,敌人宝箱,通关勾玉,敌人固定勾玉\n'+stages.map(row=>[row.id,row.seconds,row.waves,row.ordinary,row.elite,row.boss,row.clusterPulses,row.clusterDirections,row.expectedLevel,row.enemyBoxes,row.clearJade,row.guaranteedEnemyJade].join(',')).join('\n')+'\n','utf8');
console.log(`200关验证通过，独立时间结构${signatures.size}种；${summary.protectedFiles}个演示配置及业务脚本摘要不变。`);
