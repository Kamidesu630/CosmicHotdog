'use strict';
/** 核对两份源表的改动范围，并使用项目正式导表函数验证JSON。 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('../../node_modules/typescript');
const XLSX = require('../../extensions/excel-to-json-plugin/node_modules/xlsx');
/** 只处理普通火弓及其升级说明，进化页签全部保留。 */
const directory = __dirname;
const changes = require('./changes.json');
const jobs = [['1005_辟邪剑.xlsx','orbitSword','配置表_程序/技能系统/玩家技能/1005_辟邪剑.xlsx'], ['1007_火弓.xlsx','fireBow','配置表_程序/技能系统/玩家技能/1007_火弓.xlsx'], ['1001_咒灵力.xlsx','rocketStorm','配置表_程序/技能系统/玩家技能/1001_咒灵力.xlsx']];
const manifest = [];
/** 正式导出转换器；只替换文件库与编辑器日志边界。 */
const compiled = ts.transpileModule(fs.readFileSync('extensions/excel-to-json-plugin/src/main.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const convert = new Function('require', 'exports', 'console', compiled + '\nreturn processExcelData;')(
    name => name === 'xlsx' ? XLSX : require(name), {}, { log() {}, error: console.error });
for (const [file, name, destination] of jobs) {
    /** 原始表、Artifact Tool编辑结果及每个允许变更的坐标。 */
    const original = XLSX.readFile(path.join(directory, 'backup', file), { cellStyles: true });
    const updated = XLSX.readFile(path.join(directory, file), { cellStyles: true });
    const rows = XLSX.utils.sheet_to_json(original.Sheets[name], { header: 1, defval: null });
    const allowed = new Map();
    for (const change of changes.filter(row => row.table === name)) {
        /** 用原表编号及字段定位，不依赖行号常量。 */
        const row = rows.findIndex((values, index) => index >= 3 && String(values[0]) === change.id);
        const column = rows[0].indexOf(change.field);
        const address = XLSX.utils.encode_cell({ r: row, c: column });
        const value = Array.isArray(change.after) ? change.after[0] : change.after;
        assert.equal(updated.Sheets[name][address].v, value, address);
        allowed.set(address, value);
    }
    manifest.push({ file, cells: Object.fromEntries(allowed) });
    if (!process.argv.includes('--manifest')) {
        assert.deepEqual(updated.SheetNames, original.SheetNames);
        for (const sheetName of original.SheetNames) {
            /** 所有原有值、空白范围、公式及数字格式逐格保留。 */
            const beforeSheet = original.Sheets[sheetName];
            const afterSheet = updated.Sheets[sheetName];
            assert.equal(afterSheet['!ref'], beforeSheet['!ref']);
            for (const address of Object.keys(beforeSheet).filter(key => !key.startsWith('!'))) {
                const beforeCell = beforeSheet[address];
                const afterCell = afterSheet[address];
                assert.ok(afterCell !== undefined, '原有单元格被删除：' + sheetName + '/' + address);
                assert.deepEqual(afterCell.s, beforeCell.s);
                assert.equal(afterCell.f, beforeCell.f);
                assert.equal(afterCell.z, beforeCell.z);
                assert.equal(afterCell.v, sheetName === name && allowed.has(address) ? allowed.get(address) : beforeCell.v,
                    '超出范围的单元格改动：' + sheetName + '/' + address);
            }
        }
        /** 两份候选JSON都必须等于该源表的正式转换结果。 */
        const actual = convert(XLSX.utils.sheet_to_json(updated.Sheets[name], { raw: false }), updated.Sheets[name].A1.v);
        const candidate = require(`./candidate-${name}.json`);
        /** 分别保留运行和导出目录的已有值，避免覆盖无关的手动描述调整。 */
        const exportCandidate = structuredClone(require(`./backup/export-${name}.json`));
        const runtimeCandidate = structuredClone(require(`./backup/runtime-${name}.json`));
        for (const change of changes.filter(row => row.table === name)) {
            exportCandidate[change.id][change.field] = change.after;
            runtimeCandidate[change.id][change.field] = change.after;
        }
        assert.deepEqual(actual, exportCandidate, name);
        assert.deepEqual(candidate, runtimeCandidate, name);
        if (process.argv.includes('--install')) {
            /** 写回前确认业务文件没有被本轮之外的操作改动。 */
            assert.deepEqual(JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, '')), require(`./backup/runtime-${name}.json`));
            assert.deepEqual(JSON.parse(fs.readFileSync(`配置表_程序/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, '')), require(`./backup/export-${name}.json`));
            assert.deepEqual(fs.readFileSync(destination), fs.readFileSync(path.join(directory, 'backup', file)));
            fs.copyFileSync(path.join(directory, file), destination);
            /** 只写本轮两张配置表，不运行整个目录的导表。 */
            const json = JSON.stringify(actual, null, 2) + '\n';
            fs.writeFileSync(`assets/res/gameConfig/${name}.json`, JSON.stringify(candidate, null, 2) + '\n', 'utf8');
            fs.writeFileSync(`配置表_程序/gameConfig/${name}.json`, json, 'utf8');
        }
        if (process.argv.includes('--install') || process.argv.includes('--installed')) {
            assert.deepEqual(JSON.parse(fs.readFileSync(`assets/res/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, '')), candidate);
            assert.deepEqual(JSON.parse(fs.readFileSync(`配置表_程序/gameConfig/${name}.json`, 'utf8').replace(/^\uFEFF/, '')), exportCandidate);
        }
        console.log('源表、正式导出及变更范围检查通过：', name, allowed.size, '格');
    }
}
if (process.argv.includes('--manifest')) fs.writeFileSync(path.join(directory, 'preservation-cells.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');



