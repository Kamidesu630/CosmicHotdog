"""仅合入Artifact已清理的字段列，保留源表其他原生部件。"""
import sys
import re
from io import BytesIO
from zipfile import ZipFile
from pathlib import Path
from lxml import etree as ET

source, destination, column = sys.argv[1:]
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
link = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
with ZipFile(source) as original:
    relations = {row.get('Id'): row.get('Target') for row in ET.fromstring(original.read('xl/_rels/workbook.xml.rels'))}
    sheet = next(row for row in ET.fromstring(original.read('xl/workbook.xml')).find(main + 'sheets') if row.get('name') == 'mapData')
    target = relations[sheet.get(link)]
    target = target.lstrip('/') if target.startswith('/') else 'xl/' + target
    tree = ET.fromstring(original.read(target))
    removed = 0
    for cell in list(tree.iter(main + 'c')):
        if re.fullmatch(column + r'\d+', cell.get('r')):
            cell.getparent().remove(cell)
            removed += 1
    result = BytesIO()
    with ZipFile(result, 'w') as output:
        for part in original.infolist():
            output.writestr(part, ET.tostring(tree, encoding='utf-8', xml_declaration=True) if part.filename == target else original.read(part.filename))
Path(destination).write_bytes(result.getvalue())
print('已清理字段单元格数量：', removed)
