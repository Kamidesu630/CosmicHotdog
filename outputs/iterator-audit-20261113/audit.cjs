'use strict';
/** 项目本地编译器、文件读取和路径解析 */
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
/** 项目根目录及正式类型检查配置 */
const root = path.resolve(__dirname, '../..');
const configPath = path.join(root, 'tsconfig.typecheck.json');
const config = ts.readConfigFile(configPath, ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root);
/** 包含业务源码类型信息的编译程序 */
const program = ts.createProgram(parsed.fileNames, parsed.options);
const checker = program.getTypeChecker();
/** 本次检查结果，数组展开与非数组展开分别标记 */
const result = { files: 0, spreads: [], applyCalls: [], iterableBindings: [], forOf: [] };
/** 当前业务源文件 */
for (const source of program.getSourceFiles()) {
    if (source.isDeclarationFile || !path.resolve(source.fileName).startsWith(path.join(root, 'assets') + path.sep)) continue;
    result.files++;
    /** 将源码位置和精确类型整理为检查记录 */
    function record(node, expression) {
        /** 当前表达式的源码位置与类型 */
        const position = source.getLineAndCharacterOfPosition(node.getStart(source));
        const type = checker.getTypeAtLocation(expression);
        return { file: path.relative(root, source.fileName), line: position.line + 1,
            expression: expression.getText(source), type: checker.typeToString(type),
            array: checker.isArrayType(type) || checker.isTupleType(type) };
    }
    /** 遍历展开参数、迭代器解构和直接apply调用 */
    function visit(node) {
        if (ts.isSpreadElement(node)) result.spreads.push(record(node, node.expression));
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            && node.expression.name.text === 'apply' && node.arguments.length >= 2) {
            result.applyCalls.push(record(node, node.arguments[1]));
        }
        if (ts.isVariableDeclaration(node) && ts.isArrayBindingPattern(node.name) && node.initializer) {
            /** 当前被解构的表达式类型 */
            const item = record(node, node.initializer);
            if (!item.array) result.iterableBindings.push(item);
        }
        if (ts.isForOfStatement(node)) result.forOf.push(record(node, node.expression));
        ts.forEachChild(node, visit);
    }
    visit(source);
}
fs.writeFileSync(path.join(__dirname, 'source-audit.json'), JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ files: result.files, spreadCount: result.spreads.length,
    nonArraySpreads: result.spreads.filter(item => !item.array), applyCalls: result.applyCalls,
    iterableBindings: result.iterableBindings, nonArrayForOf: result.forOf.filter(item => !item.array) }, null, 2));
