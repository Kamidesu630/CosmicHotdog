import app from '../../../../app';
import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { resolveLevelNumberValue } from '../../../../cfg/levelValueResolver';
import { BattleSkillCastMode, BattleSkillPrefabConfigPreview } from './battleSkillTypes';

interface AttributeRow {
    attributeId: number;
    statsKey: string;
}

/** 读取技能预览字符串字段 */
export function readSkillPreviewString(preview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = preview[fieldName];
    if (rawValue === undefined || rawValue === null) {
        return '';
    }
    return String(rawValue).trim();
}

/** 读取技能预览数字字段 */
export function readSkillPreviewNumber(preview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = preview[fieldName];
    const numberValue = Number(rawValue);
    if (!Number.isFinite(numberValue)) {
        throw new Error(`[PrefabSkillConfigUtils] 技能预览数字字段非法: field=${fieldName}, value=${rawValue}`);
    }
    return numberValue;
}

/** 按技能等级读取技能预览数字字段 */
export function readSkillPreviewLevelNumberValue(preview: BattleSkillPrefabConfigPreview, fieldName: string, skillLevel: number) {
    const rawValue = preview[fieldName];
    if (Array.isArray(rawValue)) {
        /** 技能预览等级数值列表 */
        const levelValue = readSkillPreviewNumberArray(preview, fieldName);
        return resolveLevelNumberValue(levelValue, skillLevel, 'prefabSkillPreview', fieldName);
    }
    return readSkillPreviewNumber(preview, fieldName);
}

/** 读取技能预览数字数组字段 */
export function readSkillPreviewNumberArray(preview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = preview[fieldName];
    if (!Array.isArray(rawValue)) {
        throw new Error(`[PrefabSkillConfigUtils] 技能预览数字数组字段非法: field=${fieldName}, value=${rawValue}`);
    }

    /** 技能预览数字数组 */
    const numberList: number[] = [];
    for (let i = 0; i < rawValue.length; i++) {
        const numberValue = Number(rawValue[i]);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[PrefabSkillConfigUtils] 技能预览数字数组字段项非法: field=${fieldName}, index=${i}, value=${rawValue[i]}`);
        }
        numberList.push(numberValue);
    }
    return numberList;
}

/** 读取技能图标分包 */
export function readSkillIconBundle(preview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(preview, 'bundleName');
}

/** 读取技能图标路径 */
export function readSkillIconPath(preview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(preview, 'iconPath');
}

/** 读取技能施法模式 */
export function readSkillCastMode(preview: BattleSkillPrefabConfigPreview) {
    const castMode = readSkillPreviewString(preview, 'castMode');
    if (castMode !== BattleSkillCastMode.AUTO && castMode !== BattleSkillCastMode.MANUAL && castMode !== BattleSkillCastMode.PASSIVE) {
        throw new Error(`[PrefabSkillConfigUtils] 技能施法模式非法: castMode=${castMode}, skillId=${preview.skillId}`);
    }
    return castMode;
}

/** 读取技能目标类型 */
export function readSkillTargetKey(preview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(preview, 'targetKey');
}

/** 读取技能触发类型 */
export function readSkillTriggerKey(preview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(preview, 'triggerKey');
}

/** 读取技能目标关系 */
export function readSkillTargetRelation(preview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(preview, 'targetRelation');
}

/** 按等级读取技能触发值 */
export function readSkillTriggerValue(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    if (preview['cooldownByLevel'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'cooldownByLevel', skillLevel);
    }
    if (preview['cooldown'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'cooldown', skillLevel);
    }
    if (preview['killCountTrigger'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'killCountTrigger', skillLevel);
    }
    throw new Error(`[PrefabSkillConfigUtils] 技能预览缺少触发值字段: skillId=${preview.skillId}`);
}

/** 读取技能命中类型 */
export function readSkillHitKey(preview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(preview, 'hitKey');
}

/** 按等级读取技能命中半径 */
export function readSkillHitRadius(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(preview, 'hitRadius', skillLevel);
}

/** 按等级读取技能命中长度 */
export function readSkillHitLength(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(preview, 'hitLength', skillLevel);
}

/** 按等级读取技能命中宽度 */
export function readSkillHitWidth(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(preview, 'hitWidth', skillLevel);
}

/** 按等级读取技能命中角度 */
export function readSkillHitAngle(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(preview, 'angle', skillLevel);
}

/** 按等级读取投射物编号 */
export function readSkillBulletId(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(preview, 'bulletId', skillLevel) | 0;
}

/** 按等级读取单次投射物数量 */
export function readSkillProjectileCount(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    if (preview['projectileCountByLevel'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'projectileCountByLevel', skillLevel);
    }
    if (preview['projectileCount'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'projectileCount', skillLevel);
    }
    return 1;
}

/** 按等级读取波次数量 */
export function readSkillWaveCount(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    if (preview['waveCountByLevel'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'waveCountByLevel', skillLevel);
    }
    if (preview['waveCount'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'waveCount', skillLevel);
    }
    return 1;
}

/** 按等级读取波次间隔 */
export function readSkillWaveInterval(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    if (preview['waveIntervalByLevel'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'waveIntervalByLevel', skillLevel);
    }
    if (preview['waveInterval'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'waveInterval', skillLevel);
    }
    return 0;
}

/** 读取技能受影响基础属性编号列表 */
export function readSkillAffectedAttrIdList(preview: BattleSkillPrefabConfigPreview) {
    const rawValue = preview['affectedAttrIdList'];
    if (rawValue === undefined) {
        return [];
    }
    return readSkillPreviewNumberArray(preview, 'affectedAttrIdList');
}

/** 读取技能受影响词条编号列表 */
export function readSkillAffectedEntryIdList(preview: BattleSkillPrefabConfigPreview) {
    const rawValue = preview['affectedEntryIdList'];
    if (rawValue === undefined) {
        return [];
    }
    return readSkillPreviewNumberArray(preview, 'affectedEntryIdList');
}

/** 判断技能是否受指定词条影响 */
export function hasPreviewAffectedEntryId(preview: BattleSkillPrefabConfigPreview, entryId: number) {
    const affectedEntryIdList = readSkillAffectedEntryIdList(preview);
    const safeEntryId = entryId | 0;
    for (let i = 0; i < affectedEntryIdList.length; i++) {
        if ((affectedEntryIdList[i] | 0) === safeEntryId) {
            return true;
        }
    }
    return false;
}

/** 判断技能是否受指定基础属性键影响 */
export function hasPreviewAffectedAttrKey(preview: BattleSkillPrefabConfigPreview, statsKey: string) {
    const affectedAttrIdList = readSkillAffectedAttrIdList(preview);
    if (affectedAttrIdList.length <= 0) {
        return false;
    }
    if (affectedAttrIdList.length === 1 && (affectedAttrIdList[0] | 0) === 1) {
        return true;
    }

    /** 基础属性配置表 */
    const attributeTable = app.dataConfig.getTable<Record<string, AttributeRow>>('attributeData');
    const attributeRowKeyList = Object.keys(attributeTable);
    for (let i = 0; i < affectedAttrIdList.length; i++) {
        const affectedAttrId = affectedAttrIdList[i] | 0;
        for (let j = 0; j < attributeRowKeyList.length; j++) {
            const attributeRow = attributeTable[attributeRowKeyList[j]];
            if ((Number(attributeRow.attributeId) | 0) !== affectedAttrId) {
                continue;
            }
            if (String(attributeRow.statsKey).trim() === statsKey) {
                return true;
            }
        }
    }
    return false;
}

/** 按技能等级构建预览效果列表 */
export function buildSkillPreviewEffectList(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    /** 技能效果列表 */
    const effectList: EffectRuntime[] = [];
    appendSkillPreviewEffectByField(effectList, preview, skillLevel, 'damage', 'damage', 0);
    appendSkillPreviewEffectByField(effectList, preview, skillLevel, 'heal', 'addHeal', 0);
    appendSkillPreviewEffectByField(effectList, preview, skillLevel, 'moveSpeedPercent', 'addMoveSpeedPct', readTimedDuration(preview, skillLevel));
    appendSkillPreviewEffectByField(effectList, preview, skillLevel, 'cooldownReducePercent', 'addCooldownReducePct', readTimedDuration(preview, skillLevel));
    return effectList;
}

/** 追加单个预览效果 */
function appendSkillPreviewEffectByField(
    effectList: EffectRuntime[],
    preview: BattleSkillPrefabConfigPreview,
    skillLevel: number,
    fieldName: string,
    effectKey: string,
    duration: number,
) {
    if (preview[fieldName] === undefined) {
        return;
    }
    const effectTemplate = findEffectTemplateByKey(effectKey);
    const effectValue = readSkillPreviewLevelNumberValue(preview, fieldName, skillLevel);
    effectList.push({
        effectId: effectTemplate.effectId,
        name: effectTemplate.name,
        effectKey: effectTemplate.effectKey,
        value: effectValue,
        duration: duration,
    });
}

/** 读取持续效果时长 */
function readTimedDuration(preview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    if (preview['buffDuration'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'buffDuration', skillLevel);
    }
    if (preview['durationByLevel'] !== undefined) {
        return readSkillPreviewLevelNumberValue(preview, 'durationByLevel', skillLevel);
    }
    return 0;
}

/** 按效果键查找效果模板 */
function findEffectTemplateByKey(effectKey: string) {
    const effectRuntimeMap = app.effectRuntimeData.effectRuntimeMap;
    const effectRuntimeList = Array.from(effectRuntimeMap.values());
    for (let i = 0; i < effectRuntimeList.length; i++) {
        const effectRuntime = effectRuntimeList[i];
        if (effectRuntime.effectKey === effectKey) {
            return effectRuntime;
        }
    }
    throw new Error(`[PrefabSkillConfigUtils] 效果模板不存在: effectKey=${effectKey}`);
}
