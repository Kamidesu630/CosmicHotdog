/** 使用UTF-8处理明确的装备初始化区段。 */
const fs = require('node:fs');
/** 英雄属性源码及套装初始化边界。 */
const file = 'assets/script/game/entity/hero/heroStats.ts';
let source = fs.readFileSync(file, 'utf8');
source = source.replaceAll('app.userModel.equipment.getHeroAttributes(app.userModel.useHeroId)', 'app.combatData.battleEquipment.getHeroAttributes(app.userModel.useHeroId)').replaceAll('resolveEquipmentSets(app.userModel.equipment,', 'resolveEquipmentSets(app.combatData.battleEquipment,');
/** 旧套装来源只在开局累加，替换为可整体更新的明确来源。 */
const start = source.indexOf("        this._characterAttributes.begin('outGameUpgrade', -1000002);");
const end = source.indexOf('        this._equipmentSetShield = 0;', start);
if (start < 0 || end < 0) throw new Error('套装初始化边界缺失');
source = source.slice(0, start) + '        this._characterAttributes.setEquipmentSets(getEquipmentSetAttributeEffects(sets));\n' + source.slice(end);
fs.writeFileSync(file, source, 'utf8');
