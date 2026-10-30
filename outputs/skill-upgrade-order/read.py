from pathlib import Path
import json
import openpyxl

# 直接读取五份最新源表，保留完整数据用于本轮数值计划。
sources = [('rocketStorm', '配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx'),
           ('fireBow', '配置表_程序/技能系统/玩家技能/1007_火弓.xlsx'),
           ('orbitSword', '配置表_程序/技能系统/玩家技能/1005_辟邪剑.xlsx'),
           ('chainLightning', '配置表_程序/技能系统/玩家技能/1002_五雷法.xlsx'),
           ('optionData', '配置表_程序/词条系统.xlsx')]
result = {}
for table, source in sources:
    sheet = openpyxl.load_workbook(source, data_only=False)[table]
    headers = [cell.value for cell in sheet[1]]
    rows = [{key: value for key, value in zip(headers, cells) if key is not None}
            for cells in sheet.iter_rows(min_row=4, values_only=True)]
    result[table] = {'source': source, 'rows': rows}
    selected = [row for row in rows if row.get('skillId') in [1001, 10001, 1007, 1005, 1002]]
    fields = ['id', 'level', 'skillId', 'damage', 'projectileFlySpeed', 'dotRadius', 'swordCountByLevel',
              'durationByLevel', 'rotateSpeedByLevel', 'hitDiameterByLevel', 'jumpCountByLevel', 'damageDecayByLevel', 'desc']
    print(table, json.dumps([{key: row[key] for key in fields if key in row} for row in selected], ensure_ascii=False))
Path('outputs/skill-upgrade-order/sources.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding='utf-8')
