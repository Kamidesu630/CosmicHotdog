from pathlib import Path
from zipfile import ZipFile
import re
from xml.sax.saxutils import escape
import openpyxl

# 使用表格工具生成的值，合并到原始压缩包，保留原有样式和布局。
directory = Path('outputs/attack-only-20261030')
for name in ['1009_血滴子.xlsx', '1010_跟你爆了！.xlsx', '1008_冰甲.xlsx']:
    # 原始源表与工具导出的新值。
    source = Path('配置表_程序/技能系统/玩家技能') / name
    target = directory / name
    before = openpyxl.load_workbook(source).active
    after = openpyxl.load_workbook(target).active
    changes = {cell.coordinate: after[cell.coordinate].value for row in before for cell in row
               if cell.value != after[cell.coordinate].value}
    # 原始压缩包所有条目原样保留，只修改目标数据单元格。
    with ZipFile(source) as archive:
        files = [(item, archive.read(item.filename)) for item in archive.infolist()]
    for index, (item, data) in enumerate(files):
        if item.filename != 'xl/worksheets/sheet1.xml':
            continue
        text = data.decode('utf-8')
        for address, value in changes.items():
            # 保留原单元格编号与样式编号，仅更新类型和内容。
            pattern = rf'<x:c\b([^>]*\br="{address}"[^>]*)(?:/>|>.*?</x:c>)'
            def replace(match):
                attributes = re.sub(r'\s+t="[^"]*"', '', match.group(1)).rstrip('/')
                if value is None:
                    return f'<x:c{attributes}/>'
                assert isinstance(value, str), (name, address, value)
                return f'<x:c{attributes} t="inlineStr"><x:is><x:t>{escape(value)}</x:t></x:is></x:c>'
            text, count = re.subn(pattern, replace, text)
            assert count == 1, (name, address, count, text[max(0, text.find(address)-70):text.find(address)+130])
        files[index] = (item, text.encode('utf-8'))
    # 覆盖本次导出文件，源表在全部核验后再替换。
    with ZipFile(target, 'w') as archive:
        for item, data in files:
            archive.writestr(item, data)
    print(name, len(changes), '个单元格已保留原格式')
