from pathlib import Path
from zipfile import ZipFile
from xml.sax.saxutils import escape
import xml.etree.ElementTree as ET
from copy import copy
import json
import math
import re
import openpyxl

# 配置计划与保留原始格式的工作目录。
directory = Path('outputs/rocketStorm-retarget-20261031')
tasks = json.loads((directory / 'plan.json').read_text(encoding='utf-8'))
for task in tasks:
    # 原始文件和表格工具导出的修改结果。
    source = Path(task['source'])
    target = directory / source.name
    original = openpyxl.load_workbook(directory / 'before' / source.name)
    authored = openpyxl.load_workbook(target)
    before = original[task['sheet']]
    after = authored[task['sheet']]
    headers = [cell.value for cell in before[1]]
    changes = {}
    for change in task['changes']:
        # 编号和字段均从源表定位，验证工具导出的值与计划一致。
        row = next(cells[0].row for cells in before if cells[0].value == change['id'])
        for field, expected in change['fields'].items():
            column = headers.index(field) + 1
            cell = after.cell(row, column)
            actual = cell.value
            if isinstance(expected, (float, int)):
                assert math.isclose(actual, expected, rel_tol=1e-14), (task['table'], field, actual, expected)
            else:
                assert actual == expected
            changes[cell.coordinate] = actual
    with ZipFile(directory / 'before' / source.name) as archive:
        files = [(item, archive.read(item.filename)) for item in archive.infolist()]
        # 查找目标工作表的真实压缩包路径，不假设页签序号等于文件序号。
        workbook = ET.fromstring(archive.read('xl/workbook.xml'))
        sheets = workbook.find('{*}sheets')
        relation_id = next(sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
                           for sheet in sheets if sheet.attrib['name'] == task['sheet'])
        relations = ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
        location = next(item.attrib['Target'] for item in relations if item.attrib['Id'] == relation_id)
        location = location.lstrip('/') if location.startswith('/') else 'xl/' + location
    for index, (item, data) in enumerate(files):
        if item.filename != location:
            continue
        text = data.decode('utf-8')
        for address, value in changes.items():
            # 只替换单元格值，保留编号、样式、页签和其他全部原始压缩包条目。
            pattern = rf'<(?P<prefix>\w+:)?c\b(?P<attributes>[^>]*\br="{address}"[^>]*)(?:/>|>.*?</(?:\w+:)?c>)'
            def replace(match):
                prefix = match.group('prefix') or ''
                attributes = re.sub(r'\s+t="[^"]*"', '', match.group('attributes')).rstrip('/')
                if isinstance(value, str):
                    return f'<{prefix}c{attributes} t="inlineStr"><{prefix}is><{prefix}t>{escape(value)}</{prefix}t></{prefix}is></{prefix}c>'
                return f'<{prefix}c{attributes} t="n"><{prefix}v>{value}</{prefix}v></{prefix}c>'
            text, count = re.subn(pattern, replace, text)
            assert count == 1, (source.name, address, count)
        if task['table'] == 'rocketStorm':
            # 仅加宽已修改的说明列，保持原来不换行的样式。
            def widen(match):
                attributes = match.group(0)
                column = ET.fromstring(attributes.replace('x:', ''))
                if int(column.attrib['min']) <= 11 <= int(column.attrib['max']):
                    parts = []
                    if int(column.attrib['min']) < 11:
                        parts.append(re.sub(r'max="[^"]*"', 'max="10"', attributes))
                    middle = re.sub(r'min="[^"]*"', 'min="11"', attributes)
                    middle = re.sub(r'max="[^"]*"', 'max="11"', middle)
                    parts.append(re.sub(r'width="[^"]*"', 'width="95"', middle))
                    if int(column.attrib['max']) > 11:
                        parts.append(re.sub(r'min="[^"]*"', 'min="12"', attributes))
                    return ''.join(parts)
                return attributes
            text = re.sub(r'<(?:\w+:)?col\b[^>]*/>', widen, text)
        if task['table'] == 'optionData':
            # 说明列已有自动换行，仅提高本次五条说明的行高。
            for address in changes:
                row = re.search(r'\d+', address).group(0)
                def height(match):
                    attributes = re.sub(r'\s+(?:ht|customHeight)="[^"]*"', '', match.group(0)[:-1])
                    return attributes + ' ht="42" customHeight="1">'
                text, count = re.subn(rf'<(?:\w+:)?row\b[^>]*\br="{row}"[^>]*>', height, text)
                assert count == 1
        files[index] = (item, text.encode('utf-8'))
    with ZipFile(target, 'w') as archive:
        for item, data in files:
            archive.writestr(item, data)
    # 重新打开已保存文件，全页核对无关内容及可见格式。
    checked = openpyxl.load_workbook(target)
    assert original.sheetnames == checked.sheetnames
    for first, second in zip(original, checked):
        assert (first.max_row, first.max_column) == (second.max_row, second.max_column)
        for cells in first:
            for cell in cells:
                actual = second[cell.coordinate]
                expected = changes[cell.coordinate] if first.title == task['sheet'] and cell.coordinate in changes else cell.value
                assert actual.value == expected, (source.name, first.title, cell.coordinate, expected, actual.value)
                assert cell.number_format == actual.number_format
                assert copy(cell.font) == copy(actual.font)
                assert copy(cell.fill) == copy(actual.fill)
                assert copy(cell.alignment) == copy(actual.alignment)
    print(source.name, len(changes), '个目标单元格，全部内容与格式核验通过')

