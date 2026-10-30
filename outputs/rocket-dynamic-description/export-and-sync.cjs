/** 正式导表、比对改动范围，最后同步项目使用的配置。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 工作目录与已经核验过的单元格修改计划。 */
const directory = path.resolve('outputs/rocket-dynamic-description');
const tasks = JSON.parse(fs.readFileSync(path.join(directory, 'plan.json'), 'utf8'));
/** 导表消息直接报告，异常中止同步。 */
global.Editor = { Dialog: { info: (_title, message) => console.log(message),
    warn: (title, message) => { throw new Error(`${title}: ${message}`); },
    error: (title, message) => { throw new Error(`${title}: ${message}`); } } };
const plugin = require('../../extensions/excel-to-json-plugin/dist/main.cjs');
fs.mkdirSync(path.join(directory, 'exported'), { recursive: true });
fs.mkdirSync(path.join(directory, 'baseline-exported'), { recursive: true });
plugin.methods['convert-files']({ files: tasks.map(task => path.join(directory, 'before', path.basename(task.source))),
    outputPath: path.join(directory, 'baseline-exported'), generateTypes: false });
plugin.methods['convert-files']({ files: tasks.map(task => path.join(directory, path.basename(task.source))),
    outputPath: path.join(directory, 'exported'), generateTypes: false });
for (const task of tasks) {
    /** 预期结果只允许计划内字段发生变化。 */
    const expected = JSON.parse(fs.readFileSync(path.join(directory, 'baseline-exported', task.table + '.json'), 'utf8'));
    for (const change of task.changes) {
        for (const [field, value] of Object.entries(change.fields)) {
            expected[change.id][field] = Array.isArray(expected[change.id][field]) ? [value] : value;
        }
    }
    /** 真实导表结果，包括空列、类型和所有未改动行。 */
    const actual = JSON.parse(fs.readFileSync(path.join(directory, 'exported', task.table + '.json'), 'utf8'));
    assert.deepEqual(actual, expected, task.table);
}
for (const task of tasks) {
    assert.deepEqual(fs.readFileSync(task.source), fs.readFileSync(path.join(directory, 'before', path.basename(task.source))), '源表在操作期间发生其他修改');
}
for (const task of tasks) {
    /** 源表和两份配置在全部核验通过后一起替换。 */
    fs.copyFileSync(path.join(directory, path.basename(task.source)), task.source);
    const before = fs.readFileSync(path.join(directory, 'before/assets/res/gameConfig', task.table + '.json'), 'utf8');
    const actual = JSON.parse(fs.readFileSync(path.join(directory, 'exported', task.table + '.json'), 'utf8'));
    const result = JSON.stringify(actual, null, 2) + (before.endsWith('\n') ? '\n' : '');
    const text = before.includes('\r\n') ? result.replaceAll('\n', '\r\n') : result;
    fs.writeFileSync(`assets/res/gameConfig/${task.table}.json`, text, 'utf8');
    fs.writeFileSync(`配置表_程序/gameConfig/${task.table}.json`, text, 'utf8');
}
console.log('六份源表、正式导表结果和两份运行配置已同步，仅修改计划内数值与描述');



