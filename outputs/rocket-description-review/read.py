from pathlib import Path
import json
import openpyxl

# 直接读取用户最新的两个Excel源表，不使用上轮备份或JSON代替。
sources = [('配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx', 'rocketStorm'), ('配置表_程序/词条系统.xlsx', 'optionData')]
for source, name in sources:
    book = openpyxl.load_workbook(source, data_only=False)
    sheet = book[name]
    headers = [cell.value for cell in sheet[1]]
    rows = [dict(zip(headers, cells)) for cells in sheet.iter_rows(min_row=4, values_only=True)]
    rows = [row for row in rows if row.get('skillId') == 1001]
    print(name, json.dumps(rows, ensure_ascii=False))
