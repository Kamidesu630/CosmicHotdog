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
        const description = this.resolveDescriptionValues(
            entryLevelRuntime.desc, { value: entryLevelRuntime.effectValue }, entryLevelRuntime.level, entryLevelRuntime.entryId,
        );
        return this.highlightDescriptionNumbers(description);
    }

    /** 构建当前等级武器词条描述 */
    public static buildWeaponDescription(weaponEntryCandidate: WeaponEntryCandidate) {
        /** 当前等级配置 */
        const entryLevelRuntime = weaponEntryCandidate.weaponEntryLevelRuntime;
        if (!entryLevelRuntime.isAdvance) {
            /** 升级差值读取前一级的完整配置行 */
            const previousConfig = entryLevelRuntime.level > 1
                ? app.skillRuntimeData.getSkillRuntimeConfig(entryLevelRuntime.skillId, entryLevelRuntime.level - 1, app.combatData.isEndlessMode)
                : app.skillRuntimeData.getSkillRuntimeConfig(entryLevelRuntime.skillId, 1);
            /** 与实际施放共用当前等级的技能配置 */
            const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(entryLevelRuntime.skillId, entryLevelRuntime.level, app.combatData.isEndlessMode);
            return this.highlightDescriptionNumbers(this.resolveDescriptionValues(
                entryLevelRuntime.desc, skillRuntimeConfig, entryLevelRuntime.level, entryLevelRuntime.entryId, previousConfig,
            ));
        }
        /** 进化词条沿用技能配置中的说明 */
        const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(entryLevelRuntime.skillId);
        return this.highlightDescriptionNumbers(readSkillRuntimeString(skillRuntimeConfig, 'desc'));
    }

    /** 占位符读取当前配置，升级差值比较前一级配置行 */
    private static resolveDescriptionValues(description: string, config: Record<string, unknown>, level: number, entryId: number,
        previousConfig: Record<string, unknown> = config) {
        return description.replace(/\{([^{}]+)\}/g, (placeholder: string, expression: string) => {
            /** 字段名及可选的比例转百分数格式 */
            const match = /^([a-zA-Z]\w*(?:\*[a-zA-Z]\w*)*)(?::(percent|delta|changePercent|reducePercent))?$/.exec(expression);
            if (match === null) {
                throw new Error(`[EntrySelectDescBuilder] 描述占位符格式非法: entryId=${entryId}, level=${level}, placeholder=${placeholder}`);
            }
            /** 乘积用于每波数量与波数，避免另配一份总发数 */
            const fields = match[1].split('*');
            /** 当前等级与上一等级均读取实际配置 */
            const readValue = (sourceConfig: Record<string, unknown>, targetLevel: number) => fields.reduce((product, field) => {
                /** 单值共用，等级数组沿用末项延续规则 */
                const rawValue = sourceConfig[field];
                const value = Array.isArray(rawValue) ? rawValue[Math.min(targetLevel - 1, rawValue.length - 1)] : rawValue;
                if (typeof value !== 'number' || !Number.isFinite(value)) {
                    throw new Error(`[EntrySelectDescBuilder] 描述数值字段不存在或非法: entryId=${entryId}, level=${level}, placeholder=${placeholder}`);
                }
                return product * value;
            }, 1);
            /** 当前基础值与需要展示的数值 */
            const currentValue = readValue(config, level);
            let displayValue = currentValue;
            if (match[2] === 'percent') displayValue *= 100;
            else if (match[2] !== undefined) {
                if (level <= 1) throw new Error(`[EntrySelectDescBuilder] 一级描述不能计算升级差值: entryId=${entryId}`);
                /** 前一级基础值，升级比例不另行配置 */
                const previousValue = readValue(previousConfig, level - 1);
                displayValue = currentValue - previousValue;
                if (match[2] !== 'delta') {
                    if (previousValue === 0) throw new Error(`[EntrySelectDescBuilder] 升级比例基数不能为零: entryId=${entryId}, placeholder=${placeholder}`);
                    displayValue = displayValue / previousValue * (match[2] === 'reducePercent' ? -100 : 100);
                }
            }
            if (!Number.isFinite(displayValue)) throw new Error(`[EntrySelectDescBuilder] 描述计算结果非法: entryId=${entryId}, placeholder=${placeholder}`);
            return String(Number(displayValue.toFixed(4)));
        });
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
