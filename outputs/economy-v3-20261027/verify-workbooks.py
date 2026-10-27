"""只读核验工作簿原生部件、公式缓存及改单元格范围。"""
from pathlib import Path
from zipfile import ZipFile
from lxml import etree as ET
import json
import sys

sys.stdout.reconfigure(encoding='utf-8')

# 引用已有读取方法，不调用任何写入函数。
source = Path('outputs/balance-v2/preserve-workbooks.py')
namespace = {}
exec(compile(source.read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0], str(source), 'exec'), namespace)
ns = namespace['MAIN']
root = Path.cwd()
reports = []
for name, targets in json.loads(Path('outputs/economy-v3-20261027/authored-workbooks.json').read_text(encoding='utf-8')):
    with ZipFile(root / 'outputs/economy-v3-20261027/backup' / name) as before, ZipFile(root / '配置表_程序' / name) as after:
        links = namespace['sheets'](before)
        old_strings = namespace['strings'](before)
        new_strings = namespace['strings'](after)
        assert before.namelist() == after.namelist(), name
        changed = 0
        for part in before.namelist():
            sheet_name = next((key for key, value in links.items() if value == part), None)
            if sheet_name not in targets:
                assert before.read(part) == after.read(part), (name, part, '非目标部件被修改')
                continue
            old_tree = ET.fromstring(before.read(part))
            new_tree = ET.fromstring(after.read(part))
            old_cells = {cell.get('r'): cell for cell in old_tree.iter(ns + 'c')}
            new_cells = {cell.get('r'): cell for cell in new_tree.iter(ns + 'c')}
            assert old_cells.keys() == new_cells.keys(), (name, sheet_name, '单元格范围被修改')
            headers = {namespace['column'](address): namespace['value'](cell, old_strings)[1] for address, cell in old_cells.items() if address.endswith('1') and not address[-2:-1].isdigit()}
            for address, cell in new_cells.items():
                original = old_cells[address]
                assert cell.get('s') == original.get('s'), (name, sheet_name, address, '样式被修改')
                assert cell.get('t') != 'e', (name, sheet_name, address, '公式错误')
                if original.find(ns + 'f') is not None:
                    assert ET.tostring(original) == ET.tostring(cell), (name, sheet_name, address, '公式或缓存被修改')
                if namespace['value'](original, old_strings) != namespace['value'](cell, new_strings):
                    assert headers[namespace['column'](address)] in targets[sheet_name], (name, sheet_name, address, '非经济字段被修改')
                    changed += 1
        reports.append({'file': name, 'changedCells': changed, 'nativePartsPreserved': True, 'formulaCachesPreserved': True})
        for sheet_name, part in links.items():
            if '说明' in sheet_name:
                tree = ET.fromstring(after.read(part))
                print(name, sheet_name, [namespace['value'](cell, new_strings)[1] for cell in tree.iter(ns + 'c') if namespace['value'](cell, new_strings)[0] == 'text'])
Path('outputs/economy-v3-20261027/workbook-verification.json').write_text(json.dumps(reports, ensure_ascii=False, indent=2), encoding='utf-8')
print(reports)
