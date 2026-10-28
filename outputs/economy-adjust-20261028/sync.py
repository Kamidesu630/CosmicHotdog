"""合入工具导出的目标数值，逐字保留源工作簿其他部件。"""
from pathlib import Path
from zipfile import ZipFile
from io import BytesIO
from copy import copy
import json
import re
from lxml import etree as ET

# 工程路径、本次修改清单和工作簿命名空间。
root = Path(__file__).resolve().parents[2]
output = Path(__file__).resolve().parent
changes = json.loads((output / 'edit-changes.json').read_text(encoding='utf-8'))
main = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
rel = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def sheet_path(book, name):
    """按工作表名称查找真实XML位置。"""
    links = {row.get('Id'): row.get('Target') for row in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    for sheet in ET.fromstring(book.read('xl/workbook.xml')).find(main + 'sheets'):
        if sheet.get('name') == name:
            target = links[sheet.get(rel)]
            return target.lstrip('/') if target.startswith('/') else 'xl/' + target
    raise ValueError(name)


for file in dict.fromkeys(row['file'] for row in changes):
    # 当前源表的完整备份、工具导出文件和本表修改列表。
    original = ZipFile(output / 'backup' / file)
    authored = ZipFile(output / file)
    selected = [row for row in changes if row['file'] == file]
    entry = sheet_path(original, selected[0]['sheet'])
    authored_entry = sheet_path(authored, selected[0]['sheet'])
    authored_cells = {cell.get('r'): cell for cell in ET.fromstring(authored.read(authored_entry)).iter(main + 'c')}
    content = original.read(entry).decode('utf-8')
    for row in selected:
        # 只接受工具已经写入并导出的目标数值。
        assert float(authored_cells[row['address']].findtext(main + 'v')) == row['after'], row
        pattern = r'(<c\b[^>]*\br="' + re.escape(row['address']) + r'"[^>]*>)(.*?)(</c>)'
        matches = list(re.finditer(pattern, content, re.DOTALL))
        assert len(matches) == 1, row
        cell = matches[0]
        assert '<f' not in cell[2], row
        value = re.search(r'<v>(.*?)</v>', cell[2])
        assert value is not None and float(value[1]) == row['before'], row
        replacement = cell[1] + cell[2][:value.start(1)] + str(row['after']) + cell[2][value.end(1):] + cell[3]
        content = content[:cell.start()] + replacement + content[cell.end():]
    # 原有ZIP部件和元数据全部保留，仅替换目标单元格数值。
    buffer = BytesIO()
    with ZipFile(buffer, 'w') as result:
        for info in original.infolist():
            result.writestr(copy(info), content.encode('utf-8') if info.filename == entry else original.read(info.filename))
    destination = root / '配置表_程序' / file
    assert destination.read_bytes() in [(output / 'backup' / file).read_bytes(), buffer.getvalue()], '操作期间源表被其他程序修改'
    destination.write_bytes(buffer.getvalue())
    with ZipFile(destination) as result:
        for info in original.infolist():
            if info.filename != entry:
                assert result.read(info.filename) == original.read(info.filename)
    print(f'{file}: {len(selected)} cells updated; other ZIP parts unchanged')
