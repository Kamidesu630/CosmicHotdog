from pathlib import Path
import re
read=lambda name: set(re.findall(r'^✖ (.+?) \(',Path('outputs/weapon-system-v2-20261117/'+name).read_text(encoding='utf-8-sig'),re.M))
before=read('full-baseline.log');after=read('final-regression.log')
print('基线失败',len(before),'本次失败',len(after),'新增失败',after-before,'减少失败',before-after)
