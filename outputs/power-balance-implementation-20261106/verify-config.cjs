'use strict';
/** 数值与源表同步断言。 */
const assert = require('node:assert/strict');
/** 文件读取和UTF-8解码。 */
const fs = require('node:fs');
/** 项目路径定位。 */
const path = require('node:path');
/** 项目根目录。 */
const root = path.resolve(__dirname, '../..');
/** 读取当前JSON配置。 */
const read = file => JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
/** 同步字段补丁和正式地图。 */
const patch = read(path.join(__dirname, 'configuration-patch.json'));
/** 当前运行地图。 */
const maps = read(path.join(root, 'assets/res/gameConfig/mapData.json'));
for (const [name, changes] of [['mapData', patch.mapUpdates], ['globalDropData', patch.dropUpdates]]) {
    for (const directory of ['assets/res/gameConfig', '配置表_程序/gameConfig', 'outputs/power-balance-implementation-20261106/export-verify']) {
        /** 当前目录对应的配置。 */
        const data = read(path.join(root, directory, name + '.json'));
        for (const [id, fields] of Object.entries(changes)) {
            // 教程仅存在于运行资源，不属于程序源表。
            if (id === '0' && directory !== 'assets/res/gameConfig') continue;
            for (const [key, value] of Object.entries(fields)) assert.deepEqual(data[id][key], value, `${directory}/${name}/${id}/${key}`);
        }
    }
}
assert.deepEqual(fs.readFileSync(path.join(root, '配置表_程序/地图关卡表2.xlsx')), fs.readFileSync(path.join(__dirname, '地图关卡表2.xlsx')));
/** 严格解码本次修改的正式文本。 */
const decoder = new TextDecoder('utf-8', { fatal: true });
for (const file of read(path.join(__dirname, 'backup-manifest.json'))) {
    if (!file.endsWith('.xlsx')) decoder.decode(fs.readFileSync(path.join(root, file)));
}
/** 包含真实运行基础倍率的最终可审查表格。 */
const lines = ['# 战力与关卡平衡落地记录', '',
    '已应用到代码、运行JSON、导表JSON及地图关卡表2.xlsx。经济价格与奖励沿用项目现值，装备优先、余额升天赋是离线预算口径，玩家仍手动养成。', '',
    '- 裸装角色战力为0；一级白武为200；养成评分统一放大10倍，不放大真实攻击或生命。套装实际效果保留，但不参与战力；白武加三件基准一级白装为730。',
    '- 饰品评分已下调：暴击率原始权重15改为5，额外暴击伤害权重8改为3；展示口径每1%暴击率50战力、每1%暴伤30战力。天赋、升阶同类属性统一按新权重计分，实际暴击属性不变。',
    '- 基准绿色10级：项链战力1800降至1200，护符2500降至1500，两件合计4300降至2700；包含武器的六件满级绿装合计9360降至7760。强化评价分仍为每件900。',
    '- 装备商店售价与天赋购买价格在本轮调整前基础上提高20%，逐项向上取整；装备强化费用不变。装备未强化时按基础价值15%分解返还，高于其初始等级后按基础价值、累计强化勾玉及材料折价合计的20%返还，最终向下取整。',
    '- 2026-11-09重新平衡推荐曲线：前10关保留200/700/800/1200/1700/2100/2600/3000/3000/4100；第11关起推荐战力=关卡数×400，第11关4400，之后严格每关增加400。',
    '- 关键节点：20关8000、50关20000、100关40000、150关60000、200关80000。推荐指标不再跟随某次模拟的换装、天赋或升阶跳点突然拉升。',
    '- 差值取max(0,推荐战力−局外战力)，最多400；生命倍率=1+差值/200，攻击倍率=1+差值/400。开局固定，局内成长不追涨。',
    '- 达标不额外增幅；差200为生命×2、攻击×1.5；差400及以上为生命×3、攻击×2。下半场生命与攻击另乘1.5。',
    '- 第一关蜘蛛基础约680生命、350攻击、0护甲，初始白武达标，一级符箓普通命中至少两枚击杀；暴击独立计算。',
    '- 死亡直接掉一件装备：首关通关目标必掉1件（实际通关精英复用首关首领100%数量概率，饰品仍按精英来源）；第1～4关其他精英30%，第2～4关首领50%；第5～200关精英20%、首领30%。普通与精英装备饰品合计2%、首领3%，宝箱开箱奖励独立抽取。',
    '- 当前探索宝箱：金币35%、词条19%、装备30%、物品约9.833%、碎片约6.167%；精英宝箱：金币30%、词条30%、装备25%、物品7.5%、碎片7.5%；首领宝箱：金币40%、装备40%、物品10%、碎片10%。普通、精英来源装备的饰品合计2%，首领3%。',
    '- 品级按关卡逐步变化：1～4关仅灰装；5关绿装0.5%、20关蓝装0.5%、40关紫装0.5%、70关橙装0.1%进入概率池，不保底发放新品级。',
    '- 当前最高品级逐关提升至80%：绿装19关、蓝装39关、紫装69关，下一关加入更高品级后旧品级回落；橙装从70关逐步升至200关80%。',
    '- 品级百分比是已经抽中装备后的条件概率。本轮仅修改11关以后的推荐指标，怪物基础系数、各关金币数量、品级概率、直接掉装率、宝箱类别与饰品概率沿用现值；战力差修正按新推荐指标计算。',
    '- 胜利精英与真实首领区分来源，存档保留来源；旧存档按原标记兼容。',
    '- 保留项目原有第二关起敌方生命、攻击和护甲×1.08，下表基础已计入；控制抗性、技能及狂暴沿用现有逻辑。',
    '- 200关8万为规划指标，当前装备的实际战力不虚增；后续新装备按计划补足。', '',
    '推荐曲线核验：前10关原值保留；11～200关全部符合关卡数×400，12～200关逐关增量均为400；运行JSON、导表JSON、Excel源表及本记录同步。最近的价格与分解分档检查30项通过，类型检查通过；商城UI回归7项旧夹具问题在改动前快照复现，本次未新增。装备真实属性保持原值。未执行引擎内整局战斗试玩。', '',
    '原经济推算见 ../power-balance-preview-20261106/1至200关经济与推荐战力_百关四万终点八万.md，仅作为未计随机宝箱收入且采用旧价格的历史预算；推荐战力以本记录和当前mapData为准。逐关品级百分比见quality-weights.json，数组顺序为灰绿蓝紫橙。价格与分解调整前配置、工作簿及源码备份见 ../economy-price-rebalance-20261109/。', '',
    '下表为上半场、战力达标时的代表怪物；差值与下半场按上述公式再乘，其他物种保留原配置比例。数字显示取整，JSON保留系数精度。', '',
    '| 关卡 | 推荐战力 | 蜘蛛生命 | 蜘蛛攻击 | 精英生命 | 精英攻击 | 首领生命 | 首领攻击 |',
    '|---:|---:|---:|---:|---:|---:|---:|---:|'];
for (let stage = 1; stage <= 200; stage++) {
    /** 实际全局基础倍率，第二关起包含旧有8%增幅。 */
    const row = maps[stage], global = row.globalMultiplier * (stage > 1 ? 1.08 : 1);
    /** 代表蜘蛛、鬼卷轴和鬼新娘的基础数值。 */
    const values = [stage, row.recommendedPower, 550 * row.normalAttributeMultiplier[0] * global,
        140 * row.normalAttributeMultiplier[1] * global, 10000 * row.eliteAttributeMultiplier[0] * global,
        380 * row.eliteAttributeMultiplier[1] * global, 180000 * row.bossAttributeMultiplier[0] * global,
        650 * row.bossAttributeMultiplier[1] * global];
    lines.push(`| ${values.map(Math.round).join(' | ')} |`);
}
fs.writeFileSync(path.join(__dirname, '战力与关卡平衡落地记录.md'), lines.join('\n') + '\n', 'utf8');
console.log('200关补丁、三份配置、源工作簿及UTF-8检查通过，已生成最终运行数值表。');
