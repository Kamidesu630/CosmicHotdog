import io
import copy
import json
import re
import zipfile
from pathlib import Path
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

# 本次修改清单与工作目录。
output_dir = Path('outputs/elite-pool-20261103')
changes = json.loads((output_dir / 'changes.json').read_text(encoding='utf-8'))
source_path = Path('配置表_程序/地图关卡表2.xlsx')
authored_path = output_dir / source_path.name
namespace = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
relation_key = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'


def sheet_path(book):
    # 按工作表名称解析原生部件，避免依赖工作表顺序。
    links = {item.attrib['Id']: item.attrib['Target'] for item in ET.fromstring(book.read('xl/_rels/workbook.xml.rels'))}
    for sheet in ET.fromstring(book.read('xl/workbook.xml')).find('s:sheets', namespace):
        if sheet.attrib['name'] == 'mapData':
            target = links[sheet.attrib[relation_key]]
            return target.lstrip('/') if target.startswith('/') else 'xl/' + target
    raise ValueError('地图配置工作表不存在')


with zipfile.ZipFile(io.BytesIO(source_path.read_bytes())) as original, zipfile.ZipFile(authored_path) as authored:
    # 工具输出的共享字符串与目标单元格。
    shared = []
    if 'xl/sharedStrings.xml' in authored.namelist():
        shared = [''.join(item.itertext()) for item in ET.fromstring(authored.read('xl/sharedStrings.xml'))]
    cells = {cell.attrib['r']: cell for cell in ET.fromstring(authored.read(sheet_path(authored))).findall('.//s:c', namespace)}
    target_path = sheet_path(original)
    original_xml = original.read(target_path).decode('utf-8')
    # 保留源表使用的命名空间前缀。
    prefix = re.search(r'<((?:\w+:)?)c\b', original_xml)[1]
    updated_xml = original_xml
    for change in changes:
        # 核对工具输出确为本次授权的新精英池。
        address = change['address']
        cell = cells[address]
        kind = cell.attrib.get('t')
        value = cell.findtext('s:v', namespaces=namespace)
        if kind == 's':
            value = shared[int(value)]
        elif kind == 'inlineStr':
            value = ''.join(cell.find('s:is', namespace).itertext())
        assert value == change['value'], (address, value)
        pattern = rf'(<{prefix}c\b[^>]*\br="{address}"[^>]*>).*?</{prefix}c>'

        def replace_cell(match):
            # 保留原始单元格样式与属性，仅将目标值改为内联字符串。
            assert f'<{prefix}f' not in match[0], address
            opening = re.sub(r'\s+t="[^"]*"', '', match[1])
            return opening[:-1] + f' t="inlineStr"><{prefix}is><{prefix}t>' + escape(value) + f'</{prefix}t></{prefix}is></{prefix}c>'

        updated_xml, count = re.subn(pattern, replace_cell, updated_xml, flags=re.S)
        assert count == 1, (address, count)
    # 检查除目标单元格之外的原生 XML 完全一致。
    original_other = original_xml
    updated_other = updated_xml
    for change in changes:
        pattern = rf'<{prefix}c\b[^>]*\br="{change["address"]}"[^>]*>.*?</{prefix}c>'
        original_other = re.sub(pattern, '', original_other, flags=re.S)
        updated_other = re.sub(pattern, '', updated_other, flags=re.S)
    assert original_other == updated_other
    # 精英池追加亚种后仅扩宽该列，其他列沿用原宽度及样式。
    def expand_column(match):
        element = match[0]
        start = int(re.search(r'\bmin="(\d+)"', element)[1])
        end = int(re.search(r'\bmax="(\d+)"', element)[1])
        if not start <= 9 <= end:
            return element
        segments = []
        if start < 9:
            segments.append(re.sub(r'\bmax="\d+"', 'max="8"', element))
        target = re.sub(r'\bmin="\d+"', 'min="9"', element)
        target = re.sub(r'\bmax="\d+"', 'max="9"', target)
        segments.append(re.sub(r'\bwidth="[^"]*"', 'width="60"', target))
        if end > 9:
            segments.append(re.sub(r'\bmin="\d+"', 'min="10"', element))
        return ''.join(segments)

    updated_xml = re.sub(rf'<{prefix}col\s[^>]+/>', expand_column, updated_xml)
    # 原有工作表、样式、公式、批注与工作簿部件全部保留。
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w') as final:
        for info in original.infolist():
            final.writestr(copy.copy(info), updated_xml.encode('utf-8') if info.filename == target_path else original.read(info.filename))
    final_bytes = buffer.getvalue()
    with zipfile.ZipFile(io.BytesIO(final_bytes)) as final:
        assert final.namelist() == original.namelist()
        assert all(original.read(name) == final.read(name) for name in original.namelist() if name != target_path)
    source_path.write_bytes(final_bytes)
    authored_path.write_bytes(final_bytes)

# 运行配置和源表导出配置分别只更新精英池字段，保留各自其他配置。
new_pools = {str(change['mapId']): [int(value) for value in change['value'].split(',')] for change in changes}
for path in [Path('assets/res/gameConfig/mapData.json'), Path('配置表_程序/gameConfig/mapData.json')]:
    original_bytes = path.read_bytes()
    text = original_bytes.decode('utf-8-sig')
    data = json.loads(text)
    expected = json.loads(text)
    for map_id, pool in new_pools.items():
        expected[map_id]['ecologyMonsterIds'] = pool
    newline = '\r\n' if '\r\n' in text else '\n'

    def replace_pool(match):
        # 仅对本次清单中的关卡修改数组，其他关卡沿用原配置。
        map_id = match['id']
        if map_id not in new_pools:
            return match[0]
        return match[1] + '[' + newline + '      ' + (',' + newline + '      ').join(map(str, new_pools[map_id])) + newline + '    ]'

    updated, count = re.subn(r'("(?P<id>\d+)":\s*\{.*?"ecologyMonsterIds":\s*)\[[^\]]*\]', replace_pool, text, flags=re.S)
    assert count == len(data), (path, count, len(data))
    assert json.loads(updated) == expected
    path.write_bytes(updated.encode('utf-8-sig' if original_bytes.startswith(b'\xef\xbb\xbf') else 'utf-8'))
    print(f'{path}: 已同步 {len(new_pools)} 个关卡精英池')
print('源表目标值已核对，其他单元格与工作簿部件保持原样。')
