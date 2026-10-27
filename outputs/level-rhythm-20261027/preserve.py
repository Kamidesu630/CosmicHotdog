"""保留本轮修改前的源表原生部件，仅合入表格工具生成的关卡单元格。"""
from pathlib import Path

# 复用工程现有的原生部件保留实现，输入固定为本轮备份。
tool_path = Path('outputs/balance-v2/preserve-workbooks.py')
definitions = tool_path.read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
definitions = definitions.replace("ROOT = Path('../..').resolve()", 'ROOT = Path.cwd()')
definitions = definitions.replace("outputs/balance-v2/backup/配置表_程序", 'outputs/level-rhythm-20261027/backup')
namespace = {}
exec(compile(definitions, str(tool_path), 'exec'), namespace)
print(namespace['preserve']('地图关卡表2.xlsx', ['mapData', '配置说明']))
print(namespace['preserve']('怪物生态表.xlsx', ['monsterEcologyData']))
