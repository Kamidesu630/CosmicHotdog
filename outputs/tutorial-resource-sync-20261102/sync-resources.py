from pathlib import Path
import json
import re
import shutil
import zipfile
import xml.etree.ElementTree as ET

# 项目目录与本次同步输出目录。
ROOT = Path.cwd()
OUT = ROOT / 'outputs/tutorial-resource-sync-20261102'

def replace_text(relative, replacements):
    # 保留原文件换行，仅替换明确匹配的资源引用。
    path = ROOT / relative
    raw = path.read_bytes()
    text = raw.decode('utf-8-sig')
    for old, new in replacements:
        assert old in text, (relative, old)
        text = text.replace(old, new)
    path.write_bytes(text.encode('utf-8'))

# 两份 JSON 同步使用相同的配置变更。
for directory in ['assets/res/gameConfig', '配置表_程序/gameConfig']:
    path = ROOT / directory / 'heroData.json'
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    hero = data['1']
    assert hero['bundle'] == 'player'
    hero['bundle'] = 'tutorial'
    for field in ['prefab', 'middlePath', 'bigSpinePath', 'headPath', 'battlePreviewPath']:
        assert hero[field].startswith('hero_1/')
        hero[field] = 'player/' + hero[field]
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    path = ROOT / directory / 'unitData.json'
    data = json.loads(path.read_text(encoding='utf-8-sig'))
    assert data['101']['bundle'] == 'enemy'
    data['101']['bundle'] = 'tutorial'
    data['101']['prefab'] = 'enemy/enemy_1/prefab/enemy'
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

# 英雄一技能的专属资源跟随教程分包。
skill_root = 'assets/script/game/battle/systems/battleSkillSystem/'
for name, constant in [('explodeProjectile', 'EXPLODE_PROJECTILE'), ('killingSpree', 'KILLING_SPREE'), ('shotgunBurst', 'SHOTGUN_BURST')]:
    replace_text(skill_root + 'skill/' + name + '.ts', [(f"const {constant}_BUNDLE = 'skill';", f"const {constant}_BUNDLE = 'tutorial';")])

# 公共指示器统一改用战斗公共分包。
replace_text(skill_root + 'battleSkillSystem.ts', [("'common/prefab/", "'commonSkill/prefab/"), ("_BUNDLE = 'skill';", "_BUNDLE = 'battleCommon';")])
replace_text('assets/script/cfg/skillRuntimeData.ts', [("/** 技能资源固定分包 */", "/** 技能公共资源固定分包 */"), ("const SKILL_RESOURCE_BUNDLE_NAME = 'skill';", "const SKILL_RESOURCE_BUNDLE_NAME = 'battleCommon';")])

# 弹丸和公共命中特效使用不同分包，不能共用原来的专属技能分包常量。
for name, prefix in [('shotgunBurst', 'SHOTGUN_BURST'), ('fireBow', 'FIRE_BOW')]:
    relative = skill_root + 'skill/' + name + '.ts'
    path = ROOT / relative
    text = path.read_bytes().decode('utf-8-sig')
    old = "'common/prefab/goldBoom_1'"
    assert old in text
    text = text.replace(old, "'commonSkill/prefab/goldBoom_1'")
    # 仅修改命中特效注册参数，保留弹丸和火圈的分包。
    pattern = rf'({prefix}_HIT_EFFECT_PREFAB_PATH,[\s\S]*?){prefix}_BUNDLE,'
    text, count = re.subn(pattern, r"\1'battleCommon',", text)
    assert count == 1, (name, count)
    path.write_bytes(text.encode('utf-8'))

replace_text('assets/script/game/entity/hero/heroEffect.ts', [("'common/anim/", "'commonHero/anim/"), ("'player',", "'battleCommon',")])
replace_text('assets/script/game/entity/unit/unitAnimation.ts', [("'common/anim/", "'commonEnemy/anim/"), ("'enemy',", "'battleCommon',")])
replace_text('assets/script/game/battle/systems/mapInitSystems.ts', [
    ("'common/prefab/rampage',10,1000,'enemy'", "'commonEnemy/prefab/rampage',10,1000,'battleCommon'"),
    ("'common/prefab/rampage_2',2,100,'enemy'", "'commonEnemy/prefab/rampage_2',2,100,'battleCommon'"),
    ("'common/prefab/ashes',15,100,'enemy'", "'commonEnemy/prefab/ashes',15,100,'battleCommon'"),
    ("'common/prefab/commonHitEffect'", "'commonSkill/prefab/commonHitEffect'"),
    ('this.initPlayerNightVisual(player, heroData.bundle)', 'this.initPlayerNightVisual(player)'),
    ('initPlayerNightVisual(player: Node, playerBundleName: string)', 'initPlayerNightVisual(player: Node)'),
    ("'common/prefab/huoba'", "'commonHero/prefab/huoba'"),
    ("'common/prefab/playerFireLight'", "'commonHero/prefab/playerFireLight'"),
    ("'common/prefab/playerFireLight_2'", "'commonHero/prefab/playerFireLight_2'"),
    ('                playerBundleName,', "                'battleCommon',"),
])

# 从工具导出结果取回改动值，嵌回原始压缩包以保留全部样式、列宽和原生功能。
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
for filename, cell_names in [('角色表.xlsx', ['R4', 'S4', 'T4', 'U4', 'V4', 'W4']), ('怪物表.xlsx', ['E4', 'F4'])]:
    source = ROOT / '配置表_程序' / filename
    exported = OUT / filename
    backup = OUT / ('before-' + filename)
    shutil.copy2(source, backup)
    with zipfile.ZipFile(exported) as archive:
        sheet_xml = ET.fromstring(archive.read('xl/worksheets/sheet1.xml'))
        strings = []
        if 'xl/sharedStrings.xml' in archive.namelist():
            strings = [''.join(item.itertext()) for item in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
        values = {}
        for cell in sheet_xml.findall('.//m:c', ns):
            address = cell.attrib['r']
            if address not in cell_names:
                continue
            if cell.attrib.get('t') == 's':
                values[address] = strings[int(cell.find('m:v', ns).text)]
            elif cell.attrib.get('t') == 'str':
                values[address] = cell.find('m:v', ns).text
            else:
                values[address] = ''.join(cell.find('m:is', ns).itertext())
        assert set(values) == set(cell_names)
    with zipfile.ZipFile(backup) as original, zipfile.ZipFile(exported, 'w') as target:
        for entry in original.infolist():
            content = original.read(entry.filename)
            if entry.filename == 'xl/worksheets/sheet1.xml':
                xml = content.decode('utf-8')
                for address, value in values.items():
                    pattern = rf'<((?:\w+:)?)c\b([^>]*\br="{address}"[^>]*)>.*?</\1c>'
                    def update_cell(match):
                        prefix = match.group(1)
                        attributes = re.sub(r'\s+t="[^"]*"', '', match.group(2))
                        return f'<{prefix}c{attributes} t="inlineStr"><{prefix}is><{prefix}t>{value}</{prefix}t></{prefix}is></{prefix}c>'
                    xml, count = re.subn(pattern, update_cell, xml, flags=re.S)
                    assert count == 1, (filename, address, count)
                content = xml.encode('utf-8')
            target.writestr(entry, content)
    shutil.copy2(exported, source)
    print('已同步配置表：', filename)
