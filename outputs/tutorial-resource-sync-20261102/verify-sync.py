from pathlib import Path
import json
import re
import zipfile
import openpyxl

# 项目与本次校验目录。
root = Path.cwd()
output = root / 'outputs/tutorial-resource-sync-20261102'
# 只允许资源迁移所需单元格发生变化。
expected = {'角色表.xlsx': {'R4', 'S4', 'T4', 'U4', 'V4', 'W4'}, '怪物表.xlsx': {'E4', 'F4'}}
for filename, allowed in expected.items():
    before_path = output / ('before-' + filename)
    after_path = root / '配置表_程序' / filename
    before = openpyxl.load_workbook(before_path)
    after = openpyxl.load_workbook(after_path)
    assert before.sheetnames == after.sheetnames
    changed = set()
    for sheet in before:
        target = after[sheet.title]
        assert (sheet.max_row, sheet.max_column) == (target.max_row, target.max_column)
        for row in sheet:
            for cell in row:
                new_cell = target[cell.coordinate]
                assert cell._style == new_cell._style, (filename, cell.coordinate, '样式改变')
                if cell.value != new_cell.value:
                    assert sheet == before.worksheets[0]
                    changed.add(cell.coordinate)
    assert changed == allowed, (filename, changed)
    with zipfile.ZipFile(before_path) as old_zip, zipfile.ZipFile(after_path) as new_zip:
        assert old_zip.namelist() == new_zip.namelist()
        for entry in old_zip.namelist():
            if entry != 'xl/worksheets/sheet1.xml':
                assert old_zip.read(entry) == new_zip.read(entry), (filename, entry)
    print(filename, '单元格、样式及其他工作表保留校验通过', sorted(changed))

for name, sheet_name, filename in [('heroData', 'heroData', '角色表.xlsx'), ('unitData', 'unitData', '怪物表.xlsx')]:
    runtime_path = root / 'assets/res/gameConfig' / (name + '.json')
    source_path = root / '配置表_程序/gameConfig' / (name + '.json')
    assert runtime_path.read_bytes() == source_path.read_bytes()
    data = json.loads(runtime_path.read_text(encoding='utf-8'))
    sheet = openpyxl.load_workbook(root / '配置表_程序' / filename)[sheet_name]
    row = data['1' if name == 'heroData' else '101']
    fields = ['bundle', 'prefab', 'middlePath', 'bigSpinePath', 'headPath', 'battlePreviewPath'] if name == 'heroData' else ['bundle', 'prefab']
    for column in range(1, sheet.max_column + 1):
        field = sheet.cell(1, column).value
        if field in fields:
            assert sheet.cell(4, column).value == row[field], (name, field)
    for field in fields:
        if field == 'bundle':
            continue
        suffix = '.png' if field in ['middlePath', 'headPath'] else '.prefab'
        assert (root / 'assets/res/battle/tutorial' / (row[field] + suffix)).is_file(), (name, field)
    print(name, 'Excel、导出 JSON、运行时 JSON 与资源路径一致')

# 校验代码中迁移后的公共资源、教程技能路径均存在。
count = 0
for path in (root / 'assets/script').rglob('*.ts'):
    text = path.read_text(encoding='utf-8-sig')
    for resource in re.findall(r"'(common(?:Hero|Enemy|Skill)/(?:prefab|anim)/[^']+)'", text):
        suffix = '.prefab' if '/prefab/' in resource else '.anim'
        assert (root / 'assets/res/battle/battleCommon' / (resource + suffix)).is_file(), (path, resource)
        count += 1
for relative in ['heroSkill/hero/explodeProjectile/prefab/explodeBullet', 'heroSkill/hero/explodeProjectile/prefab/explodeBoom', 'heroSkill/hero/killingSpree/prefab/massacre', 'heroSkill/hero/shotgunBurst/prefab/shotgunButtle']:
    assert (root / 'assets/res/battle/tutorial' / (relative + '.prefab')).is_file(), relative
print('公共资源路径校验通过：', count, '处；教程技能预制体 4 个')
