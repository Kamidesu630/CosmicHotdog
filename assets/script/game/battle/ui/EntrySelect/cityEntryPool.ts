/** 城市试验局专用，编号后缀按策划表顺序固定，独立于旧槽位系统。 */
export const CITY_ENTRY_GROUPS = {
    common: ['生命','防御','移动速度','暴击率','暴击伤害','拾取半径','爆炸半径','技能冷却'],
    projectile: ['弹丸伤害提升'],
    AR: ['射速加快','换弹加速','穿透概率','穿透目标增加','子弹点燃','子弹击退'],
    SG: ['射速加快','弹容量提升','弹丸数量增加','贯穿散弹','子弹击退','集束射击','扇形覆盖'],
    SMG: ['弹容量提升','弹道散布减少','连续压制','换弹加速','近距离伤害提升','追加子弹'],
    MG: ['弹容量提升','换弹加速','子弹击退','弹道散布减少','持续火力','重型穿甲弹'],
    airstrike: ['航弹投掷数量增加','轰炸区域扩大','空袭冷却缩减'],
    strafe: ['机炮扫射伤害提升','扫射距离增加','机炮冷却缩减'],
    naval: ['炮弹散布缩小','炮弹数量增加','舰炮冷却缩减'],
    barrage: ['导弹数量增加','覆盖范围扩大','轰炸冷却缩减'],
} as const;

/** 编号固定为组名和两位表内序号；后续新增只追加，改显示名不改编号。 */
type CityEntryGroup = keyof typeof CITY_ENTRY_GROUPS;

/** 局内强化限制，总次数和抽取权重暂定。 */
export const CITY_ENTRY_RULES = {
    /** 每局可免费更换手牌的次数。 */
    freeRerolls: 1,
    levelCap: 5, totalCap: 100, choices: 3, weight: 1, repeatWeight: 1,
    weapons: { rifle: 'AR', shotgun: 'SG', smg: 'SMG', hmg: 'MG' },
    heroes: { 1: ['airstrike','strafe'], 2: ['naval','barrage'] },
    requires: { 'AR-04': 'AR-03' },
    excludes: { 'SG-06': 'SG-07', 'SG-07': 'SG-06' },
} as const;

/** 新词条与已持有词条的相对权重，零表示不抽取。 */
interface CityEntryWeights {
    /** 未取得的词条。 */
    weight: number;
    /** 已取得但未满级的词条。 */
    repeatWeight: number;
}

/** 编号只取原表位置，不受抽取顺序或过滤结果影响。 */
function entryId(group: CityEntryGroup, index: number) {
    return group + '-' + String(index + 1).padStart(2, '0');
}

/** 只在模块加载时建立编号和显示名映射。 */
export const CITY_ENTRY_NAMES: ReadonlyMap<string, string> = new Map(
    (Object.keys(CITY_ENTRY_GROUPS) as CityEntryGroup[]).flatMap(group =>
        CITY_ENTRY_GROUPS[group].map((name, index): [string, string] => [entryId(group, index), name])),
);

/** 每局独立持有，只处理词条选择，不读取战斗组件或旧词条槽位。 */
export class CityEntryPool {
    /** 当前角色和武器可用的固定编号。 */
    private readonly ids: string[];
    /** 已取得的累计等级。 */
    protected readonly levels = new Map<string, number>();
    /** 上一次有效抽取，成功选择或重新抽取后失效。 */
    protected readonly offered = new Set<string>();
    /** 本局权重快照。 */
    private readonly weights: CityEntryWeights;
    /** 同组内不能同时发放的方向。 */
    protected readonly excludes: Readonly<Record<string, string>> = CITY_ENTRY_RULES.excludes;
    /** 已成功强化的次数。 */
    protected used = 0;

    constructor(hero: keyof typeof CITY_ENTRY_RULES.heroes, weapon: keyof typeof CITY_ENTRY_RULES.weapons,
        weights: CityEntryWeights = CITY_ENTRY_RULES) {
        if ((hero !== 1 && hero !== 2) || !Object.prototype.hasOwnProperty.call(CITY_ENTRY_RULES.weapons, weapon)) {
            throw new RangeError('城市词条角色或武器无效');
        }
        if (![weights.weight, weights.repeatWeight].every(value => Number.isFinite(value) && value >= 0)) {
            throw new RangeError('城市词条权重必须为非负有限数');
        }
        this.weights = { weight: weights.weight, repeatWeight: weights.repeatWeight };
        /** 按策划表分组，角色只带入自己的两项支援。 */
        const groups: CityEntryGroup[] = ['common', CITY_ENTRY_RULES.weapons[weapon], 'projectile',
            ...CITY_ENTRY_RULES.heroes[hero]];
        this.ids = groups.flatMap(group => CITY_ENTRY_GROUPS[group].map((_, index) => entryId(group, index)));
    }

    /** 当前已消耗的强化次数。 */
    public get total() { return this.used; }

    /** 未取得的编号按零级处理。 */
    public level(id: string) { return this.levels.get(id) ?? 0; }

    /** 权重不改变资格，霰弹两种方向任选其一后才排除另一项。 */
    public candidates(): string[] {
        if (this.used >= CITY_ENTRY_RULES.totalCap) return [];
        /** 配置中没有前置或互斥关系的词条可直接参与。 */
        const requires: Readonly<Record<string, string>> = CITY_ENTRY_RULES.requires;
        return this.ids.filter(id => this.level(id) < CITY_ENTRY_RULES.levelCap
            && (!requires[id] || this.level(requires[id]) > 0)
            && (!this.excludes[id] || this.level(this.excludes[id]) === 0));
    }

    /** 按权重不放回抽取。空池、全零权重或达到总上限时返回空数组。 */
    public draw(random: () => number = Math.random): string[] {
        this.offered.clear();
        /** 抽取结束后统一发牌。 */
        const result = this.sampleHand(random);
        for (const id of result) this.offered.add(id);
        return result;
    }

    /** 同一互斥对只算一项，最后一手最多发到总上限。 */
    protected handSize(ids: string[]) {
        /** 对称互斥对在两个方向都可用时只保留一个计数。 */
        const count = ids.filter(id => !this.excludes[id] || id < this.excludes[id] || !ids.includes(this.excludes[id])).length;
        return Math.min(count, CITY_ENTRY_RULES.choices, CITY_ENTRY_RULES.totalCap - this.used);
    }

    /** 刷新时优先抽取原手牌之外的编号，不足再补回仍然合法的旧牌。 */
    protected sampleHand(random: () => number) {
        /** 仅保留本轮可抽取的词条。 */
        const available = this.candidates().map(id => ({
            id, weight: this.level(id) > 0 ? this.weights.repeatWeight : this.weights.weight,
        })).filter(entry => entry.weight > 0);
        /** 先在本地完成抽取，随机源异常时不留下半轮选项。 */
        const result: string[] = [];
        /** 末手也必须能一次性全部获得。 */
        const limit = Math.min(CITY_ENTRY_RULES.choices, CITY_ENTRY_RULES.totalCap - this.used);
        while (available.length && result.length < limit) {
            /** 若有新牌，暂时跳过已展示的选项。 */
            const fresh = this.offered.size ? available.filter(entry => !this.offered.has(entry.id)) : [];
            /** 当前参与加权的候选。 */
            const pool = fresh.length ? fresh : available;
            /** 按本轮最大值归一，避免有限大权重相加溢出。 */
            const scale = Math.max(...pool.map(entry => entry.weight));
            /** 每移出一项后重算剩余总权重。 */
            const sum = pool.reduce((value, entry) => value + entry.weight / scale, 0);
            /** 随机数必须落在左闭右开区间。 */
            const sample = random();
            if (!Number.isFinite(sample) || sample < 0 || sample >= 1) throw new RangeError('抽选随机值应在 [0, 1) 内');
            /** 加权区间内的目标位置。 */
            const target = sample * sum;
            /** 当前区间上界。 */
            let end = 0;
            /** 从累计权重中定位选项。 */
            const index = pool.findIndex(entry => {
                end += entry.weight / scale;
                return end > target;
            });
            /** 取走本张及其互斥方向，下一次采样重新计算权重。 */
            const selected = pool[index < 0 ? pool.length - 1 : index];
            result.push(selected.id);
            available.splice(available.indexOf(selected), 1);
            /** 本轮不可再展示的另一方向。 */
            const blocked = this.excludes[selected.id];
            if (blocked) {
                /** 对向牌可能已因权重为零被过滤。 */
                const other = available.findIndex(entry => entry.id === blocked);
                if (other >= 0) available.splice(other, 1);
            }
        }
        return result;
    }

    /** 每轮只接受一次当前选项。无效选择不扣次数，也不清除其他有效选项。 */
    public choose(id: string): boolean {
        return this.commit([id]);
    }

    /** 发牌与读档共用互斥校验。 */
    protected compatible(ids: string[]) {
        return !ids.some(id => ids.includes(this.excludes[id]));
    }

    /** 只提交当前手牌的子集。全部校验通过后才改变等级及累计获得量。 */
    protected commit(ids: string[]) {
        /** 所有选项均按提交前的等级校验，不能在同一手内解锁后置项。 */
        const eligible = this.candidates();
        if (!ids.length || this.used + ids.length > CITY_ENTRY_RULES.totalCap
            || new Set(ids).size !== ids.length || !this.compatible(ids)
            || ids.some(id => !this.offered.has(id) || !eligible.includes(id))) return false;
        for (const id of ids) this.levels.set(id, this.level(id) + 1);
        this.used += ids.length;
        this.offered.clear();
        return true;
    }
}
