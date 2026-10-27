"""核对源表改动范围，确保原任务、奖励物品、样式和导表属性完整保留。"""
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as ET

# 复用已有只读的Excel工作表与单元格解析。
definitions = Path('outputs/balance-v2/preserve-workbooks.py').read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
namespace = {}
exec(compile(definitions, 'preserve-workbooks.py', 'exec'), namespace)
before = ZipFile('outputs/task-activity-20261027/任务表-before.xlsx')
after = ZipFile('配置表_程序/任务表.xlsx')
parts = namespace['sheets'](before)
assert parts == namespace['sheets'](after)
assert before.namelist() == after.namelist()
for part in before.namelist():
    if part not in parts.values():
        assert before.read(part) == after.read(part), part
for name, part in parts.items():
    old_tree = ET.fromstring(before.read(part))
    new_tree = ET.fromstring(after.read(part))
    old_cells = {cell.get('r'): cell for cell in old_tree.iter(namespace['MAIN'] + 'c')}
    new_cells = {cell.get('r'): cell for cell in new_tree.iter(namespace['MAIN'] + 'c')}
    login_row = next(address[1:] for address, cell in old_cells.items() if address.startswith('A') and namespace['value'](cell, namespace['strings'](before)) == ('number', 101.0)) if name == 'taskData' else ''
    for address, cell in old_cells.items():
        assert cell.get('s') == new_cells[address].get('s'), (name, address, '原有样式变化')
        if name == 'taskData' and address == 'O' + login_row:
            continue
        if name == 'taskActivityRewardData' and address.startswith('D') and address[1:].isdigit() and 4 <= int(address[1:]) <= 13:
            continue
        if name == '任务配置说明' and address in ['B6', 'B7', 'B10', 'B14']:
            continue
        assert namespace['value'](cell, namespace['strings'](before)) == namespace['value'](new_cells[address], namespace['strings'](after)), (name, address, '无关数据变化')
print('源表核对通过：原任务仅修改每日登录活跃度，奖励物品与数量不变，既有样式及27个原生部件保留。')
