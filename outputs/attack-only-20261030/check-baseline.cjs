/** 只在测试进程内读取修改前版本，不覆盖用户工作区。 */
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
/** 本次修改的文件清单，其他工作区改动照常读取。 */
const files = new Set([
    'assets/script/game/battle/damage/damageContracts.ts',
    'assets/script/game/entity/common/battleAttributeStats.ts',
    'assets/script/game/entity/hero/heroStats.ts',
    'assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts',
    ...['boomerang', 'iceArmor', 'orbitalCannon'].map(name => `assets/script/game/battle/systems/battleSkillSystem/skill/${name}.ts`),
    ...['boomerang', 'iceArmor', 'orbitalCannon'].map(name => `assets/res/gameConfig/${name}.json`),
    ...['phase2SkillAttribute.test', 'battleDamage.test', 'weaponEntryEffects.test', 'phase0TestHelpers'].map(name => `scripts/${name}.cjs`),
]);
/** 原始读取函数与修改前文本缓存。 */
const read = fs.readFileSync;
const cache = new Map();
fs.readFileSync = function(file, options) {
    /** 将绝对路径转换成版本库中的相对路径。 */
    const relative = typeof file === 'string' ? path.relative(process.cwd(), file).replaceAll('\\', '/') : '';
    if (!files.has(relative)) return read.apply(this, arguments);
    if (!cache.has(relative)) cache.set(relative, execFileSync('git', ['show', `HEAD:${relative}`]));
    /** 按调用方要求返回字符串或字节。 */
    const bytes = cache.get(relative);
    return typeof options === 'string' ? bytes.toString(options) : bytes;
};
