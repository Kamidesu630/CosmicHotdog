'use strict';
/** 逐格检查源表并通过项目正式转换函数导出天赋配置。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('../../node_modules/typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 当前目录、原始配置与已经审阅的候选配置。 */
const directory = __dirname;
const original = JSON.parse(fs.readFileSync(path.join(directory, 'backup/runtime-talentData.json'), 'utf8'));
const candidate = JSON.parse(fs.readFileSync(path.join(directory, 'candidate.json'), 'utf8'));
const changes = JSON.parse(fs.readFileSync(path.join(directory, 'changes.json'), 'utf8'));
const changedLevels = new Set(changes.map(change => change.level));
/** 源表修改前后完整内容，空单元格保持同一读取口径。 */
const before = XLSX.readFile(path.join(directory, 'backup/天赋加点表.xlsx'), { cellStyles: true });
const after = XLSX.readFile(path.join(directory, '天赋加点表.xlsx'), { cellStyles: true });
assert.deepEqual(after.SheetNames, before.SheetNames);
let count = 0;
for (const name of before.SheetNames) {
    /** 当前工作表所有原始值和对应的修改后单元格。 */
    const sheet = before.Sheets[name];
    const values = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: null });
    assert.equal(after.Sheets[name]['!ref'], sheet['!ref']);
    for (let rowIndex = 0; rowIndex < values.length; rowIndex++) for (let column = 0; column < values[rowIndex].length; column++) {
        /** 本格坐标、前后单元格与允许改变的数值字段。 */
        const address = XLSX.utils.encode_cell({ r: rowIndex, c: column });
        const oldCell = sheet[address];
        const newCell = after.Sheets[name][address];
        const allowed = name === 'talentData' && rowIndex >= 3 && column === 3 && changedLevels.has(Number(values[rowIndex][1]));
        assert.deepEqual(newCell.s, oldCell.s, '单元格样式变化：' + address);
        assert.equal(newCell.f, oldCell.f, '单元格公式变化：' + address);
        assert.equal(newCell.z, oldCell.z, '数字格式变化：' + address);
        if (allowed) {
            assert.equal(newCell.v, candidate[values[rowIndex][1]].value);
            count++;
        } else assert.equal(newCell.v, values[rowIndex][column], '超出范围的单元格变化：' + address);
    }
}
assert.equal(count, 30);
/** 转译项目正式导表函数，原生引擎对话框不参与数值转换。 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(
    name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
const exported = convert(XLSX.utils.sheet_to_json(after.Sheets.talentData, { raw: false }), after.Sheets.talentData.A1.v);
assert.deepEqual(exported, candidate);
for (const [id, row] of Object.entries(original)) {
    /** 仅30级的value允许变化，价格、等级、类型和其余70级严格保留。 */
    const expected = { ...row, value: candidate[id].value };
    assert.deepEqual(candidate[id], expected);
    if (!changedLevels.has(row.level)) assert.deepEqual(candidate[id], row);
}
if (process.argv.includes('--install')) {
    /** 安装前核对运行表仍是本轮起点，避免覆盖期间发生的其他改动。 */
    const runtime = JSON.parse(fs.readFileSync('assets/res/gameConfig/talentData.json', 'utf8'));
    const currentExport = JSON.parse(fs.readFileSync('配置表_程序/gameConfig/talentData.json', 'utf8'));
    assert.deepEqual(runtime, original);
    assert.deepEqual(currentExport, JSON.parse(fs.readFileSync(path.join(directory, 'backup/export-talentData.json'), 'utf8')));
    fs.copyFileSync(path.join(directory, '天赋加点表.xlsx'), '配置表_程序/天赋加点表.xlsx');
    /** 两份JSON均由本次源表的正式导出结果生成，不运行全目录导表。 */
    const json = JSON.stringify(exported, null, 2) + '\n';
    fs.writeFileSync('assets/res/gameConfig/talentData.json', json, 'utf8');
    fs.writeFileSync('配置表_程序/gameConfig/talentData.json', json, 'utf8');
}
assert.deepEqual(JSON.parse(fs.readFileSync('assets/res/gameConfig/talentData.json', 'utf8')), candidate);
assert.deepEqual(JSON.parse(fs.readFileSync('配置表_程序/gameConfig/talentData.json', 'utf8')), candidate);
console.log('通过：30格数值调整，其他值、公式、数字格式和读取样式不变；源表正式导出、运行表和导表目录一致。');
