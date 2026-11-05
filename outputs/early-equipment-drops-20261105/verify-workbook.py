"""只读核对工作簿，确保无关工作表内容和格式保留。"""
import copy
import io
import json
import pathlib
import subprocess

# 工程路径与原始、更新后的工作簿。
root = pathlib.Path.cwd()
relative = '配置表_程序/地图关卡表2.xlsx'
import openpyxl
original = openpyxl.load_workbook(io.BytesIO(subprocess.check_output(['git', 'show', 'HEAD:' + relative])))
current = openpyxl.load_workbook(root / relative)
assert original.sheetnames == current.sheetnames
for name in ['mapData', 'questData']:
    # 逐格校验公式、数值与可见格式。
    before = original[name]
    after = current[name]
    assert before.max_row == after.max_row and before.max_column == after.max_column, name
    for cells in before:
        for cell in cells:
            updated = after[cell.coordinate]
            assert cell.value == updated.value, (name, cell.coordinate, 'value')
            for attribute in ['font', 'fill', 'border', 'alignment', 'number_format', 'protection']:
                assert copy.copy(getattr(cell, attribute)) == copy.copy(getattr(updated, attribute)), (name, cell.coordinate, attribute)
# 源工作簿与两份JSON逐项一致。
runtime = json.loads((root / 'assets/res/gameConfig/globalDropData.json').read_text(encoding='utf-8-sig'))
exported = json.loads((root / '配置表_程序/gameConfig/globalDropData.json').read_text(encoding='utf-8-sig'))
assert runtime == exported
sheet = current['globalDropData']
fields = [cell.value for cell in sheet[1]]
for cells in sheet.iter_rows(min_row=4):
    row = runtime[str(cells[0].value)]
    for field, cell in zip(fields[1:], cells[1:]):
        value = row[field]
        expected = ','.join(str(item) for item in value) if isinstance(value, list) else value
        assert cell.value == expected, (row['id'], field, cell.value, expected)
print('PASS: workbook values/formulas/styles preserved; both JSON files match source workbook')
