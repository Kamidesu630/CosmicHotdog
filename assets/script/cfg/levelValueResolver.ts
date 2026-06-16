/** 支持按等级读取的数值类型 */
export type LevelNumberValue = number | number[];

/** 解析配置里的等级数值字段 */
export function parseLevelNumberValue(
    rawValue: unknown,
    tableName: string,
    rowKey: string,
    fieldName: string,
) {
    if (Array.isArray(rawValue)) {
        if (rawValue.length <= 0) {
            throw new Error(`[LevelValueResolver] 数组字段不能为空: table=${tableName}, row=${rowKey}, field=${fieldName}`);
        }

        /** 解析后的数组结果 */
        const parsedValueList: number[] = [];
        for (let i = 0; i < rawValue.length; i++) {
            /** 当前数组项 */
            const itemValue = Number(rawValue[i]);
            if (!Number.isFinite(itemValue)) {
                throw new Error(`[LevelValueResolver] 数组字段存在非法数字: table=${tableName}, row=${rowKey}, field=${fieldName}, index=${i}, value=${rawValue[i]}`);
            }
            parsedValueList.push(itemValue);
        }
        return parsedValueList;
    }

    /** 单值结果 */
    const numberValue = Number(rawValue);
    if (!Number.isFinite(numberValue)) {
        throw new Error(`[LevelValueResolver] 配置字段不是数字: table=${tableName}, row=${rowKey}, field=${fieldName}, value=${rawValue}`);
    }
    return numberValue;
}

/** 按等级解析最终数值 */
export function resolveLevelNumberValue(
    levelValue: LevelNumberValue,
    level: number,
    tableName: string,
    fieldName: string,
) {
    if (!Array.isArray(levelValue)) {
        return levelValue;
    }
    if (levelValue.length <= 0) {
        throw new Error(`[LevelValueResolver] 等级数组不能为空: table=${tableName}, field=${fieldName}`);
    }

    /** 当前安全等级 */
    const safeLevel = Math.max(1, level | 0);
    /** 对应数组索引 */
    const levelIndex = safeLevel - 1;
    if (levelIndex < levelValue.length) {
        return levelValue[levelIndex];
    }
    return levelValue[levelValue.length - 1];
}
