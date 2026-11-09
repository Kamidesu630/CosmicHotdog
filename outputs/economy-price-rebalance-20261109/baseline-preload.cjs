/** 使用改价前快照复现商城旧测试，区分既有夹具问题与本轮价格变化。 */
const fs = require('node:fs');
/** 项目文件路径。 */
const path = require('node:path');
/** 原始文件读取。 */
const read = fs.readFileSync;
/** 本轮修改前的文件映射。 */
const replacements = new Map([
    ...['equipmentData', 'talentData', 'gameRules'].map(name => [path.resolve(`assets/res/gameConfig/${name}.json`), path.join(__dirname, `runtime-${name}-before.json`)]),
    [path.resolve('assets/script/model/userModel.ts'), path.join(__dirname, 'userModel.ts.before')],
    [path.resolve('assets/script/game/battle/config/gameRulesConfig.ts'), path.join(__dirname, 'gameRulesConfig.ts.before')],
]);
fs.readFileSync = function (filename, ...args) {
    /** 仅重定向本轮改动的正式配置与源码。 */
    const key = typeof filename === 'string' ? path.resolve(filename) : filename;
    return read.call(this, replacements.has(key) ? replacements.get(key) : filename, ...args);
};
