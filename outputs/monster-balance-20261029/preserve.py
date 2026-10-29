"""保留原工作簿原生部件，仅合入表格工具已修改的单元格。"""
from pathlib import Path
import json
# 使用已有的原生XML保留工具，所有输入限定本轮备份与暂存目录。
source = Path('outputs/balance-v2/preserve-workbooks.py').read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
source = source.replace("ROOT = Path('../..').resolve()", 'ROOT = Path.cwd()')
source = source.replace("destination = ROOT / '配置表_程序' / relative", "destination = ROOT / 'outputs/monster-balance-20261029/authored' / relative")
source = source.replace("ROOT / 'outputs/balance-v2/backup/配置表_程序' / relative", "ROOT / 'outputs/monster-balance-20261029/backup-workbooks' / relative")
# 原始公式及其缓存完全保留，不把表格工具重算的无关结果写回源表。
source = source.replace("assert previous.findtext(MAIN + 'f') == cell.findtext(MAIN + 'f'), (relative, name, address)", "# 原生公式保持不变")
namespace = {}
exec(compile(source, 'preserve-native-parts', 'exec'), namespace)
plan = json.loads(Path('outputs/monster-balance-20261029/plan.json').read_text(encoding='utf-8'))
results = [namespace['preserve'](file, names) for file, names in plan['workbooks']]
Path('outputs/monster-balance-20261029/native-preservation.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
print('已保留原生部件：', len(results), '个工作簿')
