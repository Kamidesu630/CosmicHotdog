import json
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

# 本次目录、备份及工具编写后的工作簿。
output = Path(__file__).resolve().parent
before = output / 'before.xlsx'
authored = output / '角色表.xlsx'
# 新增等级数据及工作表命名空间。
rows = json.loads((output / 'rows.json').read_text(encoding='utf-8'))
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(before) as original, zipfile.ZipFile(authored) as edited:
    # 原有经验工作表文件及其末行样式模板。
    target = 'xl/worksheets/sheet2.xml'
    xml = original.read(target).decode('utf-8')
    template = re.search(r'<x:row\b[^>]*\br="103"[^>]*>.*?</x:row>', xml).group(0)
    # 工具编写后的全部经验单元格。
    cells = {cell.attrib['r']: cell for cell in ET.fromstring(edited.read(target)).iterfind('.//m:c', ns)}
    # 用原末行样式承载工具编写的新数值，保留其他原始包内容。
    additions = []
    for row in rows:
        # 当前新增物理行号及原始格式行副本。
        row_number = row[0] + 3
        new_row = re.sub(r'\br="([A-D]?)103"', lambda match: 'r="' + match[1] + str(row_number) + '"', template)
        # 当前需要写入的列及对应整数值。
        for column, expected in zip('ABCD', row):
            # 当前工具编写结果及目标单元格地址。
            address = column + str(row_number)
            value = cells[address].find('m:v', ns).text
            assert int(value) == expected
            new_row, count = re.subn(r'(<x:c\b[^>]*\br="' + address + r'"[^>]*><x:v>)[^<]*(</x:v>)',
                                     lambda match: match[1] + value + match[2], new_row)
            assert count == 1, address
        additions.append(new_row)
    assert len(additions) == 100
    xml = xml.replace('</x:sheetData>', ''.join(additions) + '</x:sheetData>')
    xml = re.sub(r'(<x:dimension\b[^>]*\bref=")A1:D103(")', r'\g<1>A1:D203\2', xml)
    # 将新工作表装入原始包，其他工作表、格式及冻结窗格逐字节保留。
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
print('已保留原工作簿内容与格式，仅追加101至200级经验数据。')
