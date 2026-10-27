"""保留任务表原生导表属性和既有样式，合入Artifact Tool编写的修改。"""
from pathlib import Path

# 复用项目已有的原生工作簿保留工具。
tool = Path('outputs/balance-v2/preserve-workbooks.py')
definitions = tool.read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
definitions = definitions.replace("ROOT = Path('../..').resolve()", 'ROOT = Path.cwd()')
definitions = definitions.replace("source = ROOT / 'outputs/balance-v2/backup/配置表_程序' / relative",
                                  "source = ROOT / 'outputs/task-activity-20261027/任务表-before.xlsx'")
# 新增前置任务列沿用任务编号列样式，新增任务行沿用现有有效数据行。
definitions = definitions.replace("width='42'", "width='28'")
definitions = definitions.replace("style_template = cells.get(letters + ('4' if row_number > 3 else str(row_number)))",
                                  "style_template = cells.get(('B' if letters == 'Q' else letters) + ('5' if row_number > 3 and name == 'taskData' else '4' if row_number > 3 else str(row_number)))")
namespace = {}
exec(compile(definitions, str(tool), 'exec'), namespace)
print(namespace['preserve']('任务表.xlsx', ['taskData', 'taskActivityRewardData', '任务配置说明']))
