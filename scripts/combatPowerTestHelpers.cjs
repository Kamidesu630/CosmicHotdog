/** 项目锁定的编译器 */
const ts = require('typescript');
/** 源码读取 */
const fs = require('node:fs');
/** 模块路径解析 */
const path = require('node:path');
/** 纯模块缓存 */
const modules = new Map();

/** 转译并加载纯模块，仅替换明确提供的应用入口 */
function loadSource(relativePath, app) {
    /** 源码绝对路径 */
    const sourcePath = path.resolve(__dirname, '..', relativePath);
    if (app === undefined && modules.has(sourcePath)) return modules.get(sourcePath);
    /** 当前转译模块 */
    const container = { exports: {} };
    /** 可执行源码 */
    const compiled = ts.transpileModule(fs.readFileSync(sourcePath, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    }).outputText;
    new Function('require', 'exports', 'module', compiled)((name) => {
        if (name.endsWith('/app')) return { default: app };
        if (name.startsWith('.')) return loadSource(path.relative(path.resolve(__dirname, '..'), path.resolve(path.dirname(sourcePath), name + '.ts')), app);
        throw new Error(`纯数据测试出现未声明依赖: ${name}`);
    }, container.exports, container);
    if (app === undefined) modules.set(sourcePath, container.exports);
    return container.exports;
}

/** 正式配置读取 */
function readConfig(name) {
    return JSON.parse(fs.readFileSync(path.resolve(__dirname, '../assets/res/gameConfig', name + '.json'), 'utf8'));
}
/** 正式权重和统一评分函数 */
const { buildCombatPowerWeights, calculateCombatPower } = loadSource('assets/script/model/combatPowerCalculator.ts');
/** 启动校验后的权重索引 */
const weights = buildCombatPowerWeights(readConfig('combatPowerWeightData'));
module.exports = { loadSource, readConfig, buildCombatPowerWeights, calculateCombatPower,
    calculatePower: attributes => calculateCombatPower(attributes, weights), weights };
