"""将已验证的目标单元格写回原始压缩包，完整保留源表其他原生格式与部件。"""
from pathlib import Path
import re
import zipfile
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

# 本次源表、原始备份及允许变化的单元格。
root = Path.cwd()
output = root / 'outputs/entry-description-20261029'
files = [(root / '配置表_程序/词条系统.xlsx', ['H64', 'H84']),
         (root / '配置表_程序/技能系统/玩家技能/1005_辟邪剑.xlsx', ['P8'])]
namespace = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
for file, addresses in files:
    # 从工具导出的源表读取已经验证的修改值。
    with zipfile.ZipFile(file) as authored:
        sheet = ET.fromstring(authored.read('xl/worksheets/sheet1.xml'))
        strings = []
        if 'xl/sharedStrings.xml' in authored.namelist():
            strings = [''.join(cell.itertext()) for cell in ET.fromstring(authored.read('xl/sharedStrings.xml'))]
        values = {}
        for address in addresses:
            cell = sheet.find(f'.//s:c[@r="{address}"]', namespace)
            if cell.attrib.get('t') == 's':
                values[address] = strings[int(cell.find('s:v', namespace).text)]
            elif cell.attrib.get('t') == 'inlineStr':
                values[address] = ''.join(cell.find('s:is', namespace).itertext())
            elif cell.attrib.get('t') == 'str':
                values[address] = cell.find('s:v', namespace).text
            else:
                values[address] = int(cell.find('s:v', namespace).text)
    # 仅替换指定单元格内容，其他压缩包条目逐字节沿用备份。
    temporary = output / (file.name + '.preserved')
    with zipfile.ZipFile(output / (file.name + '.backup')) as original, zipfile.ZipFile(temporary, 'w') as restored:
        for entry in original.infolist():
            data = original.read(entry.filename)
            if entry.filename == 'xl/worksheets/sheet1.xml':
                text = data.decode('utf-8')
                for address, value in values.items():
                    pattern = rf'<(?P<prefix>\w+:)?c\b(?=[^>]*\br="{address}")[^>]*>.*?</(?P=prefix)c>'
                    # 无命名空间前缀的工作表使用独立匹配，避免可选组回溯不匹配。
                    if '<c ' in text:
                        pattern = rf'<c\b(?=[^>]*\br="{address}")[^>]*>.*?</c>'
                    matches = list(re.finditer(pattern, text, flags=re.S))
                    assert len(matches) == 1, address
                    prefix = 'x:' if matches[0].group().startswith('<x:') else ''
                    attributes = matches[0].group().split('>', 1)[0][len(prefix) + 2:]
                    attributes = re.sub(r'\s+t="[^"]*"', '', attributes)
                    replacement = (f'<{prefix}c{attributes}><{prefix}v>{value}</{prefix}v></{prefix}c>' if isinstance(value, int)
                                   else f'<{prefix}c{attributes} t="inlineStr"><{prefix}is><{prefix}t>{escape(value)}</{prefix}t></{prefix}is></{prefix}c>')
                    text = text[:matches[0].start()] + replacement + text[matches[0].end():]
                data = text.encode('utf-8')
            restored.writestr(entry, data)
    file.write_bytes(temporary.read_bytes())
    print('已保留源表原生格式：', file.name)
