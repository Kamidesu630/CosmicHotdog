from pathlib import Path
import openpyxl
from copy import copy

# 三个技能源表及需要清除的属性转伤字段。
tasks = [
    ('1009_血滴子.xlsx', ['moveSpeedToDamageRatio'], [105]),
    ('1010_跟你爆了！.xlsx', ['experienceBonusDamageRatio'], [110]),
    ('1008_冰甲.xlsx', ['armorEntryDamageScale', 'maxHpEntryDamageScale'], [102, 104]),
]
for name, fields, entries in tasks:
    # 原始配置与待替换配置，只读核验所有单元格。
    original = openpyxl.load_workbook(Path('配置表_程序/技能系统/玩家技能') / name)
    result = openpyxl.load_workbook(Path('outputs/attack-only-20261030') / name)
    assert original.sheetnames == result.sheetnames
    for before, after in zip(original, result):
        # 保留源表中的列位置与无关单元格。
        headers = [cell.value for cell in before[1]]
        removed = {headers.index(field) + 1 for field in fields}
        entry = headers.index('entryIdList') + 1
        assert (before.max_row, before.max_column) == (after.max_row, after.max_column)
        for row in before:
            for cell in row:
                actual = after[cell.coordinate]
                expected = cell.value
                if cell.column in removed:
                    expected = None
                elif cell.column == entry and cell.row > 3 and expected not in (None, ''):
                    expected = ','.join(value for value in str(expected).split(',') if value == '' or int(value) not in entries)
                assert actual.value == expected, (name, cell.coordinate, expected, actual.value)
                # 校验导出未改变单元格可见格式。
                assert cell.number_format == actual.number_format, (name, cell.coordinate, 'number_format')
                assert copy(cell.font) == copy(actual.font), (name, cell.coordinate, 'font')
                assert copy(cell.fill) == copy(actual.fill), (name, cell.coordinate, 'fill')
                assert copy(cell.alignment) == copy(actual.alignment), (name, cell.coordinate, 'alignment')
        print(name, '内容与格式核验通过')
