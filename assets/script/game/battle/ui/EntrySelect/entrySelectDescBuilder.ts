import app from '../../../../app';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { resolveLevelNumberValue } from '../../../../cfg/levelValueResolver';
import { readSkillPreviewLevelNumberValue, readSkillPreviewString } from '../../../../cfg/prefabSkillRuntimeData';
import { BattleSkillPrefabConfigPreview } from '../../systems/battleSkillSystem/skill/baseSkillConfig';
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
        /** 技能预览配置 */
        const skillPreview = app.prefabSkillRuntimeData.getSkillPreview(weaponEntryCandidate.weaponEntryLevelRuntime.skillId);
        if (weaponEntryCandidate.currentLevel <= 0) {
            return this.buildWeaponUnlockDescText(skillPreview, weaponEntryCandidate.nextLevel);
        }
        /** 技能对比条目列表 */
        const compareItemTextList = this.buildWeaponCompareItemTextList(
            skillPreview,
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
    private static buildWeaponUnlockDescText(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
        /** 技能说明模板 */
        const descTemplate = readSkillPreviewString(skillPreview, 'desc');
        if (descTemplate.length <= 0) {
            return `<b>解锁 <color=#F35E18>Lv.${skillLevel}</color></b>`;
        }

        /** 说明变量映射 */
        const placeholderValueMap: Map<string, string> = new Map();
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'triggerValue', skillPreview, this.resolveTriggerFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'waveCount', skillPreview, 'waveCountByLevel', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'duration', skillPreview, this.resolveDurationFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'projectileCount', skillPreview, 'projectileCount', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'range', skillPreview, 'searchRange', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'radius', skillPreview, this.resolveRadiusFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'length', skillPreview, this.resolveLengthFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'width', skillPreview, this.resolveWidthFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'angle', skillPreview, 'angle', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'damage', skillPreview, this.resolveDamageFieldName(skillPreview), skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'heal', skillPreview, 'heal', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'jumpCount', skillPreview, 'jumpCountByLevel', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'jumpRadius', skillPreview, 'jumpRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'spawnRadius', skillPreview, 'spawnRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'minRadius', skillPreview, 'minRadius', skillLevel);
        this.tryAppendPreviewLevelFieldValue(placeholderValueMap, 'swordCount', skillPreview, 'swordCountByLevel', skillLevel);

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
    private static buildWeaponCompareItemTextList(skillPreview: BattleSkillPrefabConfigPreview, currentLevel: number, nextLevel: number) {
        /** 对比条目文本列表 */
        const compareItemTextList: string[] = [];

        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '冷却', skillPreview, this.resolveTriggerFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '伤害', skillPreview, this.resolveDamageFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '飞弹', skillPreview, 'projectileCount', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '波次', skillPreview, 'waveCountByLevel', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '单波间隔', skillPreview, 'projectileInterval', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '间隔', skillPreview, 'waveInterval', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '持续', skillPreview, this.resolveDurationFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '范围', skillPreview, 'searchRange', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '长度', skillPreview, this.resolveLengthFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '宽度', skillPreview, this.resolveWidthFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '半径', skillPreview, this.resolveRadiusFieldName(skillPreview), currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '角度', skillPreview, 'angle', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '弹射次数', skillPreview, 'jumpCountByLevel', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '弹射半径', skillPreview, 'jumpRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '出生半径', skillPreview, 'spawnRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '最小半径', skillPreview, 'minRadius', currentLevel, nextLevel);
        this.appendWeaponCompareItemByPreviewField(compareItemTextList, '飞剑数量', skillPreview, 'swordCountByLevel', currentLevel, nextLevel);

        return compareItemTextList;
    }

    /** 追加单条武器技能等级对比文案 */
    private static appendWeaponCompareItemByPreviewField(
        compareItemTextList: string[],
        label: string,
        skillPreview: BattleSkillPrefabConfigPreview,
        fieldName: string,
        currentLevel: number,
        nextLevel: number,
        effectKey: string = '',
    ) {
        if (fieldName.length <= 0) {
            return;
        }

        /** 当前字段原始值 */
        const rawValue = skillPreview[fieldName];
        if (rawValue === undefined || rawValue === null || rawValue === '') {
            return;
        }

        /** 当前等级旧值 */
        let currentValue = 0;
        if (currentLevel > 0) {
            currentValue = readSkillPreviewLevelNumberValue(skillPreview, fieldName, currentLevel);
        }
        /** 目标等级新值 */
        const nextValue = readSkillPreviewLevelNumberValue(skillPreview, fieldName, nextLevel);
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
        skillPreview: BattleSkillPrefabConfigPreview,
        fieldName: string,
        skillLevel: number,
    ) {
        if (fieldName.length <= 0) {
            return;
        }
        /** 当前字段原始值 */
        const rawValue = skillPreview[fieldName];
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
            const resolvedValue = resolveLevelNumberValue(levelValue, skillLevel, 'prefabSkillPreview', `desc.${placeholderKey}`);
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
    private static resolveTriggerFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['cooldownByLevel'] !== undefined) {
            return 'cooldownByLevel';
        }
        if (skillPreview['cooldown'] !== undefined) {
            return 'cooldown';
        }
        if (skillPreview['killCountTrigger'] !== undefined) {
            return 'killCountTrigger';
        }
        return '';
    }

    /** 解析技能伤害字段名 */
    private static resolveDamageFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['damageByLevel'] !== undefined) {
            return 'damageByLevel';
        }
        if (skillPreview['damage'] !== undefined) {
            return 'damage';
        }
        return '';
    }

    /** 解析技能持续字段名 */
    private static resolveDurationFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['durationByLevel'] !== undefined) {
            return 'durationByLevel';
        }
        if (skillPreview['buffDuration'] !== undefined) {
            return 'buffDuration';
        }
        return '';
    }

    /** 解析技能半径字段名 */
    private static resolveRadiusFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['radiusByLevel'] !== undefined) {
            return 'radiusByLevel';
        }
        if (skillPreview['hitRadius'] !== undefined) {
            return 'hitRadius';
        }
        if (skillPreview['explosionRadius'] !== undefined) {
            return 'explosionRadius';
        }
        return '';
    }

    /** 解析技能长度字段名 */
    private static resolveLengthFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['hitLength'] !== undefined) {
            return 'hitLength';
        }
        return '';
    }

    /** 解析技能宽度字段名 */
    private static resolveWidthFieldName(skillPreview: BattleSkillPrefabConfigPreview) {
        if (skillPreview['hitWidth'] !== undefined) {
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
