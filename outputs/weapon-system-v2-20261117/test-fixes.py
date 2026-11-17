from pathlib import Path
import subprocess
for name in ['配置表_程序/物品表.xlsx.inspect.ndjson','配置表_程序/商店表.xlsx.inspect.ndjson']:
 Path(name).write_bytes(subprocess.check_output(['git','show','HEAD:'+name]))
# 原有装备测试的模块隔离入口同步声明新增纯模块
p=Path('scripts/equipmentData.test.cjs');s=p.read_text(encoding='utf-8-sig');s=s.replace("    if (name !== './combatPowerCalculator')", "    if (name === './weaponEquipmentFeatures') return require('./combatPowerTestHelpers.cjs').loadSource('assets/script/model/weaponEquipmentFeatures.ts');\n    if (name !== './combatPowerCalculator')");p.write_text(s,encoding='utf-8')
p=Path('scripts/weaponEquipment.test.cjs');s=p.read_text(encoding='utf-8-sig');s=s.replace("test('十把武器准确绑定开局词条，灰色无增伤，绿色只作用于关联武器'", "test('全品质武器准确绑定开局词条，固定及随机增伤只作用于关联武器'")
s=s.replace("row.weaponEffectValues.reduce((sum, value) => sum + value, 0));", "row.weaponEffectValues.reduce((sum, value) => sum + value, 0)\n                    + (item.weaponFeatures === undefined ? 0 : item.weaponFeatures.filter(feature => feature.key === 'damage').reduce((sum, feature) => sum + feature.value, 0)));")
p.write_text(s,encoding='utf-8')
