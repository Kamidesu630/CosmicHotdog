"""仅同步地图源表中共用集群倍率的中文表头说明。"""
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET
from copy import copy
from xml.sax.saxutils import escape
import re

# 本轮路径、原工作簿和工具导出的表头文本。
out = Path(__file__).resolve().parent
target = 'xl/worksheets/sheet1.xml'
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
with ZipFile(out / '源表备份.xlsx') as original, ZipFile(out / 'authored.xlsx') as authored:
    # 从工具实际导出读取修改后的AD2，不重建其他单元格。
    cell = next(node for node in ET.fromstring(authored.read(target)).iter(main + 'c') if node.get('r') == 'AD2')
    if cell.get('t') == 's':
        shared = list(ET.fromstring(authored.read('xl/sharedStrings.xml')))
        value = ''.join(shared[int(cell.findtext(main + 'v'))].itertext())
    elif cell.get('t') == 'inlineStr':
        value = ''.join(cell.find(main + 'is').itertext())
    else:
        value = cell.findtext(main + 'v')
    assert value == '下半场集群狼与飞龙生命攻击护甲移速经验倍率'
    xml = original.read(target).decode('utf-8')
    prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
    pattern = r'<' + prefix + r'c\b(?=[^>]*\br="AD2")[^>]*>.*?</' + prefix + 'c>'
    match = re.search(pattern, xml, flags=re.S)
    opening = re.sub(r'\s+t="[^"]*"', '', match.group()[:match.group().index('>')])
    replacement = opening + ' t="inlineStr"><' + prefix + 'is><' + prefix + 't>' + escape(value) + '</' + prefix + 't></' + prefix + 'is></' + prefix + 'c>'
    after = xml[:match.start()] + replacement + xml[match.end():]
    with ZipFile(out / '地图关卡表2.xlsx', 'w') as final:
        for part in original.infolist():
            final.writestr(copy(part), after.encode('utf-8') if part.filename == target else original.read(part.filename))
    assert re.sub(pattern, '', xml, flags=re.S) == re.sub(pattern, '', after, flags=re.S)
# 同步前确保源表未出现外部编辑。
source = Path('配置表_程序/地图关卡表2.xlsx')
assert source.read_bytes() == (out / '源表备份.xlsx').read_bytes()
source.write_bytes((out / '地图关卡表2.xlsx').read_bytes())
print('源表仅AD2中文说明变化，数值配置保持现值。')
