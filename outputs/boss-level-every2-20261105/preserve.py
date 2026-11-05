"""仅合入本轮198个单元格，其他原生部件和单元格逐字节保留。"""
from pathlib import Path
from zipfile import ZipFile
from copy import copy
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
import json
import re

# 本轮目录、单元格变更及XML命名空间。
out = Path(__file__).resolve().parent
changes = json.loads((out / 'cells.json').read_text(encoding='utf-8'))
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def sheets(book):
    """按工作表名称定位真实XML部件。"""
    # 工作簿关系及表名映射。
    links = {node.get('Id'): node.get('Target') for node in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    result = {}
    for node in ET.fromstring(book.read('xl/workbook.xml')).find(main + 'sheets'):
        target = links[node.get(rel)]
        result[node.get('name')] = target.lstrip('/') if target.startswith('/') else 'xl/' + target
    return result


# 工作簿分组，每个部件中的多个目标单元格累计替换。
groups = {}
for change in changes:
    groups.setdefault(change['book'], []).append(change)
for filename, items in groups.items():
    with ZipFile(out / 'backup/books' / filename) as original, ZipFile(out / 'authored' / filename) as authored:
        # 原生和工具部件映射、共享字符串及待写入XML。
        paths = sheets(original)
        authored_paths = sheets(authored)
        shared = []
        if 'xl/sharedStrings.xml' in authored.namelist():
            shared = [''.join(node.itertext()) for node in ET.fromstring(authored.read('xl/sharedStrings.xml'))]
        replacements = {}
        masks = {}
        for change in items:
            # 使用工具真实导出的值，避免绕过表格编辑流程。
            target = paths[change['sheet']]
            cell = next(node for node in ET.fromstring(authored.read(authored_paths[change['sheet']])).iter(main + 'c') if node.get('r') == change['address'])
            if isinstance(change['value'], str):
                kind = cell.get('t')
                if kind == 's':
                    value = shared[int(cell.findtext(main + 'v'))]
                elif kind == 'inlineStr':
                    value = ''.join(cell.find(main + 'is').itertext())
                else:
                    value = cell.findtext(main + 'v')
                assert value == change['value']
            else:
                assert float(cell.findtext(main + 'v')) == change['value']
            xml = replacements[target] if target in replacements else original.read(target).decode('utf-8')
            prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
            pattern = r'<' + prefix + r'c\b(?=[^>]*\br="' + change['address'] + r'")[^>]*>.*?</' + prefix + 'c>'
            matches = list(re.finditer(pattern, xml, flags=re.S))
            assert len(matches) == 1, change['address']
            old = matches[0].group()
            opening = re.sub(r'\s+t="[^"]*"', '', old[:old.index('>')])
            if isinstance(change['value'], str):
                replacement = opening + ' t="inlineStr"><' + prefix + 'is><' + prefix + 't>' + escape(change['value']) + '</' + prefix + 't></' + prefix + 'is></' + prefix + 'c>'
            else:
                replacement = opening + '><' + prefix + 'v>' + str(change['value']) + '</' + prefix + 'v></' + prefix + 'c>'
            replacements[target] = xml[:matches[0].start()] + replacement + xml[matches[0].end():]
            masks.setdefault(target, []).append(pattern)
        # 除目标单元格外整份XML完全一致，不写回重算的无关公式。
        for target, after in replacements.items():
            before = original.read(target).decode('utf-8')
            for pattern in masks[target]:
                before = re.sub(pattern, '', before, flags=re.S)
                after = re.sub(pattern, '', after, flags=re.S)
            assert before == after, target
        destination = out / 'workbooks' / filename
        destination.parent.mkdir(parents=True, exist_ok=True)
        with ZipFile(destination, 'w') as final:
            for part in original.infolist():
                final.writestr(copy(part), replacements[part.filename].encode('utf-8') if part.filename in replacements else original.read(part.filename))
        with ZipFile(destination) as final:
            assert original.namelist() == final.namelist()
            for name in original.namelist():
                if name not in replacements:
                    assert original.read(name) == final.read(name), name
print('1本工作簿原生保留完成，仅198个目标单元格改变。')
