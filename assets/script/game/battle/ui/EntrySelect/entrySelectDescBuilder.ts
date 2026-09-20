import app from '../../../../app';
import { EntryLevelRuntime } from '../../../../cfg/entryRuntimeData';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { readSkillRuntimeString } from '../../../../cfg/skillRuntimeData';
import { WeaponEntryCandidate } from './entrySelectTypes';

/** 词条描述构建器 */
export class EntrySelectDescBuilder {
    /** 构建效果名称文本 */
    public static buildEffectNameText(effectList: EffectRuntime[]) {
        /** 效果名称列表 */
        const effectNameList: string[] = [];
        for (let i = 0; i < effectList.length; i++) {
            effectNameList.push(effectList[i].name);
        }
        return effectNameList.join('\n');
    }

    /** 构建当前等级属性词条描述 */
    public static buildStatsDescription(entryLevelRuntime: EntryLevelRuntime) {
        /** 替换数值后的描述 */
        const description = entryLevelRuntime.desc.replace(/\{value\}/g, String(entryLevelRuntime.effectValue));
        return this.highlightDescriptionNumbers(description);
    }

    /** 构建当前等级武器词条描述 */
    public static buildWeaponDescription(weaponEntryCandidate: WeaponEntryCandidate) {
        /** 当前等级配置 */
        const entryLevelRuntime = weaponEntryCandidate.weaponEntryLevelRuntime;
        if (!entryLevelRuntime.isAdvance) {
            if (entryLevelRuntime.desc.indexOf('{value}') >= 0) {
                throw new Error(`[EntrySelectDescBuilder] 武器词条描述缺少占位符数值: entryId=${entryLevelRuntime.entryId}, level=${entryLevelRuntime.level}`);
            }
            return this.highlightDescriptionNumbers(entryLevelRuntime.desc);
        }
        /** 进化词条沿用技能配置中的说明 */
        const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(entryLevelRuntime.skillId);
        return this.highlightDescriptionNumbers(readSkillRuntimeString(skillRuntimeConfig, 'desc'));
    }

    /** 包装词条说明富文本样式 */
    public static wrapWeaponDescRichText(content: string) {
        return `<b><outline color=#000000 width=2><color=#FFFFFF>${content}</color></outline></b>`;
    }

    /** 将描述中的数值标为词条强调色 */
    private static highlightDescriptionNumbers(description: string) {
        return description.replace(/\d+(?:\.\d+)?/g, '<color=#FFE000>$&</color>');
    }
}
