/** 项目源码基线读取，只替换本次涉及的源码，不修改工作区。 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
/** 用于判断本次改动引入的回归，界面桩失败保留原始结果。 */
const files = ['assets/script/model/equipmentData.ts', 'assets/script/model/combatData.ts', 'assets/script/model/userModel.ts', 'assets/script/game/battle/systems/treasureBoxSystem.ts', 'assets/script/game/battle/systems/dropRegistrySystem.ts', 'assets/script/game/entity/unit/unitController.ts', 'assets/script/game/entity/unit/unitStats.ts', 'assets/script/game/battle/systems/battleSkillSystem/bossSkill/baseEnemySkill.ts', 'assets/script/game/window/equipPopWindow.ts', 'assets/script/game/window/equipEnhancePopWindow.ts', 'assets/script/game/battle/ui/battleCommon/equipmentPickupNotice.ts', 'assets/script/game/battle/ui/battleCommon/battleCommon.ts'];
/** 基线源码缓存与原始读取入口。 */
const baseline = new Map(files.map(file => [path.resolve(file).toLowerCase(), execFileSync('git', ['show', 'HEAD:' + file])]));
const read = fs.readFileSync;
fs.readFileSync = function(filename, options) {
    /** 指定文件的提交版本，其余读取仍使用当前工作区。 */
    const value = typeof filename === 'string' ? baseline.get(path.resolve(filename).toLowerCase()) : undefined;
    return value === undefined ? read.apply(this, arguments) : typeof options === 'string' ? value.toString(options) : value;
};
