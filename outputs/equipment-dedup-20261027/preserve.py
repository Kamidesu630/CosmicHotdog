"""仅合入表格工具已完成的目标值变更，保留原文件全部样式与原生部件。"""
from pathlib import Path
from zipfile import ZipFile
from copy import deepcopy
from io import BytesIO
import json
from lxml import etree as ET
from openpyxl import load_workbook

# 本次备份、工具结果和明确变更清单。
root = Path.cwd()
output = root / 'outputs/equipment-dedup-20261027'
changes = json.loads((output/'changes.json').read_text(encoding='utf-8-sig'))
helpers = (root/'outputs/balance-v2/preserve-workbooks.py').read_text(encoding='utf-8-sig').split('# 仅处理本次真正修改的工作表')[0]
namespace = {}
exec(compile(helpers, 'preserve-helpers', 'exec'), namespace)
sheets = namespace['sheets']
strings = namespace['strings']
value = namespace['value']
main = namespace['MAIN']
report = []
(output/'deliverables').mkdir(exist_ok=True)
for file in ['物品表.xlsx', '商店表.xlsx']:
    original_bytes = (output/'backup'/file).read_bytes()
    assert (root/'配置表_程序'/file).read_bytes() == original_bytes, '源表工作期间发生变化'
    with ZipFile(BytesIO(original_bytes)) as original, ZipFile(output/'artifact'/file) as authored:
        original_sheets = sheets(original)
        authored_sheets = sheets(authored)
        authored_strings = strings(authored)
        replacements = {}
        grouped = {}
        for change in changes:
            if change['file'] == file:
                grouped.setdefault(change['sheet'], []).append(change)
        for name, edits in grouped.items():
            target = original_sheets[name]
            tree = ET.fromstring(original.read(target))
            cells = {cell.get('r'): cell for cell in tree.iter(main+'c')}
            authored_tree = ET.fromstring(authored.read(authored_sheets[name]))
            authored_cells = {cell.get('r'): cell for cell in authored_tree.iter(main+'c')}
            for edit in edits:
                address = edit['address']
                previous = cells[address]
                if edit['value'] is None:
                    assert address not in authored_cells or value(authored_cells[address], authored_strings)[0] == 'empty', address
                    for child in list(previous):
                        previous.remove(child)
                    previous.attrib.pop('t', None)
                else:
                    replacement = deepcopy(authored_cells[address])
                    assert value(replacement, authored_strings)[1] == edit['value'], address
                    if replacement.get('t') == 's':
                        index = int(replacement.findtext(main+'v'))
                        replacement.remove(replacement.find(main+'v'))
                        replacement.set('t', 'inlineStr')
                        inline = deepcopy(authored_strings[index])
                        inline.tag = main+'is'
                        replacement.append(inline)
                    replacement.attrib.pop('s', None)
                    if previous.get('s') is not None:
                        replacement.set('s', previous.get('s'))
                    previous.getparent().replace(previous, replacement)
            replacements[target] = ET.tostring(tree, encoding='utf-8', xml_declaration=True)
        destination = output/'deliverables'/file
        with ZipFile(destination, 'w') as result:
            for part in original.infolist():
                result.writestr(deepcopy(part), replacements.get(part.filename, original.read(part.filename)))
        with ZipFile(destination) as result:
            assert result.namelist() == original.namelist()
            for part in original.namelist():
                if part not in replacements:
                    assert result.read(part) == original.read(part), part
    # 全量核对单元格、样式和公式，除清单中的目标值外不得变化。
    before = load_workbook(output/'backup'/file)
    after = load_workbook(destination)
    expected = {(change['sheet'],change['address']):change['value'] for change in changes if change['file']==file}
    assert before.sheetnames == after.sheetnames
    for old_sheet, new_sheet in zip(before,after):
        assert old_sheet.max_row == new_sheet.max_row and old_sheet.max_column == new_sheet.max_column
        for row in old_sheet:
            for old_cell in row:
                new_cell = new_sheet[old_cell.coordinate]
                assert new_cell.value == expected.get((old_sheet.title,old_cell.coordinate),old_cell.value), (file,old_sheet.title,old_cell.coordinate)
                assert new_cell._style == old_cell._style, (file,old_cell.coordinate,'样式')
    report.append({'file':file,'changedCells':len(expected),'preservedParts':True,'allCellsVerified':True})
    before.close()
    after.close()
(output/'verification.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(report,ensure_ascii=False))

