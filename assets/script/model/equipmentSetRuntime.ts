import type { EquipmentData, EquipmentSetRow } from './equipmentData';
import type { HeroPowerEffect } from './heroPowerSnapshot';

/** 按同一套装键统计后的已激活档位 */
export interface ActiveEquipmentSet {
    /** 套装配置 */
    row: EquipmentSetRow;
    /** 已穿戴件数 */
    count: number;
}

/** 八种效果的各档参数数量，加载时暴露配置错误 */
const PARAM_COUNTS: Record<string, number[]> = {
    travelerSet: [1, 1, 2], taoistSet: [1, 1, 3], watchmanSet: [1, 1, 1], shamanSet: [1, 1, 2],
    tianshiSet: [3, 1, 1], underworldSet: [3, 1, 1], demonGuardSet: [2, 1, 1], zhongkuiSet: [4, 1, 1],
};

/** 不同品质的 setKey 独立计数，不能只按效果键混穿激活 */
export function resolveEquipmentSets(equipment: EquipmentData, heroId: number, table: Record<string, EquipmentSetRow>) {
    /** 头、身体、鞋、项链、护符的套装件数，武器独立 */
    const counts = new Map<string, number>();
    for (const item of equipment.getSlotInstances(heroId)) {
        if (item !== null) {
            /** 当前装备配置，武器不参与套装组合 */
            const row = equipment.getRow(item.itemId);
            if (row.itemType !== 'weapon') {
                /** 当前装备的同品质套装键 */
                const key = row.setKey;
                counts.set(key, (counts.has(key) ? counts.get(key) : 0) + 1);
            }
        }
    }
    /** 已激活套装列表 */
    const result: ActiveEquipmentSet[] = [];
    for (const [key, count] of counts) {
        /** 唯一匹配的配置 */
        const rows = Object.values(table).filter(row => row.setKey === key);
        if (rows.length !== 1) throw new Error(`[EquipmentSet] 套装配置缺失或重复: setKey=${key}`);
        /** 当前套装配置 */
        const row = rows[0];
        /** 三档参数数量 */
        const lengths = PARAM_COUNTS[row.effectKey];
        if (lengths === undefined) throw new Error(`[EquipmentSet] 未支持的效果键: ${row.effectKey}`);
        for (const [index, values] of [row.effectValue_1, row.effectValue_2, row.effectValue_3].entries()) {
            if (!Array.isArray(values) || values.length !== lengths[index] || values.some(value => !Number.isFinite(value) || value < 0)) {
                throw new Error(`[EquipmentSet] 套装参数非法: setKey=${key}, tier=${index + 1}`);
            }
        }
        if (count >= 2) result.push({ row, count });
    }
    return result;
}

/** 战斗与局外预览共享的常驻属性，各档累计，暴击率和暴伤使用百分点 */
export function getEquipmentSetAttributeEffects(sets: readonly ActiveEquipmentSet[]) {
    /** 常驻属性效果 */
    const effects: HeroPowerEffect[] = [];
    for (const { row, count } of sets) {
        switch (row.effectKey) {
            case 'travelerSet':
                effects.push({ key: 'addArmorPct', value: row.effectValue_1[0] });
                if (count >= 4) effects.push({ key: 'addHealthRegenPct', value: row.effectValue_2[0] });
                break;
            case 'taoistSet':
                effects.push({ key: 'addAttackPct', value: row.effectValue_1[0] });
                if (count >= 4) effects.push({ key: 'addCritDamage', value: row.effectValue_2[0] });
                break;
            case 'watchmanSet': effects.push({ key: 'addMaxHpPct', value: row.effectValue_1[0] }); break;
            case 'shamanSet': effects.push({ key: 'addCritRate', value: row.effectValue_1[0] }); break;
        }
    }
    return effects;
}
