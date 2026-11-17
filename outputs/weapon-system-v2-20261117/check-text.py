from pathlib import Path
import subprocess,json
root=Path.cwd(); names=subprocess.check_output(['git','diff','--name-only','-z']).decode().split('\0')
names += ['assets/script/model/weaponEquipmentFeatures.ts','assets/script/model/weaponEquipmentFeatures.ts.meta','scripts/weaponEquipmentV2.test.cjs']
for name in names:
 p=Path(name)
 if not p.is_file() or p.suffix not in ['.ts','.cjs','.json','.md','.meta']: continue
 text=p.read_text(encoding='utf-8-sig')
 if '\ufffd' in text: raise ValueError('存在乱码替代字符:'+name)
 if p.suffix in ['.ts','.cjs']:
  if (root/p).exists() and (name.startswith('assets/') or name.startswith('scripts/')):
   if name=='assets/script/model/weaponEquipmentFeatures.ts' and ('?.' in text or '@property' in text): raise ValueError('新模块违规:'+name)
print('已修改文本UTF-8解码通过，无乱码替代字符。')
