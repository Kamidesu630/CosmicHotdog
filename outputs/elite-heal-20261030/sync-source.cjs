const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 将已核对的新增掉落同步到程序源配置，拒绝覆盖其他差异。 */
for (const name of ['dropItemData', 'dropPoolItemData']) {
    const target = `配置表_程序/gameConfig/${name}.json`;
    const source = JSON.parse(fs.readFileSync(target, 'utf8'));
    const runtime = JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8'));
    if (name === 'dropItemData') {
        source['507'] = runtime['507'];
    } else {
        source['104'] = runtime['104'];
    }
    assert.deepEqual(source, runtime, '仅允许补齐本次新增的掉落配置');
    fs.writeFileSync(target, JSON.stringify(source, null, 2) + '\n', 'utf8');
}
