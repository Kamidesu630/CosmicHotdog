import app from '../../../../app';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { resolveLevelNumberValue } from '../../../../cfg/levelValueResolver';
import { readSkillRuntimeLevelNumberValue, readSkillRuntimeString } from '../../../../cfg/skillRuntimeData';
import { BattleSkillRuntimeConfig } from '../../systems/battleSkillSystem/skill/baseSkillConfig';
import { StatsEntryCandidate, WeaponEntryCandidate } from './entrySelectTypes';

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

    /** 构建效果数值文本 */
    public static buildEffectValueText(statsEntryCandidate: StatsEntryCandidate) {
        /** 当前等级效果列表 */
        let currentEffectList: EffectRuntime[] = [];
        if (statsEntryCandidate.currentLevel > 0) {
            /** 当前等级运行时数据 */
            const currentEntryLevelRuntime = statsEntryCandidate.entryRuntime.levelMap.get(statsEntryCandidate.currentLevel);
            currentEffectList = currentEntryLevelRuntime.effectList;
        }
        /** 效果数值列表 */
        const effectValueList: string[] = [];
        for (let i = 0; i < statsEntryCandidate.entryLevelRuntime.effectList.length; i++) {
            /** 当前等级效果 */
            const currentEffectRuntime = currentEffectList[i];
            /** 目标等级效果 */
            const nextEffectRuntime = statsEntryCandidate.entryLevelRuntime.effectList[i];
            /** 旧数值文本 */
            const currentValueText = this.buildSingleEffectValueText(currentEffectRuntime, nextEffectRuntime.effectKey);
            /** 新数值文本 */
            const nextValueText = this.buildSingleEffectValueText(nextEffectRuntime, nextEffectRuntime.effectKey);
            effectValueList.push(this.buildCompareRichText(currentValueText, nextValueText));
        }
        return effectValueList.join('\n');
    }

    /** 构建武器等级文本 */
    public static buildWeaponLevelText(weaponEntryCandidate: WeaponEntryCandidate) {
        /** 技能运行时配置 */
        const skillRuntimeConfig = app.skillRuntimeData.getSkillRuntimeConfig(weaponEntryCandidate.weaponEntryLevelRuntime.skillId);
        if (weaponEntryCandidate.currentLevel <= 0) {
            return this.buildWeaponUnlockDescText(skillRuntimeConfig, weaponEntryCandidate.nextLevel);
        }
        /** 技能对比条目列表 */
        const compareItemTextList = this.buildWeaponCompareItemTextList(
            skillRuntimeConfig,
            weaponEntryCandidate.currentLevel,
            weaponEntryCandidate.nextLevel,
        );
        if (compareItemTextList.length <= 0) {
            return this.buildCompareRichText(`Lv.${weaponEntryCandidate.currentLevel}`, `Lv.${weaponEntryCandidate.nextLevel}`);
        }

        /** 武器对比行文本列表 */
        const compareLineTextList: string[] = [];
        for (let i = 0; i < compareItemTextList.length; i++) {
            compareLineTextList.push(`<b>${compareItemTextList[i]}</b>`);
        }
        return compareLineTextList.join('\n');
    }

    /** 包装武器说明富文本样式 */
    public static wrapWeaponDescRichText(content: string) {
        return `<outline color=#000000 width=2><color=#FFFFFF>${content}</color></outline>`;
    }

    /** 构建新旧值对比富文本 */
    private static buildCompareRichText(currentValueText: string, nextValueText: string) {
        return `<b><outline color=#000000 width=2><color=#FFFFFF>${currentValueText} &gt; </color><color=#FFE000>${nextValueText}</color></outline></b>`;
    }

    /** 构建武器新解锁说明文本 */
    private static buildWeaponUnlockDescText(skillRuntimeConfig: BattleSkillRuntimeConfig, skillLevel: number) {
        /** 技能说明模板 */
        const descTemplate = readSkillRuntimeString(skillRuntimeConfig, 'desc');
        if (descTemplate.length <= 0) {
            return `<b>解锁 <color=#F35E18>Lv.${skillLevel}</color></b>`;
        }

        /** 说明变量映射 */
        const placeholderValueMap: Map<string, string> = new Map();
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'triggerValue', skillRuntimeConfig, this.resolveTriggerFieldName(skillRuntimeConfig), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'waveCount', skillRuntimeConfig, 'waveCountByLevel', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'duration', skillRuntimeConfig, this.resolveDurationFieldName(skillRuntimeConfig), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'projectileCount', skillRuntimeConfig, 'projectileCount', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'range', skillRuntimeConfig, 'searchRange', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'radius', skillRuntimeConfig, this.resolveRadiusFieldName(skillRuntimeConfig), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'length', skillRuntimeConfig, this.resolveLengthFieldName(skillRuntimeConfig), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'width', skillRuntimeConfig, this.resolveWidthFieldName(skillRuntimeConfig), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'angle', skillRuntimeConfig, 'angle', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'damage', skillRuntimeConfig, this.resolveDamageFieldName(skillRuntimeConfig), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'heal', skillRuntimeConfig, 'heal', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'jumpCount', skillRuntimeConfig, 'jumpCountByLevel', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'jumpRadius', skillRuntimeConfig, 'jumpRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'spawnRadius', skillRuntimeConfig, 'spawnRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'minRadius', skillRuntimeConfig, 'minRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'swordCount', skillRuntimeConfig, 'swordCountByLevel', skillLevel);

        /** 占位符键列表 */
        const placeholderKeyList = Array.from(placeholderValueMap.keys());
        /** 最终说明文本 */
        let finalDescText = descTemplate;
        for (let i = 0; i < placeholderKeyList.length; i++) {
            /** 当前占位符键 */
            const placeholderKey = placeholderKeyList[i];
            /** 当前占位符值 */
            const placeholderValue = placeholderValueMap.get(placeholderKey) as string;
            finalDescText = finalDescText.replace(new RegExp(`\\{${placeholderKey}\\}`, 'g'), placeholderValue);
        }
        return `<b>${finalDescText}</b>`;
    }

    /** 构建武器技能对比条目文本列表 */
    private static buildWeaponCompareItemTextList(skillRuntimeConfig: BattleSkillRuntimeConfig, currentLevel: number, nextLevel: number) {
        /** 对比条目文本列表 */
        const compareItemTextList: string[] = [];

        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '冷却', skillRuntimeConfig, this.resolveTriggerFieldName(skillRuntimeConfig), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '伤害', skillRuntimeConfig, this.resolveDamageFieldName(skillRuntimeConfig), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '飞弹', skillRuntimeConfig, 'projectileCount', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '波次', skillRuntimeConfig, 'waveCountByLevel', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '单波间隔', skillRuntimeConfig, 'projectileInterval', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '间隔', skillRuntimeConfig, 'waveInterval', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '持续', skillRuntimeConfig, this.resolveDurationFieldName(skillRuntimeConfig), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '范围', skillRuntimeConfig, 'searchRange', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '长度', skillRuntimeConfig, this.resolveLengthFieldName(skillRuntimeConfig), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '宽度', skillRuntimeConfig, this.resolveWidthFieldName(skillRuntimeConfig), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '半径', skillRuntimeConfig, this.resolveRadiusFieldName(skillRuntimeConfig), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '角度', skillRuntimeConfig, 'angle', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '弹射次数', skillRuntimeConfig, 'jumpCountByLevel', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '弹射半径', skillRuntimeConfig, 'jumpRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '出生半径', skillRuntimeConfig, 'spawnRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '最小半径', skillRuntimeConfig, 'minRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '飞剑数量', skillRuntimeConfig, 'swordCountByLevel', currentLevel, nextLevel);

        return compareItemTextList;
    }

    /** 追加单条武器技能等级对比文案 */
    private static appendWeaponCompareItemByPreviewField(
        compareItemTextList: string[],
        label: string,
        skillRuntimeConfig: BattleSkillRuntimeConfig,
        fieldName: string,
        currentLevel: number,
        nextLevel: number,
        effectKey: string = '',
    ) {
        if (fieldName.length <= 0) {
            return;
        }

        /** 当前字段原始值 */
        const rawValue = skillRuntimeConfig[fieldName];
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return;
        }

        /** 当前等级旧值 */
        let currentValue = 0;
        if (currentLevel > 0) {
            currentValue = readSkillRuntimeLevelNumberValue(skillRuntimeConfig, fieldName, currentLevel);
        }
        /** 目标等级新值 */
        const nextValue = readSkillRuntimeLevelNumberValue(skillRuntimeConfig, fieldName, nextLevel);
        if (Math.abs(currentValue - nextValue) <= 0.001) {
            return;
        }
        /** 旧值文本 */
        const currentValueText = this.buildSkillCompareValueText(currentValue, effectKey);
        /** 新值文本 */
        const nextValueText = this.buildSkillCompareValueText(nextValue, effectKey);
        compareItemTextList.push(`${label}:${currentValueText}&gt;<color=#FFE000>${nextValueText}</color>`);
    }

    /** 追加 prefab 指定字段说明用等级数值 */
    private static tryAppendPreviewLevelFieldValue(
        placeholderValueMap: Map<string, string>,
        placeholderKey: string,
        skillRuntimeConfig: BattleSkillRuntimeConfig,
        fieldName: string,
        skillLevel: number,
    ) {
        if (fieldName.length <= 0) {
            return;
        }
        /** 当前字段原始值 */
        const rawValue = skillRuntimeConfig[fieldName];
        this.tryAppendPreviewDescLevelValue(placeholderValueMap, placeholderKey, rawValue, skillLevel);
    }

    /** 追加 prefab 预览说明用等级数值 */
    private static tryAppendPreviewDescLevelValue(
        placeholderValueMap: Map<string, string>,
        placeholderKey: string,
        rawValue: unknown,
        skillLevel: number,
    ) {
        if (Array.isArray(rawValue)) {
            /** 预览等级数值列表 */
            const levelValue: number[] = [];
            for (let i = 0; i < rawValue.length; i++) {
                /** 当前数组值 */
                const value = Number(rawValue[i]);
                if (!Number.isFinite(value)) {
                    throw new Error(`[EntrySelectWindow] prefab 说明字段不是数字数组: placeholder=${placeholderKey}, index=${i}, value=${rawValue[i]}`);
                }
                levelValue.push(value);
            }
            /** 解析后的等级数值 */
            const resolvedValue = resolveLevelNumberValue(levelValue, skillLevel, 'skillRuntimeConfig', `desc.${placeholderKey}`);
            placeholderValueMap.set(placeholderKey, this.formatCompareNumber(resolvedValue));
            return;
        }
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return;
        }

        /** 预览固定数值 */
        const numberValue = Number(rawValue);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[EntrySelectWindow] prefab 说明字段不是数字: placeholder=${placeholderKey}, value=${rawValue}`);
        }
        if (numberValue > 0) {
            placeholderValueMap.set(placeholderKey, this.formatCompareNumber(numberValue));
        }
    }

    /** 解析技能触发字段名 */
    private static resolveTriggerFieldName(skillRuntimeConfig: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig['cooldownByLevel'] !== undefined) {
            return 'cooldownByLevel';
        }
        if (skillRuntimeConfig['cooldown'] !== undefined) {
            return 'cooldown';
        }
        if (skillRuntimeConfig['killCountTrigger'] !== undefined) {
            return 'killCountTrigger';
        }
        return '';
    }

    /** 解析技能伤害字段名 */
    private static resolveDamageFieldName(skillRuntimeConfig: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig['damageByLevel'] !== undefined) {
            return 'damageByLevel';
        }
        if (skillRuntimeConfig['damage'] !== undefined) {
            return 'damage';
        }
        return '';
    }

    /** 解析技能持续字段名 */
    private static resolveDurationFieldName(skillRuntimeConfig: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig['durationByLevel'] !== undefined) {
            return 'durationByLevel';
        }
        if (skillRuntimeConfig['buffDuration'] !== undefined) {
            return 'buffDuration';
        }
        return '';
    }

    /** 解析技能半径字段名 */
    private static resolveRadiusFieldName(skillRuntimeConfig: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig['radiusByLevel'] !== undefined) {
            return 'radiusByLevel';
        }
        if (skillRuntimeConfig['hitRadius'] !== undefined) {
            return 'hitRadius';
        }
        if (skillRuntimeConfig['explosionRadius'] !== undefined) {
            return 'explosionRadius';
        }
        return '';
    }

    /** 解析技能长度字段名 */
    private static resolveLengthFieldName(skillRuntimeConfig: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig['hitLength'] !== undefined) {
            return 'hitLength';
        }
        return '';
    }

    /** 解析技能宽度字段名 */
    private static resolveWidthFieldName(skillRuntimeConfig: BattleSkillRuntimeConfig) {
        if (skillRuntimeConfig['hitWidth'] !== undefined) {
            return 'hitWidth';
        }
        return '';
    }

    /** 构建技能对比数值文本 */
    private static buildSkillCompareValueText(value: number, effectKey: string) {
        /** 格式化后数值文本 */
        let valueText = `${this.formatCompareNumber(value)}`;
        if (this.isPercentEffect(effectKey)) {
            valueText += '%';
        }
        return valueText;
    }

    /** 格式化对比数字文本 */
    private static formatCompareNumber(value: number) {
        if (Math.abs(value - Math.round(value)) <= 0.001) {
            return `${Math.round(value)}`;
        }
        /** 四舍五入后的数值 */
        const fixedValue = Math.round(value * 100) / 100;
        return `${fixedValue}`;
    }

    /** 构建单条效果数值文本 */
    private static buildSingleEffectValueText(effectRuntime: EffectRuntime | undefined, effectKey: string) {
        /** 效果数值 */
        let effectValue = 0;
        if (effectRuntime !== undefined) {
            effectValue = effectRuntime.value;
        }
        /** 数值前缀 */
        let valueText = `${effectValue}`;
        if (this.isPercentEffect(effectKey)) {
            valueText += '%';
        }
        return valueText;
    }

    /** 判断是否为百分比效果 */
    private static isPercentEffect(effectKey: string) {
        if (effectKey.indexOf('Pct') >= 0) {
            return true;
        }
        return false;
    }
}
