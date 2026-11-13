import json
import re
import zipfile
import xml.etree.ElementTree as ET
from html import escape
from pathlib import Path

# 本次工作目录、修改清单及工作表命名空间。
output = Path(__file__).resolve().parent
manifest = json.loads((output / 'manifest.json').read_text(encoding='utf-8'))
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}

# 通过名称解析工作表文件，避免依赖工作表排序。
def sheet_path(archive, name):
    # 工作表编号与关系目标。
    sheet = next(item for item in ET.fromstring(archive.read('xl/workbook.xml')).find('m:sheets', ns)
                 if item.attrib['name'] == name)
    relation = sheet.attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
    target = next(item.attrib['Target'] for item in ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
                  if item.attrib['Id'] == relation)
    return target.lstrip('/') if target.startswith('/') else 'xl/' + target

# 每份工作簿只替换工具编写过的目标单元格，其他所有包内容不动。
for book in manifest:
    # 当前原始备份和工具输出文件。
    before = output / (book['key'] + '-before.xlsx')
    authored = output / (book['key'] + '.xlsx')
    with zipfile.ZipFile(before) as original, zipfile.ZipFile(authored) as edited:
        # 原始工作表文本及工具编写后的单元格。
        target = sheet_path(original, book['sheetName'])
        xml = original.read(target).decode('utf-8')
        cells = {item.attrib['r']: item for item in ET.fromstring(edited.read(sheet_path(edited, book['sheetName']))).iterfind('.//m:c', ns)}
        # 工具导出共享字符串，仅在文本使用共享存储时读取。
        strings = []
        if 'xl/sharedStrings.xml' in edited.namelist():
            strings = [''.join(item.itertext()) for item in ET.fromstring(edited.read('xl/sharedStrings.xml'))]
        # 当前需要替换的配置单元格。
        for change in book['cells']:
            # 当前地址、列编号及工具保存的值。
            column = change['column']
            letters = ''
            while column:
                column, remainder = divmod(column - 1, 26)
                letters = chr(65 + remainder) + letters
            address = letters + str(change['row'])
            cell = cells[address]
            value = cell.find('m:v', ns)
            if isinstance(change['value'], str):
                if cell.attrib.get('t') == 's':
                    actual = strings[int(value.text)]
                elif cell.attrib.get('t') == 'inlineStr':
                    actual = ''.join(cell.find('m:is', ns).itertext())
                else:
                    actual = value.text
                assert actual == change['value'], address
            else:
                actual = float(value.text)
                assert actual == change['value'], address

            # 保留单元格原有样式属性，仅替换值及对应存储类型。
            def replace_cell(match):
                # 当前单元格命名空间前缀、原有属性及新内容。
                prefix = match['prefix']
                attrs = re.sub(r'\s+t="[^"]*"', '', match['attrs'])
                if isinstance(change['value'], str):
                    return '<' + prefix + 'c' + attrs + ' t="inlineStr"><' + prefix + 'is><' + prefix + 't>' + escape(actual) + '</' + prefix + 't></' + prefix + 'is></' + prefix + 'c>'
                return '<' + prefix + 'c' + attrs + '><' + prefix + 'v>' + value.text + '</' + prefix + 'v></' + prefix + 'c>'

            xml, count = re.subn(r'<(?P<prefix>(?:\w+:)?)c\b(?P<attrs>[^>]*\br="' + address + r'"[^>]*)>.*?</(?P=prefix)c>', replace_cell, xml)
            assert count == 1, address
        # 重新封装全部原始条目。
        entries = [(info, xml.encode('utf-8') if info.filename == target else original.read(info.filename))
                   for info in original.infolist()]
    with zipfile.ZipFile(authored, 'w') as final:
        for info, content in entries:
            final.writestr(info, content)
    with zipfile.ZipFile(before) as original, zipfile.ZipFile(authored) as final:
        assert original.namelist() == final.namelist()
        for name in original.namelist():
            if name != target:
                assert original.read(name) == final.read(name), name
    print(book['key'] + ': 已保留原有工作簿结构、格式和其他内容。')
