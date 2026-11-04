'use strict';
/** 对照改动前后的失败用例，确认没有新增失败。 */
const fs = require('node:fs');
const assert = require('node:assert/strict');
/** 读取测试器结尾汇总，避免重复统计详细失败栈。 */
const failures = file => fs.readFileSync(__dirname + '/' + file, 'utf8').split(/\r?\n/)
    .filter(line => line.startsWith('✖ ')).map(line => line.replace(/ \([\d.]+ms\)$/, '')).sort();
assert.deepEqual(failures('after-tests.log'), failures('baseline-tests.log'));
/** 正式配置复算与候选结果应完全一致。 */
const actual = require('./runtime-dps.json');
const candidate = require('./candidate-dps.json');
assert.deepEqual(actual, candidate);
assert.ok(actual.orbit[0].cycleDps >= 250 && actual.orbit[0].cycleDps <= 300);
console.log('失败用例集合与改动前一致；正式配置复算等于候选结果，一级DPS达标。');
console.log(actual.orbit.map(row => ({ level: row.level, dps: row.cycleDps })));
