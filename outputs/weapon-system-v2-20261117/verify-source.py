from pathlib import Path
import openpyxl,subprocess
for name in ['物品表.xlsx','商店表.xlsx']:
 before=openpyxl.load_workbook(Path('outputs/weapon-system-v2-20261117')/('before-'+name),data_only=False)
 after=openpyxl.load_workbook(Path('配置表_程序')/name,data_only=False)
 assert before.sheetnames==after.sheetnames
 changes=[]
 for sheet in before:
  target=after[sheet.title]
  for row in sheet:
   for cell in row:
    other=target[cell.coordinate]
    normalize=lambda value: '' if value is None else str(value)
    if normalize(cell.value)!=normalize(other.value): changes.append((sheet.title,cell.coordinate,cell.value,other.value))
 print(name,'原有单元格变化',len(changes),changes[:3])
 assert not changes
for name in ['配置表_程序/物品表.xlsx.inspect.ndjson','配置表_程序/商店表.xlsx.inspect.ndjson']:
 Path(name).write_bytes(subprocess.check_output(['git','show','HEAD:'+name]))
