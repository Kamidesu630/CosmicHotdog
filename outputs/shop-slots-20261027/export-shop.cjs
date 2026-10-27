/** 文件及路径操作。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
/** 项目根目录及本次正式导表输出。 */
const root = path.resolve(__dirname, '../..');
const output = path.join(__dirname, 'generated-json');
fs.mkdirSync(output, { recursive: true });
/** 复用项目导表器，保留数字精度、布尔及自定义KEY字段解释。 */
globalThis.Editor = { Dialog: { info() {}, error(title, message) { throw new Error(`${title}: ${message}`); } } };
const converter = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
converter.methods['convert-files']({ files: [path.join(root, '配置表_程序/商店表.xlsx')], outputPath: output, generateTypes: false });
/** 仅同步本次修改的两张正式配置。 */
for (const name of ['dailyShopSlotData', 'shopGoodsPoolData']) {
    const generated = path.join(output, `${name}.json`);
    for (const base of ['assets/res/gameConfig', '配置表_程序/gameConfig']) {
        fs.copyFileSync(generated, path.join(root, base, `${name}.json`));
        assert.deepEqual(JSON.parse(fs.readFileSync(generated, 'utf8')), JSON.parse(fs.readFileSync(path.join(root, base, `${name}.json`), 'utf8')));
    }
}
console.log('商店Excel正式导表及两份JSON同步完成。');
