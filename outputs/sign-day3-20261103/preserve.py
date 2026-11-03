import io
import re
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

# 本次源表与已通过表格工具修改的数值单元格。
changes = {'每日签到表.xlsx': {'C6': '501', 'D6': '600'}, '游戏基础参数.xlsx': {'H4': '120'}}
# 工作目录与表格命名空间。
output_dir = Path('outputs/sign-day3-20261103')
namespace = {'s': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
for filename, cells in changes.items():
    # 原始源表与工具生成的工作簿。
    source = Path('配置表_程序') / filename
    authored = output_dir / filename
    original_bytes = source.read_bytes()
    with zipfile.ZipFile(io.BytesIO(original_bytes)) as original, zipfile.ZipFile(authored) as edited:
        # 仅读取工具生成的目标值，保留源表全部样式及其他原生部件。
        sheet_path = 'xl/worksheets/sheet1.xml'
        original_xml = original.read(sheet_path).decode('utf-8')
        edited_root = ET.fromstring(edited.read(sheet_path))
        for address, expected in cells.items():
            # 工具导出的目标数值，必须与需求完全一致。
            cell = edited_root.find(f"s:sheetData/s:row/s:c[@r='{address}']", namespace)
            value = cell.find('s:v', namespace).text
            assert value == expected, (filename, address, value)
            # 仅替换目标单元格的数值，保持样式和其他属性原样。
            pattern = rf'(<c\b[^>]*\br="{address}"[^>]*>.*?<v>)[^<]*(</v>.*?</c>)'
            original_xml, count = re.subn(pattern, lambda match: match[1] + value + match[2], original_xml, flags=re.S)
            assert count == 1, (filename, address, count)
        # 生成与原始工作簿部件一致的最终文件。
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, 'w') as final:
            for info in original.infolist():
                final.writestr(info, original_xml.encode('utf-8') if info.filename == sheet_path else original.read(info.filename))
        final_bytes = buffer.getvalue()
        with zipfile.ZipFile(io.BytesIO(final_bytes)) as verified:
            assert original.namelist() == verified.namelist()
            for name in original.namelist():
                if name != sheet_path:
                    assert original.read(name) == verified.read(name), (filename, name)
        source.write_bytes(final_bytes)
        authored.write_bytes(final_bytes)
        print(f'{filename}: 已同步 {cells}，其他工作簿部件保持不变')
