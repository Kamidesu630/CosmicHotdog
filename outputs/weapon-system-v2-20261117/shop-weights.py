from pathlib import Path
import json
payload_path=Path('outputs/weapon-system-v2-20261117/new-rows.json');payload=json.loads(payload_path.read_text(encoding='utf-8'))
for row in payload['shop']: row['weight']*=0.5
payload_path.write_text(json.dumps(payload,ensure_ascii=False),encoding='utf-8')
for folder in ['assets/res/gameConfig','配置表_程序/gameConfig']:
 p=Path(folder)/'shopGoodsPoolData.json';data=json.loads(p.read_text(encoding='utf-8-sig'))
 for row in payload['shop']: data[str(row['id'])]['weight']=row['weight']
 p.write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
