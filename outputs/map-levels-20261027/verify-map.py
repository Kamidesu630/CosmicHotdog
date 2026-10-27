"""核对地图源表的修改范围，确保原生部件、无关数据与原有样式保留。"""
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as ET

# 复用已有只读的工作表和单元格解析函数。
definitions = Path('outputs/balance-v2/preserve-workbooks.py').read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
namespace = {}
exec(compile(definitions, 'preserve-workbooks.py', 'exec'), namespace)
before = ZipFile('outputs/map-levels-20261027/地图关卡表2-before.xlsx')
after = ZipFile('配置表_程序/地图关卡表2.xlsx')
parts = namespace['sheets'](before)
assert parts == namespace['sheets'](after)
assert before.namelist() == after.namelist()
for part in before.namelist():
    if part not in [parts['mapData'], parts['配置说明']]:
        assert before.read(part) == after.read(part), part
for name in ['mapData', '配置说明']:
    old_tree = ET.fromstring(before.read(parts[name]))
    new_tree = ET.fromstring(after.read(parts[name]))
    old_cells = {cell.get('r'): cell for cell in old_tree.iter(namespace['MAIN'] + 'c')}
    new_cells = {cell.get('r'): cell for cell in new_tree.iter(namespace['MAIN'] + 'c')}
    for address, cell in old_cells.items():
        assert cell.get('s') == new_cells[address].get('s'), (name, address, '原有样式变化')
        if name == 'mapData' and (address in ['B2', 'P2'] or address[0] in ['B', 'P'] and address[1:].isdigit() and int(address[1:]) >= 4):
            continue
        if name == '配置说明' and address in ['A14', 'B14', 'A15', 'B15']:
            continue
        assert namespace['value'](cell, namespace['strings'](before)) == namespace['value'](new_cells[address], namespace['strings'](after)), (name, address)
    if name == 'mapData':
        assert len(set(new_cells) - set(old_cells)) == 203
        for row in range(4, 204):
            assert new_cells[f'P{row}'].findtext(namespace['MAIN'] + 'f') == f'B{row}&"-"&X{row}'
print('Excel核对通过：200条自动编号公式、无关数据、原有样式及其余原生部件完整保留。')
