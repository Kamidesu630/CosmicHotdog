import { CITY_ENTRY_RULES, CityEntryPool } from './cityEntryPool';

/** 仅记录选择事实和当前一轮，效果始终由等级推导。 */
export interface CityEntrySave {
    /** 缺失为九组首版，第二至五版依次开放四枪，第六版开放空袭，第七版开放扫射，第八版开放舰炮，第九版开放地毯式轰炸。 */
    version?: 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    /** 未提交的旧短牌，沿用 true 表示九组，15 表示已有武器专属，18 表示已开放本职业第一项支援。 */
    legacyHand?: true | 15 | 18;
    /** 本局城市职业。 */
    hero: number;
    /** 本局锁定枪型。 */
    weapon: keyof typeof CITY_ENTRY_RULES.weapons;
    /** 开始发放强化机会时的英雄等级，老档不补发。 */
    startLevel: number;
    /** 已取得的稳定编号与等级。 */
    levels: [string, number][];
    /** 已成功提交的次数。 */
    total: number;
    /** 待处理机会数，含已发出的这一轮。 */
    pending: number;
    /** 原顺序保存本轮候选，不因续局刷新。 */
    choices: string[];
}

/** 本局开放的通用及直接弹丸编号。 */
function isShared(id: string) {
    return id.startsWith('common-') || id === 'projectile-01';
}

/** 有效组数包含六项可共存的武器专属，霰弹互斥方向只计一次。 */
function activeGroups(hero: 1 | 2, version = 9) {
    if (hero === 2) return version >= 9 ? 21 : version === 8 ? 18 : 15;
    return version >= 7 ? 21 : version === 6 ? 18 : 15;
}

/** 每局只开放已接入实际效果的词条。 */
export class CityEntrySession extends CityEntryPool {
    /** 未选择的升级次数。 */
    private pending = 0;
    /** 旧档不足三张的待选组在下一次选择前保持原样。 */
    private legacyHand: CityEntrySave['legacyHand'];
    /** 仅统计实际可取得的组，包含尚未解锁的步枪穿透后置项。 */
    private readonly capacity: number;

    constructor(
        /** 锁定职业。 */
        private readonly hero: 1 | 2,
        /** 锁定武器。 */
        private readonly weapon: CityEntrySave['weapon'],
        /** 老档从当前英雄等级起算。 */
        private readonly startLevel = 1,
    ) {
        super(hero, weapon);
        this.capacity = Math.min(activeGroups(hero)
            * CITY_ENTRY_RULES.levelCap, CITY_ENTRY_RULES.totalCap);
    }

    public candidates() {
        return super.candidates().filter(id => isShared(id) || id.startsWith('AR-') || id.startsWith('SG-')
            || id.startsWith('SMG-') || id.startsWith('MG-')
            || id.startsWith('airstrike-') || id.startsWith('strafe-') || id.startsWith('naval-') || id.startsWith('barrage-'));
    }

    /** 通用爆炸半径暂取每级增加基础半径的百分之十。 */
    public get blastScale() { return 1 + this.level('common-07') * 0.1; }

    /** 支援冷却暂取每级缩短基础冷却的百分之五，只在释放时确定。 */
    public get cooldownScale() { return 1 - this.level('common-08') * 0.05; }

    /** 空袭每级多一个爆点。 */
    public get airstrikeCount() { return 4 + this.level('airstrike-01'); }

    /** 空袭半径每级增加百分之十，与通用半径相乘。 */
    public get airstrikeRadiusScale() { return this.blastScale * (1 + this.level('airstrike-02') * 0.1); }

    /** 空袭冷却每级缩短百分之五，与通用冷却相乘。 */
    public get airstrikeCooldownScale() { return this.cooldownScale * (1 - this.level('airstrike-03') * 0.05); }

    /** 扫射每级增加百分之十基础伤害。 */
    public get strafeDamageScale() { return 1 + this.level('strafe-01') * 0.1; }

    /** 扫射每级增加百分之十基础长度，不改变选点上限。 */
    public get strafeLengthScale() { return 1 + this.level('strafe-02') * 0.1; }

    /** 扫射冷却每级缩短百分之五，与通用冷却相乘。 */
    public get strafeCooldownScale() { return this.cooldownScale * (1 - this.level('strafe-03') * 0.05); }

    /** 舰炮落点集中等级，零级沿用原分布。 */
    public get navalFocus() { return this.level('naval-01'); }

    /** 舰炮每级多三个落点。 */
    public get navalCount() { return 15 + 3 * this.level('naval-02'); }

    /** 舰炮冷却每级缩短百分之五，与通用冷却相乘。 */
    public get navalCooldownScale() { return this.cooldownScale * (1 - this.level('naval-03') * 0.05); }

    /** 地毯式轰炸每级增加一个落点。 */
    public get barrageCount() { return 9 + this.level('barrage-01'); }

    /** 地毯式轰炸半径每级增加百分之十，与通用半径相乘。 */
    public get barrageRadiusScale() { return this.blastScale * (1 + this.level('barrage-02') * 0.1); }

    /** 地毯式轰炸冷却每级缩短百分之五，与通用冷却相乘。 */
    public get barrageCooldownScale() { return this.cooldownScale * (1 - this.level('barrage-03') * 0.05); }

    /** 同一等级事件不重复发放，连续升级排队，不覆盖已发出的牌。 */
    public onLevelUp(level: number) {
        if (!Number.isSafeInteger(level) || level <= this.startLevel + this.total + this.pending) return;
        this.pending = Math.min(this.capacity, level - this.startLevel) - this.total;
        this.draw();
    }

    /** 未升级时不能刷牌，同一轮重复读取保持顺序。 */
    public draw(random: () => number = Math.random) {
        if (this.pending === 0 || this.offered.size > 0) return Array.from(this.offered);
        return super.draw(random);
    }

    /** 仅成功强化后消耗一次机会，再按新等级生成下一轮。 */
    public choose(id: string) {
        if (!super.choose(id)) return false;
        this.legacyHand = undefined;
        this.pending--;
        this.draw();
        return true;
    }

    public snapshot(): CityEntrySave {
        return {
            version: 9, ...(this.legacyHand ? { legacyHand: this.legacyHand } : {}),
            hero: this.hero, weapon: this.weapon, startLevel: this.startLevel,
            levels: Array.from(this.levels), total: this.total,
            pending: this.pending, choices: Array.from(this.offered),
        };
    }

    /** 在独立实例上校验整份可选数据，异常时不返回半份成长。 */
    public static restore(hero: 1 | 2, weapon: CityEntrySave['weapon'], level: number, data?: CityEntrySave) {
        if (data === undefined) return new CityEntrySession(hero, weapon, level);
        if (!data || data.hero !== hero || data.weapon !== weapon || !Number.isSafeInteger(data.startLevel)
            || data.startLevel < 1 || data.startLevel > level || !Array.isArray(data.levels)
            || !Number.isSafeInteger(data.pending) || data.pending < 0 || !Array.isArray(data.choices)) {
            throw new Error('城市词条身份、起始等级或队列格式异常');
        }
        /** 按存档版号判断该枪型是否仅开放通用九组。 */
        const old = data.version === undefined || (data.version === 2 && weapon === 'shotgun')
            || ((data.version === 2 || data.version === 3) && weapon === 'smg')
            || (weapon === 'hmg' && (data.version === 2 || data.version === 3 || data.version === 4));
        if (!old && ![2, 3, 4, 5, 6, 7, 8, 9].includes(data.version)) throw new Error('城市词条版本异常');
        /** 按原版本与职业确定当时能取得的组数。 */
        const groups = old ? 9 : activeGroups(hero, data.version);
        /** 旧短牌必须源自当时已经扩过的池，不能跨职业或提前声明后续版本。 */
        if (data.legacyHand !== undefined && !(data.legacyHand === true && groups > 9
            || data.legacyHand === 15 && groups > 15 || data.legacyHand === 18 && groups > 18)) {
            throw new Error('城市词条短牌版本异常');
        }
        /** 按原版本截断历史机会，扩池后下一次升级只多一次。 */
        const start = groups < activeGroups(hero)
            ? Math.max(data.startLevel, level - groups * CITY_ENTRY_RULES.levelCap) : data.startLevel;
        /** 恢复期间不发奖励事件、不重抽、不调用升级逻辑。 */
        const session = new CityEntrySession(hero, weapon, start);
        /** 未提交的旧短牌按发牌时的范围验档，新增机会可以正常排队。 */
        const handGroups = data.legacyHand === true ? 9 : data.legacyHand ?? groups;
        /** 尚未提交旧牌时不能已选择扩池新增项。 */
        const allowed = (id: string) => handGroups === 9 ? isShared(id)
            : (handGroups >= 18 || !(id.startsWith('airstrike-') || id.startsWith('naval-')))
            && (handGroups >= 21 || !(id.startsWith('strafe-') || id.startsWith('barrage-')));
        /** 穿透后置项可能在前置项之前写入，读取完整等级后再校验依赖。 */
        const ids = session.candidates().filter(allowed);
        if (handGroups !== 9 && weapon === 'rifle') ids.push('AR-04');
        if (data.levels.length > ids.length) throw new Error('城市词条数量异常');
        for (const pair of data.levels) {
            if (!Array.isArray(pair) || pair.length !== 2 || !ids.includes(pair[0]) || session.levels.has(pair[0])
                || !Number.isInteger(pair[1]) || pair[1] < 1 || pair[1] > CITY_ENTRY_RULES.levelCap) {
                throw new Error('城市词条编号重复、未开放或等级异常');
            }
            session.levels.set(pair[0], pair[1]);
            session.used += pair[1];
        }
        if (session.level('AR-04') && !session.level('AR-03')) throw new Error('步枪穿透前置缺失');
        if (session.level('SG-06') && session.level('SG-07')) throw new Error('霰弹枪互斥方向冲突');
        if (data.total !== session.total || data.pending + session.total !== Math.min(session.capacity, level - start)) {
            throw new Error('城市词条已用次数与升级机会不符');
        }
        /** 待选牌必须数量正确、彼此不同且仍然可选。 */
        const eligible = session.candidates().filter(allowed);
        if (data.legacyHand && (!data.pending || !eligible.length || eligible.length >= CITY_ENTRY_RULES.choices)) {
            throw new Error('旧版短牌标记异常');
        }
        if (data.choices.length !== (data.pending ? Math.min(CITY_ENTRY_RULES.choices, eligible.length) : 0)
            || new Set(data.choices).size !== data.choices.length || data.choices.some(id => !eligible.includes(id))) {
            throw new Error('城市词条待选项异常');
        }
        session.pending = data.pending;
        if (handGroups < activeGroups(hero) && data.pending && data.choices.length < CITY_ENTRY_RULES.choices) {
            session.legacyHand = handGroups === 9 ? true : handGroups === 15 ? 15 : 18;
        }
        for (const id of data.choices) session.offered.add(id);
        return session;
    }
}
