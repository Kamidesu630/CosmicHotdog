"""保留原工作簿所有原生部件，只合入 Artifact Tool 已完成的单元格值改动。"""
from pathlib import Path
from copy import deepcopy
from zipfile import ZipFile
from io import BytesIO
import json
import re
from lxml import etree as ET

ROOT = Path('../..').resolve()
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
MAIN = '{' + NS['m'] + '}'
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def strings(book):
    """读取共享字符串，复制值时转换为内联文本，避免修改原字符串索引。"""
    if 'xl/sharedStrings.xml' not in book.namelist():
        return []
    return list(ET.fromstring(book.read('xl/sharedStrings.xml')))


def sheets(book):
    """由真实工作表名称关联XML部件，不依赖sheet序号。"""
    links = {row.get('Id'): row.get('Target') for row in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    result = {}
    for sheet in ET.fromstring(book.read('xl/workbook.xml')).find(MAIN + 'sheets'):
        target = links[sheet.get(REL)]
        result[sheet.get('name')] = target.lstrip('/') if target.startswith('/') else 'xl/' + target
    return result


def value(cell, shared):
    """区分字符串、布尔、数值和空值，忽略数值文本格式的无关差异。"""
    kind = cell.get('t')
    if kind == 's':
        return ('text', ''.join(shared[int(cell.findtext(MAIN + 'v'))].itertext()))
    if kind == 'inlineStr':
        return ('text', ''.join(cell.find(MAIN + 'is').itertext()))
    content = cell.findtext(MAIN + 'v')
    if kind in ('str', 'e'):
        return (kind, content)
    if content is None:
        return ('empty', None)
    return ('bool' if kind == 'b' else 'number', float(content))


def column(address):
    """Excel列名转换为一开始的列序号。"""
    result = 0
    for char in re.match(r'[A-Z]+', address).group():
        result = result * 26 + ord(char) - 64
    return result


def preserve(relative, names):
    """修改后的值来自Artifact导出，样式、窗格、属性和其他部件来自原文件。"""
    destination = ROOT / '配置表_程序' / relative
    source = ROOT / 'outputs/balance-v2/backup/配置表_程序' / relative
    original = ZipFile(source)
    authored = ZipFile(BytesIO(destination.read_bytes()))
    original_strings = strings(original)
    authored_strings = strings(authored)
    original_sheets = sheets(original)
    authored_sheets = sheets(authored)
    replacements = {}
    changed = 0
    for name in names:
        target = original_sheets[name]
        tree = ET.fromstring(original.read(target))
        data = tree.find(MAIN + 'sheetData')
        authored_tree = ET.fromstring(authored.read(authored_sheets[name]))
        cells = {cell.get('r'): cell for cell in data.iter(MAIN + 'c')}
        rows = {int(row.get('r')): row for row in data}
        max_row = max(rows)
        max_col = max(column(address) for address in cells)
        existing_col_count = max_col
        for cell in authored_tree.iter(MAIN + 'c'):
            address = cell.get('r')
            previous = cells.get(address)
            if previous is not None and value(previous, original_strings) == value(cell, authored_strings):
                continue
            if previous is None and value(cell, authored_strings)[0] == 'empty':
                continue
            # 原公式未变时保留公式及缓存，避免重算影响无关源表内容。
            if previous is not None and previous.findtext(MAIN + 'f') is not None:
                assert previous.findtext(MAIN + 'f') == cell.findtext(MAIN + 'f'), (relative, name, address)
                continue
            row_number = int(re.search(r'\d+', address).group())
            if row_number not in rows:
                template = rows.get(4, rows[max(rows)])
                row = ET.Element(MAIN + 'row', {key: val for key, val in template.attrib.items() if key != 'r'})
                row.set('r', str(row_number))
                following = next((item for item in data if int(item.get('r')) > row_number), None)
                if following is None:
                    data.append(row)
                else:
                    data.insert(data.index(following), row)
                rows[row_number] = row
            row = rows[row_number]
            replacement = deepcopy(cell)
            if replacement.get('t') == 's':
                index = int(replacement.findtext(MAIN + 'v'))
                replacement.remove(replacement.find(MAIN + 'v'))
                replacement.set('t', 'inlineStr')
                inline = deepcopy(authored_strings[index])
                inline.tag = MAIN + 'is'
                replacement.append(inline)
            if previous is not None:
                if previous.get('s') is None:
                    replacement.attrib.pop('s', None)
                else:
                    replacement.set('s', previous.get('s'))
                row.replace(previous, replacement)
            else:
                # 新行沿用同列数据行；新增列沿用本行最后一列的原样式。
                letters = re.match(r'[A-Z]+', address).group()
                style_template = cells.get(letters + ('4' if row_number > 3 else str(row_number)))
                if style_template is None:
                    style_template = next((item for item in reversed(list(row)) if item.get('s') is not None), None)
                replacement.attrib.pop('s', None)
                if style_template is not None and style_template.get('s') is not None:
                    replacement.set('s', style_template.get('s'))
                following = next((item for item in row if column(item.get('r')) > column(address)), None)
                if following is None:
                    row.append(replacement)
                else:
                    row.insert(row.index(following), replacement)
            cells[address] = replacement
            max_row = max(max_row, row_number)
            max_col = max(max_col, column(address))
            changed += 1
        dimension = tree.find(MAIN + 'dimension')
        if dimension is None:
            dimension = ET.Element(MAIN + 'dimension')
            tree.insert(1 if tree.find(MAIN + 'sheetPr') is not None else 0, dimension)
        end = max(cells, key=lambda key: (column(key), int(re.search(r'\d+', key).group())))
        dimension.set('ref', 'A1:' + re.match(r'[A-Z]+', end).group() + str(max_row))
        cols = tree.find(MAIN + 'cols')
        if max_col > existing_col_count:
            if cols is None:
                cols = ET.Element(MAIN + 'cols')
                tree.insert(tree.index(data), cols)
            for index in range(existing_col_count + 1, max_col + 1):
                ET.SubElement(cols, MAIN + 'col', min=str(index), max=str(index), width='42', customWidth='1')
        replacements[target] = ET.tostring(tree, encoding='utf-8', xml_declaration=True)
    output = BytesIO()
    with ZipFile(output, 'w') as merged:
        for part in original.infolist():
            merged.writestr(part, replacements[part.filename] if part.filename in replacements else original.read(part.filename))
    destination.write_bytes(output.getvalue())
    original.close()
    authored.close()
    return {'file': relative, 'changedCells': changed, 'preservedParts': len(ZipFile(BytesIO(output.getvalue())).namelist())}


# 仅处理本次真正修改的工作表，其余表与原ZIP部件逐字节保留。
changes = json.loads(Path('cell-changes.json').read_text(encoding='utf-8'))
groups = {}
for item in changes:
    groups.setdefault(item['file'], set()).add(item['sheet'])
report = [preserve(relative, names) for relative, names in groups.items()]
Path('workbook-preservation.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print('已保留原工作簿原生部件：', len(report))
