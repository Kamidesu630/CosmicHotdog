'use strict';
/** 文件、路径、断言与正式编译器。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
/** 项目根目录。 */
const root = path.resolve(__dirname, '..');
/** 配表插件已有的只读 Excel 解析依赖。 */
const XLSX = require('../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 正式导表器源码，直接验证真实字段转换规则。 */
const source = fs.readFileSync(path.join(root, 'extensions/excel-to-json-plugin/src/main.ts'), 'utf8');
/** 转译后的正式导表器。 */
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
/** 关闭逐行调试输出，解析错误继续抛出。 */
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(
    name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
/** 本次怪物配置的权威源表清单。 */
const files = ['怪物表.xlsx', '地图关卡表2.xlsx', '地图波次/1.xlsx', '地图波次/无尽.xlsx', '怪物生态表.xlsx',
    '技能系统/玩家技能/!玩家技能索引表.xlsx', '技能系统/怪物技能/!怪物技能索引表.xlsx',
    '技能系统/怪物技能/101_死亡冲撞.xlsx', '技能系统/怪物技能/108_环形低速弹幕.xlsx',
    '技能系统/怪物技能/301_自爆.xlsx', '技能系统/怪物技能/302_召唤.xlsx',
    '技能系统/怪物技能/303_钟声.xlsx', '技能系统/怪物技能/304_伤害减免.xlsx'];
/** 需要严格同步的配置表。 */
const names = new Set(['unitData', 'mapData', 'endlessData', 'monsterEcologyData', 'skillData', 'enemySkillData', 'deathCharge', 'radialBarrage',
    'selfDestruct', 'summonUnits', 'bell', 'damageResistance',
    ...Array.from({ length: 10 }, (_, index) => `spawnWaveData${index + 1}`)]);
/** 已验证的表数。 */
let count = 0;
for (const file of files) {
    /** 重新读取磁盘上的最终源表。 */
    const book = XLSX.readFile(path.join(root, '配置表_程序', file));
    for (const name of book.SheetNames) {
        if (!names.has(name)) continue;
        /** 当前配置工作表。 */
        const sheet = book.Sheets[name];
        /** 按正式导表器生成的配置。 */
        const actual = convert(XLSX.utils.sheet_to_json(sheet, { raw: false }), sheet.A1.v);
        /** 游戏资源和发布目录中的配置。 */
        const asset = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', name + '.json'), 'utf8'));
        const published = JSON.parse(fs.readFileSync(path.join(root, '配置表_程序/gameConfig', name + '.json'), 'utf8'));
        assert.deepEqual(actual, asset, `Excel与资源配置不一致: ${file}:${name}`);
        assert.deepEqual(published, asset, `发布配置与资源不一致: ${name}`);
        count++;
    }
}
/** 全部单位资源、技能引用与对象池键的检查。 */
const units = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig/unitData.json'), 'utf8'));
const skills = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig/enemySkillData.json'), 'utf8'));
/** 所有技能索引必须能唯一定位一级参数，不将被动放入主动施法逻辑。 */
for (const [id, skill] of Object.entries(skills)) {
    assert.ok(['ACTIVE', 'PASSIVE'].includes(skill.activationType), `技能激活方式非法: ${id}`);
    /** 按行内编号定位，Excel行键不承担技能编号职责。 */
    const table = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig', skill.table + '.json'), 'utf8'));
    assert.equal(Object.values(table).filter(row => row.skillId === Number(id) && row.level === 1).length, 1, `技能一级参数缺失或重复: ${id}`);
}
/** 召唤数组逐项对应，目标必须登记为普通敌怪以计入人口。 */
const summons = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig/summonUnits.json'), 'utf8'));
for (const row of Object.values(summons)) {
    assert.ok(Array.isArray(row.summonUnitIds) && row.summonUnitIds.length > 0, `召唤目标为空: ${row.skillId}`);
    assert.equal(row.summonUnitIds.length, row.summonCounts.length, `召唤目标与数量未逐项对应: ${row.skillId}`);
    for (const id of row.summonUnitIds) assert.equal(units[id].unitType, 'enemy', `召唤目标必须是普通怪: ${id}`);
    for (const value of row.summonCounts) assert.ok(Number.isSafeInteger(value) && value > 0, `召唤数量必须为正整数: ${row.skillId}`);
}
const keys = new Set();
for (const [id, unit] of Object.entries(units)) {
    assert.ok(Number.isFinite(unit.attackRange) && unit.attackRange > 0, `怪物普攻范围必须大于0: ${id}`);
    assert.ok(!keys.has(unit.key), `怪物对象池键重复: ${id}:${unit.key}`);
    keys.add(unit.key);
    assert.ok(fs.existsSync(path.join(root, 'assets/res/battle/entity/enemy', unit.prefab + '.prefab')), `怪物预制体缺失: ${id}`);
    if (unit.useSkill !== undefined) for (const skillId of unit.useSkill) assert.ok(skills[skillId], `怪物技能引用失效: ${id}:${skillId}`);
}
/** 每张地图均显式提供首领等级，包含GM可进入的无首领关卡。 */
const maps = JSON.parse(fs.readFileSync(path.join(root, 'assets/res/gameConfig/mapData.json'), 'utf8'));
for (const [id, map] of Object.entries(maps)) {
    assert.ok(Number.isSafeInteger(map.bossLevel) && map.bossLevel > 0, `地图Boss等级必须为正整数: ${id}`);
}
console.log(`${count}张表的Excel正式导出、资源JSON、发布JSON一致；单位资源、对象池键和技能引用检查通过。`);
