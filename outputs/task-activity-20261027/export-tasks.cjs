/** 文件、路径和配置断言。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 项目及本次导表目录。 */
const root = path.resolve(__dirname, '../..');
const output = path.join(__dirname, 'generated-json');
fs.mkdirSync(output, { recursive: true });
/** 现有正式导表器。 */
globalThis.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
const converter = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
converter.methods['convert-files']({ files: [path.join(root, '配置表_程序/任务表.xlsx')], outputPath: output, generateTypes: false });
/** 校验任务总量和门槛后，同步两份正式配置。 */
const tasks = JSON.parse(fs.readFileSync(path.join(output, 'taskData.json'), 'utf8'));
const rewards = JSON.parse(fs.readFileSync(path.join(output, 'taskActivityRewardData.json'), 'utf8'));
assert.equal(Object.values(tasks).filter(row => row.taskType === 'daily').reduce((sum, row) => sum + row.activityPoint, 0), 190);
assert.equal(Object.values(tasks).filter(row => row.taskType === 'weekly').reduce((sum, row) => sum + row.activityPoint, 0), 220);
for (const type of ['daily', 'weekly']) assert.deepEqual(Object.values(rewards).filter(row => row.activityType === type).map(row => row.requiredPoint), [20, 50, 80, 100, 120]);
for (const name of ['taskData', 'taskActivityRewardData']) {
    for (const base of ['assets/res/gameConfig', '配置表_程序/gameConfig']) fs.copyFileSync(path.join(output, `${name}.json`), path.join(root, base, `${name}.json`));
}
console.log('每日190点、每周220点及五档门槛核对通过，源表和两份JSON已同步。');
