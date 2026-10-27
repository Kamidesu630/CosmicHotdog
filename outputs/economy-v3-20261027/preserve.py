"""保留源表所有原生部件，仅合入本轮工具写入的经济数值。"""
from pathlib import Path
import json

# 复用已有保留实现，使用本轮操作前的完整备份。
tool_path = Path('outputs/balance-v2/preserve-workbooks.py')
definitions = tool_path.read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
definitions = definitions.replace("ROOT = Path('../..').resolve()", 'ROOT = Path.cwd()')
definitions = definitions.replace('outputs/balance-v2/backup/配置表_程序', 'outputs/economy-v3-20261027/backup')
namespace = {}
exec(compile(definitions, str(tool_path), 'exec'), namespace)
for file, sheets in json.loads(Path('outputs/economy-v3-20261027/authored-workbooks.json').read_text(encoding='utf-8')):
    print(namespace['preserve'](file, list(sheets)))
