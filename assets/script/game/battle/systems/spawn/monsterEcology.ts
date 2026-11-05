/** 普通怪生态配置，独立于地图支线精英池。 */
export interface MonsterEcologyRow {
    /** 基础生态怪物编号 */
    enemyIds: number[];
    /** 基础生态内部权重 */
    weights: number[];
    /** 零散怪物编号 */
    rareIds: number[];
    /** 每百个常规名额中的零散怪权重 */
    rareWeights: number[];
    /** 集群怪物编号 */
    clusterIds: number[];
    /** 集群选种权重 */
    clusterWeights: number[];
    /** 本关固定精英波次允许使用的精英模板 */
    eliteIds: number[];
}

/** 用固定波次种子抽样，重试和读档不重新洗牌。 */
export function buildEcologyCounts(row: MonsterEcologyRow, count: number, cluster: boolean, seed: number) {
    /** 结果中的实际数量 */
    const counts = new Map<number, number>();
    /** 本波独立随机状态 */
    let state = seed >>> 0;
    // 混合相邻波次种子，避免第一次数值近似导致整关集群总抽到同一怪种。
    state = Math.imul(state ^ (state >>> 16), 0x45d9f3b);
    state = Math.imul(state ^ (state >>> 16), 0x45d9f3b);
    state = (state ^ (state >>> 16)) >>> 0;
    /** 固定种子随机数 */
    const random = () => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    /** 按配置权重选择怪物 */
    const pick = (ids: number[], weights: number[]) => {
        if (ids.length === 0 || ids.length !== weights.length || weights.some(value => !Number.isFinite(value) || value < 0)) {
            throw new Error('[MonsterEcology] 怪物与权重配置不合法');
        }
        /** 当前池总权重 */
        const total = weights.reduce((sum, value) => sum + value, 0);
        if (total <= 0) throw new Error('[MonsterEcology] 总权重必须大于零');
        /** 当前抽样位置 */
        let selected = random() * total;
        for (let index = 0; index < ids.length; index++) {
            selected -= weights[index];
            if (selected < 0) return ids[index];
        }
        throw new Error('[MonsterEcology] 权重抽样越界');
    };
    if (row.rareIds.length !== row.rareWeights.length) throw new Error('[MonsterEcology] 零散池数组长度不一致');
    /** 零散名额占普通刷新总预算的比例 */
    const rareTotal = row.rareWeights.reduce((sum, value) => sum + value, 0);
    if (rareTotal < 0 || rareTotal > 100 || row.rareWeights.some(value => !Number.isFinite(value) || value < 0)) {
        throw new Error('[MonsterEcology] 零散权重必须在每百名额预算内');
    }
    if (cluster) {
        /** 一个集群波保持单一怪种，不打散原有集群队形 */
        counts.set(pick(row.clusterIds, row.clusterWeights), count);
    } else {
        for (let index = 0; index < count; index++) {
            /** 零散怪占用本波名额，剩余名额才抽取基础生态 */
            const id = random() * 100 < rareTotal ? pick(row.rareIds, row.rareWeights) : pick(row.enemyIds, row.weights);
            counts.set(id, (counts.has(id) ? counts.get(id) : 0) + 1);
        }
    }
    return counts;
}

/** 飞龙按已校验的动态倍率追速，保留基础下限和玩家基础移速上限。 */
export function resolveWolfSpeed(baseSpeed: number, playerSpeed: number, playerBaseSpeed: number,
    speedMultiplier: number, limitMultiplier: number) {
    return Math.max(baseSpeed, Math.min(playerSpeed * speedMultiplier, playerBaseSpeed * limitMultiplier));
}

/** Boss 按地图显式等级解锁，重复挑战不改变技能阶段。 */
export function getBrideSkillProgress(bossLevel: number) {
    if (!Number.isSafeInteger(bossLevel) || bossLevel < 1) throw new Error('[MonsterEcology] 地图Boss等级必须为正整数');
    return {
        skills: [101, 108, 110, ...[103, 104, 105, 106].slice(0, Math.min(4, bossLevel - 1))],
        barrageLevel: Math.min(8, 1 + Math.floor((bossLevel - 1) / 2)),
    };
}
