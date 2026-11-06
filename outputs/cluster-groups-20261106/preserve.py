"""只合入表格工具实际导出的目标单元格，其余原生内容保持一致。"""
from pathlib import Path
from zipfile import ZipFile
from copy import copy
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
import json
import re

# 本轮清单和XML命名空间。
out = Path(__file__).resolve().parent
plan = json.loads((out / 'cells.json').read_text(encoding='utf-8'))
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def sheet_paths(book):
    """工作表名称对应的原生部件。"""
    # 工作表关系映射。
    links = {node.get('Id'): node.get('Target') for node in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    result = {}
    for node in ET.fromstring(book.read('xl/workbook.xml')).find(main + 'sheets'):
        target = links[node.get(rel)]
        result[node.get('name')] = target.lstrip('/') if target.startswith('/') else 'xl/' + target
    return result


def column_name(index):
    """一开始列号转换为列名。"""
    # 当前列名。
    result = ''
    while index:
        index, remainder = divmod(index - 1, 26)
        result = chr(65 + remainder) + result
    return result


# 按工作簿分组修改。
groups = {}
for change in plan['cells']:
    groups.setdefault(change['book'], []).append(change)
for filename, changes in groups.items():
    with ZipFile(out / 'backup/books' / filename) as original, ZipFile(out / 'authored' / filename) as authored:
        # 原生路径、工具真实单元格及共享字符串。
        paths, authored_paths = sheet_paths(original), sheet_paths(authored)
        shared = []
        if 'xl/sharedStrings.xml' in authored.namelist():
            shared = [''.join(node.itertext()) for node in ET.fromstring(authored.read('xl/sharedStrings.xml'))]
        authored_cells = {name: {node.get('r'): node for node in ET.fromstring(authored.read(target)).iter(main + 'c')} for name, target in authored_paths.items()}
        replacements, masks, layout, added_rows = {}, {}, {}, {}
        for change in changes:
            # 修改值必须确实由表格工具导出。
            value = change['value']
            cell = authored_cells[change['sheet']].get(change['address'])
            if value is None:
                assert cell is None or (cell.findtext(main + 'v') in (None, '') and cell.find(main + 'is') is None)
            elif isinstance(value, str):
                assert cell is not None
                actual = shared[int(cell.findtext(main + 'v'))] if cell.get('t') == 's' else ''.join(cell.find(main + 'is').itertext()) if cell.get('t') == 'inlineStr' else cell.findtext(main + 'v')
                assert actual == value, change
            else:
                assert cell is not None and float(cell.findtext(main + 'v')) == value, change
            target = paths[change['sheet']]
            xml = replacements.get(target, original.read(target).decode('utf-8'))
            prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
            pattern = r'<' + prefix + r'c\b(?=[^>]*\br="' + re.escape(change['address']) + r'")[^>]*?(?:/>|>.*?</' + prefix + r'c>)'
            matches = list(re.finditer(pattern, xml, re.S))
            assert len(matches) <= 1
            opening = matches[0].group().split('>', 1)[0].rstrip('/') if matches else '<' + prefix + 'c r="' + change['address'] + '"'
            opening = re.sub(r'\s+t="[^"]*"', '', opening)
            if value is None:
                replacement = opening + '/>'
            elif isinstance(value, str):
                replacement = opening + ' t="inlineStr"><' + prefix + 'is><' + prefix + 't>' + escape(value) + '</' + prefix + 't></' + prefix + 'is></' + prefix + 'c>'
            else:
                replacement = opening + (' t="b"' if isinstance(value, bool) else '') + '><' + prefix + 'v>' + (str(int(value)) if isinstance(value, bool) else str(value)) + '</' + prefix + 'v></' + prefix + 'c>'
            if matches:
                xml = xml[:matches[0].start()] + replacement + xml[matches[0].end():]
            else:
                # 新增时长列只填已有行，不新建或重排工作表行。
                row_number = re.search(r'\d+$', change['address']).group()
                row_pattern = r'<' + prefix + r'row\b(?=[^>]*\br="' + row_number + r'")[^>]*>.*?</' + prefix + 'row>'
                row = re.search(row_pattern, xml, re.S)
                if row is None:
                    closing_data = '</' + prefix + 'sheetData>'
                    assert closing_data in xml, change
                    addition_row = '<' + prefix + 'row r="' + row_number + '">' + replacement + '</' + prefix + 'row>'
                    xml = xml.replace(closing_data, addition_row + closing_data, 1)
                    added_rows.setdefault(target, set()).add(row_number)
                else:
                    insert = row.end() - len('</' + prefix + 'row>')
                    xml = xml[:insert] + replacement + xml[insert:]
            replacements[target] = xml
            masks.setdefault(target, []).append(pattern)
        for change in [item for item in plan['columns'] if item['book'] == filename]:
            # 只追加新列宽和扩展维度，原有列格式不改。
            target = paths[change['sheet']]
            xml = replacements[target]
            prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
            closing = '</' + prefix + 'cols>'
            assert closing in xml
            addition = '<' + prefix + 'col min="' + str(change['column']) + '" max="' + str(change['column']) + '" width="' + str(change['width']) + '" customWidth="1"/>'
            xml = xml.replace(closing, addition + closing, 1)
            dimension = re.search(r'<' + prefix + r'dimension\b[^>]*/>', xml)
            old_dimension, new_dimension = None, None
            if dimension is not None:
                old_dimension = dimension.group()
                row = str(max(int(re.search(r':?[A-Z]+(\d+)"', old_dimension).group(1)), max(int(re.search(r'\d+$', item['address']).group()) for item in changes if paths[item['sheet']] == target)))
                new_dimension = re.sub(r'ref="[^"]*"', 'ref="A1:' + column_name(change['column']) + row + '"', old_dimension)
                xml = xml.replace(old_dimension, new_dimension, 1)
            replacements[target] = xml
            layout.setdefault(target, []).append((addition, old_dimension, new_dimension))
        for target, xml in replacements.items():
            # 抹去所有目标单元格与声明的布局变化后，XML必须逐字一致。
            before, after = original.read(target).decode('utf-8'), xml
            if target in layout:
                for addition, old_dimension, new_dimension in reversed(layout[target]):
                    after = after.replace(addition, '', 1)
                    if new_dimension is not None:
                        after = after.replace(new_dimension, old_dimension, 1)
            for pattern in masks[target]:
                before, after = re.sub(pattern, '', before, flags=re.S), re.sub(pattern, '', after, flags=re.S)
            for number in added_rows.get(target, set()):
                after = after.replace('<' + prefix + 'row r="' + number + '"></' + prefix + 'row>', '', 1)
            assert before == after, filename + '/' + target
        destination = out / 'workbooks' / filename
        destination.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(destination, 'w') as final:
            for part in original.infolist():
                final.writestr(copy(part), replacements[part.filename].encode('utf-8') if part.filename in replacements else original.read(part.filename))
        with ZipFile(destination) as final:
            assert original.namelist() == final.namelist()
            for name in original.namelist():
                if name not in replacements:
                    assert original.read(name) == final.read(name)
    print('原生保留：' + filename)
print('全部目标单元格已核对工具输出并合入，其他原生部件保持一致。')
