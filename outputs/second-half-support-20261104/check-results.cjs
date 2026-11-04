'use strict';
/** 核对本轮未改任何运行数值配置，回归也没有新增失败。 */
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
/** 开始工作时记录的全部正式配置指纹。 */
const beforeHashes = JSON.parse(fs.readFileSync(__dirname + '/config-hashes-before.json', 'utf8').replace(/^\uFEFF/, ''));
for (const entry of beforeHashes) {
    const actual = crypto.createHash('sha256').update(fs.readFileSync(entry.Path)).digest('hex').toUpperCase();
    assert.equal(actual, entry.Hash, '正式配置发生变化：' + entry.Path);
}
/** 测试器的失败集合排除耗时，避免重复汇总影响比较。 */
const failures = file => new Set(fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('✖ ') && line !== '✖ failing tests:')
    .map(line => line.replace(/ \([\d.]+ms\)$/, '')));
const before = failures('baseline-tests.log');
const after = failures('after-tests.log');
assert.deepEqual(after, before);
console.log('全部正式配置字节保持不变：', beforeHashes.length, '份；回归失败集合保持不变：', after.size, '项。');
