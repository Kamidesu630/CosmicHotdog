"""仅合入表格工具修改的597个单元格，其余原生部件逐字节保留。"""
from pathlib import Path
from copy import copy
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
import json
import re

# 本轮文件、单元格清单与标准命名空间。
out = Path(__file__).resolve().parent
changes = json.loads((out / 'cells.json').read_text(encoding='utf-8'))
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
main = '{' + ns['m'] + '}'
rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def sheet_path(book):
    """由表名定位真实XML部件。"""
    # 工作表关系与目标名称。
    links = {node.get('Id'): node.get('Target') for node in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    sheet = next(node for node in ET.fromstring(book.read('xl/workbook.xml')).find(main + 'sheets') if node.get('name') == 'mapData')
    target = links[sheet.get(rel)]
    return target.lstrip('/') if target.startswith('/') else 'xl/' + target


with ZipFile(out / 'backup/地图关卡表2.xlsx') as original, ZipFile(out / 'authored.xlsx') as authored:
    # 原表XML、工具导出单元格以及共享文本。
    target = sheet_path(original)
    xml = original.read(target).decode('utf-8')
    # 沿用原表XML前缀，避免改变命名空间和原生格式。
    prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
    cells = {cell.get('r'): cell for cell in ET.fromstring(authored.read(sheet_path(authored))).iter(main + 'c')}
    shared = []
    if 'xl/sharedStrings.xml' in authored.namelist():
        shared = [''.join(node.itertext()) for node in ET.fromstring(authored.read('xl/sharedStrings.xml'))]
    for change in changes:
        # 值必须来自表格工具导出的实际单元格，并与计划一致。
        cell = cells[change['address']]
        kind = cell.get('t')
        if kind == 's':
            value = shared[int(cell.findtext(main + 'v'))]
        elif kind == 'inlineStr':
            value = ''.join(cell.find(main + 'is').itertext())
        else:
            value = cell.findtext(main + 'v')
        assert value == change['value'], change['address']
        pattern = r'<' + prefix + r'c\b(?=[^>]*\br="' + re.escape(change['address']) + r'")[^>]*>.*?</' + prefix + 'c>'
        matches = list(re.finditer(pattern, xml, flags=re.S))
        assert len(matches) == 1, change['address']
        old_cell = matches[0].group()
        opening = old_cell[:old_cell.index('>')]
        opening = re.sub(r'\s+t="[^"]*"', '', opening)
        replacement = opening + ' t="inlineStr"><' + prefix + 'is><' + prefix + 't>' + escape(value) + '</' + prefix + 't></' + prefix + 'is></' + prefix + 'c>'
        xml = xml[:matches[0].start()] + replacement + xml[matches[0].end():]
    # 原始包中的所有部件、样式、公式及无关单元格均保持原内容。
    with ZipFile(out / '地图关卡表2.xlsx', 'w') as final:
        for part in original.infolist():
            final.writestr(copy(part), xml.encode('utf-8') if part.filename == target else original.read(part.filename))
    with ZipFile(out / '地图关卡表2.xlsx') as final:
        assert original.namelist() == final.namelist()
        for name in original.namelist():
            if name != target:
                assert original.read(name) == final.read(name), name
        # 只抹去计划单元格后，整张工作表XML必须完全一致。
        before_xml = original.read(target).decode('utf-8')
        after_xml = final.read(target).decode('utf-8')
        for change in changes:
            pattern = r'<' + prefix + r'c\b(?=[^>]*\br="' + re.escape(change['address']) + r'")[^>]*>.*?</' + prefix + 'c>'
            before_xml = re.sub(pattern, '', before_xml, flags=re.S)
            after_xml = re.sub(pattern, '', after_xml, flags=re.S)
        assert before_xml == after_xml
print('597个单元格已合入；其他单元格、工作表、公式、格式及ZIP部件保持一致。')
