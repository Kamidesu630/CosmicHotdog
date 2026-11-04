/** 读取配置并核对本次变更范围。 */
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
for (const [root, backup] of [['配置表_程序/gameConfig', 'source-before.json'], ['assets/res/gameConfig', 'runtime-before.json']]) {
    /** 修改前后完整配置。 */
    const before = JSON.parse(fs.readFileSync(path.join(__dirname, backup), 'utf8'));
    const after = JSON.parse(fs.readFileSync(path.join(root, 'deathCharge.json'), 'utf8'));
    for (const id of ['2', '6']) { assert.equal(after[id].reaction, 1); before[id].reaction = 1; }
    assert.deepEqual(after, before);
}
for (const file of ['配置表_程序/gameConfig/deathCharge.json', 'assets/res/gameConfig/deathCharge.json', 'outputs/level-audit-20261104/关卡数值模型验算.md']) {
    assert(!fs.readFileSync(file, 'utf8').includes('\uFFFD'), file);
}
console.log('源配置与运行配置均仅修改技能201、213前摇为1秒，UTF-8复检通过。');
