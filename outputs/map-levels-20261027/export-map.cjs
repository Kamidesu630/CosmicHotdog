/** 文件、路径与配置核验。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 项目根目录及正式导表输出位置。 */
const root = path.resolve(__dirname, '../..');
const output = path.join(__dirname, 'generated-json');
fs.mkdirSync(output, { recursive: true });
/** 复用正式导表器，不另行解释Excel字段类型与公式缓存。 */
globalThis.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
const converter = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
converter.methods['convert-files']({ files: [path.join(root, '配置表_程序/地图关卡表2.xlsx')], outputPath: output, generateTypes: false });
/** 编号检查通过后，仅同步本次修改的地图配置。 */
const generated = path.join(output, 'mapData.json');
const table = JSON.parse(fs.readFileSync(generated, 'utf8'));
assert.equal(Object.keys(table).length, 200);
for (const [id, row] of Object.entries(table)) {
    assert.equal(row.bigLevel, 1);
    assert.equal(row.smallLevel, Number(id));
    assert.equal(row.levelName, `${row.bigLevel}-${row.smallLevel}`);
}
for (const base of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
    fs.copyFileSync(generated, path.join(root, base, 'mapData.json'));
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, base, 'mapData.json'), 'utf8')), table);
}
console.log('200个森林关卡均属第1大关，编号及两份JSON同步通过。');
