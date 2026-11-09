'use strict';
/** 正式配置加载、断言与源文件读取工具 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { extractClass, readConfig, load } = require('../../scripts/phase0TestHelpers.cjs');
const { getBrideSkillProgress } = load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
const Controller = extractClass('assets/script/game/entity/unit/unitController.ts', ['buildSpawnData'], { getBrideSkillProgress });
const controller = new Controller();
const boss = readConfig('unitData')['301'];
const maps = readConfig('mapData');
/** 改动前的技能参数及本轮参数 */
const before = {};
const after = {};
for (const table of ['deathCharge', 'radialBarrage', 'shockwave', 'groundFire']) {
    before[table] = JSON.parse(fs.readFileSync(`outputs/boss-intro-20261109/backup/assets/res/gameConfig/${table}.json`, 'utf8'));
    after[table] = readConfig(table);
    for (const [id, oldRow] of Object.entries(before[table])) {
        /** 将新增等级造成的编号顺延归一化后逐字段核对 */
        const current = { ...after[table][id] };
        if (current.skillId === 101 || current.skillId === 108) current.level -= 1;
        if (current.extraBarrageId === 108) current.extraBarrageLevel -= 1;
        assert.deepEqual(current, oldRow, `${table}/${id}`);
    }
}
for (let mapId = 2; mapId <= 200; mapId++) {
    /** 当前关卡实际出生后的技能等级 */
    const data = controller.buildSpawnData({ ...boss, battleEnemyId: 301, isFirstMapBoss: false, bossLevel: maps[mapId].bossLevel,
        spawnScaling: { health: 1, attack: 1, armor: 1, speed: 1, experience: 1 } });
    for (const skillId of [101, 108]) {
        /** 同一关卡改动前的技能节点计数及参数 */
        const oldLevel = boss[`bossSkill${skillId}Levels`].filter(level => maps[mapId].bossLevel >= level).length;
        const table = skillId === 101 ? 'deathCharge' : 'radialBarrage';
        const original = Object.values(before[table]).find(row => row.skillId === skillId && row.level === oldLevel);
        const current = { ...Object.values(after[table]).find(row => row.skillId === skillId && row.level === data.bossSkillLevels[skillId]) };
        current.level -= 1;
        if (current.extraBarrageId === 108) current.extraBarrageLevel -= 1;
        assert.deepEqual(current, original, `地图${mapId}/技能${skillId}`);
    }
}
console.log('第2至200关两项技能实际参数与改动前完全一致，旧参数行及附加弹幕引用全部通过核对。');

/** 检查源表所有单元格，确认仅变动等级、指定参数和新增行 */
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
for (const [file, table] of [['101_死亡冲撞', 'deathCharge'], ['108_环形低速弹幕', 'radialBarrage'], ['103_钢铁冲击', 'shockwave'], ['106_地火', 'groundFire']]) {
    /** 源表修改前后的工作簿及全部值 */
    const original = XLSX.readFile(`outputs/boss-intro-20261109/backup/${file}.xlsx`);
    const current = XLSX.readFile(`配置表_程序/技能系统/怪物技能/${file}.xlsx`);
    assert.deepEqual(current.SheetNames, original.SheetNames);
    const expected = XLSX.utils.sheet_to_json(original.Sheets[table], { header: 1, defval: null, raw: true });
    const actual = XLSX.utils.sheet_to_json(current.Sheets[table], { header: 1, defval: null, raw: true });
    const headers = expected[0];
    const intro = expected[3].slice();
    for (const row of expected.slice(3)) {
        if (row[headers.indexOf('skillId')] === 101 || row[headers.indexOf('skillId')] === 108) row[headers.indexOf('level')] += 1;
        if (headers.includes('extraBarrageId') && row[headers.indexOf('extraBarrageId')] === 108) row[headers.indexOf('extraBarrageLevel')] += 1;
    }
    if (table === 'deathCharge') {
        intro[0] = 7;
        intro[headers.indexOf('damage')] = 800;
        intro[headers.indexOf('reaction')] = 1.45;
        expected.push(intro);
    } else if (table === 'radialBarrage') {
        intro[0] = 9;
        intro[headers.indexOf('projectileCount')] = 8;
        expected[11] = intro;
    }
    assert.deepEqual(actual, expected, file);
}
console.log('四份源表全部单元格核对通过，无额外数值或文字变动。');
