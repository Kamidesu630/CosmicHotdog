/** 天赋配置中的稳定属性类型 */
export type TalentType = 'attack' | 'armor' | 'maxHp' | 'moveSpeed' | 'critRate' | 'critDamage'
    | 'monsterDamageReduction' | 'bossDamageReduction' | 'monsterDamageBonus' | 'bossDamageBonus' | 'healthRegen';

/** 单个天赋点配置，数值为本级新增量 */
export interface TalentRow {
    /** 顺序等级 */
    level: number;
    /** 加成属性 */
    talentType: TalentType;
    /** 本级新增数值，暴击属性使用小数比例 */
    value: number;
    /** 进化金币价格 */
    price: number;
}

/** 天赋属性显示信息 */
export const TALENT_PRESENTATION: Readonly<Record<TalentType, { name: string; icon: number }>> = {
    attack: { name: '攻击力', icon: 1 }, armor: { name: '防御力', icon: 2 }, maxHp: { name: '生命值', icon: 3 },
    moveSpeed: { name: '移动速度', icon: 4 }, critRate: { name: '暴击率', icon: 5 }, critDamage: { name: '暴击伤害', icon: 6 },
    monsterDamageReduction: { name: '怪物伤害减免', icon: 7 }, bossDamageReduction: { name: 'Boss伤害减免', icon: 8 },
    monsterDamageBonus: { name: '对怪物伤害', icon: 9 }, bossDamageBonus: { name: '对Boss伤害', icon: 10 },
    healthRegen: { name: '生命恢复', icon: 0 },
};

/** 本级天赋的属性说明 */
export function getTalentDescription(row: TalentRow) {
    /** 暴击属性的比例转为界面百分数 */
    const isRatio = row.talentType === 'critRate' || row.talentType === 'critDamage';
    /** 消除小数乘法的显示尾差 */
    const value = Number((row.value * (isRatio ? 100 : 1)).toFixed(6));
    return `${TALENT_PRESENTATION[row.talentType].name}+${value}${isRatio ? '%' : ''}`;
}

/** 账号天赋进度与累计属性，配置和汇总仅在需要时计算 */
export class TalentData {
    /** 已进化的最后一个等级 */
    private _level = 0;
    /** 首次读取后缓存的有序配置 */
    private _rows: TalentRow[] = null;
    /** 当前进度的累计属性 */
    private _totals: Readonly<Record<TalentType, number>> = null;

    constructor(
        /** 读取统一配置缓存 */
        private readonly _getTable: () => Record<string, TalentRow>,
        /** 保存本次进度并扣除金币 */
        private readonly _purchase: (price: number) => void,
        /** 读取当前持有金币 */
        private readonly _getGold: () => number,
    ) {}

    public get level() { return this._level; }

    public get rows() {
        if (this._rows === null) {
            /** 等级从低到高的完整配置 */
            const rows = Object.values(this._getTable()).sort((left, right) => left.level - right.level);
            if (rows.length === 0) throw new Error('[TalentData] 天赋配置为空');
            for (let index = 0; index < rows.length; index++) {
                /** 当前配置行 */
                const row = rows[index];
                if (row.level !== index + 1 || !Object.hasOwnProperty.call(TALENT_PRESENTATION, row.talentType)
                    || !Number.isFinite(row.value) || row.value <= 0 || !Number.isSafeInteger(row.price) || row.price <= 0) {
                    throw new Error(`[TalentData] 天赋配置非法: level=${row.level}`);
                }
            }
            if (this._level > rows.length) throw new Error(`[TalentData] 存档等级超出配置: level=${this._level}`);
            this._rows = rows;
        }
        return this._rows;
    }

    /** 仅下一等级允许进化，重复点击和越级点击按正常业务状态处理 */
    public evolve(level: number) {
        if (level !== this._level + 1 || level > this.rows.length) return 'unavailable';
        /** 本次进化配置 */
        const row = this.rows[level - 1];
        if (this._getGold() < row.price) return 'insufficientGold';
        this._level = level;
        this._totals = null;
        try {
            this._purchase(row.price);
        } catch (error) {
            this._level--;
            this._totals = null;
            throw error;
        }
        return 'success';
    }

    /** 旧存档缺少天赋字段时从零开始，非法进度显式报错 */
    public restore(level: number | undefined) {
        /** 旧版本迁移后的实际等级 */
        const restoredLevel = level === undefined ? 0 : level;
        if (!Number.isSafeInteger(restoredLevel) || restoredLevel < 0) throw new Error(`[TalentData] 天赋存档等级非法: ${restoredLevel}`);
        if (this._rows !== null && restoredLevel > this._rows.length) throw new Error('[TalentData] 存档等级超出天赋配置');
        this._level = restoredLevel;
        this._totals = null;
    }

    /** 局外角色预览使用与战斗相同的固定属性加成 */
    public get effects() {
        /** 当前累计天赋属性 */
        const values = this.totals;
        return [
            { key: 'addAttack', value: values.attack }, { key: 'addArmor', value: values.armor },
            { key: 'addMaxHp', value: values.maxHp }, { key: 'addMoveSpeed', value: values.moveSpeed },
            { key: 'addCritRate', value: values.critRate }, { key: 'addCritDamage', value: values.critDamage },
            { key: 'addHealthRegen', value: values.healthRegen },
        ];
    }

    /** 累计已进化天赋；暴击数值换算为战斗使用的百分点 */
    public get totals() {
        if (this._totals === null) {
            /** 明确初始化全部属性，未购买的属性为零 */
            const totals: Record<TalentType, number> = {
                attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0,
                monsterDamageReduction: 0, bossDamageReduction: 0, monsterDamageBonus: 0, bossDamageBonus: 0, healthRegen: 0,
            };
            /** 完整有序配置 */
            const rows = this.rows;
            for (let index = 0; index < this._level; index++) {
                /** 当前已进化天赋 */
                const row = rows[index];
                totals[row.talentType] += row.value * (row.talentType === 'critRate' || row.talentType === 'critDamage' ? 100 : 1);
            }
            this._totals = Object.freeze(totals);
        }
        return this._totals;
    }
}
