"""仅合入表格工具实际导出的两个生态列宽，其余包内容保持一致。"""
from pathlib import Path
from zipfile import ZipFile
from copy import copy
from xml.etree import ElementTree as ET
import re
import shutil

# 最终工作簿和表格工具导出的宽度。
out = Path(__file__).resolve().parent
source = out / 'workbooks/怪物生态表.xlsx'
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
with ZipFile(source) as original, ZipFile(out / 'ecology-widths-authored.xlsx') as authored:
    # 只修改F和G列的原生宽度声明。
    target = 'xl/worksheets/sheet1.xml'
    xml = original.read(target).decode('utf-8')
    before = xml
    prefix = re.search(r'<((?:[A-Za-z_][\w.-]*:)?)worksheet\b', xml).group(1)
    widths = list(ET.fromstring(authored.read(target)).find(main + 'cols'))
    for index, width in [(6, 40), (7, 32)]:
        assert any(int(node.get('min')) <= index <= int(node.get('max')) and float(node.get('width')) == width for node in widths)
        pattern = r'<' + prefix + r'col\b(?=[^>]*\bmin="' + str(index) + r'")(?=[^>]*\bmax="' + str(index) + r'")[^>]*/>'
        cell = re.search(pattern, xml)
        assert cell is not None
        replacement = re.sub(r'width="[^"]*"', 'width="' + str(width) + '"', cell.group())
        xml = xml[:cell.start()] + replacement + xml[cell.end():]
        before = re.sub(pattern, '', before)
    after = xml
    for index in [6, 7]:
        after = re.sub(r'<' + prefix + r'col\b(?=[^>]*\bmin="' + str(index) + r'")(?=[^>]*\bmax="' + str(index) + r'")[^>]*/>', '', after)
    assert before == after
    with ZipFile(out / 'ecology-widths.xlsx', 'w') as final:
        for part in original.infolist():
            final.writestr(copy(part), xml.encode('utf-8') if part.filename == target else original.read(part.filename))
shutil.copy2(out / 'ecology-widths.xlsx', source)
shutil.copy2(source, out.parents[1] / '配置表_程序/怪物生态表.xlsx')
print('生态数组列宽已核对表格工具输出并合入，数据和其他原生部件保留。')
