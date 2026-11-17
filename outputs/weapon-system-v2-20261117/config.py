from pathlib import Path
import json,re,copy
base=Path('assets/res/gameConfig');table=json.loads((base/'equipmentData.json').read_text(encoding='utf-8-sig'))
text=Path('配置表_程序/武器装备全品类整理.md').read_text(encoding='utf-8-sig')
rows=[]
for line in text.splitlines():
 parts=[v.strip() for v in line.split('|')[1:-1]]
 if len(parts)==6 and re.fullmatch('300[234][1-5]',parts[0]):
  itemid=int(parts[0]);grade=itemid//10%10+1
  row=copy.deepcopy(table[str(30010+itemid%10)])
  row.update(name=parts[2],grade=grade,desc=parts[5],key=f"equipment_weapon_{row['weaponOptionId']}_{grade}")
  standard=next(v for v in table.values() if v['itemType']=='head' and v['grade']==grade and not v.get('systemOnly',False))
  row['price']=round(standard['price']*1.25)
  table[str(itemid)]=row
  rows.append(dict(id=itemid,**row))
assert len(rows)==15
for directory in [base,Path('配置表_程序/gameConfig')]:
 (directory/'equipmentData.json').write_text(json.dumps(table,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
shop=json.loads((base/'shopGoodsPoolData.json').read_text(encoding='utf-8-sig'))
newshop=[]
for pool in sorted(set(v['poolId'] for v in shop.values() if v['enabled']==1 and str(v['itemId']) in table)):
 for row in rows:
  candidates=[v for v in shop.values() if v['poolId']==pool and v['enabled']==1 and str(v['itemId']) in table and table[str(v['itemId'])]['grade']==row['grade'] and not table[str(v['itemId'])].get('systemOnly',False)]
  if not candidates: raise ValueError(f'缺少对应品质商店条目 {pool} {row["grade"]}')
  template=next((v for v in candidates if table[str(v['itemId'])]['itemType']=='head'),candidates[0])
  added=copy.deepcopy(template);added['itemId']=row['id'];added['quantity']=1
  newid=max(map(int,shop))+1;shop[str(newid)]=added;newshop.append(dict(id=newid,**added))
for directory in [base,Path('配置表_程序/gameConfig')]:
 (directory/'shopGoodsPoolData.json').write_text(json.dumps(shop,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
Path('outputs/weapon-system-v2-20261117/new-rows.json').write_text(json.dumps({'equipment':rows,'shop':newshop},ensure_ascii=False),encoding='utf-8')
print('新增武器',len(rows),'商店条目',len(newshop),'定价',[(r['grade'],r['price']) for r in rows[::5]])

