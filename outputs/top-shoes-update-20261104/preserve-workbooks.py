"""将已由Artifact Tool生成并核对的改动写回原始包，保留未修改页签及空白格式区域。"""
import json
import re
import zipfile
from pathlib import Path
from xml.sax.saxutils import escape

# 只有经过Artifact Tool编辑结果核对的本轮单元格可以变更。
directory = Path(__file__).resolve().parent
manifest = json.loads((directory / 'preservation-cells.json').read_text(encoding='utf-8'))
for job in manifest:
    # 两份目标工作表均是源文件的第三张表；其他ZIP部件原字节保留。
    output = directory / job['file']
    original = directory / 'backup' / job['file']
    with zipfile.ZipFile(original) as package:
        entries = [(item, package.read(item.filename)) for item in package.infolist()]
    original_xml = dict((item.filename, data) for item, data in entries)['xl/worksheets/sheet3.xml'].decode('utf-8')
    changed = set()

    def replace_cell(match):
        # 编号和属性均沿用原节点，仅替换清单内单元格的内容。
        tag, attributes = match.group('tag'), match.group('attributes')
        address = re.search(r'\br="([^"]+)"', attributes).group(1)
        if address not in job['cells']:
            return match.group(0)
        value = job['cells'][address]
        prefix = tag[:-1]
        attributes = re.sub(r'\s+t="[^"]*"', '', attributes)
        if isinstance(value, str):
            attributes += ' t="inlineStr"'
            content = f'<{prefix}is><{prefix}t xml:space="preserve">{escape(value)}</{prefix}t></{prefix}is>'
        else:
            attributes += ' t="n"'
            content = f'<{prefix}v>{value}</{prefix}v>'
        changed.add(address)
        return f'<{tag}{attributes}>{content}</{tag}>'

    # 正常数据单元格有完整开始和结束标签，缺失时必须显式失败。
    pattern = r'<(?P<tag>(?:\w+:)?c)\b(?P<attributes>[^>]*)>(?P<body>.*?)</(?P=tag)>'
    updated_xml = re.sub(pattern, replace_cell, original_xml, flags=re.DOTALL)
    assert changed == set(job['cells']), (job['file'], changed, set(job['cells']))
    with zipfile.ZipFile(output, 'w') as package:
        for item, data in entries:
            package.writestr(item, updated_xml.encode('utf-8') if item.filename == 'xl/worksheets/sheet3.xml' else data)
    with zipfile.ZipFile(original) as before, zipfile.ZipFile(output) as after:
        assert before.namelist() == after.namelist()
        assert all(before.read(name) == after.read(name) for name in before.namelist() if name != 'xl/worksheets/sheet3.xml')
    print('原生页签、样式和其他包内容完整保留：', job['file'], len(changed), '格')
