/** 地图掉落生成对象类型 */
export type MapDropSpawnType = 'unit' | 'building' | 'item';

/** 根据对象编号解析地图掉落生成类型 */
export function resolveMapDropSpawnType(spawnId: number) {
    if (spawnId === 1099) {
        return 'building';
    }
    if (spawnId >= 500 && spawnId <= 599) {
        return 'item';
    }
    if (spawnId > 2000) {
        return 'unit';
    }
    throw new Error(`[MapDropSpawnType] 地图掉落对象编号不支持: spawnId=${spawnId}`);
}
