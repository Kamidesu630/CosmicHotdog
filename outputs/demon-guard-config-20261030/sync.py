from pathlib import Path
import re
import zipfile
from xml.sax.saxutils import escape
import openpyxl

# 从表格工具导出结果读取本次修改值，仅替换源表两个单元格以保留其他原生内容。
root = Path.cwd()
output = root / 'outputs/demon-guard-config-20261030'
source = root / '配置表_程序/物品表.xlsx'
exported = openpyxl.load_workbook(output / '物品表.xlsx')
original = openpyxl.load_workbook(source)
changes = [('equipmentSetData', 'H18'), ('套装配置说明', 'B11')]
# 修改前备份。
(output / '物品表.before.xlsx').write_bytes(source.read_bytes())
# 保留包内其他文件及所有样式、验证、公式和工作表设置。
with zipfile.ZipFile(source) as archive:
    entries = [(entry, archive.read(entry.filename)) for entry in archive.infolist()]
for sheet, address in changes:
    # 当前源表按工作表顺序保存为独立 XML。
    filename = f'xl/worksheets/sheet{original.sheetnames.index(sheet) + 1}.xml'
    for index, (entry, data) in enumerate(entries):
        if entry.filename != filename:
            continue
        text = data.decode('utf-8')
        pattern = rf'<c\b([^>]*\br="{address}"[^>]*)>.*?</c>'
        match = re.search(pattern, text, re.S)
        if match is None:
            raise RuntimeError(f'源表缺少目标单元格：{sheet}!{address}')
        attrs = re.sub(r'\s+t="[^"]*"', '', match.group(1))
        value = escape(exported[sheet][address].value)
        replacement = f'<c{attrs} t="inlineStr"><is><t>{value}</t></is></c>'
        entries[index] = (entry, text[:match.start()].encode('utf-8') + replacement.encode('utf-8') + text[match.end():].encode('utf-8'))
with zipfile.ZipFile(output / '物品表.xlsx', 'w') as archive:
    for entry, data in entries:
        archive.writestr(entry, data)
source.write_bytes((output / '物品表.xlsx').read_bytes())
# 导出配置与运行时配置同步，仅替换玄甲二件套说明。
old = '2件：受到敌人攻击有5%概率释放冲击波，对沿途敌人造成30%攻击力伤害'
new = old + '并轻度击退'
for path in [root / '配置表_程序/gameConfig/equipmentSetData.json', root / 'assets/res/gameConfig/equipmentSetData.json']:
    text = path.read_text(encoding='utf-8')
    if text.count(old) != 1 or new in text:
        raise RuntimeError(f'玄甲配置说明匹配异常：{path}')
    path.write_text(text.replace(old, new), encoding='utf-8', newline='')
# 所有单元格只允许本次两处发生变化。
updated = openpyxl.load_workbook(source)
diffs = [(sheet.title, cell.coordinate) for sheet in original for row in sheet for cell in row
         if cell.value != updated[sheet.title][cell.coordinate].value]
assert diffs == changes, diffs
with zipfile.ZipFile(output / '物品表.before.xlsx') as before, zipfile.ZipFile(source) as after:
    changed_parts = [name for name in before.namelist() if before.read(name) != after.read(name)]
assert len(changed_parts) == 2, changed_parts
print('已同步源表及两份配置；仅两个单元格与对应两个XML发生变化。')
