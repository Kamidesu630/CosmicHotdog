import json
from pathlib import Path
from openpyxl import load_workbook
# 只核查物品引用字段，排除同编号的其他业务含义。
root = Path.cwd()
removed = {614, 35001, 646, 678, 694}
for file in (root/'配置表_程序').glob('*.xlsx'):
    book = load_workbook(file, read_only=True, data_only=False)
    for sheet in book:
        rows = list(sheet.values)
        if not rows:
            continue
        headers = rows[0]
        for index, row in enumerate(rows[3:],4):
            for col, value in enumerate(row):
                field = str(headers[col]) if col < len(headers) else ''
                if ('item' in field.lower() or 'reward' in field.lower()) and value is not None:
                    parts = str(value).split(',')
                    if any(part.strip() in {str(i) for i in removed} for part in parts):
                        print(file.name, sheet.title, index, field, value)
    book.close()
