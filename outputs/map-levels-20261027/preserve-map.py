"""保留用户地图表的原生部件，只合入本次编号及公式修改。"""
from pathlib import Path

# 复用项目已有的工作簿原生部件保留工具。
tool_path = Path('outputs/balance-v2/preserve-workbooks.py')
definitions = tool_path.read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
definitions = definitions.replace("ROOT = Path('../..').resolve()", 'ROOT = Path.cwd()')
definitions = definitions.replace("source = ROOT / 'outputs/balance-v2/backup/配置表_程序' / relative",
                                  "source = ROOT / 'outputs/map-levels-20261027/地图关卡表2-before.xlsx'")
# 显示值相同也要合入新公式，不能把自动编号公式当作未修改。
definitions = definitions.replace('value(previous, original_strings) == value(cell, authored_strings):',
                                  "value(previous, original_strings) == value(cell, authored_strings) and previous.findtext(MAIN + 'f') == cell.findtext(MAIN + 'f'):")
# 新增编号列单独设置适当宽度，既有列宽不变。
definitions = definitions.replace("width='42'", "width='18'")
# 小关列沿用原大关列的表头、类型行和数据样式。
definitions = definitions.replace("style_template = cells.get(letters + ('4' if row_number > 3 else str(row_number)))",
                                  "style_template = cells.get(('B' if letters == 'X' else letters) + ('4' if row_number > 3 else str(row_number)))")
namespace = {}
exec(compile(definitions, str(tool_path), 'exec'), namespace)
print(namespace['preserve']('地图关卡表2.xlsx', ['mapData', '配置说明']))
