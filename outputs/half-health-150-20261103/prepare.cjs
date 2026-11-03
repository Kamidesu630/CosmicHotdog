'use strict';
/** 仅生成离线对照脚本，正式运行配置不写入。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 复用已校验的当前天赋审计，取消候选文件注入，直接读取运行表。 */
const directory = __dirname;
const original = fs.readFileSync(path.join(directory, '../talent-rebalance-20261103/candidate-audit.cjs'), 'utf8');
const current = original.replace("    if (name === 'talentData') return require('./candidate.json');\n", '');
assert.notEqual(current, original);
/** 分别保留当前模型和仅生命倍率1.5的假设模型结果。 */
for (const scenario of ['before', 'after']) {
    let source = current.replace("path.join(__dirname, 'result.json')", `path.join(__dirname, '${scenario}.json')`);
    if (scenario === 'after') {
        source = source.replace('    return tables.get(name);', `    // 只在离线缓存中调整第4关起的后半场生命倍率，其他四项不变。
    if (name === 'mapData') {
        for (const [id, row] of Object.entries(tables.get(name))) {
            if (Number(id) >= 4) {
                row.secondHalfMultiplier[0] = 1.5;
                row.secondHalfBossMultiplier[0] = 1.5;
            }
        }
    }
    return tables.get(name);`);
    }
    fs.writeFileSync(path.join(directory, `${scenario}.cjs`), source, 'utf8');
}
