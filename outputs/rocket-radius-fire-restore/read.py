import json
import openpyxl

# 核对用户最新源表，重点查看生效范围、火圈伤害及已有描述。
for source, sheet in [('配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx', 'rocketStorm'),
                      ('配置表_程序/技能系统/玩家技能/1007_火弓.xlsx', 'fireBow'),
                      ('配置表_程序/词条系统.xlsx', 'optionData')]:
    data = openpyxl.load_workbook(source, data_only=False)[sheet]
    headers = [cell.value for cell in data[1]]
    rows = [dict(zip(headers, cells)) for cells in data.iter_rows(min_row=4, values_only=True)]
    rows = [row for row in rows if row.get('skillId') in [1001, 10001, 1007]]
    fields = ['id', 'skillId', 'level', 'damage', 'explosionRadius', 'explosionRadiusByLevel', 'dotDamageByLevel', 'desc']
    print(sheet, json.dumps([{key: row[key] for key in fields if key in row} for row in rows], ensure_ascii=False))
