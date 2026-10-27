import fs from 'node:fs/promises';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { FileBlob, SpreadsheetFile } from '@oai/artifact-tool';
/** 工作区与本次变更清单。 */
const root = path.resolve('../..');
const changes = [];
/** 原始运行表，推导始终基于本轮备份，重跑不会叠乘。 */
const read = async name => JSON.parse(await fs.readFile(`backup/gameConfig/${name}.json`, 'utf8'));
/** 各表的具体行变更。 */
const edits = new Map();
const set = (table, id, values) => {
    if (!edits.has(table)) edits.set(table, new Map());
    edits.get(table).set(Number(id), { ...edits.get(table).get(Number(id)), ...values });
};
/** 特殊紫装参数：初始1.5 < 蓝装半程2.414，满级4.4298=普通紫装4.922的90%。 */
const specialGrowth = [1.5, (2.3 * (1 + 19 * .06) * .9 - 1.5) / 19];
/** 原始装备与五种基础武器。 */
const equipment = await read('equipmentData');
const equipmentPrices = [300, 650, 1400, 3000, 6500];
for (const [id, row] of Object.entries(equipment)) {
    set('equipmentData', id, { price: row.itemType === 'weapon' ? Math.round(equipmentPrices[row.grade - 1] * 1.25) : equipmentPrices[row.grade - 1] });
}
for (let grade = 3; grade <= 5; grade++) for (let weapon = 1; weapon <= 5; weapon++) {
    /** 沿用已存在图标、初始技能和武器效果，只补齐真实缺少的高品质候选。 */
    const base = equipment[30010 + weapon];
    const id = 30000 + (grade - 1) * 10 + weapon;
    set('equipmentData', id, { ...base, key: `${base.key}_grade${grade}`, grade,
        name: base.name, price: Math.round(equipmentPrices[grade - 1] * 1.25),
        weaponEffectValues: [(grade - 1) * 10 + 10],
        weaponFeatureDesc: [base.weaponFeatureDesc[0], `对应词条技能伤害提升${(grade - 1) * 10 + 10}%。`],
        desc: `初始获得对应武器词条，关联技能伤害提升${(grade - 1) * 10 + 10}%。` });
}
/** 旧表缺少两件普通紫色身体，补齐现有主题，避免身体候选数被动降低。 */
for (const [id, key, name] of [[35001, 'underworldSet', '阴司拘魂衣'], [35002, 'tianshiSet', '天师敕令袍']]) {
    set('equipmentData', id, { ...equipment[631], key: `equipment_clothing_${key}`, name, setKey: key,
        itemPath: 'item/icon_item_clothing_4', desc: '普通紫色套装身体，沿用该品质成长与既有套装效果。' });
}
/** 五个防具部位依次对应签到与两个击杀成就，武器独立。 */
const parts = ['head', 'clothing', 'legs', 'necklace', 'amulet'];
const templates = [614, 617, 646, 678, 694];
for (let index = 0; index < parts.length; index++) {
    const template = equipment[templates[index]];
    set('equipmentData', 40001 + index, { ...template, key: `underworldGrowth_${parts[index]}`, name: index === 1 ? '阴司拘魂衣' : template.name,
        grade: 4, setKey: 'underworldGrowth', systemOnly: true, growthRates: specialGrowth,
        price: 300, desc: '阴司鬼差执灯踏过黄泉渡口，引领迷途的亡魂。' });
}
set('equipmentSetData', 17, { setKey: 'underworldGrowth', setName: '阴司拘魂', effectKey: 'underworldSet',
    effectValue_1: [30, 1, 901, 20], effectValue_2: [20], effectValue_3: [1],
    effectDesc: ['2件：每30秒召唤1名骷髅兵持续20秒', '4件：召唤间隔缩短为20秒', '5件：每次额外召唤1名骷髅兵'] });
/** 原材料需求124/件与单件商店/日周各1件供给冲突，按正常29日预算降低材料增长。 */
set('equipmentEnhanceMaterialData', 1, { quadraticRate: .01, linearRate: .1 });
/** 随机碎片为统一图标，领取时按实际角色池随机。 */
set('consumableData', 20007, { key: 'randomFragment', name: '随机角色碎片', desc: '从实际角色碎片池随机获得1枚角色碎片。',
    itemPath: 'item/icon_fragment_3', itemType: 'randomFragment', currencyType: 'gold', price: 250 });
set('consumableData', 20006, { price: 120 });
set('consumableData', 20005, { price: 300 });
/** 下场增益实际接入后才能投放。 */
const buffs = [
    [20008, 'luckyCat', '招财猫', 150, '下一场新开对局获胜后基础通关勾玉翻倍。'],
    [20009, 'bossDamage', '糯米', 100, '下一场新开对局对Boss伤害增加20%。'],
    [20010, 'monsterDamage', '水银', 100, '下一场新开对局对普通敌人伤害增加10%。'],
    [20011, 'damageReduction', '金刚符箓', 150, '下一场新开对局有效受伤减少20%，保留最低1点伤害及护盾免疫规则。'],
];
for (const [id, key, name, price, desc] of buffs) set('consumableData', id, {
    key, name, price, desc: `${desc}重复使用仍消耗1件，同种效果不叠加、不顺延。`, itemPath: 'item/icon_item_revive', itemType: 'battleBuff',
    currencyType: 'gold', useCount: 1 });
set('consumableData', 20012, { key: 'teleport', name: '传送符箓', price: 150, desc: '局内使用后蓄力3秒撤离并携带已拾取战利品；没有通关勾玉、不解锁下一关，蓄力中死亡会失败。',
    itemPath: 'item/icon_item_weapon_talisman_1', itemType: 'teleport', currencyType: 'gold', useCount: 1 });
/** 签到采用真实首次进阶10片。 */
const sign = [[501, 400], [20005, 1], [20005, 2], [40001, 1], [40002, 1], [40003, 1], [20001, 10]];
for (let index = 0; index < 7; index++) set('dailySignData', index + 1, { day: index + 1, rewardIds: sign[index][0], rewardCounts: sign[index][1] });
/** 每日与每周固定奖励结构，金币依收入预算设为计算建议。 */
const active = [
    [[501], [100]], [[20005], [1]], [[501, 20004], [200, 1]], [[501, 20005], [300, 1]], [[20007], [1]],
    [[501], [300]], [[501, 20005], [600, 1]], [[501, 20007], [900, 1]], [[20004, 20007], [1, 1]], [[501, 20007], [1200, 3]],
];
for (let index = 0; index < active.length; index++) set('taskActivityRewardData', index + 1, { rewardIds: active[index][0], rewardCounts: active[index][1] });
/** 普通怪仅经验；精英/Boss金币按实际关卡在正式入口覆盖。 */
set('dropPoolItemData', 101, { itemId: [502], weight: [100], count: [1] });
set('dropPoolItemData', 103, { itemId: [501, 502, 506], weight: [100, 100, 100], count: [10, 100, 1] });
set('dropPoolItemData', 104, { itemId: [501, 502, 506], weight: [100, 100, 100], count: [5, 20, 1] });
/** 每局12点，满120可玩10局；每10分钟恢复1点，日均约12局，三次15点补给额外约4局。 */
set('gameRules', 1, { maxStamina: 120, staminaRecoveryInterval: 600, physicalAdReward: 15,
    physicalAdDailyLimit: 3, shopRefreshLimit: 5 });
/** 宝箱每章一池，前4关排除装备与碎片后按有效类型重新归一化。 */
set('globalDropData', 1, { rewardIds: [501, 1, 3], rewardWeights: [30, 30, 10], rewardNum: [80, 1, 1],
    equipmentQualityWeights: [100, 0, 0, 0, 0], consumableIds: [20004, 20005, 20006, 20008, 20009, 20010, 20011],
    consumableWeights: [35, 5, 15, 10, 10, 15, 10], description: '第1～4关专池，装备及碎片未开放，70权重归一化，无空奖' });
/** 关卡宝箱五档品质的投放起点和条件权重，绿装早期仅0.5%，不限制商店。 */
const quality = stage => stage < 11 ? [99.5, .5, 0, 0, 0] : stage < 51 ? [90 - Math.floor((stage - 1) / 10) * 10, 10 + Math.floor((stage - 1) / 10) * 10, 0, 0, 0]
    : stage < 111 ? [[35, 45, 20, 0, 0], [25, 40, 35, 0, 0], [15, 30, 55, 0, 0], [10, 20, 70, 0, 0], [5, 15, 80, 0, 0], [5, 10, 85, 0, 0]][Math.floor((stage - 51) / 10)]
    : stage < 151 ? [stage < 121 ? 15 : 10, stage < 131 ? 25 : stage < 141 ? 20 : 15, 50, 10 + Math.floor((stage - 111) / 10) * 5, 0]
    : [stage < 171 ? 10 : 5, stage < 181 ? 15 : 10, (stage < 171 ? 74 : stage < 181 ? 79 : 84) - (30 + Math.floor((stage - 151) / 10) * 5), 30 + Math.floor((stage - 151) / 10) * 5, 1];
for (let chapter = 1; chapter <= 20; chapter++) set('globalDropData', chapter + 1, {
    rewardIds: [501, 1, 3, 2, 4], rewardWeights: [30, 30, 10, 25, 5], rewardNum: [80 + (chapter - 1) * 15, 1, 1, 1, 1],
    equipmentQualityWeights: quality(chapter === 1 ? 5 : chapter * 10 - 9),
    consumableIds: [20004, 20005, 20006, 20008, 20009, 20010, 20011], consumableWeights: [35, 5, 15, 10, 10, 15, 10],
    description: `第${chapter}章，奖励种类30/30/10/25/5；品质为装备条件分布` });
/** 前十关先落地；第二次以 --extend 扩展并使用独立波次表。 */
const maps = await read('mapData');
for (const [id, row] of Object.entries(maps)) set('mapData', id, { ...row,
    reward: [501], rewardNum: [375 + 25 * (Number(id) - 1)], physical: 12, dropGroupId: Number(id) < 5 ? 1 : Math.ceil(Number(id) / 10) + 1,
});
/** 前十关验证通过后才扩展。独立十阶段预算与生态让相同资源模板产生不同关卡节奏。 */
if (process.argv.includes('--extend')) {
    /** 平滑跨章成长锚点，以真实散件+天赋/角色成长模型为依据，橙装不是前提。 */
    const anchors = [[10, 3.5], [20, 3.9], [50, 5.2], [80, 6.5], [100, 7.5], [150, 9], [200, 11]];
    const ecologies = await read('monsterEcologyData');
    for (let id = 11; id <= 200; id++) {
        /** 每五关保留白天Boss，其余为黑夜生存；同章各关使用不同压力强弱。 */
        const daytime = id % 5 === 0;
        const template = maps[daytime ? 10 : 9];
        const right = anchors.findIndex(([at]) => at >= id);
        const [from, before] = anchors[right - 1];
        const [to, after] = anchors[right];
        const multiplier = Number((before + (after - before) * (id - from) / (to - from)).toFixed(4));
        const rhythm = [.76, 1.1, .8, 1.12, .78, .9, 1.15, .85, 1.2, 1.05];
        const phaseCountMultipliers = rhythm.map((value, phase) => Number((value + ((id + phase * 3) % 7 - 3) * .025 + Math.floor((id - 11) / 40) * .015).toFixed(3)));
        set('mapData', id, { ...template, levelName: `1-${id}`, monsterEcologyId: id, daytime, physical: 12,
            reward: [501], rewardNum: [375 + 25 * (id - 1)], dropGroupId: Math.ceil(id / 10) + 1,
            globalMultiplier: multiplier, bossLevel: Math.max(1, Math.floor(id / 5)), phaseCountMultipliers,
            enemyMaxCount: Math.min(340, 280 + Math.floor(id / 10) * 5) });
        const ecology = structuredClone(ecologies[Math.min(id, 40)]);
        if (id > 40) {
            /** 基础常规池保持30/30/20/20，独立渠道只分配既定总预算。 */
            ecology.clusterWeights = ecology.clusterWeights.map((weight, index) => weight + ((Math.floor((id - 1) / 10) + index) % 3) * 2);
        }
        set('monsterEcologyData', id, ecology);
    }
}
/** 普通怪清理负荷独立于Boss软门槛：采用静态关卡参数，不读取当前账号战力。 */
const normalAnchors = [[1, 1], [2, 1], [5, .8], [10, .6], [20, .36], [30, .2], [40, .19], [50, .2], [80, .21], [100, .22], [150, .25], [200, .25]];
for (const [id, values] of edits.get('mapData')) {
    const at = normalAnchors.findIndex(([stage]) => stage >= id);
    const multiplier = at === 0 ? normalAnchors[0][1] : normalAnchors[at - 1][1] + (normalAnchors[at][1] - normalAnchors[at - 1][1])
        * (id - normalAnchors[at - 1][0]) / (normalAnchors[at][0] - normalAnchors[at - 1][0]);
    values.normalWaveMultiplier = Number(multiplier.toFixed(4));
}
/** 所有商品固定一件；4个装备槽、4个全物品槽含碎片、4个消耗品槽不含碎片。 */
for (let slot = 1; slot <= 12; slot++) set('dailyShopSlotData', slot, { poolId: slot <= 4 ? 300 : slot <= 8 ? 100 : 200, buyLimit: 1, enabled: 1 });
/** 旧商品行禁用而不复用编号，旧存档通过配置版本显式迁移。 */
for (const id of Object.keys(await read('shopGoodsPoolData'))) set('shopGoodsPoolData', id, { enabled: 0 });
/** 从最终装备候选推导同品质单件权重。 */
for (const [id, values] of edits.get('equipmentData')) equipment[id] = { ...equipment[id], ...values };
/** 装备背景独立于技能、品质与成长说明，重新导表也只保留故事文案。 */
for (const [id, row] of Object.entries(equipment)) {
    /** 武器沿用原有器物背景，移除其后拼接的功能说明。 */
    const weapon = row.itemType === 'weapon' ? equipment[Number(id) < 30020 ? Number(id) : 30010 + Number(id) % 10] : null;
    /** 阴司与天师新增衣装采用各自传承背景。 */
    const story = row.setKey === 'underworldGrowth' || Number(id) === 35001
        ? '阴司鬼差执灯踏过黄泉渡口，引领迷途的亡魂。'
        : Number(id) === 35002 ? '天师门人披衣踏罡，衣襟间犹存龙虎山的晨露。'
        : weapon === null ? row.desc : weapon.desc.split('初始武器词条')[0].trim();
    set('equipmentData', id, { desc: story });
}
let goodsId = 10000;
const gradeWeights = [42.5, 32.5, 22.5, 2, .5];
for (let grade = 1; grade <= 5; grade++) {
    const candidates = Object.entries(equipment).filter(([, row]) => row.grade === grade && row.systemOnly !== true);
    const denominator = candidates.reduce((sum, [, row]) => sum + (row.itemType === 'weapon' ? 1 : 2), 0);
    for (const [id, row] of candidates) set('shopGoodsPoolData', ++goodsId, { poolId: 100, itemId: Number(id), quantity: 1,
        weight: 20 * gradeWeights[grade - 1] / 100 * (row.itemType === 'weapon' ? 1 : 2) / denominator, enabled: 1, isRepeat: true });
}
for (const [itemId, weight] of [[20004, 22], [20005, 8], [20006, 10], [20008, 8], [20009, 8], [20010, 8], [20011, 8], [20012, 8]]) {
    set('shopGoodsPoolData', ++goodsId, { poolId: 100, itemId, quantity: 1, weight, enabled: 1, isRepeat: true });
    set('shopGoodsPoolData', ++goodsId, { poolId: 200, itemId, quantity: 1, weight, enabled: 1, isRepeat: true });
}
/** 全物品池恢复原单件角色碎片条目，沿用原权重40。 */
for (const id of [21, 22]) set('shopGoodsPoolData', id, { enabled: 1 });
/** 装备专池复用全物品池的普通装备权重，使用独立商品编号。 */
for (const [, row] of [...edits.get('shopGoodsPoolData')]) {
    if (row.enabled === 1 && row.poolId === 100 && equipment[row.itemId] !== undefined) {
        set('shopGoodsPoolData', ++goodsId, { ...row, poolId: 300 });
    }
}
/** 技能首轮只缩短普通符箓射程，保留初始弹数、伤害、冷却与进化参数。 */
for (const [id, row] of Object.entries(await read('runeStrike'))) if (row.skillId === 1006) set('runeStrike', id, { projectileFlyDistance: 700 });
/** 咒灵力原散布50小于爆炸75，中心目标几乎必吃三发；150使初始小怪单弹几何命中约36%。 */
for (const [id, row] of Object.entries(await read('rocketStorm'))) if (row.skillId === 1001) set('rocketStorm', id, { spawnRadius: 150 });
/** 任务奖励解锁仍由原链负责，普通成就改勾玉会在运行时同时执行原解锁（避免删除成长机制）。 */
edits.set('taskData', new Map());
for (const [id, row] of Object.entries(await read('taskData'))) {
    if (row.rewardKey === 'unlockHero') set('taskData', id, { target: '3', desc: '通关第3关解锁霍燃燃' });
    if (row.taskType === 'achievement' && row.rewardKey !== 'addGold') {
        /** 原权限解锁继续执行，成就的物质奖励仅为勾玉。 */
        set('taskData', id, { ...edits.get('taskData').get(Number(id)), goldReward: Math.min(2000, Math.max(100, Math.round(Math.sqrt(row.value) * 10 / 25) * 25)) });
    }
}
/** 签到三件、累计击杀项链与通关第30关护符，组成五件套。 */
for (let index = 0; index < 2; index++) set('taskData', 9001 + index, { taskId: 9001 + index, stageId: 1, title: '阴司拘魂',
    desc: index === 0 ? '账号累计实际击杀{value}只敌人，领取阴司勾魂链' : '通关第30关，获得阴司拘魂令', icon: 'icon_common_task_14',
    eventKey: index === 0 ? 'killEnemy' : 'clearStage', target: index === 0 ? 'all' : '30', value: index === 0 ? 50000 : 1, rewardKey: 'equipment', rewardValue: 40004 + index,
    taskType: 'achievement', progressScope: 'cumulative', sortOrder: 9001 + index, activityPoint: 0 });
/** 将传送符加入消耗子池，总权重重新归一化。 */
for (const values of edits.get('globalDropData').values()) {
    values.consumableIds.push(20012);
    values.consumableWeights.push(10);
}
/** 已知源表拥有关系，不改原始参考规划表。 */
const sources = {
    '物品表.xlsx': ['equipmentData', 'equipmentSetData', 'equipmentEnhanceMaterialData', 'consumableData'],
    '每日签到表.xlsx': ['dailySignData'], '任务表.xlsx': ['taskData', 'taskActivityRewardData'],
    '怪物表.xlsx': ['dropPoolItemData'], '游戏基础参数.xlsx': ['gameRules'],
    '地图关卡表2.xlsx': ['mapData', 'globalDropData'], '商店表.xlsx': ['dailyShopSlotData', 'shopGoodsPoolData'],
    '技能系统/玩家技能/1006_符箓.xlsx': ['runeStrike'],
    '技能系统/玩家技能/1001_咒灵力.xlsx': ['rocketStorm'],
};
if (process.argv.includes('--extend')) sources['怪物生态表.xlsx'] = ['monsterEcologyData'];
/** 钟声源表与运行表存在历史差异，本轮保持运行中的reaction=1并补齐源表。 */
set('bell', 1, { reaction: 1 });
sources['技能系统/怪物技能/303_钟声.xlsx'] = ['bell'];
/** 根据列号生成Excel地址。 */
const col = index => { let name = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name; return name; };
/** 每列新增字段的可读说明及正式导表类型。 */
const newColumns = {
    systemOnly: ['系统指定赠品，不参与随机池', 'boolean'], growthRates: ['专属初始倍率、每级倍率增量；空表示普通成长', 'number[]'],
    consumableIds: ['消耗品奖励子池物品编号', 'number[]'], consumableWeights: ['消耗品奖励子池相对权重', 'number[]'],
    physicalAdDailyLimit: ['每日体力广告次数上限', 'number'], shopRefreshLimit: ['每日整店广告刷新次数上限', 'number'],
    phaseCountMultipliers: ['十阶段普通怪数量倍率，保持原调度与生态总预算', 'number[]'],
    normalWaveMultiplier: ['仅普通杂兵波的生命攻击护甲倍率，独立于Boss软门槛', 'number'],
    goldReward: ['成就勾玉奖励；既有权限解锁保留，不重复给予其他物资', 'number'],
};
for (const [relative, names] of Object.entries(sources)) {
    const destination = path.join(root, '配置表_程序', relative);
    const workbook = await SpreadsheetFile.importXlsx(await FileBlob.load(path.join(root, 'outputs/balance-v2/backup/配置表_程序', relative)));
    for (const name of names) {
        const sheet = workbook.worksheets.getItem(name);
        const matrix = sheet.getRange('A1:AZ500').values;
        const headers = matrix[0].filter(value => value !== null && value !== '');
        /** 导表数据从第四行开始，保留表头说明及空白行。 */
        const rows = new Map();
        let last = 3;
        for (let index = 3; index < matrix.length; index++) if (Number.isFinite(Number(matrix[index][0])) && Number(matrix[index][0]) > 0) {
            rows.set(Number(matrix[index][0]), index + 1); last = index + 1;
        }
        for (const [id, values] of edits.get(name)) {
            const rowNumber = rows.has(id) ? rows.get(id) : ++last;
            if (!rows.has(id)) { sheet.getRange(`A${rowNumber}`).values = [[id]]; rows.set(id, rowNumber); }
            for (const [key, rawValue] of Object.entries(values)) {
                if (!headers.includes(key)) {
                    if (!Object.hasOwn(newColumns, key)) throw new Error(`没有新增列说明: ${name}.${key}`);
                    headers.push(key);
                    sheet.getRange(`${col(headers.length - 1)}1:${col(headers.length - 1)}3`).values = [[key], [newColumns[key][0]], [newColumns[key][1]]];
                }
                const address = `${col(headers.indexOf(key))}${rowNumber}`;
                const value = Array.isArray(rawValue) ? (rawValue.length === 0 ? ',' : rawValue.join(',')) : rawValue;
                const oldValue = sheet.getRange(address).values[0][0];
                if (oldValue === value) continue;
                sheet.getRange(address).values = [[value]];
                changes.push({ file: relative, sheet: name, address, id, field: key, before: oldValue, after: value });
            }
        }
        /** 保留程序源表布局；新增行只补同表已有的字体与数值格式。 */
        if (last > 12) sheet.getRange(`A${last}:${col(headers.length - 1)}${last}`).format.font = { name: 'Microsoft YaHei', size: 11 };
    }
    /** 修正源表说明中的旧版口径，保持表格坐标和样式。 */
    const notesByFile = {
        '商店表.xlsx': { '配置说明': {
            B3: '每日首次生成并持久化12个槽位，关闭重开不重抽；按本地零点重置。',
            B4: '12槽：1～4装备池300；5～8全物品池100（含碎片）；9～12消耗品池200（不含碎片）。',
            B5: '装备池复制普通装备权重；全物品池保留装备20、道具80，角色碎片各40；消耗品池不含装备和碎片。',
            B6: '装备按品质条件42.5/32.5/22.5/2/0.5分摊单件权重；五档普通品质从初期即可刷新，不设通关门槛。',
            B7: '所有启用商品必须有有效gold价格；程序拒绝缺失价格，不静默补零。',
            B8: '每次购买固定1件；朱砂也按1件出售。',
            B10: '装备和消耗品允许重复出现，抽样模型按真实配置统计；isRepeat仍支持自定义不重复池。',
            B11: '池300只出普通装备；池100含普通装备、角色碎片和消耗品；池200只出消耗品。', B12: '固定4个装备槽；全物品槽有机会抽到碎片，不保证每轮出现碎片。第5关灰装仍为系统赠品。',
            B14: '品质锁定在生成商品时；同品质单件武器权重为其他单件部位的50%。',
            B15: '每日最多5次整店广告刷新，可配置gameRules.shopRefreshLimit；非装备各格另有一次购买额度恢复。',
        } },
        '地图关卡表2.xlsx': { '配置说明': {
            B4: '1=词条，2=装备，3=消耗品子池，4=随机角色碎片，501=勾玉。',
            B5: '先选装备品质，再按单件武器1、其他单件2抽取；专属成长装不入随机池。',
            B6: '一般池种类30/30/10/25/5；前1～4关有效种类30/30/10归一化。',
            B10: '黑夜以存活至日出为目标；击败Boss不会绕过生存主线。',
        } },
        '物品表.xlsx': { '套装配置说明': {
            B2: '普通防具按原16主题；补齐缺少的两件普通紫色身体；另有25把普通武器及5件专属紫装。',
            B3: '普通setKey继续独立计数；underworldGrowth五件特殊版本独立计数，不与普通阴司混算。',
            B4: '原有普通套装按真实2/4/5件运行；阴司专属五件套为2/4/5件，武器独立。',
            B5: '普通档位为2/4/5，阴司专属五件套为2/4/5；多参数采用英文逗号。',
            B6: '保留原有8种效果处理器，不通过全局改紫装倍率实现成长赠品。',
            B7: '品质倍率以equipmentGrowthData为准；特殊紫装growthRates独立配置。',
            B8: '普通游方五件效果按现有代码触发，重复触发只刷新持续时间。',
            B10: '普通阴司2/4/5件；阴司专属五件套2/4/5件；每30秒1名/20秒1名/20秒2名，寿命20秒。',
            B11: '普通玄甲五件额外冲击波沿用既有实现。',
            B12: '钟馗沿用当前effectValue_1/2/3及2/4/5件代码语义。',
            B13: '普通第三档仍按五件；专属紫装第三档按五件，未全局替换旧套装机制。',
        }, '武器配置说明': {
            B2: '5类武器×5品质=25把，武器独立，不属于套装。',
            B6: '蓝/紫/橙已补齐真实装备行，沿用现有技能与图标资源。',
            B8: '普通武器基础攻击4；品质和强化只由现有成长公式施加一次。',
            B9: '武器售价为同品质其他部位的约1.25倍。',
            B17: '所有武器均不参与套装计数；已移除40006及其成就奖励。',
        } },
        '任务表.xlsx': { '任务配置说明': {
            B4: '每日/每周直接奖励仍为活跃度；普通成就仅发勾玉，原权限解锁保留；9001和9002为指定装备例外。',
            B8: '每日随机片1枚；每周第3/4/5档随机片1/1/3，使用icon_fragment_3。',
            B9: 'Boss目标键enemy_boss；9001累计击杀50000只领取勾魂链；9002通关第30关自动发放拘魂令。',
        } },
    };
    if (Object.hasOwn(notesByFile, relative)) for (const [name, cells] of Object.entries(notesByFile[relative])) {
        const sheet = workbook.worksheets.getItem(name);
        for (const [address, value] of Object.entries(cells)) {
            changes.push({ file: relative, sheet: name, address, field: '说明', before: sheet.getRange(address).values[0][0], after: value });
            sheet.getRange(address).values = [[value]];
        }
    }
    workbook.recalculate();
    /** 窄范围变化逐表渲染首部，用于中文、数值和表头复核。 */
    for (const name of names) {
        const preview = await workbook.render({ sheetName: name, range: `A1:${names.includes('mapData') ? 'G' : 'F'}8`, scale: 1 });
        await fs.writeFile(`preview-${name}.png`, new Uint8Array(await preview.arrayBuffer()));
    }
    await (await SpreadsheetFile.exportXlsx(workbook)).save(destination);
    console.log(`已保存 ${relative}`);
}
await fs.writeFile('cell-changes.json', JSON.stringify(changes, null, 2), 'utf8');
/** Artifact导出会遗漏自定义文档属性；合入其单元格值，同时保留原始ZIP原生部件。 */
execFileSync('C:/Users/Administrator/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/python.exe', ['preserve-workbooks.py'], { stdio: 'inherit' });
/** 调用项目现有导表实现，不另写字段解释器。 */
const require = createRequire(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
globalThis.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
const converter = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
/** 正式转换器的中间产物不直接覆盖未调整的其他表。 */
const exportDirectory = path.join(root, 'outputs/balance-v2/generated-json');
await fs.mkdir(exportDirectory, { recursive: true });
converter.methods['convert-files']({ files: Object.keys(sources).map(relative => path.join(root, '配置表_程序', relative)),
    outputPath: exportDirectory, generateTypes: false });
for (const name of edits.keys()) {
    await fs.copyFile(path.join(exportDirectory, `${name}.json`), path.join(root, '配置表_程序/gameConfig', `${name}.json`));
    await fs.copyFile(path.join(exportDirectory, `${name}.json`), path.join(root, 'assets/res/gameConfig', `${name}.json`));
}
console.log(`本轮源表单元格变化 ${changes.length} 项。`);
