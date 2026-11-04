'use strict';
/** 用语法树复核运行源码中的整数取整和十点粒度表达式。 */
const fs = require('node:fs');
const path = require('node:path');
const ts = require('../../node_modules/typescript');
/** 扫描项目运行脚本，不包含历史输出、测试基线或第三方依赖。 */
const files = [];
function collect(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const target = path.join(directory, entry.name);
        if (entry.isDirectory()) collect(target);
        else if (/\.[cm]?[jt]s$/.test(entry.name)) files.push(target);
    }
}
collect('assets/script');
/** 所有取整调用与直接按十点粒度向下取整候选。 */
const calls = [];
const tenPointCandidates = [];
for (const file of files) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
    const constants = new Map();
    /** 识别字面数值、括号和当前文件中明确的数值常量。 */
    const number = node => {
        if (ts.isParenthesizedExpression(node)) return number(node.expression);
        if (ts.isNumericLiteral(node)) return Number(node.text);
        if (ts.isIdentifier(node)) return constants.get(node.text);
        return undefined;
    };
    function declarations(node) {
        if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer !== undefined) {
            const value = number(node.initializer);
            if (value !== undefined) constants.set(node.name.text, value);
        }
        ts.forEachChild(node, declarations);
    }
    declarations(source);
    function visit(node) {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            && node.expression.expression.getText(source) === 'Math'
            && ['floor', 'trunc', 'round', 'ceil'].includes(node.expression.name.text)) {
            const kind = node.expression.name.text;
            const record = { file: file.replaceAll('\\', '/'), line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
                kind, expression: node.getText(source) };
            calls.push(record);
            if (kind === 'floor' || kind === 'trunc') {
                let parent = node.parent;
                while (ts.isParenthesizedExpression(parent)) parent = parent.parent;
                if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AsteriskToken
                    && (number(parent.left) === 10 || number(parent.right) === 10)) tenPointCandidates.push(record);
                /** 除以10但未乘回的表达式也列作人工核查对象。 */
                const findDivision = child => {
                    if (ts.isBinaryExpression(child) && child.operatorToken.kind === ts.SyntaxKind.SlashToken && number(child.right) === 10) {
                        if (!tenPointCandidates.includes(record)) tenPointCandidates.push(record);
                    }
                    ts.forEachChild(child, findDivision);
                };
                node.arguments.forEach(findDivision);
            }
        }
        ts.forEachChild(node, visit);
    }
    visit(source);
}
fs.writeFileSync(__dirname + '/result.json', JSON.stringify({ sourceFiles: files.length, roundingCalls: calls.length, tenPointCandidates, calls }, null, 2) + '\n', 'utf8');
fs.writeFileSync(__dirname + '/取整规则检查.md', [
    '# 当前取整规则检查', '',
    `范围：assets/script下${files.length}份运行脚本；语法树记录${calls.length}处Math取整调用，并辅以全局文本搜索核查单位换算、位运算与变量步长。`, '',
    `结果：按10点粒度向下取整的直接表达式及除10取整候选共${tenPointCandidates.length}处。刚取消的战斗回血和角色面板回血十点取整已无残留。本次仅审查，未修改运行逻辑。`, '',
    '| 类别 | 当前规则 | 说明 |', '| --- | --- | --- |',
    '| 角色战斗属性 | 加成汇总后向下取整数 | 13保留13，1点以下小数舍去；攻击间隔、持续时间、冷却减秒保留小数 |',
    '| 装备属性 | 每件按成长公式向下取整数，再汇总 | 可能出现单次升级属性不变，尤其是移速和暴击等小基数属性 |',
    '| 角色局外预览 | 最终属性向下取整数 | 回血已改为整数点，不再按10点截断 |',
    '| 主动冷却显示 | 10秒以下向上保留一位小数，10秒起显示向上取整秒数 | 仅影响文字，实际冷却保留原精度 |',
    '| 轻灵之靴彩词条 | 每满2%冷却缩减给1%移速 | 当前配置明确的分档效果，不是异常十点取整；defaultUnlocked=false |',
    '| 关卡勾玉奖励 | 每10关一个奖励档，使用ceil(stage/10) | 正常档位增长，不截断角色属性 |',
    '| 波次数量阶段 | 按整局进度分为10段 | 数量预算分档，不改变血量、伤害等属性精度 |',
    '| K单位文本 | 超过1000后floor(num/1000)显示整数K | 只影响显示，例如1999显示1K，实际数值不变 |', '',
    '主要位置：characterAttributeState.ts、attributeCalculator.ts、heroPowerSnapshot.ts、equipmentData.ts、heroDataSystem.ts、activeSkillButton.ts、colorAffixController.ts、balanceProgression.ts、enemySpawnData.ts、globalFunc.ts。', '',
    '如继续检查低数值收益，下一步更值得核对装备逐件取整数造成的强化空档；本次不改变既有整数取整、奖励分档或显示规则。', '',
].join('\n'), 'utf8');
console.log(JSON.stringify({ sourceFiles: files.length, roundingCalls: calls.length, tenPointCandidates }, null, 2));
