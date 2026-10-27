"""复用项目原生部件保留流程，仅合入 Artifact Tool 已编写的商店单元格。"""
from pathlib import Path

# 已有工具负责保留样式、窗格、自定义导表属性等原生部件。
tool_path = Path('outputs/balance-v2/preserve-workbooks.py')
definitions = tool_path.read_text(encoding='utf-8').split('# 仅处理本次真正修改的工作表')[0]
definitions = definitions.replace("ROOT = Path('../..').resolve()", 'ROOT = Path.cwd()')
definitions = definitions.replace("source = ROOT / 'outputs/balance-v2/backup/配置表_程序' / relative",
                                  "source = ROOT / 'outputs/shop-slots-20261027/商店表-before.xlsx'")
# 定义来自现有项目脚本，运行范围限制为本次备份的商店表。
namespace = {}
exec(compile(definitions, str(tool_path), 'exec'), namespace)
print(namespace['preserve']('商店表.xlsx', ['dailyShopSlotData', 'shopGoodsPoolData', '配置说明']))
