import type { EquipmentRow } from '../../../model/equipmentData';

/** 地图宝箱配置 */
export interface TreasureBoxMapData {
    /** 每个地块生成宝箱的百分比概率 */
    boxWeights: number;
    /** 宝箱奖励组编号 */
    dropGroupId: number;
}

/** 宝箱奖励组原始配置 */
export interface TreasureBoxRewardGroup {
    /** 普通宝箱及精英装备中饰品的合计百分比。 */
    eliteAccessoryChance: number;
    /** 首领装备中饰品的合计百分比。 */
    bossAccessoryChance: number;
    /** 精英死亡时直接掉落一件装备的百分比概率。 */
    eliteEquipmentChance: number;
    /** 首领死亡时直接掉落一件装备的百分比概率。 */
    bossEquipmentChance: number;
    /** 精英宝箱奖励权重，与奖励编号逐项对应。 */
    eliteRewardWeights: number[];
    /** 首领宝箱奖励权重，与奖励编号逐项对应。 */
    bossRewardWeights: number[];
    /** 消耗品子池编号与权重，奖励类型3使用。 */
    consumableIds?: number[];
    /** 消耗品子池相对权重。 */
    consumableWeights?: number[];
    /** 特殊奖励编号或掉落物品编号 */
    rewardIds: number[];
    /** 与奖励编号逐项对应的权重 */
    rewardWeights: number[];
    /** 与奖励编号逐项对应的数量 */
    rewardNum: number[];
    /** 一到五品质装备的权重 */
    equipmentQualityWeights: number[];
}

/** 已抽取的一份宝箱奖励 */
export type TreasureBoxReward =
    { kind: 'entry'; count: number } |
    { kind: 'equipment'; equipmentId: number } |
    { kind: 'item'; itemId: number; count: number };

/** 装备来源决定饰品条件概率，普通宝箱沿用精英的低饰品概率。 */
export type EquipmentDropSource = 'chest' | 'elite' | 'boss';

/** 按相对权重选取下标，零权重项不会被抽中 */
export function rollTreasureWeight(weights: readonly number[], random: () => number) {
    /** 当前抽取剩余权重 */
    let remainingWeight = random() * weights.reduce((sum, weight) => sum + weight, 0);
    for (let index = 0; index < weights.length; index++) {
        remainingWeight -= weights[index];
        if (remainingWeight < 0) {
            return index;
        }
    }
    throw new Error('[TreasureBoxRewardData] 权重抽取结果越界');
}

/** 校验并缓存当前关卡宝箱奖励，不参与地图种子计算 */
export class TreasureBoxRewardData {
    /** 每个地块生成概率 */
    public readonly boxWeights: number;
    /** 当前关卡奖励组 */
    private readonly _group: TreasureBoxRewardGroup;
    /** 起始宝箱的奖励权重，仅保留金币和词条 */
    private readonly _startingRewardWeights: number[];
    /** Boss 掉落宝箱的奖励权重，排除词条后保留其他奖励的相对权重 */
    private readonly _bossRewardWeights: number[];
    /** 按品质缓存可抽取装备编号 */
    private readonly _equipmentIdsByGrade: number[][] = [[], [], [], [], []];
    /** 头、衣、鞋和武器的同品质候选，武器仍为单件权重一。 */
    private readonly _standardEquipmentIdsByGrade: number[][] = [[], [], [], [], []];
    /** 项链和护符的同品质候选，两类合计使用饰品概率。 */
    private readonly _accessoryIdsByGrade: number[][] = [[], [], [], [], []];

    constructor(
        /** 当前地图宝箱配置 */
        mapData: TreasureBoxMapData,
        /** 全部宝箱奖励组 */
        groupTable: Record<string, TreasureBoxRewardGroup>,
        /** 装备配置表 */
        equipmentTable: Record<string, EquipmentRow>,
        /** 校验普通掉落物品的入口 */
        validateItem: (itemId: number) => void,
        /** 无尽装备掉落按主线概率乘零点八，其他模式保持原概率。 */
        private readonly _equipmentDropMultiplier = 1,
    ) {
        this.boxWeights = mapData.boxWeights;
        if (!Number.isFinite(this.boxWeights) || this.boxWeights < 0 || this.boxWeights > 100) {
            throw new Error(`[TreasureBoxRewardData] 宝箱概率必须为0到100: value=${this.boxWeights}`);
        }
        if (!Number.isSafeInteger(mapData.dropGroupId) || mapData.dropGroupId <= 0) {
            throw new Error('[TreasureBoxRewardData] 宝箱奖励组编号非法');
        }
        this._group = groupTable[String(mapData.dropGroupId)];
        if (this._group === undefined) {
            throw new Error(`[TreasureBoxRewardData] 奖励组不存在: id=${mapData.dropGroupId}`);
        }
        for (const chance of [this._group.eliteAccessoryChance, this._group.bossAccessoryChance]) {
            if (!Number.isFinite(chance) || chance < 0 || chance > 100) throw new Error('[TreasureBoxRewardData] 怪物饰品概率非法');
        }
        for (const chance of [this._group.eliteEquipmentChance, this._group.bossEquipmentChance]) {
            if (!Number.isFinite(chance) || chance < 0 || chance > 100) throw new Error('[TreasureBoxRewardData] 怪物装备掉落概率非法');
        }
        for (const weights of [this._group.eliteRewardWeights, this._group.bossRewardWeights]) {
            this.validateWeights(weights, 'monsterRewardWeights');
            if (weights.length !== this._group.rewardIds.length) throw new Error('[TreasureBoxRewardData] 怪物宝箱权重与奖励编号数量不一致');
        }
        this.validateWeights(this._group.rewardWeights, 'rewardWeights');
        if (this._group.rewardIds.length !== this._group.rewardWeights.length) {
            throw new Error('[TreasureBoxRewardData] 奖励编号和权重数量不一致');
        }
        if (!Array.isArray(this._group.rewardNum) || this._group.rewardNum.length !== this._group.rewardIds.length ||
            this._group.rewardNum.some(count => !Number.isSafeInteger(count) || count <= 0 || count > 2147483647)) {
            throw new Error('[TreasureBoxRewardData] 奖励数量必须与编号逐项对应，且为正整数并不超过2147483647');
        }
        for (let index = 0; index < this._group.rewardIds.length; index++) {
            /** 当前奖励编号 */
            const rewardId = this._group.rewardIds[index];
            if (!Number.isSafeInteger(rewardId) || rewardId <= 0) {
                throw new Error(`[TreasureBoxRewardData] 奖励编号非法: id=${rewardId}`);
            }
            if (this._group.rewardWeights[index] === 0) {
                continue;
            }
            if (rewardId > 500) {
                validateItem(rewardId);
            } else if (rewardId !== 1 && rewardId !== 2 && rewardId !== 3 && rewardId !== 4) {
                throw new Error(`[TreasureBoxRewardData] 预留奖励尚未实现，权重必须为0: id=${rewardId}`);
            }
        }
        if (this._group.rewardIds.some((id, index) => id === 3 && this._group.rewardWeights[index] > 0)) {
            this.validateWeights(this._group.consumableWeights, 'consumableWeights');
            if (this._group.consumableIds.length !== this._group.consumableWeights.length) {
                throw new Error('[TreasureBoxRewardData] 消耗品子池编号和权重长度不一致');
            }
            for (const id of this._group.consumableIds) validateItem(id);
        }
        if (this._group.rewardIds.some((id, index) => id === 4 && this._group.rewardWeights[index] > 0)) validateItem(20007);
        this._startingRewardWeights = this._group.rewardIds.map((id, index) =>
            id === 501 || id === 1 ? this._group.rewardWeights[index] : 0);
        this._bossRewardWeights = this._group.bossRewardWeights;
        if (this._group.rewardIds.some((id, index) => id === 2 && this._group.rewardWeights[index] > 0)) {
            this.validateWeights(this._group.equipmentQualityWeights, 'equipmentQualityWeights');
            if (this._group.equipmentQualityWeights.length !== 5) {
                throw new Error('[TreasureBoxRewardData] 装备品质权重必须包含一到五品质');
            }
            for (const [id, row] of Object.entries(equipmentTable)) {
                if (Number.isInteger(row.grade) && row.grade >= 1 && row.grade <= 5 && row.systemOnly !== true) {
                    // 同品质单件武器权重1、其他部位2，保持品质概率不变。
                    this._equipmentIdsByGrade[row.grade - 1].push(Number(id));
                    if (row.itemType !== 'weapon') this._equipmentIdsByGrade[row.grade - 1].push(Number(id));
                    /** 饰品与普通部位先分类，再在同一品质内抽取。 */
                    const pool = row.itemType === 'necklace' || row.itemType === 'amulet'
                        ? this._accessoryIdsByGrade[row.grade - 1] : this._standardEquipmentIdsByGrade[row.grade - 1];
                    pool.push(Number(id));
                    if (row.itemType !== 'weapon') pool.push(Number(id));
                }
            }
            for (let index = 0; index < 5; index++) {
                if (this._group.equipmentQualityWeights[index] > 0 && this._equipmentIdsByGrade[index].length === 0) {
                    throw new Error(`[TreasureBoxRewardData] 可抽取品质没有装备: grade=${index + 1}`);
                }
                if (this._group.equipmentQualityWeights[index] > 0 && (this._standardEquipmentIdsByGrade[index].length === 0
                    || this._accessoryIdsByGrade[index].length === 0)) throw new Error(`[TreasureBoxRewardData] 怪物装备分类池缺失: grade=${index + 1}`);
            }
        }
        this.validateWeights(this._startingRewardWeights, 'startingRewardWeights');
    }

    /** 校验权重配置，不将错误配置转换为默认奖励 */
    private validateWeights(weights: number[], field: string) {
        if (!Array.isArray(weights) || weights.length === 0 ||
            weights.some(weight => !Number.isFinite(weight) || weight < 0) ||
            weights.reduce((sum, weight) => sum + weight, 0) <= 0) {
            throw new Error(`[TreasureBoxRewardData] 权重配置非法: field=${field}`);
        }
    }

    /** 返回需提前加载图标的装备编号 */
    public getEquipmentIds() {
        return Array.from(new Set(this._equipmentIdsByGrade.flat()));
    }

    /** 每个地块独立抽取，随机入口默认使用非种子随机 */
    public shouldSpawn(random: () => number = Math.random) {
        return random() * 100 < this.boxWeights;
    }

    /** 按当前关卡品质权重抽取一件随机装备，沿用部位权重与系统装备排除规则 */
    public rollEquipmentReward(random: () => number = Math.random, source: EquipmentDropSource = 'chest'): TreasureBoxReward {
        /** 本件品质对应的装备候选 */
        const grade = rollTreasureWeight(this._group.equipmentQualityWeights, random);
        /** 先抽品质，再判定饰品；普通探索箱与精英合计2%，首领合计3%。 */
        const ids = random() * 100 < (source === 'boss' ? this._group.bossAccessoryChance : this._group.eliteAccessoryChance)
            ? this._accessoryIdsByGrade[grade] : this._standardEquipmentIdsByGrade[grade];
        return { kind: 'equipment', equipmentId: ids[Math.floor(random() * ids.length)] };
    }

    /** 死亡直接掉落只判定一次，命中固定一件，不改变品质与部位分布。 */
    public rollMonsterEquipmentCount(isBoss: boolean, random: () => number = Math.random) {
        /** 当前来源直接掉落装备的概率。 */
        const chance = isBoss ? this._group.bossEquipmentChance : this._group.eliteEquipmentChance;
        return random() * 100 < chance * this._equipmentDropMultiplier ? 1 : 0;
    }

    /** 起始宝箱只抽金币或词条，Boss 宝箱排除词条，装备另抽品质和装备 */
    public rollReward(random: () => number = Math.random, isStartingBox = false, isBossBox = false,
        source: EquipmentDropSource = isBossBox ? 'boss' : 'chest'): TreasureBoxReward[] {
        if (isBossBox) this.validateWeights(this._bossRewardWeights, 'bossRewardWeights');
        /** 本次宝箱类型对应的奖励权重 */
        const weights = source === 'elite' ? this._group.eliteRewardWeights
            : isBossBox || source === 'boss' ? this._bossRewardWeights
                : isStartingBox ? this._startingRewardWeights : this._group.rewardWeights;
        /** 本次抽中的奖励配置下标 */
        const index = rollTreasureWeight(weights, random);
        /** 当前奖励编号 */
        const rewardId = this._group.rewardIds[index];
        /** 当前奖励数量 */
        const count = this._group.rewardNum[index];
        if (rewardId === 1) {
            return [{ kind: 'entry', count }];
        }
        if (rewardId === 3) {
            /** 先抽消费奖励类别，再选子池中的实际物品。 */
            const itemId = this._group.consumableIds[rollTreasureWeight(this._group.consumableWeights, random)];
            return [{ kind: 'item', itemId, count }];
        }
        if (rewardId === 4) return [{ kind: 'item', itemId: 20007, count }];
        if (rewardId === 2) {
            // 保持其他奖励的原概率，装备未命中时本次不生成奖励。
            if (this._equipmentDropMultiplier < 1 && random() >= this._equipmentDropMultiplier) return [];
            /** 每件装备独立抽取后的奖励列表 */
            const rewards: TreasureBoxReward[] = [];
            for (let itemIndex = 0; itemIndex < count; itemIndex++) {
                rewards.push(this.rollEquipmentReward(random, source));
            }
            return rewards;
        }
        return [{ kind: 'item', itemId: rewardId, count }];
    }
}
