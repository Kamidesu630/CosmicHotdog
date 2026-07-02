import { EffectRuntime } from '../../../../cfg/effectRuntimeData';
import { BattleSkillCastMode, BattleSkillPrefabConfigPreview, BattleSkillTargetRelation } from './battleSkillTypes';

/** 读取预览字符串字段 */
export function readSkillPreviewString(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = skillPreview[fieldName];
    if (rawValue === undefined || rawValue === null) {
        return '';
    }
    return String(rawValue);
}

/** 读取预览数字字段 */
export function readSkillPreviewNumber(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = skillPreview[fieldName];
    if (rawValue === undefined || rawValue === null || rawValue === '') {
        return 0;
    }
    const numberValue = Number(rawValue);
    if (!Number.isFinite(numberValue)) {
        throw new Error(`[prefabSkillConfigUtils] 技能预览数字字段非法: skillId=${skillPreview.skillId}, field=${fieldName}, value=${rawValue}`);
    }
    return numberValue;
}

/** 读取预览数组数字字段 */
export function readSkillPreviewNumberArray(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string) {
    const rawValue = skillPreview[fieldName];
    if (rawValue === undefined || rawValue === null) {
        return [];
    }
    if (!Array.isArray(rawValue)) {
        throw new Error(`[prefabSkillConfigUtils] 技能预览数组字段非法: skillId=${skillPreview.skillId}, field=${fieldName}`);
    }
    const result: number[] = new Array<number>(rawValue.length);
    for (let i = 0; i < rawValue.length; i++) {
        const numberValue = Number(rawValue[i]);
        if (!Number.isFinite(numberValue)) {
            throw new Error(`[prefabSkillConfigUtils] 技能预览数组项非法: skillId=${skillPreview.skillId}, field=${fieldName}, value=${rawValue[i]}`);
        }
        result[i] = numberValue;
    }
    return result;
}

/** 按等级读取预览数值 */
export function readSkillPreviewLevelNumberValue(skillPreview: BattleSkillPrefabConfigPreview, fieldName: string, skillLevel: number) {
    const levelArray = readSkillPreviewNumberArray(skillPreview, fieldName);
    if (levelArray.length <= 0) {
        return readSkillPreviewNumber(skillPreview, fieldName);
    }
    const safeSkillLevel = skillLevel | 0;
    if (safeSkillLevel <= 0) {
        throw new Error(`[prefabSkillConfigUtils] 技能等级非法: skillId=${skillPreview.skillId}, field=${fieldName}, skillLevel=${skillLevel}`);
    }
    const levelIndex = Math.min(levelArray.length - 1, safeSkillLevel - 1);
    return levelArray[levelIndex];
}

/** 读取图标分包 */
export function readSkillIconBundle(skillPreview: BattleSkillPrefabConfigPreview) {
    const iconBundle = readSkillPreviewString(skillPreview, 'iconBundle');
    if (iconBundle.length > 0) {
        return iconBundle;
    }
    return readSkillPreviewString(skillPreview, 'bundleName');
}

/** 读取图标路径 */
export function readSkillIconPath(skillPreview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(skillPreview, 'iconPath');
}

/** 读取施法模式 */
export function readSkillCastMode(skillPreview: BattleSkillPrefabConfigPreview) {
    const castMode = readSkillPreviewString(skillPreview, 'castMode');
    if (
        castMode !== BattleSkillCastMode.AUTO
        && castMode !== BattleSkillCastMode.MANUAL
        && castMode !== BattleSkillCastMode.PASSIVE
    ) {
        throw new Error(`[prefabSkillConfigUtils] 技能施法模式非法: skillId=${skillPreview.skillId}, castMode=${castMode}`);
    }
    return castMode;
}

/** 读取目标关系 */
export function readSkillTargetRelation(skillPreview: BattleSkillPrefabConfigPreview) {
    const targetRelation = readSkillPreviewString(skillPreview, 'targetRelation');
    if (targetRelation.length <= 0) {
        return BattleSkillTargetRelation.ENEMY;
    }
    return targetRelation;
}

/** 读取目标类型字段 */
export function readSkillTargetKey(skillPreview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(skillPreview, 'targetKey');
}

/** 读取触发类型字段 */
export function readSkillTriggerKey(skillPreview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(skillPreview, 'triggerKey');
}

/** 读取触发数值 */
export function readSkillTriggerValue(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(skillPreview, 'triggerValue', skillLevel);
}

/** 读取命中形状字段 */
export function readSkillHitKey(skillPreview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewString(skillPreview, 'hitKey');
}

/** 读取命中半径 */
export function readSkillHitRadius(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(skillPreview, 'hitRadius', skillLevel);
}

/** 读取命中长度 */
export function readSkillHitLength(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(skillPreview, 'hitLength', skillLevel);
}

/** 读取命中宽度 */
export function readSkillHitWidth(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(skillPreview, 'hitWidth', skillLevel);
}

/** 读取命中角度 */
export function readSkillHitAngle(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    const levelValue = readSkillPreviewLevelNumberValue(skillPreview, 'hitAngle', skillLevel);
    if (levelValue > 0) {
        return levelValue;
    }
    return readSkillPreviewNumber(skillPreview, 'angle');
}

/** 读取旧子弹编号 */
export function readSkillBulletId(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    return readSkillPreviewLevelNumberValue(skillPreview, 'bulletId', skillLevel);
}

/** 读取投射物数量 */
export function readSkillProjectileCount(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    let projectileCount = readSkillPreviewLevelNumberValue(skillPreview, 'projectileCountByLevel', skillLevel);
    if (projectileCount > 0) {
        return projectileCount;
    }
    projectileCount = readSkillPreviewNumber(skillPreview, 'projectileCount');
    if (projectileCount > 0) {
        return projectileCount;
    }
    return 1;
}

/** 读取波次数量 */
export function readSkillWaveCount(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    let waveCount = readSkillPreviewLevelNumberValue(skillPreview, 'waveCountByLevel', skillLevel);
    if (waveCount > 0) {
        return waveCount;
    }
    waveCount = readSkillPreviewNumber(skillPreview, 'waveCount');
    if (waveCount > 0) {
        return waveCount;
    }
    return 1;
}

/** 读取波次间隔 */
export function readSkillWaveInterval(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    const levelValue = readSkillPreviewLevelNumberValue(skillPreview, 'waveIntervalByLevel', skillLevel);
    if (levelValue > 0) {
        return levelValue;
    }
    return readSkillPreviewNumber(skillPreview, 'waveInterval');
}

/** 读取受影响属性编号列表 */
export function readSkillAffectedAttrIdList(skillPreview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewNumberArray(skillPreview, 'affectedAttrIdList');
}

/** 读取受影响词条编号列表 */
export function readSkillAffectedEntryIdList(skillPreview: BattleSkillPrefabConfigPreview) {
    return readSkillPreviewNumberArray(skillPreview, 'affectedEntryIdList');
}

/** 是否命中指定词条 */
export function hasPreviewAffectedEntryId(skillPreview: BattleSkillPrefabConfigPreview, entryId: number) {
    const entryIdList = readSkillAffectedEntryIdList(skillPreview);
    for (let i = 0; i < entryIdList.length; i++) {
        if ((entryIdList[i] | 0) === (entryId | 0)) {
            return true;
        }
    }
    return false;
}

/** 是否命中指定属性键 */
export function hasPreviewAffectedAttrKey(skillPreview: BattleSkillPrefabConfigPreview, attrKey: string) {
    const attrIdList = readSkillAffectedAttrIdList(skillPreview);
    if (attrIdList.length <= 0) {
        return false;
    }
    if ((attrIdList[0] | 0) === 1) {
        return true;
    }
    const affectedAttrKeyList = skillPreview['affectedAttrKeyList'];
    if (!Array.isArray(affectedAttrKeyList)) {
        return false;
    }
    for (let i = 0; i < affectedAttrKeyList.length; i++) {
        if (String(affectedAttrKeyList[i]) === attrKey) {
            return true;
        }
    }
    return false;
}

/** 构建技能伤害效果列表 */
export function buildSkillPreviewEffectList(skillPreview: BattleSkillPrefabConfigPreview, skillLevel: number) {
    const effectList: EffectRuntime[] = [];
    const damageValue = readSkillPreviewLevelNumberValue(skillPreview, 'damageByLevel', skillLevel);
    if (damageValue > 0) {
        effectList.push({
            effectId: 0,
            name: 'skillDamage',
            effectKey: 'damage',
            value: damageValue,
            duration: 0,
        });
    }
    return effectList;
}
