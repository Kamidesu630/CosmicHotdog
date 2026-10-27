'use strict';
/** 本轮只读验算使用的文件、路径、指纹和断言工具。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
/** 正式配置、关卡加载器、角色属性及伤害模块。 */
const root = path.resolve(__dirname, '../..');
const helpers = require(path.join(root, 'scripts/phase0TestHelpers.cjs'));
const balance = require(path.join(root, 'scripts/balanceV2.cjs'));
const growth = require(path.join(root, 'scripts/balanceV1.cjs'));
const { calculateSkillSnapshotDamage } = helpers.load('assets/script/game/battle/damage/damageContracts.ts');
const { getBrideSkillProgress } = helpers.load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
const { CharacterAttributeState } = helpers.load('assets/script/game/battle/attribute/characterAttributeState.ts');
const { EquipmentData } = helpers.load('assets/script/model/equipmentData.ts');
/** 使用当前源码，明确避开测试工具中的历史公式夹具。 */
const Incoming = helpers.extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['calculateTakenDamage'], {}, true);
const Cooldown = helpers.extractClass('assets/script/game/entity/common/battleAttributeStats.ts', ['buildActiveSkillCooldown'],
    { hasSkillRuntimeAffectedEntryId: (config, id) => config.entryIdList.includes(id) }, true);
/** 实际运行配置及当前未养成角色，初始灰武器提供4点攻击。 */
const table = balance.table;
const skills = table('skillData');
const units = table('unitData');
const zeroTier = { name: '零养成', star: 0, talent: 0, upgrade: 0, grade: 1, enhance: 1, fullGear: false };
const emptyBuild = { weapons: ['runeStrike'], level: 1, attack: 0, crit: 0, cooldown: 0, hit: 1 };
/** 旧构筑工具不支持零级词条，此处直接用正式角色与装备模块构建开局。 */
const hero = table('heroData')[1];
const baseState = new CharacterAttributeState({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
    moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage,
    pickupRange: hero.pickupRadius, hpRegen: hero.hpRegen, attackInterval: 0, attackRange: 0, skillRange: 0 });
const equipment = new EquipmentData(() => table('equipmentData'), () => {},
    grade => ({ ...table('equipmentGrowthData')[grade], grade }), () => { throw new Error('伤害验算不应读取展示战力'); });
equipment.addItem(hero.defaultWeaponItemId);
equipment.equip(1, equipment.getWarehouseInstances()[0].uid);
baseState.setEquipment(equipment.getHeroAttributes(1));
const basePlayer = { state: baseState };
/** 验算输入的开始指纹；结束后核对，防止把并行修改混为同一份配置。 */
const watched = [...fs.readdirSync(path.join(root, 'assets/res/gameConfig')).filter(file => file.endsWith('.json'))
    .map(file => 'assets/res/gameConfig/' + file),
    'assets/script/game/entity/common/battleAttributeStats.ts', 'assets/script/game/battle/damage/damageContracts.ts',
    'assets/script/game/battle/systems/spawn/enemySpawnData.ts', 'assets/script/game/battle/systems/spawn/enemyStageBalance.ts',
    'assets/script/game/battle/systems/spawn/monsterEcology.ts', 'scripts/balanceV1.cjs', 'scripts/balanceV2.cjs',
    'assets/script/game/entity/unit/unitStats.ts', 'assets/script/game/entity/hero/heroStats.ts',
    'assets/script/game/battle/systems/unitRegistrySystem.ts',
    'assets/script/game/weapon/bullet/missileBullet.ts',
    'assets/res/battle/entity/enemy/enemy_3/prefab/enemy.prefab'];
const fingerprint = relative => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, relative))).digest('hex');
const hashes = Object.fromEntries(watched.map(relative => [relative, fingerprint(relative)]));

/** 等级配置数组遵循正式技能加载规则，单元素数组并非跨等级数组。 */
function scalar(row, key) {
    assert.ok(Array.isArray(row[key]) && row[key].length > 0, `等级数组缺失：${row.skillId}/${row.level}/${key}`);
    return row[key][0];
}

/** 技能数值模型的冷却直接执行正式方法，核对更漏与其他冷却来源。 */
function cooldown(row, player, build) {
    /** 正式冷却方法所需的属性读取接口。 */
    const runtime = Object.assign(new Cooldown(), {
        readSkillModifiers: key => player.state.getSkillModifiers(key, true, row.entryIdList === undefined ? [] : row.entryIdList),
        getEntryEffectValue: () => row.entryIdList !== undefined && row.entryIdList.includes(108) ? build.cooldown * 8 : 0,
        readSkillCoefficient: () => 0.2,
    });
    return scalar(row, 'cooldown') === 0 ? 0 : runtime.buildActiveSkillCooldown(scalar(row, 'cooldown'), row);
}

/** 单次非暴击伤害使用正式快照公式；特殊转伤逐项列明。 */
function hitDamage(row, player, experience = 0) {
    /** 当前技能的特殊属性折算，默认明确为零。 */
    let specialDamage = 0;
    if ([1009, 10009].includes(row.skillId)) specialDamage = player.state.get('moveSpeed') * row.moveSpeedToDamageRatio;
    if ([1008, 10008].includes(row.skillId)) specialDamage = player.state.get('armor') * row.armorEntryDamageScale
        + player.state.get('maxHp') * row.maxHpEntryDamageScale;
    if ([1010, 10010].includes(row.skillId)) specialDamage = experience * row.experienceBonusDamageRatio;
    /** 本次伤害快照。 */
    const snapshot = { attack: player.state.get('attack'), specialDamage,
        bonusPercent: player.state.getSkillModifiers('skillDamageBonus', true, [], true).percent,
        critRate: player.state.get('critRate'), critDamage: player.state.get('critDamage'), rangeScale: 1 };
    return calculateSkillSnapshotDamage(snapshot, scalar(row, 'damage'), 0);
}

/** 所有玩家技能完整配置和非暴击伤害，不将单次伤害冒充实战DPS。 */
const skillRows = [];
for (const [id, registration] of Object.entries(skills)) {
    /** 当前技能全部实际等级，包含角色技能及进化武器。 */
    const rows = Object.values(table(registration.table)).filter(row => row.skillId === Number(id));
    assert.ok(rows.length > 0, `技能无配置：${id}`);
    for (const row of rows) {
        /** 无伤害技能与未解锁爆发的冰甲单独标记。 */
        const damageEnabled = row.damage !== undefined && !(row.skillId === 1008 && scalar(row, 'burstEnabledByLevel') === 0);
        const rawHit = row.damage === undefined ? null : hitDamage(row, basePlayer);
        skillRows.push({ id: Number(id), name: row.name, level: row.level, type: registration.skillType,
            damageEnabled, rawHit, baseCooldown: row.cooldown === undefined ? null : scalar(row, 'cooldown'),
            hitsToBaseSpider: !damageEnabled ? null : Math.ceil(units[110].health / rawHit),
            rawConfiguration: row });
    }
}

/** 关卡按正式生成间隔展开；不假定对象池与在场上限永不阻塞。 */
function stageSummary(id) {
    /** 正式关卡加载结果、十段预算及精英/Boss真实出生属性。 */
    const runtime = balance.stage(id);
    const bins = Array.from({ length: 10 }, () => ({ count: 0, experience: 0, ehp: 0 }));
    const ordinary = [];
    const large = [];
    for (const wave of runtime.waveList) for (const entry of wave.enemySpawnList) {
        /** 当前怪物，出生前的波次倍率已包含全局与普通波倍率。 */
        const unit = units[entry.enemyId];
        for (let index = 0; index < entry.count; index++) {
            /** 理论计划出生时间与对应的半场倍率。 */
            const at = wave.startTime + index * entry.spawnInterval;
            const half = at < runtime.plannedDuration / 2 ? { health: 1, attack: 1, armor: 1, experience: 1 }
                : unit.unitType === 'boss' ? runtime.secondHalfBossScaling : runtime.secondHalfScaling;
            const health = Math.floor(unit.health * half.health * wave.baseMultiplier);
            const armor = unit.armor * wave.baseMultiplier * half.armor;
            const attack = Math.floor(unit.attack * half.attack * wave.baseMultiplier);
            const ehp = health * (1 + armor / 100);
            if (unit.unitType === 'enemy') {
                /** 经验按逻辑物品逐件取整，70%是情景假设，不是实际击杀率。 */
                const exp = Math.floor(table('dropItemData')[502].effectValue[0] * unit.experienceDropMultiplier * half.experience);
                const bin = bins[Math.min(9, Math.floor(at / runtime.plannedDuration * 10))];
                bin.count++; bin.experience += exp; bin.ehp += ehp;
                ordinary.push({ at, id: entry.enemyId, health, armor, attack, experience: exp });
            } else large.push({ at, id: entry.enemyId, health, armor, attack, ehp,
                multiplier: wave.baseMultiplier, attackScale: wave.baseMultiplier * half.attack });
        }
    }
    ordinary.sort((a, b) => a.at - b.at);
    /** 击杀拾取比例敏感性，以及升级选择数；初始符箓1级不消耗升级选择。 */
    const budgets = [0.5, 0.7, 0.9].map(fraction => {
        /** 纯计划经验的条件累计，不计精英、Boss、探索箱、经验Buff和拾取延迟。 */
        let accumulated = 0;
        let level = 1;
        let need = table('expData')[1].needExp;
        let normalBuildAt = null;
        for (const event of ordinary) {
            accumulated += event.experience * fraction;
            while (level < 100 && accumulated + 1e-8 >= need) {
                level++;
                if (level < 100) need += table('expData')[level].needExp;
            }
            if (normalBuildAt === null && level - 1 >= 24) normalBuildAt = event.at;
        }
        return { fraction, experience: accumulated, level, choices: level - 1, normalBuildAt };
    });
    return { id, seconds: runtime.plannedDuration, daytime: table('mapData')[id].daytime,
        bins, budgets, large, ordinaryCount: ordinary.length,
        sampleSpiderEarly: ordinary.find(event => event.id === 110 && event.at < runtime.plannedDuration / 2),
        sampleSpiderLate: ordinary.find(event => event.id === 110 && event.at >= runtime.plannedDuration / 2) };
}

/** 全200关预算，前10关用于技能成长核验。 */
const stages = Object.keys(table('mapData')).map(Number).sort((a, b) => a - b).map(stageSummary);
/** 11种普通武器各等级对前10关基础蜘蛛的非暴击击杀需求。 */
const hitMatrix = [];
for (const stage of stages.slice(0, 10)) for (const skill of skillRows.filter(row => row.id >= 1001 && row.id <= 1011)) {
    for (const [phase, enemy] of [['early', stage.sampleSpiderEarly], ['late', stage.sampleSpiderLate]]) {
        assert.ok(enemy !== undefined, `蜘蛛样本缺失：${stage.id}/${phase}`);
        hitMatrix.push({ stage: stage.id, phase, skill: skill.id, name: skill.name, level: skill.level,
            health: enemy.health, armor: enemy.armor,
            damage: skill.damageEnabled ? skill.rawHit * 100 / (100 + enemy.armor) : 0,
            hits: !skill.damageEnabled ? null : Math.ceil(enemy.health / (skill.rawHit * 100 / (100 + enemy.armor))) });
    }
}

/** 四种核心技能的可复核周期和目标几何；其余技能仅输出真实单次伤害清单。 */
function coreOutput(player, build, armor, rocketProbability) {
    /** 本情景四武器逐项输出。 */
    const contributions = [];
    for (const name of build.weapons) {
        /** 当前武器等级配置、正式冷却和无护甲单次伤害。 */
        const row = Object.values(table(name)).find(value => value.skillId < 10000
            && value.level === (build.levels === undefined ? build.level : build.levels[name]));
        const cd = cooldown(row, player, build);
        const raw = hitDamage(row, player);
        const expectedHit = raw * (1 + Math.min(100, player.state.get('critRate')) / 100 * player.state.get('critDamage') / 100) * 100 / (100 + armor);
        let count = 1;
        let cycle = cd;
        if (name === 'runeStrike') {
            count = scalar(row, 'waveCountByLevel');
            cycle += (count - 1) * row.waveInterval;
        }
        if (name === 'rocketStorm') {
            count = row.projectileCount * scalar(row, 'waveCountByLevel') * rocketProbability;
            cycle += (scalar(row, 'waveCountByLevel') - 1) * row.waveInterval;
        }
        if (name === 'chainLightning') cycle += (scalar(row, 'jumpCountByLevel') - 1) * row.jumpInterval;
        if (name === 'orbitSword') {
            count = scalar(row, 'swordCountByLevel') * scalar(row, 'rotateSpeedByLevel') / 360 * scalar(row, 'durationByLevel');
            cycle += scalar(row, 'durationByLevel');
        }
        contributions.push({ name, cooldown: cd, cycle, expectedHit, modeledHits: count, dps: expectedHit * count / cycle * build.hit });
    }
    return { dps: contributions.reduce((sum, row) => sum + row.dps, 0), contributions };
}

/** 零养成玩家按真实已选词条构造属性，零级表示尚未取得，不伪造等级零配置。 */
function timelinePlayer(build) {
    /** 每次独立建立角色，防止上个阶段的词条重复累计。 */
    const state = new CharacterAttributeState({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
        moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage,
        pickupRange: hero.pickupRadius, hpRegen: hero.hpRegen, attackInterval: 0, attackRange: 0, skillRange: 0 });
    state.setEquipment(equipment.getHeroAttributes(1));
    for (const [id, level] of [[101, build.attack], [103, build.crit], [108, build.cooldown]]) {
        if (level > 0) {
            /** 当前实际选择等级对应的正式词条。 */
            const row = Object.values(table('optionData')).find(value => value.optionId === id && value.level === level);
            /** 依据正式效果表映射，桃木剑是技能增伤，五帝钱是相对暴击率提升。 */
            const mapping = { addSkillDamagePct: ['skillDamageBonus', 'ADD_PERCENT'],
                addCritRatePct: ['critRate', 'ADD_PERCENT'], addCooldownReducePct: ['cooldownSpeed', 'ADD_PERCENT'] };
            const [key, operation] = mapping[table('effectData')[row.effectId].effectKey];
            state.begin('entry', id); state.add(key, operation, row.value); state.end();
        }
    }
    return { state };
}

/** 三种确定性升级路线，仅代表选项可获得时的构筑，不冒充随机选项成功概率。 */
function buildAt(choices, route) {
    /** 初始符箓由武器提供；可用选择按路线逐次消耗。 */
    const build = { weapons: ['runeStrike'], levels: { runeStrike: 1 }, attack: 0, crit: 0, cooldown: 0, hit: 0.7 };
    const order = [];
    if (route === 'balanced') {
        order.push('orbitSword', 'rocketStorm', 'chainLightning');
        for (let level = 2; level <= 4; level++) order.push('runeStrike', 'orbitSword', 'rocketStorm', 'chainLightning');
        for (let level = 1; level <= 3; level++) order.push('attack', 'crit', 'cooldown');
        order.push('runeStrike', 'orbitSword', 'rocketStorm', 'chainLightning');
    } else {
        for (const name of route === 'meleeFirst' ? ['orbitSword', 'runeStrike', 'rocketStorm', 'chainLightning']
            : ['runeStrike', 'rocketStorm', 'orbitSword', 'chainLightning']) {
            for (let count = 0; count < (name === 'runeStrike' ? 4 : 5); count++) order.push(name);
        }
        for (let level = 1; level <= 3; level++) order.push('attack', 'crit', 'cooldown');
    }
    for (const name of order.slice(0, choices)) {
        if (['attack', 'crit', 'cooldown'].includes(name)) build[name]++;
        else {
            if (!build.weapons.includes(name)) { build.weapons.push(name); build.levels[name] = 0; }
            build.levels[name]++;
        }
    }
    return build;
}

/** 前10关每个十分之一时段从已有经验推导已取得构筑，Boss有效输出窗口按25%/50%/100%分列。 */
const timelines = [];
for (const stage of stages.slice(0, 10)) for (const route of ['balanced', 'rangedFirst', 'meleeFirst']) {
    /** 各阶段升级数及累计Boss伤害条件情景；不会把未取得的武器提前计入。 */
    let experience = 0;
    let level = 1;
    let need = table('expData')[1].needExp;
    let bossDamage = 0;
    const phases = [];
    const boss = stage.large.find(row => row.id === 301);
    for (let phase = 0; phase < 10; phase++) {
        /** 本段开始已有的经验决定构筑，本段新经验留给下一段，避免未来收益前置。 */
        const build = buildAt(level - 1, route);
        const player = timelinePlayer(build);
        const output = coreOutput(player, build, boss === undefined ? 0 : boss.armor, 0.25);
        if (boss !== undefined) bossDamage += output.dps * Math.max(0,
            (phase + 1) * stage.seconds / 10 - Math.max(phase * stage.seconds / 10, boss.at));
        phases.push({ start: phase * stage.seconds / 10, level, choices: level - 1, build,
            attack: player.state.get('attack'), conditionalSingleDps: output.dps });
        experience += stage.bins[phase].experience * 0.7;
        while (level < 100 && experience + 1e-8 >= need) { level++; if (level < 100) need += table('expData')[level].needExp; }
    }
    timelines.push({ stage: stage.id, route, phases, bossHealth: boss === undefined ? null : boss.health,
        bossDamageAtExposure: boss === undefined ? null : [0.25, 0.5, 1].map(exposure => ({ exposure, damage: bossDamage * exposure,
            healthRatio: bossDamage * exposure / boss.health })),
        assumption: '70%普通经验获取、指定路线选项始终可选、咒灵力点目标25%几何命中、其余70%操作命中；Boss窗口比例另算；不代表胜率。' });
}

/** 基准玩家面对实际Boss波次；70%命中为几何命中之后的附加操作损失。 */
const bossRows = [];
for (const id of [5, 10, 20, 30, 40, 50, 80, 100, 150, 200]) {
    /** 对应关卡的普通散件参照，属于给定装备条件，未声称经济上必定获得。 */
    const build = { ...growth.builds[1] };
    const player = growth.player(balance.progression(id), build);
    const stage = stages[id - 1];
    for (const boss of stage.large.filter(row => row.id === 301)) {
        /** 点目标几何下限与大碰撞体命中上限；不把怪物size字段冒充实际碰撞体。 */
        const low = coreOutput(player, { ...build, hit: 0.7 }, boss.armor, 0.25);
        const high = coreOutput(player, { ...build, hit: 1 }, boss.armor, 1);
        const incoming = Object.assign(new Incoming(), { armor: player.state.get('armor'), armorConstant: 100,
            damageReductionPercent: player.state.get('damageReduction') });
        bossRows.push({ stage: id, spawnAt: boss.at, health: boss.health, armor: boss.armor,
            playerAttack: player.state.get('attack'), playerHealth: player.state.get('maxHp'), playerArmor: player.state.get('armor'),
            normalBuildAt70: stage.budgets[1].normalBuildAt, idealTtk: boss.health / high.dps,
            conservativeTtk: boss.health / low.dps, stageRemaining: stage.seconds - boss.at,
            contact: Math.max(1, incoming.calculateTakenDamage(boss.attack)), low, high });
    }
}

/** 当前敌技全量参数及代表关卡单次受伤，不假定全部敌技同时开启。 */
const enemySkills = Object.entries(table('enemySkillData')).map(([id, row]) => ({ id: Number(id), ...row,
    levels: Object.values(table(row.table)).filter(value => value.skillId === Number(id)) }));
/** 实际大型敌人已启用技能的单次伤害，不把未启用技能套入当前Boss。 */
const enemyStress = [];
for (const stage of stages.filter(row => [5, 10, 20, 30, 50, 100, 150, 200].includes(row.id))) {
    /** 正常散件玩家及当前正式减伤入口。 */
    const player = growth.player(balance.progression(stage.id), growth.builds[1]);
    const incoming = Object.assign(new Incoming(), { armor: player.state.get('armor'), armorConstant: 100,
        damageReductionPercent: player.state.get('damageReduction') });
    for (const enemy of stage.large) {
        /** Boss按当前地图等级取真实技能；精英读取单位自身绑定。 */
        const progress = enemy.id === 301 ? getBrideSkillProgress(table('mapData')[stage.id].bossLevel)
            : { skills: units[enemy.id].useSkill === undefined ? [] : units[enemy.id].useSkill, barrageLevel: 1 };
        for (const id of progress.skills) {
            /** 当前敌技等级参数和护甲后的有效命中。 */
            const registration = table('enemySkillData')[id];
            const row = Object.values(table(registration.table)).find(value => value.skillId === id
                && value.level === (id === 108 ? progress.barrageLevel : 1));
            assert.ok(row !== undefined, `实际敌技等级缺失：${stage.id}/${enemy.id}/${id}`);
            const hit = row.damage === undefined ? null : Math.max(1, incoming.calculateTakenDamage(row.damage * enemy.attackScale));
            enemyStress.push({ stage: stage.id, unitId: enemy.id, spawnAt: enemy.at, skillId: id, level: row.level,
                reaction: row.reaction, cooldown: row.cooldown, hit,
                playerHealth: player.state.get('maxHp'), hitsToKill: hit === null ? null : Math.ceil(player.state.get('maxHp') / hit),
                assumption: '未含固定天赋减伤、护盾、无敌、恢复和多弹叠加；零伤害技能保留空值。' });
        }
    }
}
/** 火弓单枚箭和完整驻足火圈的理论总伤害，逐帧截止可能少一跳。 */
const fireBow = skillRows.filter(row => row.id === 1007).map(skill => {
    /** 火圈生成立即伤害一次，截止时不再伤害。 */
    const row = skill.rawConfiguration;
    const ticks = Math.ceil(scalar(row, 'dotDuration') / row.dotTickInterval - 1e-9);
    const dotHit = basePlayer.state.get('attack') * scalar(row, 'dotDamageByLevel') / 100;
    return { level: skill.level, arrow: skill.rawHit, dotHit, ticks, stationaryTotal: skill.rawHit + ticks * dotHit,
        waves: scalar(row, 'waveCountByLevel'), assumption: '单枚箭+单个火圈，非暴击，驻足至结束，不含多圈叠加。' };
});
/** 五雷法的跳跃衰减杀伤与咒灵力点目标的准确几何概率。 */
const lightning = skillRows.filter(row => row.id === 1002).map(skill => {
    /** 各跳伤害，保持不重复目标的既有机制。 */
    const row = skill.rawConfiguration;
    const hits = Array.from({ length: scalar(row, 'jumpCountByLevel') }, (_, index) => skill.rawHit * Math.pow(1 - scalar(row, 'damageDecayByLevel'), index));
    return { level: skill.level, hits, oneShotSpiders: hits.filter(damage => damage >= units[110].health).length };
});
const rocket = skillRows.filter(row => row.id === 1001).map(skill => {
    /** 圆内均匀落点，对静止圆心点目标的理论命中概率。 */
    const row = skill.rawConfiguration;
    const probability = Math.min(1, Math.pow(scalar(row, 'explosionRadiusByLevel') / row.spawnRadius, 2));
    return { level: skill.level, probability, expectedHits: row.projectileCount * scalar(row, 'waveCountByLevel') * probability,
        noHitChance: Math.pow(1 - probability, row.projectileCount * scalar(row, 'waveCountByLevel')) };
});
/** 预制体蜘蛛圆形碰撞半径，校验静态圆心偏移后才能使用圆面积概率。 */
const spiderPrefab = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/battle/entity/enemy/enemy_3/prefab/enemy.prefab'), 'utf8'));
const spiderCollider = spiderPrefab.find(row => row.__type__ === 'cc.CircleCollider2D');
const spiderHitNode = spiderPrefab[spiderCollider.node.__id__];
const spiderBody = spiderPrefab.find(row => row.__type__ === 'cc.Node' && row._name === 'body');
const spiderOffset = Math.hypot(spiderHitNode._lpos.x + spiderCollider._offset.x - spiderBody._lpos.x,
    spiderHitNode._lpos.y + spiderCollider._offset.y - spiderBody._lpos.y);
/** 仅核验碰撞体与身体锚点的祖先，动画图片的独立缩放不影响碰撞半径。 */
for (const start of [spiderHitNode, spiderBody]) {
    /** 沿节点父链验证坐标可直接相加，不将图片节点混入判定。 */
    let node = start;
    while (node !== null) {
        assert.ok(node._lscale.x === 1 && node._lscale.y === 1 && node._euler.z === 0,
            '蜘蛛碰撞体祖先变换变化需重新做几何验算');
        if (node !== start) assert.ok(node._lpos.x === 0 && node._lpos.y === 0, '蜘蛛锚点父链位移变化需重新验算');
        node = node._parent === null ? null : spiderPrefab[node._parent.__id__];
    }
}
const rocketStaticSpider = skillRows.filter(row => row.id === 1001).map(skill => {
    /** 相交圆完全包含于散布圆内时，位移不影响交集面积。 */
    const row = skill.rawConfiguration;
    const radius = scalar(row, 'explosionRadiusByLevel') + spiderCollider._radius;
    assert.ok(radius + spiderOffset <= row.spawnRadius, '相交圆越界，不能继续使用完整圆面积比');
    const probability = radius * radius / (row.spawnRadius * row.spawnRadius);
    return { level: skill.level, colliderRadius: spiderCollider._radius, colliderOffset: spiderOffset,
        probability, expectedHits: probability * row.projectileCount * scalar(row, 'waveCountByLevel'),
        noHitChance: Math.pow(1 - probability, row.projectileCount * scalar(row, 'waveCountByLevel')),
        assumption: '静止蜘蛛、预制体原比例、圆心无移动；弹丸飞行中目标移动不在此概率内。' };
});
/** 旧模型和当前正式冷却对照，以及源表导出与运行表内容一致性。 */
const standard = growth.player(zeroTier, growth.builds[1]);
/** 验证分阶段模型在同一构筑时与既有正式属性模型一致，避免词条含义误映射。 */
const matured = timelinePlayer(buildAt(24, 'balanced'));
for (const key of ['attack', 'armor', 'maxHp', 'critRate', 'critDamage']) assert.equal(matured.state.get(key), standard.state.get(key), `成型属性不一致：${key}`);
assert.equal(matured.state.getSkillModifiers('skillDamageBonus', true, [], true).percent,
    standard.state.getSkillModifiers('skillDamageBonus', true, [], true).percent, '成型桃木剑增伤不一致');
const rune4 = Object.values(table('runeStrike')).find(row => row.skillId === 1006 && row.level === 4);
const cooldownComparison = { current: cooldown(rune4, standard, growth.builds[1]),
    previousModel: Math.max(0.2, scalar(rune4, 'cooldown') / (1 + standard.state.getSkillModifiers('cooldownSpeed', true, []).percent / 100)
        * (1 - growth.builds[1].cooldown * 8 / 100)),
    oldCycle: 0, actualConfiguredCycle: 0 };
cooldownComparison.oldCycle = cooldownComparison.previousModel + scalar(rune4, 'waveCountByLevel') * rune4.waveInterval;
cooldownComparison.actualConfiguredCycle = cooldownComparison.current + (scalar(rune4, 'waveCountByLevel') - 1) * rune4.waveInterval;
const exportDifferences = watched.filter(relative => relative.startsWith('assets/res/gameConfig/'))
    .filter(relative => fs.existsSync(path.join(root, '配置表_程序/gameConfig', path.basename(relative))))
    .filter(relative => JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8')))
        !== JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', path.basename(relative)), 'utf8'))));
/** 导出差异逐字段记录，避免将一份表的结论用于另一份表。 */
const exportDetails = exportDifferences.flatMap(relative => {
    /** 两份表各自的配置内容与差异字段。 */
    const runtime = JSON.parse(fs.readFileSync(path.join(root, relative), 'utf8'));
    const exported = JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', path.basename(relative)), 'utf8'));
    const differences = [];
    for (const key of new Set([...Object.keys(runtime), ...Object.keys(exported)])) {
        if (runtime[key] === undefined || exported[key] === undefined) differences.push({ file: relative, key, runtime: runtime[key], exported: exported[key] });
        else for (const field of new Set([...Object.keys(runtime[key]), ...Object.keys(exported[key])])) {
            if (JSON.stringify(runtime[key][field]) !== JSON.stringify(exported[key][field])) {
                differences.push({ file: relative, key, field, runtime: runtime[key][field], exported: exported[key][field] });
            }
        }
    }
    return differences;
});
/** 输入一致性断言失败时直接报错，禁止静默使用混合版本。 */
const concurrentlyChanged = watched.filter(relative => fingerprint(relative) !== hashes[relative]);
assert.deepEqual(concurrentlyChanged, [], '验算期间输入发生变化，请重新运行');
assert.equal(Object.keys(skills).length, 27);
assert.equal(stages.length, 200);
assert.equal(hitMatrix.length, 1100);
/** 报告只写本目录，业务配置与代码保持原状。 */
const result = { generatedAt: new Date().toISOString(), configurationRoot: 'assets/res/gameConfig', hashes,
    player: { attack: basePlayer.state.get('attack'), hp: basePlayer.state.get('maxHp'), armor: basePlayer.state.get('armor'), speed: basePlayer.state.get('moveSpeed') },
    assumptions: ['伤害使用正式快照公式和当前护甲公式；表内单次伤害为非暴击。',
        '升级预算采用50%/70%/90%普通怪经验有效获取情景，未含精英Boss经验、额外宝箱词条、经验Buff、拾取延迟及在场上限阻塞。',
        '四武器4级+三种3级属性词条实际需要24次选择，已扣除初始符箓1级免费取得的一次。',
        'Boss为给定散件和成型构筑的条件输出，未模拟选项出现率、真实移动、索敌转火、控制和玩家死亡；未计角色主动技能和套装输出。',
        'Boss输出上下界使用咒灵力25%/100%几何命中与70%/100%操作命中；实际碰撞体、移动可使结果超出该情景范围，不作为严格数学上下界。',
        '圆形落点概率仅对静止点目标精确；实际碰撞体与位置偏移需引擎验证。',
        '飞剑成型输出尚未扣除逐把出场延迟；符箓额外扩散未按必中特定Boss计算。'],
    exportDifferences, exportDetails, skillRows, hitMatrix, stages, timelines, bossRows, enemySkills, enemyStress,
    lightning, rocket, rocketStaticSpider, fireBow, cooldownComparison,
    durationOver600: stages.filter(row => row.seconds > 600).map(row => ({ id: row.id, seconds: row.seconds })) };
fs.writeFileSync(path.join(__dirname, 'result.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ player: result.player, skillCount: Object.keys(skills).length, levelRows: skillRows.length,
    matrixRows: hitMatrix.length, exportDifferences, durationOver600: result.durationOver600.length,
    first10: stages.slice(0, 10).map(row => ({ id: row.id, seconds: row.seconds, budgets: row.budgets })),
    lightning, rocket, cooldownComparison, bosses: bossRows.map(({ low, high, ...row }) => row) }, null, 2));
