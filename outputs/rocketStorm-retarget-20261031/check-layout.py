from pathlib import Path
import openpyxl

# 只读检查描述列的既有换行与行高，按实际格式处理长说明。
directory = Path('outputs/rocketStorm-retarget-20261031')
for name, sheet, address in [('1001_咒灵力.xlsx', 'rocketStorm', 'K4'), ('词条系统.xlsx', 'optionData', 'H65')]:
    book = openpyxl.load_workbook(directory / 'before' / name)
    cell = book[sheet][address]
    print(name, address, '换行', cell.alignment.wrap_text, '行高', book[sheet].row_dimensions[cell.row].height)
