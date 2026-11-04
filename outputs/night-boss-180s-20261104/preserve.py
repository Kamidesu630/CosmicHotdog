"""合入表格工具修改的出生秒数，保留所有无关Excel内容。"""
from pathlib import Path
from zipfile import ZipFile
from copy import copy
from xml.etree import ElementTree as ET
import json
import re

# 本轮目录、修改清单与标准XML命名空间。
out = Path(__file__).resolve().parent
changes = json.loads((out / 'cells.json').read_text(encoding='utf-8'))
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def sheet_paths(book):
    """将工作表名称解析为其原生XML部件。"""
    # 工作簿关系与完整工作表映射。
    links = {node.get('Id'): node.get('Target') for node in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    result = {}
    for sheet in ET.fromstring(book.read('xl/workbook.xml')).find(main + 'sheets'):
        target = links[sheet.get(rel)]
        result[sheet.get('name')] = target.lstrip('/') if target.startswith('/') else 'xl/' + target
    return result


def column_name(index):
    """零开始列号转为Excel列名。"""
    # 从右向左转换列号。
    text = ''
    value = index + 1
    while value > 0:
        value, digit = divmod(value - 1, 26)
        text = chr(65 + digit) + text
    return text


# 按工作簿保存，117个目标单元格分别位于117张波次表。
groups = {}
for change in changes:
    groups.setdefault(change['book'], []).append(change)
(out / 'workbooks').mkdir(exist_ok=True)
for filename, items in groups.items():
    with ZipFile(out / 'backup/books' / filename) as original, ZipFile(out / 'authored' / filename) as authored:
        # 原表与工具结果之间的部件映射及待替换XML。
        original_paths = sheet_paths(original)
        authored_paths = sheet_paths(authored)
        replacements = {}
        for change in items:
            # 数值必须来自表格工具实际导出的目标单元格。
            address = column_name(change['column']) + str(change['row'] + 1)
            cell = next(node for node in ET.fromstring(authored.read(authored_paths[change['sheet']])).iter(main + 'c') if node.get('r') == address)
            assert float(cell.findtext(main + 'v')) == change['value'], change['sheet']
            target = original_paths[change['sheet']]
            xml = original.read(target).decode('utf-8')
            prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
            pattern = r'<' + prefix + r'c\b(?=[^>]*\br="' + address + r'")[^>]*>.*?</' + prefix + 'c>'
            matches = list(re.finditer(pattern, xml, flags=re.S))
            assert len(matches) == 1, (filename, change['sheet'], address)
            old = matches[0].group()
            opening = re.sub(r'\s+t="[^"]*"', '', old[:old.index('>')])
            replacement = opening + '><' + prefix + 'v>' + str(change['value']) + '</' + prefix + 'v></' + prefix + 'c>'
            after = xml[:matches[0].start()] + replacement + xml[matches[0].end():]
            assert re.sub(pattern, '', xml, flags=re.S) == re.sub(pattern, '', after, flags=re.S)
            replacements[target] = after.encode('utf-8')
        # 每个其余部件和每张表的非目标内容都保留原字节。
        with ZipFile(out / 'workbooks' / filename, 'w') as final:
            for part in original.infolist():
                final.writestr(copy(part), replacements[part.filename] if part.filename in replacements else original.read(part.filename))
        with ZipFile(out / 'workbooks' / filename) as final:
            assert final.namelist() == original.namelist()
            for name in original.namelist():
                assert final.read(name) == (replacements[name] if name in replacements else original.read(name)), (filename, name)
print('15本工作簿完成；仅117个出场时间单元格变化，原公式、格式和其他表保持一致。')
