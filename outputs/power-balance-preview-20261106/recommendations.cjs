'use strict';
/** 文件读取与推算产物输出。 */
const fs = require('node:fs');
/** 项目路径定位。 */
const path = require('node:path');
/** 关键边界断言。 */
const assert = require('node:assert/strict');
/** 正式纯计算模块加载入口。 */
const { loadSource, calculatePower } = require('../../scripts/combatPowerTestHelpers.cjs');
/** 正式装备属性与强化计算。 */
const { EquipmentData } = loadSource('assets/script/model/equipmentData.ts');
/** 正式天赋累计。 */
const { TalentData } = loadSource('assets/script/model/talentData.ts');
/** 正式升阶累计。 */
const { getHeroStarEffects } = loadSource('assets/script/cfg/heroStarGrowthData.ts');
/** 正式角色评分属性快照。 */
const { buildHeroPowerSnapshot } = loadSource('assets/script/model/heroPowerSnapshot.ts');
/** 正式套装常驻加成。 */
const { resolveEquipmentSets, getEquipmentSetAttributeEffects } = loadSource('assets/script/model/equipmentSetRuntime.ts');
/** 项目根目录。 */
const root = path.resolve(__dirname, '../..');
/** 当前配置缓存。 */
const tables = new Map();
/** 原始配置文本，用于确认推算没有改变配置。 */
const sources = new Map();
/** 读取正式配置，明确处理文件编码标记。 */
function table(name) {
    if (!tables.has(name)) {
        /** 当前配置原文。 */
        const source = fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8');
        sources.set(name, source);
        tables.set(name, JSON.parse(source.replace(/^\uFEFF/, '')));
    }
    return tables.get(name);
}
/** 统一使用霍燃燃作为标准角色。 */
const hero = table('heroData')[2];
/** 无装备、无天赋和升阶时的基础属性。 */
const base = { attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health, moveSpeed: hero.speed,
    critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius };
/** 裸装评分基准；初始一级白武另加二百养成战力。 */
const nakedPower = calculatePower(buildHeroPowerSnapshot(base,
    { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 }, []).powerAttributes).totalPower;
/** 白色核心四件装备的强化进度；第七关加入项链时暂停一次核心强化。 */
function whiteCoreLevel(stage) {
    if (stage <= 3) return 1;
    if (stage === 4) return 2;
    if (stage === 5) return 3;
    if (stage <= 7) return 4;
    return 5;
}
/** 白色饰品入场后分阶段强化，十八关两件白饰品均达到五级。 */
function whiteAccessoryLevel(stage) {
    return Math.min(5, 1 + Math.floor(Math.max(0, stage - 10) / 2));
}
/** 非武器部位的标准装备进度，未出现的部位明确返回正常业务空状态。 */
function armorPlan(stage, type, index) {
    /** 用户指定的各部位开始计入关卡。 */
    const unlock = { head: 2, clothing: 2, legs: 3, necklace: 7, amulet: 10 }[type];
    if (stage < unlock) return null;
    /** 当前白装品质与强化。 */
    let grade = 1, level = index < 3 ? whiteCoreLevel(stage) : whiteAccessoryLevel(stage);
    for (const [nextGrade, start, end] of [[2, 31, 50], [3, 51, 100], [4, 111, 150], [5, 151, 200]]) {
        /** 分部位逐件换装的起点，避免全套同关突变。 */
        const replaceStage = start + index * 3;
        if (stage >= replaceStage) {
            grade = nextGrade;
            /** 本轮测算以已积累到上一档满强化的新装备作为品质提升档位。 */
            const firstLevel = table('equipmentGrowthData')[grade - 1].maxLevel;
            level = Math.round(firstLevel + (table('equipmentGrowthData')[grade].maxLevel - firstLevel)
                * Math.min(1, (stage - replaceStage) / (end - replaceStage)));
        }
    }
    return { type, grade, level };
}
/** 使用真实装备、套装、天赋和升阶模块计算当前配置的参考战力。 */
function buildStage(stage) {
    /** 标准角色的外部成长节奏。 */
    const talentLevel = stage <= 10 ? 0 : Math.round((stage - 10) / 190 * 100), star = Math.floor(stage / 40);
    /** 初始白武一级，三十关绿色武器十级；早期四件升一级包含武器。 */
    const weaponGrade = stage <= 10 ? 1 : 2, weaponLevel = stage <= 10 ? whiteCoreLevel(stage)
        : Math.round(5 + 5 * Math.min(1, (stage - 11) / 19));
    /** 五个非武器部位。 */
    const armor = ['head', 'clothing', 'legs', 'necklace', 'amulet'].map((type, index) => armorPlan(stage, type, index)).filter(item => item !== null);
    /** 所有穿戴装备的测算计划。 */
    const plans = [{ type: 'weapon', grade: weaponGrade, level: weaponLevel }, ...armor];
    /** 无持久化副作用的内存装备服务。 */
    const equipment = new EquipmentData(() => table('equipmentData'), () => {}, grade => table('equipmentGrowthData')[grade], calculatePower);
    for (const plan of plans) {
        /** 山野系白绿蓝套作为前中期基准；紫橙阶段沿用同品质的首个常规配置。 */
        const entry = Object.entries(table('equipmentData')).find(([, row]) => row.itemType === plan.type && row.grade === plan.grade && row.growthRates === undefined);
        assert.ok(entry, `当前品质缺少装备：${plan.type}/${plan.grade}`);
        equipment.addItem(Number(entry[0]));
        /** 当前创建的装备实例。 */
        const instance = equipment.getWarehouseInstances()[0];
        for (let level = 1; level < plan.level; level++) equipment.enhance(instance.uid, Number.MAX_SAFE_INTEGER, () => {});
        equipment.equip(2, instance.uid);
    }
    /** 正式天赋累计快照。 */
    const talent = new TalentData(() => table('talentData'), () => {}, () => 0);
    talent.restore(talentLevel);
    /** 标准角色生效的全部评分属性来源。 */
    const effects = [...talent.effects,
        ...getHeroStarEffects(table('heroStarGrowthData'), hero.starGrowthGroupId, star),
        ...getEquipmentSetAttributeEffects(resolveEquipmentSets(equipment, 2, table('equipmentSetData')))];
    /** 最终角色评分属性。 */
    const snapshot = buildHeroPowerSnapshot(base, equipment.getHeroAttributes(2), effects);
    /** 已穿戴装备的强化评价分和角色升阶评价分。 */
    const progressionPower = equipment.getSlotInstances(2).reduce((sum, item) => sum + (item === null ? 0 : (item.enhanceLevel - 1) * 10), 0) + star * 100;
    /** 当前配置的原始养成战力。 */
    const referencePower = (Math.round(calculatePower(snapshot.powerAttributes).attributePower + progressionPower) - nakedPower) * 10;
    return { stage, referencePower, talentLevel, star, weaponGrade, weaponLevel, armor,
        attack: snapshot.attack, health: snapshot.health, armorValue: snapshot.powerAttributes.armor };
}
/** 全部二百关标准进度。 */
const rows = Array.from({ length: 200 }, (_, index) => buildStage(index + 1));
/** 用户指定的最终目标。 */
const finalTarget = 70000;
/** 三十关后由未来新装备补足的成长预算。 */
const futureEquipmentBudget = finalTarget - rows[199].referencePower;
assert.ok(futureEquipmentBudget > 0);
for (const row of rows) {
    /** 新装备逐步补足后段成长，二次曲线减少早期突增。 */
    const futureProgress = Math.max(0, (row.stage - 30) / 170);
    row.futureEquipmentPower = futureEquipmentBudget * futureProgress * futureProgress;
    /** 推荐值按一百取整，保留已接受的前四关二百、七百、八百、一千二百。 */
    row.recommendedPower = Math.round((row.referencePower + row.futureEquipmentPower) / 100) * 100;
    if (row.stage > 1) row.recommendedPower = Math.max(row.recommendedPower, rows[row.stage - 2].recommendedPower);
    /** 比上一关增加的推荐战力。 */
    row.increase = row.stage === 1 ? row.recommendedPower : row.recommendedPower - rows[row.stage - 2].recommendedPower;
}
/** 保证用户明确指定的边界和饰品出现时间。 */
assert.deepEqual(rows.slice(0, 4).map(row => row.recommendedPower), [200, 700, 800, 1200]);
assert.equal(rows[199].recommendedPower, 70000);
assert.equal(rows[29].weaponGrade, 2);
assert.equal(rows[29].weaponLevel, 10);
assert.ok(!rows[5].armor.some(item => item.type === 'necklace'));
assert.ok(rows[6].armor.some(item => item.type === 'necklace' && item.level === 1));
assert.ok(!rows[8].armor.some(item => item.type === 'amulet'));
assert.ok(rows[9].armor.some(item => item.type === 'amulet' && item.level === 1));
for (const row of rows) {
    assert.ok(Number.isFinite(row.recommendedPower) && row.recommendedPower > 0 && row.recommendedPower <= finalTarget);
    assert.ok(row.increase >= 0);
}
/** 各节点的装备中文名称。 */
const grades = ['未使用', '白', '绿', '蓝', '紫', '橙'];
/** 组合标准进度说明。 */
function describe(row) {
    /** 当前装备状态的主要说明。 */
    const equipment = row.armor.map(item => `${{ head: '头', clothing: '衣', legs: '鞋', necklace: '项链', amulet: '护符' }[item.type]}${grades[item.grade]}${item.level}`).join('、');
    return `${grades[row.weaponGrade]}武${row.weaponLevel}；${equipment.length === 0 ? '无防具饰品' : equipment}；天赋${row.talentLevel}；${row.star}阶`;
}
/** 关键关卡。 */
const anchors = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 15, 20, 30, 50, 75, 100, 125, 150, 175, 200];
/** 简洁逐关推荐报告。 */
const lines = ['# 1—200关推荐战力表（七万终点版）', '',
    '本表采用霍燃燃与山野系基础套装作为参考，裸装为0，初始一级白武提供200战力。仅输出推算，不修改运行配置、业务脚本或源表。', '',
    '## 已确定规则', '',
    '- 第1—4关推荐战力依次为200、700、800、1,200。第二关为一级头衣两件套，第三关补一级鞋，第四关武器、头、衣、鞋各升一级。',
    '- 第7关开始计入第一件饰品：一级白色项链；第10关开始计入第二件饰品：一级白色护符。',
    '- 第200关推荐战力固定为70,000，后段差额按用户计划由后续新装备补足。',
    '- 战力差修正以200作为一个基准单位，具体生命、攻击修正规则不在本表内改动。',
    '- 精英装备掉落中饰品合计2%、Boss装备掉落中饰品合计3%作为投放方案记录；本次没有改动掉落权重。', '',
    '## 逐步养成假设', '',
    '- 白色武器、头衣鞋在第5/6/8关达到3/4/5级；第7关增加项链，暂不同时强化核心四件。',
    '- 两件饰品初次出现时均为1级，第12/14/16/18关逐步达到2/3/4/5级。',
    '- 第11关绿武5级，第30关绿武10级。非武器部位在31—43关分批换绿、50关绿装满级；51—63关换蓝、100关满级；111—123关换紫、150关满级；151—163关换橙、200关满级。',
    '- 换装档位按上一品质满级作为所持新装备的强化基准测算，不代表游戏自动继承强化。',
    '- 第11关开始计入天赋，至200关达到100级；40/80/120/160/200关达到1/2/3/4/5阶。',
    '- 不以高暴击的走阴套作为必须条件，不计装备随机浮动、额外局外属性购买和局内词条。',
    '- 后续新装备成长预算从30关后逐步计入：预算×((关卡−30)/170)²；推荐总值按100取整，出现配置档位波动时保持不低于上一关。它是规划预算，不是新增运行时角色属性。', '',
    '## 关键节点', '', '| 关卡 | 推荐战力 | 较上一关增加 | 标准养成状态 |', '|---:|---:|---:|---|'];
for (const stage of anchors) {
    /** 当前关键节点。 */
    const row = rows[stage - 1];
    lines.push(`| ${stage} | ${row.recommendedPower.toLocaleString('zh-CN')} | ${row.increase} | ${describe(row)} |`);
}
lines.push('', '## 完整200关推荐值', '', '每行同时展示四个连续区段，按1—50、51—100、101—150、151—200从左到右阅读。', '',
    '| 关卡 | 推荐战力 | 关卡 | 推荐战力 | 关卡 | 推荐战力 | 关卡 | 推荐战力 |',
    '|---:|---:|---:|---:|---:|---:|---:|---:|');
for (let index = 0; index < 50; index++) {
    /** 当前行对应四个区段的完整值。 */
    const values = [index, index + 50, index + 100, index + 150].flatMap(position => [rows[position].stage, rows[position].recommendedPower.toLocaleString('zh-CN')]);
    lines.push('| ' + values.join(' | ') + ' |');
}
lines.push('', '## 完整进度明细', '', '| 关卡 | 推荐战力 | 增量 | 标准养成状态 |', '|---:|---:|---:|---|');
for (const row of rows) lines.push(`| ${row.stage} | ${row.recommendedPower.toLocaleString('zh-CN')} | ${row.increase} | ${describe(row)} |`);
lines.push('', '推荐值由当前正式装备、套装、天赋和升阶模块的参考评分，加后续新装备的规划成长预算得到。复算：node outputs/power-balance-preview-20261106/recommendations.cjs。', '');
/** 逐份确认所有正式配置保持原样。 */
for (const [name, source] of sources) assert.equal(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8'), source, `配置发生变化：${name}`);
/** 本轮输出目录内的中文推算表。 */
fs.writeFileSync(path.join(__dirname, '1至200关推荐战力_七万终点.md'), lines.join('\n'), 'utf8');
/** 完整精度的分析数据，未注册为游戏配置。 */
fs.writeFileSync(path.join(__dirname, 'recommendations.json'), JSON.stringify({ version: '七万终点，初始白武200，7关项链，10关护符',
    futureEquipmentBudget, rows }, null, 2) + '\n', 'utf8');
console.table(anchors.map(stage => ({ 关卡: stage, 推荐战力: rows[stage - 1].recommendedPower, 增量: rows[stage - 1].increase })));
console.log('已核验200关、前四关、7/10关饰品与70000终点；业务配置未改动。');
