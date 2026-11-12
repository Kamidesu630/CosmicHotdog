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

/** 各关第二轮、末轮的高级集群合计概率，四十关后保持封顶。 */
const CLUSTER_PRESSURE_ANCHORS = [[6, 0.1, 0.25], [10, 0.3, 0.45], [16, 0.4, 0.5],
    [20, 0.45, 0.5], [25, 0.5, 0.5], [40, 0.5, 0.5]];

/** 单个集群组的主要物种概率，远程怪只通过伴随规则生成。 */
export function getClusterWeights(mapId: number, round: number, total: number) {
    // 第二十关起首轮集群改为自爆怪，散怪与后续轮次保持原规则。
    if (round === 0) return [{ enemyId: mapId >= 20 ? 152 : 110, weight: 1 }];
    if (mapId < 6) {
        /** 前五关逐渐从蜘蛛过渡到狼，首轮始终固定蜘蛛。 */
        const spider = Math.max(0, 0.8 - (mapId - 1) * 0.15 - (round - 1) * 0.2);
        return [{ enemyId: 110, weight: spider }, { enemyId: 101, weight: 1 - spider }];
    }
    /** 当前关卡在相邻难度锚点中的插值范围。 */
    let anchorIndex = 0;
    while (anchorIndex < CLUSTER_PRESSURE_ANCHORS.length - 2 && mapId > CLUSTER_PRESSURE_ANCHORS[anchorIndex + 1][0]) anchorIndex++;
    /** 相邻难度锚点及关卡插值进度。 */
    const left = CLUSTER_PRESSURE_ANCHORS[anchorIndex], right = CLUSTER_PRESSURE_ANCHORS[anchorIndex + 1];
    /** 四十关以后不继续提高高级集群预算。 */
    const progress = Math.min(1, (mapId - left[0]) / (right[0] - left[0]));
    /** 关内从第二轮到末轮逐步增加高级怪，Boss重复支援沿用末轮。 */
    const start = left[1] + (right[1] - left[1]) * progress, end = left[2] + (right[2] - left[2]) * progress;
    /** 高级主要物种共同使用的概率预算。 */
    const pressure = start + (end - start) * (round - 1) / (total - 2);
    /** 蜘蛛逐轮退出，狼始终占据剩余基础名额。 */
    const spider = Math.max(0, 0.4 - (mapId - 6) * 0.05 - (round - 1) * 0.1);
    /** 已解锁高级物种的内部相对权重，不包含远程青铜。 */
    const advanced = [{ enemyId: 108, weight: 1 },
        { enemyId: 152, weight: mapId < 11 ? 0 : Math.min(1, (mapId - 10) / 10) },
        { enemyId: 105, weight: mapId < 20 ? 0 : Math.min(1.5, 0.2 + (mapId - 20) * 0.08) },
        { enemyId: 103, weight: mapId < 35 ? 0 : 0.1 + (Math.min(mapId, 40) - 35) * 0.08 }];
    /** 内部权重归一后共同分配高级预算。 */
    const advancedTotal = advanced.reduce((sum, entry) => sum + entry.weight, 0);
    return [{ enemyId: 110, weight: spider }, { enemyId: 101, weight: 1 - spider - pressure },
        ...advanced.filter(entry => entry.weight > 0).map(entry => ({ enemyId: entry.enemyId, weight: pressure * entry.weight / advancedTotal }))];
}

/** 集群条目固定归属一个出生组，伴随单位不参与主要物种抽选。 */
export interface ClusterSpawnEntry {
    /** 本条目怪物编号。 */
    enemyId: number;
    /** 本组该物种数量。 */
    count: number;
    /** 集群沿用即时生成排期。 */
    spawnInterval: number;
    /** 固定出生区域下标。 */
    clusterIndex: number;
    /** 标记远程或召唤伴随单位。 */
    isClusterCompanion?: boolean;
}

/** 按组独立选种及携带伴随，固定种子保证重试、读档结果一致。 */
export function buildClusterWaveEntries(mapId: number, round: number, total: number, count: number, groups: number, seed: number) {
    /** 本波局部随机状态，不影响其他波次及事件随机数。 */
    let state = seed >>> 0;
    /** 每次抽样混合种子，避免相邻波次结果趋同。 */
    const random = () => {
        state = Math.imul(state ^ (state >>> 16), 0x45d9f3b) >>> 0;
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return state / 4294967296;
    };
    /** 本轮主要物种概率只计算一次。 */
    const weights = getClusterWeights(mapId, round, total);
    /** 开局不携带伴随；其余轮次按关卡难度独立判定。 */
    const witchChance = round === 0 || mapId < 15 ? 0 : Math.min(0.7, 0.1 + (mapId - 15) * 0.024);
    /** 青铜从解锁关百分之十逐关提高至最高百分之三十。 */
    const copperChance = round === 0 || mapId < 17 ? 0 : Math.min(0.3, 0.1 + (mapId - 17) * 0.01);
    /** 各组条目列表，所有数量仍占用既有波次预算。 */
    const entries: ClusterSpawnEntry[] = [];
    for (let clusterIndex = 0; clusterIndex < groups; clusterIndex++) {
        /** 本组独立的主要物种抽选位置。 */
        let selected = random();
        /** 权重累计定位的物种下标。 */
        let selectedIndex = 0;
        while (selectedIndex < weights.length - 1 && selected >= weights[selectedIndex].weight) {
            selected -= weights[selectedIndex].weight;
            selectedIndex++;
        }
        /** 前五十关老巫婆固定一只，之后独立抽取一至两只。 */
        const witchCount = random() < witchChance ? 1 + Math.floor(random() * (mapId <= 50 ? 1 : 2)) : 0;
        /** 本组远程伴随独立判定，两类伴随合计最多五只。 */
        const copperCount = random() < copperChance ? Math.min(1 + Math.floor(random() * (mapId <= 50 ? 2 : 4)), 5 - witchCount) : 0;
        /** 整数预算均分，不能整除时将余数依次放入前几组。 */
        const groupCount = Math.floor(count / groups) + (clusterIndex < count % groups ? 1 : 0);
        entries.push({ enemyId: weights[selectedIndex].enemyId, count: groupCount - witchCount - copperCount, spawnInterval: 0, clusterIndex });
        if (witchCount > 0) entries.push({ enemyId: 104, count: witchCount, spawnInterval: 0, clusterIndex, isClusterCompanion: true });
        if (copperCount > 0) entries.push({ enemyId: 106, count: copperCount, spawnInterval: 0, clusterIndex, isClusterCompanion: true });
    }
    return entries;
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
