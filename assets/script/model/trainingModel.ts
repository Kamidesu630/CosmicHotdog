import { TRAINING_V1, type TrainingPoint, type TrainingRoute } from './trainingCatalog';
import type { TalentRow, TalentType } from './talentData';

/** 仅训练子字段使用该版号。owned 按购买时间记录，不含旧天赋等级。 */
export interface TrainingProgress {
    readonly v: 1;
    readonly catalog: 1;
    readonly rev: number;
    readonly owned: readonly string[];
}

/** 由同一账号快照派生的只读视图。 */
export interface TrainingSnapshot {
    readonly rev: number;
    readonly counts: Readonly<Record<TrainingRoute, number>>;
    readonly gold: number;
    readonly total: number;
    readonly full: boolean;
    readonly price: number | null;
    readonly totals: Readonly<Record<TalentType, number>>;
    readonly training: TrainingProgress;
}

/** 点击时冻结报价。 */
export interface TrainingQuote {
    readonly nodeId: string;
    readonly expectedRev: number;
    readonly quotedPrice: number;
}

/** 供界面区分已购、未解锁、余额不足与可提交四种状态。 */
export interface TrainingInspection {
    readonly status: 'owned' | 'locked' | 'insufficient' | 'ready';
    readonly rankGap: number;
    readonly totalGap: number;
    readonly missingGold: number;
}

/** 仅表示计算出的候选快照，未发生账号扣费。 */
export type TrainingCandidate =
    | { status: 'candidate'; snapshot: TrainingSnapshot }
    | { status: 'invalid' | 'owned' | 'stale' | 'locked' | 'insufficient'; snapshot: TrainingSnapshot };

/** 由账号层返回的最终结果，区别于纯计算候选。 */
export interface TrainingResult {
    readonly status: 'success' | 'stale' | 'locked' | 'insufficient' | 'failed';
    readonly snapshot: TrainingSnapshot;
}

/** 仅供下一批账号层实现，成功必须以持久化结果为准。 */
export interface TrainingSource {
    readonly catalog: TrainingCatalog;
    read(): TrainingSnapshot;
    buy(quote: TrainingQuote): Promise<TrainingResult>;
}

/** 只保存本局已购轨迹与属性，不携带钱包或旧天赋。 */
export type CityTraining = TrainingProgress & Pick<TrainingSnapshot, 'totals'>;

/** 新局只读一次已验证的同一账号快照。 */
export function freezeCityTraining(source: TrainingSource): CityTraining {
    const state = source.read();
    return Object.freeze({ ...state.training, totals: state.totals });
}

/** 续局只用版本化配置重放轨迹，逐项验证原值。 */
export function restoreCityTraining(catalog: TrainingCatalog, data: CityTraining): CityTraining {
    if (!data || !data.totals || Array.isArray(data.totals)) throw new Error('[训练] 缺少局内属性');
    const { totals, ...progress } = data;
    const state = new TrainingModel(catalog, progress, 0).read();
    const keys = Object.keys(state.totals) as TalentType[];
    if (Object.keys(totals).length !== keys.length || keys.some(key => totals[key] !== state.totals[key])) {
        throw new Error('[训练] 局内属性与记录不符');
    }
    return Object.freeze({ ...state.training, totals: state.totals });
}

/** 每条路线的展示顺序及长度。 */
const lengths = { fire: 36, guard: 30, vital: 31, mobility: 3 } as const;
/** 属性归属独立核验，防止把同一属性放入不同路线。 */
const routes: Record<TalentType, TrainingRoute> = {
    attack: 'fire', critRate: 'fire', critDamage: 'fire', monsterDamageBonus: 'fire', bossDamageBonus: 'fire',
    armor: 'guard', monsterDamageReduction: 'guard', bossDamageReduction: 'guard',
    maxHp: 'vital', healthRegen: 'vital', moveSpeed: 'mobility',
};

/** 一次核对冻结表，之后仅按稳定 ID、路线等级及全局总点数查询。 */
export class TrainingCatalog {
    readonly tracks: Readonly<Record<TrainingRoute, readonly TrainingPoint[]>>;
    readonly prices: readonly number[];
    /** 节点索引不对调用方暴露。 */
    private readonly byId: Record<string, TrainingPoint> = Object.create(null);

    constructor(table: Record<string, TalentRow>) {
        if (!table || Array.isArray(table) || Object.keys(table).length !== 100) throw new Error('[训练] 原表应为100行');
        /** 按显式等级写入，不依赖行的枚举顺序。 */
        const prices: number[] = [];
        /** 四线按固定 rank 入位，配置顺序不影响 ID。 */
        const tracks: Record<TrainingRoute, TrainingPoint[]> = { fire: [], guard: [], vital: [], mobility: [] };
        for (const p of TRAINING_V1) {
            /** 旧表行与训练属性单位。 */
            const row = table[p.sourceLevel];
            const scale = p.stat === 'critRate' || p.stat === 'critDamage' ? 100 : 1;
            if (!Number.isInteger(p.sourceLevel) || p.sourceLevel < 1 || p.sourceLevel > 100
                || !Object.prototype.hasOwnProperty.call(table, p.sourceLevel) || !row || row.level !== p.sourceLevel
                || row.talentType !== p.stat || !Number.isFinite(row.value) || row.value <= 0 || row.value * scale !== p.delta
                || row.price !== p.sourcePrice || !Number.isSafeInteger(row.price) || row.price <= 0
                || prices[p.sourceLevel - 1] !== undefined) {
                throw new Error('[训练] 原表行不一致 ' + p.sourceLevel);
            }
            /** 基础三项按本线前置，特殊属性另查总次数。 */
            const base = p.stat === 'attack' || p.stat === 'armor' || p.stat === 'maxHp';
            if (p.threshold !== (base ? 0 : p.sourceLevel - 1) || routes[p.stat] !== p.route
                || !Number.isInteger(p.rank) || p.rank < 1 || p.rank > lengths[p.route]
                || tracks[p.route][p.rank - 1] !== undefined || this.has(p.id)
                || !/^(fire|guard|vital|mobility)\.\d{3}$/.test(p.id) || !p.id.startsWith(p.route + '.')
                || Number(p.id.slice(-3)) !== p.rank) {
                throw new Error('[训练] 节点配置不一致 ' + p.id);
            }
            this.byId[p.id] = p;
            prices[p.sourceLevel - 1] = p.sourcePrice;
            tracks[p.route][p.rank - 1] = p;
        }
        if (Object.keys(this.byId).length !== 100 || prices.reduce((sum, n) => sum + n, 0) !== 744452) {
            throw new Error('[训练] 节点总数或总价不符');
        }
        for (const line of Object.values(tracks)) {
            if (line.some((p, i) => i > 0 && p.sourceLevel <= line[i - 1].sourceLevel)) throw new Error('[训练] 线内顺序不符');
            Object.freeze(line);
        }
        Object.freeze(this.byId);
        this.tracks = Object.freeze(tracks);
        this.prices = Object.freeze(prices);
        Object.freeze(this);
    }

    public point(id: string) {
        if (!this.has(id)) throw new Error('[训练] 未知节点');
        return this.byId[id];
    }

    public has(id: string) { return typeof id === 'string' && this.byId[id] !== undefined; }
}

/** 从单份训练记录及余额构造，不持有账号引用，不能原地提交。 */
export class TrainingModel {
    /** 一次校验后复用当前只读快照。 */
    private readonly snapshot: TrainingSnapshot;

    constructor(readonly catalog: TrainingCatalog, progress: unknown, gold: number) {
        if (!Number.isSafeInteger(gold) || gold < 0) throw new Error('[训练] 非法余额');
        /** 仅缺字段视作从未训练。 */
        const data = (progress === undefined ? { v: 1, catalog: 1, rev: 0, owned: [] } : progress) as TrainingProgress;
        if (!data || typeof data !== 'object' || Array.isArray(data) || Object.keys(data).length !== 4
            || !['v', 'catalog', 'rev', 'owned'].every(key => Object.prototype.hasOwnProperty.call(data, key))) {
            throw new Error('[训练] 非法训练字段');
        }
        /** 一次读取版本和购买序列，重放和返回使用同一份副本。 */
        const { v, catalog: version, rev, owned } = data;
        if (v !== 1 || version !== 1 || !Array.isArray(owned) || rev !== owned.length || rev > 100) {
            throw new Error('[训练] 非法训练版本或进度');
        }
        /** 校验和持有使用同一个普通数组。 */
        const history = owned.slice();
        /** 不信任外部等级与累计值，逐次重放前置条件。 */
        const counts = { fire: 0, guard: 0, vital: 0, mobility: 0 };
        /** 条件增减伤与面板属性分别保留。 */
        const totals: Record<TalentType, number> = {
            attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, healthRegen: 0, critRate: 0, critDamage: 0,
            monsterDamageBonus: 0, bossDamageBonus: 0, monsterDamageReduction: 0, bossDamageReduction: 0,
        };
        for (let i = 0; i < rev; i++) {
            /** 先核对购买时点，再累计该节点。 */
            const p = catalog.point(history[i]);
            if (p.rank !== counts[p.route] + 1 || i < p.threshold) throw new Error('[训练] 重复、断档或未达门槛 ' + p.id);
            counts[p.route]++;
            totals[p.stat] += p.delta;
        }
        /** 与调用方的数组分离，禁止修改已校验历史。 */
        const training: TrainingProgress = Object.freeze({ v: 1, catalog: 1, rev, owned: Object.freeze(history) });
        const full = rev === catalog.prices.length;
        this.snapshot = Object.freeze({ training, gold, rev, total: rev, full,
            price: full ? null : catalog.prices[rev], counts: Object.freeze(counts), totals: Object.freeze(totals) });
        Object.freeze(this);
    }

    public read() { return this.snapshot; }

    /** 满线返回空，未解锁时仍返回下一点以展示锁因。 */
    public next(route: TrainingRoute) {
        if (typeof route !== 'string' || !Object.prototype.hasOwnProperty.call(lengths, route)) throw new Error('[训练] 未知路线');
        const count = this.snapshot.counts[route];
        return count === lengths[route] ? null : this.catalog.tracks[route][count];
    }

    public inspect(id: string): TrainingInspection {
        /** 同时返回本线前置差额、总次数差额及余额差额。 */
        const p = this.catalog.point(id);
        const s = this.snapshot;
        const rankGap = Math.max(0, p.rank - 1 - s.counts[p.route]);
        const totalGap = Math.max(0, p.threshold - s.total);
        const owned = p.rank <= s.counts[p.route];
        const missingGold = owned || rankGap || totalGap || s.price === null ? 0 : Math.max(0, s.price - s.gold);
        const status = owned ? 'owned' : rankGap || totalGap ? 'locked' : missingGold ? 'insufficient' : 'ready';
        return { status, rankGap, totalGap, missingGold };
    }

    public quote(nodeId: string): TrainingQuote | null {
        if (this.inspect(nodeId).status !== 'ready' || this.snapshot.price === null) return null;
        return Object.freeze({ nodeId, expectedRev: this.snapshot.rev, quotedPrice: this.snapshot.price });
    }

    /** 仅返回新快照建议值。调用方须另行串行提交，不得将 candidate 作为到账通知。 */
    public candidate(q: TrainingQuote): TrainingCandidate {
        /** 拒绝请求时始终返回原快照。 */
        const snapshot = this.snapshot;
        if (!q || typeof q !== 'object' || Array.isArray(q)
            || !['nodeId', 'expectedRev', 'quotedPrice'].every(key => Object.prototype.hasOwnProperty.call(q, key))) {
            return { status: 'invalid', snapshot };
        }
        /** 固定本次请求，禁止校验后再次从调用方读取价格或目标节点。 */
        const { nodeId, expectedRev, quotedPrice } = q;
        if (!this.catalog.has(nodeId) || !Number.isSafeInteger(expectedRev) || expectedRev < 0
            || expectedRev > 100 || !Number.isSafeInteger(quotedPrice) || quotedPrice <= 0) {
            return { status: 'invalid', snapshot };
        }
        const state = this.inspect(nodeId);
        if (state.status === 'owned') return { status: 'owned', snapshot };
        if (expectedRev !== snapshot.rev || quotedPrice !== snapshot.price) return { status: 'stale', snapshot };
        if (state.status === 'locked' || state.status === 'insufficient') return { status: state.status, snapshot };
        /** 同一候选中余额与新增节点不可分离。 */
        const training = { v: 1, catalog: 1, rev: snapshot.rev + 1, owned: [...snapshot.training.owned, nodeId] };
        const next = new TrainingModel(this.catalog, training, snapshot.gold - snapshot.price);
        return { status: 'candidate', snapshot: next.read() };
    }
}
