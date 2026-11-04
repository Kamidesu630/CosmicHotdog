"""合入四个必要规则列，保留原有参数、公式、样式及其他原生部件。"""
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
from copy import copy
import json
import re

# 本轮路径、单元格清单及标准命名空间。
out = Path(__file__).resolve().parent
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
target = 'xl/worksheets/sheet1.xml'
changes = json.loads((out / 'cells.json').read_text(encoding='utf-8'))
with ZipFile(out / 'backup/配置表_程序/游戏基础参数.xlsx') as original, ZipFile(out / 'authored.xlsx') as authored:
    # 原生XML与表格工具导出的单元格值。
    xml = original.read(target).decode('utf-8')
    before_xml = xml
    prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
    cells = {node.get('r'): node for node in ET.fromstring(authored.read(target)).iter(main + 'c')}
    shared = []
    if 'xl/sharedStrings.xml' in authored.namelist():
        shared = [''.join(node.itertext()) for node in ET.fromstring(authored.read('xl/sharedStrings.xml'))]
    patterns = []
    for change in changes:
        # 新列沿用S列同一行的原生样式，数据值采用数值类型。
        address = change['address']
        row = address[1:]
        cell = cells[address]
        if isinstance(change['value'], str):
            if cell.get('t') == 's':
                value = shared[int(cell.findtext(main + 'v'))]
            elif cell.get('t') == 'inlineStr':
                value = ''.join(cell.find(main + 'is').itertext())
            else:
                value = cell.findtext(main + 'v')
            assert value == change['value']
        else:
            assert float(cell.findtext(main + 'v')) == change['value']
        template_pattern = r'<' + prefix + r'c\b(?=[^>]*\br="S' + row + r'")[^>]*>.*?</' + prefix + 'c>'
        template = re.search(template_pattern, before_xml, flags=re.S).group()
        opening = re.sub(r'\s+t="[^"]*"', '', template[:template.index('>')]).replace('r="S' + row + '"', 'r="' + address + '"')
        if isinstance(change['value'], str):
            replacement = opening + ' t="inlineStr"><' + prefix + 'is><' + prefix + 't>' + escape(change['value']) + '</' + prefix + 't></' + prefix + 'is></' + prefix + 'c>'
        else:
            replacement = opening + '><' + prefix + 'v>' + str(change['value']) + '</' + prefix + 'v></' + prefix + 'c>'
        row_pattern = r'(<' + prefix + r'row\b(?=[^>]*\br="' + row + r'")[^>]*>.*?)(</' + prefix + 'row>)'
        xml, count = re.subn(row_pattern, lambda node: node.group(1) + replacement + node.group(2), xml, flags=re.S)
        assert count == 1
        patterns.append(r'<' + prefix + r'c\b(?=[^>]*\br="' + address + r'")[^>]*>.*?</' + prefix + 'c>')
    # 只增加新列的宽度，必要时扩展原有使用范围声明。
    columns = ''.join('<' + prefix + 'col min="' + str(index) + '" max="' + str(index) + '" width="42" customWidth="1" />' for index in range(20, 24))
    assert '</' + prefix + 'cols>' in xml
    xml = xml.replace('</' + prefix + 'cols>', columns + '</' + prefix + 'cols>')
    dimension_pattern = r'<' + prefix + r'dimension\b[^>]*/>'
    dimension = re.search(dimension_pattern, before_xml)
    if dimension is not None:
        xml = re.sub(dimension_pattern, re.sub(r'ref="[^"]*"', 'ref="A1:W4"', dimension.group()), xml)
    masked = xml.replace(columns, '')
    if dimension is not None:
        masked = re.sub(dimension_pattern, dimension.group(), masked)
    for pattern in patterns:
        masked = re.sub(pattern, '', masked, flags=re.S)
    assert masked == before_xml
    with ZipFile(out / '游戏基础参数.xlsx', 'w') as final:
        for part in original.infolist():
            final.writestr(copy(part), xml.encode('utf-8') if part.filename == target else original.read(part.filename))
    with ZipFile(out / '游戏基础参数.xlsx') as final:
        for name in original.namelist():
            if name != target:
                assert original.read(name) == final.read(name), name
print('四个动态移动倍率列已合入，原有参数与原生部件保持一致。')
