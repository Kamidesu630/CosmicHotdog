'use strict';
/** 文件、路径、断言和正式编译器。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
/** 正式关卡解析器及当前配置，不执行旧生成工具。 */
const { stage, table } = require('../../scripts/balanceV2.cjs');
const { load } = require('../../scripts/phase0TestHelpers.cjs');
const { getBrideSkillProgress } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
/** 项目位置、输出位置和当前护甲常数。 */
const root = path.resolve(__dirname, '../..');
const destination = __dirname;
const statsSource = fs.readFileSync(path.join(root, 'assets/script/game/entity/common/battleAttributeStats.ts'), 'utf8');
const armorConstant = Number(statsSource.match(/protected armorConstant\s*=\s*(\d+)/)[1]);
/** 全量关卡、异常、源表一致性及回落清单。 */
const levels = [];
const errors = [];
const sourceChecks = [];
const regressions = [];
const sameModeBossDrops = [];
const sameTemplateDrops = [];
/** 上一次相同模式的首领及相同模板的标准属性。 */
const previousBossByMode = new Map();
const previousTemplate = new Map();
/** 降幅计算和展示精度。 */
const change = (next, before) => (next / before - 1) * 100;
const rounded = value => Math.round(value * 100) / 100;
for (let id = 1; id <= 200; id++) {
    /** 当前地图及正式波次运行结果。 */
    const map = table('mapData')[id];
    const runtime = stage(id);
    const row = { id, daytime: map.daytime, duration: runtime.plannedDuration, globalMultiplier: map.globalMultiplier,
        normalWaveMultiplier: map.normalWaveMultiplier, normalMultiplier: map.globalMultiplier * map.normalWaveMultiplier,
        enemyMaxCount: runtime.enemyMaxCount, bossLevel: map.bossLevel, ordinary: 0, elite: 0, boss: 0,
        clusterPulses: 0, maxClusterCount: 0, ordinaryById: {}, ordinaryAttributesById: {}, ordinaryHp: 0, ordinaryEhp: 0, weightedWaveMultiplier: 0,
        quarterEhp: [0, 0, 0, 0], specials: [], gaps: [], mixedWaves: [], overrunWaves: [] };
    /** 持续刷怪区间、实际出现模板及最大覆盖时点。 */
    const intervals = [];
    const templates = new Set();
    for (const wave of runtime.waveList) {
        assert.equal(wave.totalCount, wave.enemySpawnList.reduce((sum, entry) => sum + entry.count, 0));
        if (wave.isClusterWave) { row.clusterPulses++; row.maxClusterCount = Math.max(row.maxClusterCount, wave.totalCount); }
        /** 普通怪与大型目标同波会绕开普通波倍率。 */
        const types = new Set(wave.enemySpawnList.map(entry => table('unitData')[entry.enemyId].unitType));
        if (types.has('enemy') && types.size > 1) row.mixedWaves.push(wave.wave);
        if (types.has('enemy') && wave.duration > 0) intervals.push([wave.startTime, wave.startTime + wave.duration]);
        for (const entry of wave.enemySpawnList) {
            /** 当前单位模板和类型。 */
            const unit = table('unitData')[entry.enemyId];
            assert.ok(Number.isSafeInteger(entry.count) && entry.count > 0);
            assert.ok(Number.isFinite(wave.baseMultiplier) && wave.baseMultiplier > 0);
            assert.ok(unit.health > 0 && unit.attack > 0 && unit.attackRange > 0 && unit.attackInterval > 0);
            templates.add(entry.enemyId);
            if (wave.isClusterWave) assert.equal(unit.canCluster, true);
            if (unit.unitType !== 'enemy') {
                /** 特殊怪按预定出生时点读取半场倍率，实际排队延迟可能改变边界。 */
                const half = wave.startTime >= row.duration / 2
                    ? unit.unitType === 'boss' ? runtime.secondHalfBossScaling : runtime.secondHalfScaling
                    : { health: 1, attack: 1, armor: 1 };
                const health = unit.health * wave.baseMultiplier * half.health;
                const attack = unit.attack * wave.baseMultiplier * half.attack;
                const armor = unit.armor * wave.baseMultiplier * half.armor;
                const item = { id: entry.enemyId, name: unit.name, type: unit.unitType, count: entry.count, at: wave.startTime,
                    hatred: wave.hatred, multiplier: wave.baseMultiplier, health, attack, armor,
                    ehp: health * (1 + armor / armorConstant), oldFormulaEhp: health * (1 + armor / 100),
                    contactToArmor50: attack / 1.05 };
                if (unit.unitType === 'boss') { row.boss += entry.count; item.skills = getBrideSkillProgress(map.bossLevel); }
                else row.elite += entry.count;
                row.specials.push(item);
            } else {
                row.ordinary += entry.count;
                row.weightedWaveMultiplier += wave.baseMultiplier * entry.count;
                row.ordinaryById[entry.enemyId] = (Object.hasOwn(row.ordinaryById, entry.enemyId) ? row.ordinaryById[entry.enemyId] : 0) + entry.count;
                if (!Object.hasOwn(row.ordinaryAttributesById, entry.enemyId)) row.ordinaryAttributesById[entry.enemyId] = { count: 0, healthTotal: 0, attackTotal: 0, minHealth: Infinity, maxHealth: 0 };
                /** 当前模板所有出生名额的实际属性汇总。 */
                const attributes = row.ordinaryAttributesById[entry.enemyId];
                for (let number = 0; number < entry.count; number++) {
                    /** 预定出生时刻及实际出生属性倍率。 */
                    const at = wave.startTime + number * entry.spawnInterval;
                    const half = at >= row.duration / 2 ? runtime.secondHalfScaling : { health: 1, armor: 1, attack: 1 };
                    const hp = unit.health * wave.baseMultiplier * half.health;
                    attributes.count++;
                    attributes.healthTotal += hp;
                    attributes.attackTotal += unit.attack * wave.baseMultiplier * half.attack;
                    attributes.minHealth = Math.min(attributes.minHealth, hp);
                    attributes.maxHealth = Math.max(attributes.maxHealth, hp);
                    const ehp = hp * (1 + unit.armor * wave.baseMultiplier * half.armor / armorConstant);
                    row.ordinaryHp += hp;
                    row.ordinaryEhp += ehp;
                    if (at >= row.duration) row.overrunWaves.push(wave.wave);
                    else row.quarterEhp[Math.min(3, Math.floor(at / row.duration * 4))] += ehp;
                }
            }
        }
    }
    intervals.sort((left, right) => left[0] - right[0]);
    /** 普通怪持续波次区间的并集覆盖。 */
    let covered = 0;
    for (const [start, end] of intervals) {
        if (start > covered) row.gaps.push([covered, start]);
        covered = Math.max(covered, end);
    }
    if (covered < row.duration) row.gaps.push([covered, row.duration]);
    if (row.gaps.length > 0 || row.overrunWaves.length > 0) errors.push({ id, gaps: row.gaps, overrunWaves: row.overrunWaves });
    if (row.daytime && row.boss !== 1 || !row.daytime && row.boss > 2) errors.push({ id, bossCount: row.boss, daytime: row.daytime });
    row.quarterEhpPerSecond = row.quarterEhp.map(value => value / (row.duration / 4));
    row.averageEhpPerSecond = row.ordinaryEhp / row.duration;
    row.averageHp = row.ordinaryHp / row.ordinary;
    row.averageWaveMultiplier = row.weightedWaveMultiplier / row.ordinary;
    row.firstEliteAt = row.elite > 0 ? Math.min(...row.specials.filter(item => item.type === 'elites').map(item => item.at)) : null;
    /** 同一怪物模板按全部预定出生名额的平均属性比较，包含波次与半场倍率。 */
    row.standardTemplates = [...templates].filter(unitId => table('unitData')[unitId].unitType === 'enemy').map(unitId => {
        const attributes = row.ordinaryAttributesById[unitId];
        const current = { level: id, id: unitId, health: attributes.healthTotal / attributes.count, attack: attributes.attackTotal / attributes.count };
        if (previousTemplate.has(unitId)) {
            const before = previousTemplate.get(unitId);
            if (id === before.level + 1 && current.health < before.health) sameTemplateDrops.push({ from: before.level, to: id,
                unitId, healthBefore: before.health, healthAfter: current.health, percent: change(current.health, before.health) });
        }
        previousTemplate.set(unitId, current);
        return current;
    });
    if (levels.length > 0) {
        const before = levels[levels.length - 1];
        const fields = ['normalMultiplier', 'averageWaveMultiplier', 'ordinary', 'averageHp', 'averageEhpPerSecond'];
        for (const key of fields) if (row[key] < before[key]) regressions.push({ from: before.id, to: id, metric: key,
            before: before[key], after: row[key], percent: change(row[key], before[key]) });
    }
    if (row.boss > 0) {
        const boss = row.specials.find(item => item.type === 'boss');
        const key = row.daytime ? 'day' : 'night';
        if (previousBossByMode.has(key)) {
            const before = previousBossByMode.get(key);
            if (boss.health < before.boss.health) sameModeBossDrops.push({ mode: key, from: before.id, to: id,
                hpBefore: before.boss.health, hpAfter: boss.health, hpPercent: change(boss.health, before.boss.health),
                ehpPercent: change(boss.ehp, before.boss.ehp), countBefore: before.count, countAfter: row.boss });
        }
        previousBossByMode.set(key, { id, boss, count: row.boss });
    }
    levels.push(row);
}
/** 逐张比对发布JSON与实际运行JSON，差异保留为明确错误。 */
for (const name of ['mapData', 'unitData', 'monsterEcologyData', ...Array.from({ length: 200 }, (_, index) => 'spawnWaveData' + (index + 1))]) {
    const source = JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', name + '.json'), 'utf8'));
    try { assert.deepEqual(source, table(name)); sourceChecks.push({ name, equal: true }); }
    catch (error) { sourceChecks.push({ name, equal: false }); errors.push({ table: name, error: error.message.slice(0, 500) }); }
}
/** 正式导表器使用其原生解析依赖，验证Excel而不修改工作簿。 */
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
const source = fs.readFileSync(path.join(root, 'extensions/excel-to-json-plugin/src/main.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(
    name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 权威工作簿列表及需要校验的工作表。 */
const books = ['地图关卡表2.xlsx', '怪物表.xlsx', '怪物生态表.xlsx', '地图波次/1.xlsx',
    ...Array.from({ length: 19 }, (_, index) => `地图波次/关卡${index * 10 + 11}-${index * 10 + 20}.xlsx`)];
const expected = new Set(sourceChecks.map(item => item.name));
const excelChecks = [];
for (const file of books) {
    const book = XLSX.readFile(path.join(root, '配置表_程序', file));
    for (const name of book.SheetNames) {
        if (!expected.has(name)) continue;
        const sheet = book.Sheets[name];
        const converted = convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
        try { assert.deepEqual(converted, table(name)); excelChecks.push({ file, sheet: name, equal: true }); }
        catch (error) { excelChecks.push({ file, sheet: name, equal: false }); errors.push({ file, sheet: name, error: error.message.slice(0, 500) }); }
    }
}
for (const name of expected) if (!excelChecks.some(item => item.sheet === name)) errors.push({ missingExcelSheet: name });
/** 按章节统计真实波动，不把正常节奏波动直接等同数值错误。 */
const chapters = Array.from({ length: 20 }, (_, index) => {
    const rows = levels.slice(index * 10, index * 10 + 10);
    const bosses = rows.flatMap(row => row.specials.filter(item => item.type === 'boss'));
    return { chapter: index + 1, start: rows[0].id, end: rows[9].id,
        normalMultiplierRange: [Math.min(...rows.map(row => row.normalMultiplier)), Math.max(...rows.map(row => row.normalMultiplier))],
        averageLoadRange: [Math.min(...rows.map(row => row.averageEhpPerSecond)), Math.max(...rows.map(row => row.averageEhpPerSecond))],
        bossHpRange: bosses.length > 0 ? [Math.min(...bosses.map(item => item.health)), Math.max(...bosses.map(item => item.health))] : [],
        eliteRange: [Math.min(...rows.map(row => row.elite)), Math.max(...rows.map(row => row.elite))] };
});
/** 完整可复算结果。 */
const report = { armorConstant, scope: '当前本地运行配置1～200关；预定出生预算，不含人口上限排队、召唤追加与月升追加波。',
    sourceChecks, excelChecks, errors, regressions, sameModeBossDrops, sameTemplateDrops, chapters, levels };
fs.writeFileSync(path.join(destination, 'audit.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
/** 阅读版保留全部关卡，特殊怪逐只列出生属性。 */
const lines = ['# 1～200关难度数据复查', '', `当前护甲常数：${armorConstant}。仅检查当前本地配置，未修改游戏代码、源表或运行JSON。`, '',
    `运行JSON与发布JSON：${sourceChecks.length}张；Excel正式导表比对：${excelChecks.length}张；结构或一致性异常：${errors.length}项。`, '',
    '生命、攻击、护甲均按全局倍率×波次倍率×出生时半场倍率计算。有效生命=生命×(1+护甲/1000)。',
    '清怪负荷是预定普通怪有效生命投放量/时间，不等于角色实际承伤、通关率或站桩结果。人口上限排队、召唤和月升追加怪不在本表预算内。', '',
    '## 确认的问题', '',
    '旧生成器outputs/level-rhythm-20261027/build.cjs按护甲常数100反推精英、Boss和普通怪负荷，当前正式公式为1000。旧模型的有效生命、承伤上限与当前运行规则不一致。',
    '第1～10关保留旧参数，第11～200关用另一套反推参数生成。Boss波次倍率及普通波倍率会抵消全局成长，不能只看globalMultiplier。',
    '旧生成器用同一个倍率同时控制生命、攻击和护甲，并按击杀时间目标与接触伤害上限取较小值；限制攻击时同时压低了生命与护甲。',
    '旧balanceV2成长模型第11关起自动加入天赋等养成，本次不把其通关时间估算当作零天赋实测。', '',
    '## 回落统计', '',
    `全局倍率×普通波倍率基础项相邻回落：${regressions.filter(item => item.metric === 'normalMultiplier').length}处（不含各波独立倍率）。`,
    `普通怪按数量加权的实际波次系数相邻回落：${regressions.filter(item => item.metric === 'averageWaveMultiplier').length}处。`,
    `相同模板平均出生生命回落的关卡：${new Set(sameTemplateDrops.map(item => item.to)).size}处（包含各波倍率及半场强化）。`,
    `平均有效生命投放负荷相邻回落：${regressions.filter(item => item.metric === 'averageEhpPerSecond').length}处。`,
    `同为白天或同为黑夜的单只Boss生命回落：${sameModeBossDrops.length}处（双Boss转段另需比较总量）。`, '',
    '## 章节范围', '', '|关卡|普通波倍率范围|全局平均清怪负荷范围|单只Boss生命范围|精英数|', '|---|---:|---:|---:|---:|'];
for (const row of chapters) lines.push(`|${row.start}～${row.end}|${row.normalMultiplierRange.map(rounded).join('～')}|${row.averageLoadRange.map(Math.round).join('～')}|${row.bossHpRange.map(Math.round).join('～')}|${row.eliteRange.join('～')}|`);
lines.push('', '## 全部关卡', '', '|关卡|昼夜|秒|普通怪数|普通波倍率|平均清怪负荷|末四分之一清怪负荷|精英数|Boss数|', '|---|---|---:|---:|---:|---:|---:|---:|---:|');
for (const row of levels) lines.push(`|${row.id}|${row.daytime ? '白天' : '黑夜'}|${row.duration}|${row.ordinary}|${rounded(row.normalMultiplier)}|${Math.round(row.averageEhpPerSecond)}|${Math.round(row.quarterEhpPerSecond[3])}|${row.elite}|${row.boss}|`);
lines.push('', '## 全部精英与Boss出生属性', '', '|关卡|怪物|出生秒|数量|生命|攻击|护甲|有效生命|仇恨|', '|---|---|---:|---:|---:|---:|---:|---:|---|');
for (const row of levels) for (const item of row.specials) lines.push(`|${row.id}|${item.name}|${item.at}|${item.count}|${Math.round(item.health)}|${Math.round(item.attack)}|${rounded(item.armor)}|${Math.round(item.ehp)}|${item.hatred ? '主动' : '受击激活'}|`);
lines.push('', '## 全部普通怪出生属性', '', '按本关该模板全部预定出生名额加权，包含各波独立倍率和上下半场差异。少量怪物的平均值可能因出生时点变化而波动，不将所有回落自动判作错误。', '', '|关卡|怪物|数量|最低生命|最高生命|平均生命|平均攻击|', '|---:|---|---:|---:|---:|---:|---:|');
for (const row of levels) for (const [unitId, item] of Object.entries(row.ordinaryAttributesById)) lines.push(`|${row.id}|${table('unitData')[unitId].name}|${item.count}|${Math.round(item.minHealth)}|${Math.round(item.maxHealth)}|${Math.round(item.healthTotal / item.count)}|${Math.round(item.attackTotal / item.count)}|`);
lines.push('', '## 同模式Boss生命回落', '', '|前关|后关|模式|前生命|后生命|降幅|前后数量|', '|---:|---:|---|---:|---:|---:|---|');
for (const row of sameModeBossDrops) lines.push(`|${row.from}|${row.to}|${row.mode === 'day' ? '白天' : '黑夜'}|${Math.round(row.hpBefore)}|${Math.round(row.hpAfter)}|${rounded(row.hpPercent)}%|${row.countBefore}→${row.countAfter}|`);
lines.push('', '## 相同模板平均出生生命回落', '', '|前关|后关|怪物|前平均生命|后平均生命|变化|', '|---:|---:|---|---:|---:|---:|');
for (const row of sameTemplateDrops) lines.push(`|${row.from}|${row.to}|${table('unitData')[row.unitId].name}|${Math.round(row.healthBefore)}|${Math.round(row.healthAfter)}|${rounded(row.percent)}%|`);
lines.push('', '## 全部相邻回落项', '', '|前关|后关|指标|前值|后值|变化|', '|---:|---:|---|---:|---:|---:|');
for (const row of regressions) lines.push(`|${row.from}|${row.to}|${row.metric}|${rounded(row.before)}|${rounded(row.after)}|${rounded(row.percent)}%|`);
lines.push('', '## 结构与同步异常', '', '```json', JSON.stringify(errors, null, 2), '```', '');
fs.writeFileSync(path.join(destination, 'report.md'), lines.join('\n'), 'utf8');
console.log(JSON.stringify({levels: levels.length, armorConstant, jsonTables: sourceChecks.length, excelTables: excelChecks.length,
    errors, normalDrops: regressions.filter(item => item.metric === 'normalMultiplier').length,
    loadDrops: regressions.filter(item => item.metric === 'averageEhpPerSecond').length,
    bossDrops: sameModeBossDrops, chapters,
    largestNormalDrops: regressions.filter(item => item.metric === 'normalMultiplier').sort((left, right) => left.percent - right.percent).slice(0, 12),
    largestLoadDrops: regressions.filter(item => item.metric === 'averageEhpPerSecond').sort((left, right) => left.percent - right.percent).slice(0, 10)
}, null, 2));
