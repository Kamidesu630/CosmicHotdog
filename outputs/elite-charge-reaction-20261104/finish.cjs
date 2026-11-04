/** 文件读写、路径与断言。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
/** 当前源表相对路径。 */
const book = "技能系统/怪物技能/101_死亡冲撞.xlsx";
fs.copyFileSync(path.join(__dirname, 'workbooks', book), path.join('配置表_程序', book));
for (const root of ['配置表_程序/gameConfig', 'assets/res/gameConfig']) {
    /** 当前配置与修改前副本。 */
    const file = path.join(root, 'deathCharge.json'), text = fs.readFileSync(file, 'utf8'), data = JSON.parse(text.replace(/^\uFEFF/, ''));
    fs.writeFileSync(path.join(__dirname, root.startsWith('assets') ? 'runtime-before.json' : 'source-before.json'), text, 'utf8');
    for (const id of ['2', '6']) { assert.equal(data[id].reaction, 0.5); data[id].reaction = 1; }
    fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n', 'utf8');
}
/** 验算文档构建器同步最新口径。 */
const audit = 'outputs/level-audit-20261104/audit.cjs';
fs.writeFileSync(audit, fs.readFileSync(audit, 'utf8').replace('前摇按最新要求恢复0.5秒', '前摇按最新要求调整为1秒'), 'utf8');
