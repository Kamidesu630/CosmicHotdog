from pathlib import Path
import openpyxl
for name in ['物品表.xlsx','商店表.xlsx']:
 p=Path('配置表_程序')/name
 w=openpyxl.load_workbook(p,read_only=True,data_only=False)
 print(name,[(s.title,s.max_row,s.max_column) for s in w])
 for s in w:
  if 'equipmentData' in s.title or 'shopGoodsPoolData' in s.title:
   print(s.title,list(s.values)[:5])
