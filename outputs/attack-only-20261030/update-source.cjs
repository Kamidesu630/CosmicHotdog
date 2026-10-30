/** 本次移除属性转伤的源码与配置同步脚本。 */
const fs = require('node:fs');
/** 对指定文件应用最小文本修改，保留原换行。 */
function edit(file, update) {
    /** 原文件文本与换行样式。 */
    const original = fs.readFileSync(file, 'utf8');
    const newline = original.includes('\r\n') ? '\r\n' : '\n';
    const result = update(original.replaceAll('\r\n', '\n'));
    if (result === original.replaceAll('\r\n', '\n')) throw new Error(`文件未修改：${file}`);
    fs.writeFileSync(file, result.replaceAll('\n', newline), 'utf8');
}
/** 技能源码目录。 */
const root = 'assets/script/game/battle/systems/battleSkillSystem/skill/';
for (const name of ['boomerang', 'iceArmor', 'orbitalCannon']) {
    edit(root + name + '.ts', text => {
        text = text.replace("import { hasSkillRuntimeAffectedEntryId } from '../../../../../cfg/skillRuntimeData';\n", '');
        if (name === 'boomerang') {
            return text.replace(/\/\*\* 移动速度词条编号 \*\/[\s\S]*?\n\n/, '')
                .replace(/    \/\*\* 移动速度转伤比例 \*\/[\s\S]*?\n\n/, '')
                .replace('主弹与散射弹共享本次施法的攻击及移速转伤', '主弹与散射弹共享本次施法的攻击快照')
                .replace(/        const specialDamage = this.buildMoveSpeedBonusDamage[^\n]*\n/, '')
                .replace('damagePercent, specialDamage)', 'damagePercent)')
                .replace(/    \/\*\* 按最终移动速度构建额外伤害 \*\/[\s\S]*?(?=    \/\*\* 构建效果上下文)/, '');
        }
        if (name === 'iceArmor') {
            return text.replace(/\/\*\* 护甲词条编号 \*\/[\s\S]*?(?=\/\*\* 冰甲技能脚本)/, '')
                .replace(/    \/\*\* 护甲词条伤害折算比例 \*\/[\s\S]*?(?=    \/\*\* 普通替身符)/, '')
                .replace('锁定攻击、转伤及几何', '锁定攻击及几何')
                .replace(/        let specialDamage = 0;[\s\S]*?        return attributeStats.buildSkillDamageEffect\(skillRuntimeConfig, baseDamage, specialDamage\);/, '        return attributeStats.buildSkillDamageEffect(skillRuntimeConfig, baseDamage);')
                .replace(/    \/\*\* 构建指定最终属性折算出的额外伤害 \*\/[\s\S]*?(?=    \/\*\* 读取施法者世界坐标)/, '');
        }
        return text.replace("import { HeroStats } from '../../../../entity/hero/heroStats';\n", '')
            .replace(/\/\*\* 经验词条编号 \*\/[\s\S]*?\n\n/, '')
            .replace(/    \/\*\* 累计经验转伤害比例 \*\/[\s\S]*?\n\n/, '')
            .replace('        const heroStats = this.getHeroStats(skillSource);\n', '')
            .replace('this.buildDamageEffectList(skillSource, attributeStats, heroStats)', 'this.buildDamageEffectList(skillSource, attributeStats)')
            .replace('attributeStats: BattleAttributeStats, heroStats: HeroStats)', 'attributeStats: BattleAttributeStats)')
            .replace('经验转伤锁定在本次施法，普通怪秒杀仍使用独立路径', '攻击伤害锁定在本次施法，普通怪秒杀仍使用独立路径')
            .replace(/        const specialDamage = this.buildExperienceBonusDamage[^\n]*\n/, '')
            .replace('damagePercent, specialDamage)', 'damagePercent)')
            .replace(/    \/\*\* 构建累计经验带来的额外伤害 \*\/[\s\S]*?(?=    \/\*\* 构建最终冷却)/, '')
            .replace(/    \/\*\* 获取英雄数值脚本 \*\/[\s\S]*?(?=    \/\*\* 读取施法者世界坐标)/, '');
    });
}
edit('assets/script/game/battle/systems/battleEffectSystem/battleEffect.ts', text => text.replace('攻击系数、转伤及技能增伤只计算一次', '攻击系数及技能增伤只计算一次'));
/** 各技能已废弃的额外转伤字段和词条。 */
const removals = { boomerang: { fields: ['moveSpeedToDamageRatio'], entries: [105] },
    orbitalCannon: { fields: ['experienceBonusDamageRatio'], entries: [110] },
    iceArmor: { fields: ['armorEntryDamageScale', 'maxHpEntryDamageScale'], entries: [102, 104] } };
for (const [name, removal] of Object.entries(removals)) {
    edit(`assets/res/gameConfig/${name}.json`, text => {
        /** 保持配置缩进，仅去掉失效字段与词条。 */
        const rows = JSON.parse(text);
        for (const row of Object.values(rows)) {
            for (const field of removal.fields) delete row[field];
            row.entryIdList = row.entryIdList.filter(id => !removal.entries.includes(id));
        }
        return JSON.stringify(rows, null, 2) + (text.endsWith('\n') ? '\n' : '');
    });
}
edit('scripts/balanceV1.cjs', text => text.replace(/        \/\*\* 血滴子的真实移速转伤[^\n]*\n        const specialDamage = [^\n]*\n/, '').replace('attack: state.get(\'attack\'), specialDamage,', 'attack: state.get(\'attack\'),'));
console.log('源码、运行配置及离线验算模型已同步');
