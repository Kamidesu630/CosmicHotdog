'use strict';
/** 行为断言。 */
const assert = require('node:assert/strict');
/** 命名测试。 */
const { test } = require('node:test');
/** 冻结的配置、源码与输出基线。 */
const fixture = require('./fixtures/phase0LegacyBaseline.json');
/** 当前源码重新采集。 */
const { collectBaseline } = require('./phase0Baseline.cjs');
/** 正式源码读取。 */
const fs = require('node:fs');
/** 项目相对路径。 */
const path = require('node:path');
/** 源码语法检查。 */
const ts = require('typescript');
/** 项目根目录。 */
const { root } = require('./phase0TestHelpers.cjs');

test('26技能配置、迁移前源码归档及所有旧等级输出与冻结历史基线一致', () => {
    assert.deepEqual(collectBaseline(), fixture);
});

test('历史伤害基线不重录；正式入口已接施法快照，独立模块无引擎/应用依赖', () => {
    for (const file of Object.keys(fixture.sourceHashes)) {
        /** 正式源文件。 */
        const text = fs.readFileSync(path.resolve(root, file), 'utf8');
        assert.doesNotMatch(text, /phase0Damage|phase0SkillMigration/);
        if (!file.endsWith('/heroStats.ts') && !file.endsWith('/battleAttributeStats.ts')) {
            assert.doesNotMatch(text, /attributeRuntime|attributeCalculator|characterAttributeState/);
        }
    }
    for (const directory of ['attribute', 'damage']) {
        for (const file of fs.readdirSync(path.resolve(root, 'assets/script/game/battle', directory)).filter(file => file.endsWith('.ts'))) {
            /** 新增独立源码。 */
            const text = fs.readFileSync(path.resolve(root, 'assets/script/game/battle', directory, file), 'utf8');
            /** 分析可执行语法而非注释中的字符。 */
            const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
            /** 禁止可选链和引擎依赖。 */
            function visit(node) {
                assert.equal(ts.isPropertyAccessChain(node) || ts.isElementAccessChain(node) || ts.isCallChain(node), false);
                if (ts.isImportDeclaration(node)) assert.ok(node.moduleSpecifier.text.startsWith('.'));
                ts.forEachChild(node, visit);
            }
            visit(ast);
        }
    }
});
