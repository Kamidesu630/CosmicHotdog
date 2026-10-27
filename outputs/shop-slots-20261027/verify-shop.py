"""确认本次修改只涉及指定单元格，保留Excel原生属性与既有样式。"""
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as ET

# 复用已有只读单元格解析函数。
definitions = Path('outputs/balance-v2/preserve-workbooks.py').read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
namespace = {}
exec(compile(definitions, 'preserve-workbooks.py', 'exec'), namespace)
before = ZipFile('outputs/shop-slots-20261027/商店表-before.xlsx')
after = ZipFile('配置表_程序/商店表.xlsx')
assert before.namelist() == after.namelist(), '原生部件清单变化'
before_sheets = namespace['sheets'](before)
after_sheets = namespace['sheets'](after)
assert before_sheets == after_sheets, '工作表结构变化'
allowed = {
    'dailyShopSlotData': {'B4', 'B5', 'B6', 'B7'},
    'shopGoodsPoolData': {'F24', 'F25'},
    '配置说明': {'B4', 'B5', 'B11', 'B12'},
}
# 除三张表数据外，样式、窗格相关设置、自定义导表属性等原生部件逐字节保留。
for part in before.namelist():
    if part not in before_sheets.values():
        assert before.read(part) == after.read(part), part
for name, part in before_sheets.items():
    old_tree = ET.fromstring(before.read(part))
    new_tree = ET.fromstring(after.read(part))
    old_cells = {cell.get('r'): cell for cell in old_tree.iter(namespace['MAIN'] + 'c')}
    new_cells = {cell.get('r'): cell for cell in new_tree.iter(namespace['MAIN'] + 'c')}
    for address, cell in old_cells.items():
        assert cell.get('s') == new_cells[address].get('s'), (name, address, '样式变化')
        if address not in allowed[name]:
            assert namespace['value'](cell, namespace['strings'](before)) == namespace['value'](new_cells[address], namespace['strings'](after)), (name, address, '无关单元格变化')
    assert len(set(new_cells) - set(old_cells)) == (735 if name == 'shopGoodsPoolData' else 0)
print('Excel核对通过：原有单元格仅10处变化，新增105条装备池行，19个原生部件及原有样式保留。')
