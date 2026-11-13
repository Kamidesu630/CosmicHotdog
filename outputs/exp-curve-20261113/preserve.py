import json
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

# 本次工作目录及原始工作簿备份。
output = Path(__file__).resolve().parent
before = output / 'before.xlsx'
authored = output / '角色表.xlsx'
# 本次需要更新的经验单元格。
changes = json.loads((output / 'changes.json').read_text(encoding='utf-8'))
# 工作簿与关系文件使用的命名空间。
ns = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
with zipfile.ZipFile(before) as original, zipfile.ZipFile(authored) as edited:
    # 根据工作表名称定位其对应的实际文件。
    def sheet_path(archive):
        # 工作表关系编号。
        relation = next(sheet for sheet in ET.fromstring(archive.read('xl/workbook.xml')).find('m:sheets', ns)
                        if sheet.attrib['name'] == 'expData').attrib['{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id']
        # 工作表关系目标。
        target = next(item for item in ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
                      if item.attrib['Id'] == relation).attrib['Target']
        return target.lstrip('/') if target.startswith('/') else 'xl/' + target

    # 原始经验工作表文本与工具编写后的数值。
    target_path = sheet_path(original)
    xml = original.read(target_path).decode('utf-8')
    edited_cells = {cell.attrib['r']: cell for cell in ET.fromstring(edited.read(sheet_path(edited))).iterfind('.//m:c', ns)}
    # 将工具编写后的七十个数值精确写回原始包，保留其他所有内容和格式。
    for change in changes:
        # 当前经验单元格地址及已校验数值。
        address = 'D' + str(change['level'] + 3)
        value = edited_cells[address].find('m:v', ns).text
        assert int(value) == change['after']
        xml, count = re.subn(r'(<(?:\w+:)?c\b[^>]*\br="' + address + r'"[^>]*>\s*<(?:\w+:)?v>)[^<]*(</(?:\w+:)?v>)',
                             lambda match: match[1] + value + match[2], xml)
        assert count == 1, address
    # 所有原始包条目完整保留，仅替换经验表中的目标数值。
    entries = [(info, xml.encode('utf-8') if info.filename == target_path else original.read(info.filename))
               for info in original.infolist()]
with zipfile.ZipFile(authored, 'w') as final:
    for info, content in entries:
        final.writestr(info, content)
with zipfile.ZipFile(before) as original, zipfile.ZipFile(authored) as final:
    assert original.namelist() == final.namelist()
    for name in original.namelist():
        if name != target_path:
            assert original.read(name) == final.read(name), name
print('已保留所有其他工作表、样式、冻结窗格及包内容，仅更新70个经验数值。')
