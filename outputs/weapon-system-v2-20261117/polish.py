from pathlib import Path
p=Path('assets/script/model/equipmentData.ts');s=p.read_text(encoding='utf-8-sig');s=s.replace('                ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) }) };','            ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) }) };');p.write_text(s,encoding='utf-8')
for name in ['runeStrike.ts','runeStrikePierce.ts']:
 p=Path('assets/script/game/battle/systems/battleSkillSystem/skill')/name;s=p.read_text(encoding='utf-8-sig').replace('if (Math.random() * 100 < equipmentScatterChance)', 'if (equipmentScatterChance > 0 && Math.random() * 100 < equipmentScatterChance)');p.write_text(s,encoding='utf-8')
