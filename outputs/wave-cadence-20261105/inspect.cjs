/** 文件读取与正式配置装载。 */
const fs = require('node:fs');
const { stage, table } = require('../../scripts/balanceV2.cjs');
/** 怪物、生态和技能索引。 */
const units = table('unitData'), ecology = table('monsterEcologyData'), skills = table('enemySkillData');
console.log(JSON.stringify(Object.entries(units).map(([id, unit]) => ({ id, name: unit.name, type: unit.unitType, canCluster: unit.canCluster, skills: unit.useSkill, summoner: (unit.useSkill === undefined ? [] : unit.useSkill).some(skill => skills[skill].skillType === 'summoner') })), null, 2));
console.log(JSON.stringify([1, 2, 3, 10, 20, 40, 60, 100, 200].map(id => ({ id, duration: stage(id).plannedDuration, ecology: ecology[table('mapData')[id].monsterEcologyId], ordinary: stage(id).waveList.filter(wave => wave.enemySpawnList.every(entry => units[entry.enemyId].unitType === 'enemy')).length })), null, 2));
