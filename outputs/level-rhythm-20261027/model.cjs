'use strict';
/** 文件、路径与正式源码提取工具。 */
const fs = require('node:fs');
const path = require('node:path');
const helpers = require('../../scripts/phase0TestHelpers.cjs');
/** 本次只读工程数据目录；绝不将模型结果写入运行配置。 */
const root = path.resolve(__dirname, '../..');
const configDir = process.env.LEVEL_CONFIG_DIR === undefined ? path.join(root, '配置表_程序/gameConfig') : path.resolve(process.env.LEVEL_CONFIG_DIR);
const read = name => JSON.parse(fs.readFileSync(path.join(configDir, name + '.json'), 'utf8'));
/** 使用正式模型代码，仅把配置读取重定向到用户指定的源表目录。 */
function sourceModel(filename, extra = '') {
    /** 独立模块及依赖入口。 */
    const container = { exports: {} };
    const localRequire = name => name === './phase0TestHelpers.cjs' ? { ...helpers, readConfig: read }
        : name === './balanceV1.cjs' ? growth : require(name.startsWith('.') ? path.resolve(root, 'scripts', name) : name);
    /** 散件基线排除系统赠品，并移除原模型的套装属性贡献，只比较部位基础成长。 */
    let source = fs.readFileSync(path.join(root, 'scripts', filename), 'utf8');
    if (filename === 'balanceV1.cjs') {
        source = source.replace('const [id, row] = candidates[0];', 'const [id, row] = candidates.find(([, item]) => !item.systemOnly);');
        source = source.replace('getEquipmentSetAttributeEffects(resolveEquipmentSets(gear, 1, table(\'equipmentSetData\')))', '[]');
    }
    new Function('require', 'module', 'exports', '__dirname', source + extra)(localRequire, container, container.exports, path.join(root, 'scripts'));
    return container.exports;
}
/** 复用真实属性、装备成长和技能伤害公式。 */
const growth = sourceModel('balanceV1.cjs');
/** 根据文档的散件成长节点构造基线；不依赖签到套、套装召唤或橙装。 */
function tier(id) {
    /** 品质与强化阶段，升档采用混搭过渡之前的保守完整散件参照。 */
    const grade = id <= 30 ? 1 : id <= 60 ? 2 : id <= 120 ? 3 : 4;
    const enhance = grade === 1 ? 5 : grade === 2 ? (id <= 40 ? 4 : id <= 50 ? 10 : 10)
        : grade === 3 ? (id <= 80 ? 6 : id <= 100 ? 15 : 15) : (id <= 150 ? 8 : Math.min(20, 8 + Math.floor((id - 150) / 5)));
    return { name: '正常散件参照', star: Math.min(2, Math.floor(id / 70)), talent: Math.min(75, Math.floor(id / 2)),
        upgrade: Math.min(5, Math.floor(id / 20)), grade, enhance, fullGear: id > 10 };
}
/** 正式加载器，源表新增波次无需修改游戏脚本。 */
function loader(table) {
    /** 正式生态与半场倍率实现。 */
    const { buildEcologyCounts } = helpers.load('assets/script/game/battle/systems/spawn/monsterEcology.ts');
    const { readEnemySpawnScaling } = helpers.load('assets/script/game/battle/systems/spawn/enemyStageBalance.ts');
    return helpers.extractClass('assets/script/game/battle/systems/spawn/enemySpawnData.ts', [
        'buildSpawnRuntime', 'buildWaveRuntime', 'buildStageWarmupSummary', 'sortWaveRuntime', 'sortEndlessWaveRuntime',
        'sortNumber', 'parseRequiredIntegerArray', 'parseRequiredNumber', 'parseOptionalPositiveNumber',
        'assertSameArrayLength', 'parseRequiredPositiveNumber', 'applyMonsterEcology', 'applyPhaseBudget',
    ], { app: { dataConfig: { getTable: table } }, BattleMode: { NORMAL: 'normal', ENDLESS: 'endless' },
        ENDLESS_SPAWN_WAVE_TABLE_NAME: 'endlessData', BATTLE_CLEAR_EXTEND_SECOND: 30, buildEcologyCounts, readEnemySpawnScaling });
}
/** 按现有模型输出，供生成器与验收脚本共同使用。 */
module.exports = { read, growth, tier, loader, sourceModel, root };
if (require.main === module) {
    for (const id of [10, 20, 30, 40, 50, 80, 100, 150, 170, 200]) {
        /** 当前节点真实散件属性与成型构筑输出。 */
        const data = growth.player(tier(id), growth.builds[1]);
        console.log(id, tier(id), { attack: data.state.get('attack'), health: data.state.get('maxHp'), ...growth.output(data, growth.builds[1], 0, false) });
    }
}
