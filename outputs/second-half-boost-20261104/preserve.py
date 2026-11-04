"""保留源工作簿原生部件，仅合入半场倍率和两个必要的新参数列。"""
from pathlib import Path
from zipfile import ZipFile
from copy import copy
from xml.etree import ElementTree as ET
from xml.sax.saxutils import escape
import json
import re

# 本轮目录、精确单元格清单与XML命名空间。
out = Path(__file__).resolve().parent
changes = json.loads((out / 'cells.json').read_text(encoding='utf-8'))
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def map_path(book):
    """通过真实表名定位地图工作表部件。"""
    # 工作簿关系与目标工作表。
    links = {node.get('Id'): node.get('Target') for node in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    sheet = next(node for node in ET.fromstring(book.read('xl/workbook.xml')).find(main + 'sheets') if node.get('name') == 'mapData')
    target = links[sheet.get(rel)]
    return target.lstrip('/') if target.startswith('/') else 'xl/' + target


with ZipFile(out / 'backup/配置表_程序/地图关卡表2.xlsx') as original, ZipFile(out / 'authored.xlsx') as authored:
    # 原XML、表格工具导出值以及原生前缀。
    target = map_path(original)
    original_xml = original.read(target).decode('utf-8')
    xml = original_xml
    prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
    cells = {node.get('r'): node for node in ET.fromstring(authored.read(map_path(authored))).iter(main + 'c')}
    shared = []
    if 'xl/sharedStrings.xml' in authored.namelist():
        shared = [''.join(node.itertext()) for node in ET.fromstring(authored.read('xl/sharedStrings.xml'))]

    def pattern(address):
        """匹配单个原生单元格，限定准确地址。"""
        return r'<' + prefix + r'c\b(?=[^>]*\br="' + address + r'")[^>]*>.*?</' + prefix + 'c>'

    for change in changes:
        # 单元格值必须来自工具导出，与计划逐项相同。
        cell = cells[change['address']]
        kind = cell.get('t')
        if kind == 's':
            value = shared[int(cell.findtext(main + 'v'))]
        elif kind == 'inlineStr':
            value = ''.join(cell.find(main + 'is').itertext())
        else:
            value = cell.findtext(main + 'v')
        assert value == change['value'], change['address']
        match = re.search(pattern(change['address']), xml, flags=re.S)
        if match is None:
            # 新列继承原AB列同一行的样式，保留表头、类型行和数据行差异。
            row = re.search(r'\d+', change['address']).group()
            template = re.search(pattern('AB' + row), original_xml, flags=re.S).group()
            opening = template[:template.index('>')].replace('r="AB' + row + '"', 'r="' + change['address'] + '"')
        else:
            opening = match.group()[:match.group().index('>')]
        opening = re.sub(r'\s+t="[^"]*"', '', opening)
        replacement = opening + ' t="inlineStr"><' + prefix + 'is><' + prefix + 't>' + escape(value) + '</' + prefix + 't></' + prefix + 'is></' + prefix + 'c>'
        if match is None:
            row_pattern = r'(<' + prefix + r'row\b(?=[^>]*\br="' + row + r'")[^>]*>.*?)(</' + prefix + 'row>)'
            xml, count = re.subn(row_pattern, lambda item: item.group(1) + replacement + item.group(2), xml, flags=re.S)
            assert count == 1
        else:
            xml = xml[:match.start()] + replacement + xml[match.end():]
    # 两个新列延续相邻42列宽，不改变任何旧列设置。
    new_columns = ''.join('<' + prefix + 'col min="' + str(index) + '" max="' + str(index) + '" width="42" customWidth="1" />' for index in [29, 30])
    xml = xml.replace('</' + prefix + 'cols>', new_columns + '</' + prefix + 'cols>')
    # 当前原表没有dimension部件，导表器按实际单元格识别新增列。
    before_masked = original_xml
    after_masked = xml.replace(new_columns, '')
    for change in changes:
        before_masked = re.sub(pattern(change['address']), '', before_masked, flags=re.S)
        after_masked = re.sub(pattern(change['address']), '', after_masked, flags=re.S)
    assert before_masked == after_masked
    with ZipFile(out / '地图关卡表2.xlsx', 'w') as final:
        for part in original.infolist():
            final.writestr(copy(part), xml.encode('utf-8') if part.filename == target else original.read(part.filename))
    with ZipFile(out / '地图关卡表2.xlsx') as final:
        assert original.namelist() == final.namelist()
        for name in original.namelist():
            if name != target:
                assert original.read(name) == final.read(name), name
print('半场参数已合入；两个必要新列外，其余布局、公式、工作表和原生部件保持一致。')
