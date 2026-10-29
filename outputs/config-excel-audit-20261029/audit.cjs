'use strict';
/** 文件、路径、哈希与精确比较工具 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
/** 本次只读校验目录及项目根目录 */
const output = __dirname;
const root = path.resolve(output, '../..');
/** 配置来源目录 */
const source = path.join(root, '配置表_程序');
const runtimeDir = path.join(root, 'assets/res/gameConfig');
const exportedDir = path.join(source, 'gameConfig');
/** 递归读取真实文件，不进入目录链接 */
function walk(directory) {
    return fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => entry.isDirectory()
        ? walk(path.join(directory, entry.name)) : entry.isFile() ? [path.join(directory, entry.name)] : []);
}
/** 比较对象字段，数组顺序保留语义 */
function differences(expected, actual, field = '') {
    if (isDeepStrictEqual(expected, actual)) return [];
    if (expected !== null && actual !== null && typeof expected === 'object' && typeof actual === 'object'
        && Array.isArray(expected) === Array.isArray(actual)) {
        return [...new Set([...Object.keys(expected), ...Object.keys(actual)])].flatMap(key =>
            differences(expected[key], actual[key], field ? `${field}.${key}` : key));
    }
    return [{ field, excel: expected === undefined ? { missing: true } : expected,
        actual: actual === undefined ? { missing: true } : actual }];
}
/** 仅比较Excel正本和两份配置，不纳入办公软件锁文件 */
const excelFiles = walk(source).filter(file => file.endsWith('.xlsx') && !path.basename(file).startsWith('~$')).sort();
const runtimeFiles = walk(runtimeDir).filter(file => file.endsWith('.json'));
const exportedFiles = walk(exportedDir).filter(file => file.endsWith('.json'));
/** 原文件指纹确保正式导表仅输出临时目录 */
const originalFiles = [...excelFiles, ...runtimeFiles, ...exportedFiles];
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const beforeHashes = new Map(originalFiles.map(file => [file, hash(file)]));
/** 导表原始日志、异常和每张表的来源 */
const logs = [];
const errors = [];
const origins = new Map();
const originalLog = console.log;
const originalError = console.error;
console.log = (...args) => logs.push(args.map(value => typeof value === 'string' ? value : JSON.stringify(value)).join(' '));
console.error = (...args) => logs.push(args.map(String).join(' '));
globalThis.Editor = { Dialog: { info() {}, warn: message => { throw Error(message); },
    error: (title, message) => { throw Error(`${title}: ${message}`); } } };
/** 使用与编辑器一致的正式导表入口 */
const converter = require(path.join(root, 'extensions/excel-to-json-plugin/dist/main.cjs'));
for (let index = 0; index < excelFiles.length; index++) {
    /** 单独输出以发现不同Excel中重名的工作表 */
    const directory = path.join(output, 'generated', String(index).padStart(3, '0'));
    fs.mkdirSync(directory, { recursive: true });
    try {
        converter.methods['convert-files']({ files: [excelFiles[index]], outputPath: directory, generateTypes: false });
    } catch (error) {
        errors.push({ source: path.relative(root, excelFiles[index]), error: error.message });
    }
    for (const name of fs.readdirSync(directory).filter(name => name.endsWith('.json'))) {
        /** 正式转换结果及来源 */
        const entry = { source: path.relative(root, excelFiles[index]),
            data: JSON.parse(fs.readFileSync(path.join(directory, name), 'utf8')) };
        if (!origins.has(name)) origins.set(name, []);
        origins.get(name).push(entry);
    }
}
console.log = originalLog;
console.error = originalError;
/** Excel导出、程序侧JSON及运行JSON的三方比较 */
const tables = [];
for (const name of [...new Set([...origins.keys(), ...runtimeFiles.map(file => path.basename(file)),
    ...exportedFiles.map(file => path.basename(file))])].sort()) {
    const excel = origins.get(name) || [];
    const runtimePath = path.join(runtimeDir, name);
    const exportedPath = path.join(exportedDir, name);
    const runtime = fs.existsSync(runtimePath) ? JSON.parse(fs.readFileSync(runtimePath, 'utf8')) : undefined;
    const exported = fs.existsSync(exportedPath) ? JSON.parse(fs.readFileSync(exportedPath, 'utf8')) : undefined;
    tables.push({ name, sources: excel.map(entry => entry.source), runtimeExists: runtime !== undefined,
        exportedExists: exported !== undefined,
        duplicateExcelConflict: excel.length > 1 && excel.some(entry => !isDeepStrictEqual(entry.data, excel[0].data)),
        excelToRuntime: excel.map(entry => ({ source: entry.source, differences: differences(entry.data, runtime) })),
        excelToExported: excel.map(entry => ({ source: entry.source, differences: differences(entry.data, exported) })),
        exportedToRuntime: differences(exported, runtime) });
}
/** 读取当前加载器中登记的配置，包括动态生成的200关波次 */
const loader = fs.readFileSync(path.join(root, 'assets/script/cfg/dataConfig.ts'), 'utf8');
const block = loader.match(/const REMOTE_CONFIG_TABLE_NAME_LIST = \[([\s\S]*?)\] as const;/)[1];
const loadedTables = [...block.matchAll(/'([^']+)'/g)].map(match => match[1] + '.json');
if (block.includes('length: 200')) for (let level = 1; level <= 200; level++) loadedTables.push(`spawnWaveData${level}.json`);
/** 完成后复核原始文件完全未变 */
const modifiedFiles = originalFiles.filter(file => beforeHashes.get(file) !== hash(file)).map(file => path.relative(root, file));
const report = { excelCount: excelFiles.length, generatedTableCount: origins.size, runtimeTableCount: runtimeFiles.length,
    exportedTableCount: exportedFiles.length, loadedTableCount: new Set(loadedTables).size,
    localConfigEnabled: /const USE_LOCAL_GAME_CONFIG = true/.test(loader), errors, modifiedFiles,
    missingLoadedRuntimeTables: loadedTables.filter(name => !fs.existsSync(path.join(runtimeDir, name))), tables };
fs.writeFileSync(path.join(output, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
fs.writeFileSync(path.join(output, 'export.log'), logs.join('\n'), 'utf8');
/** 控制台只输出差异概览，完整字段保存在报告中 */
console.log(JSON.stringify({ ...report, tables: undefined, excelMismatch: tables.filter(table => table.excelToRuntime.some(entry => entry.differences.length))
    .map(table => ({ name: table.name, count: table.excelToRuntime.reduce((count, entry) => count + entry.differences.length, 0),
        samples: table.excelToRuntime.flatMap(entry => entry.differences).slice(0, 5) })),
    sourceRuntimeMismatch: tables.filter(table => table.exportedToRuntime.length).map(table => ({ name: table.name, count: table.exportedToRuntime.length })),
    withoutExcel: tables.filter(table => table.runtimeExists && table.sources.length === 0).map(table => table.name),
    duplicateExcel: tables.filter(table => table.sources.length > 1).map(table => ({ name: table.name, sources: table.sources, conflict: table.duplicateExcelConflict })) }, null, 2));
