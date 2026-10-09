/** 独立装备表配置，图标固定使用 common 分包 */
export interface EquipmentRow {
    /** 装备配置键 */
    key: string;
    /** 装备名称 */
    name: string;
    /** 装备所属部位类型 */
    itemType: string;
    /** 图标资源路径 */
    itemPath: string;
    /** 品质等级 */
    grade: number;
    /** 装备等级 */
    level: number;
    /** 初始强化等级，与原有装备等级分开保存 */
    initEnhanceLevel: number;
    /** 战力 */
    combat: number;
    /** 装备专属效果键，不引用通用效果表 */
    effectKey: string;
    /** 装备效果数值列表，具体加成规则由后续装备系统定义 */
    effectValue: number[];
}

/** 装备存档，每个列表元素代表一件独立装备，0 表示空槽 */
export interface EquipmentSnapshot {
    /** 仓库物品编号列表，允许相同编号的多件装备 */
    warehouse: number[];
    /** 按角色编号保存的六个装备槽 */
    heroes: Record<string, number[]>;
}

/** 六个装备槽依次对应的类型，两个饰品槽共用类型 */
const SLOT_TYPES = ['head', 'clothing', 'legs', 'weapon', 'accessory', 'accessory'];

/** 装备数据与交换规则，无逐帧逻辑 */
export class EquipmentData {
    /** 当前装备存档 */
    private _state: EquipmentSnapshot = { warehouse: [], heroes: {} };

    constructor(
        /** 独立装备表读取入口 */
        private readonly _getTable: () => Record<string, EquipmentRow>,
        /** 装备变化后统一保存和通知 */
        private readonly _onChanged: () => void,
    ) {}

    /** 查询并校验装备配置，非装备物品不可进入装备仓库 */
    public getRow(itemId: number) {
        /** 目标装备配置 */
        const row = this._getTable()[String(itemId)];
        if (!Number.isInteger(itemId) || itemId <= 0 || row === undefined || !SLOT_TYPES.includes(row.itemType)) {
            throw new Error(`[EquipmentData] 装备编号或类型非法: itemId=${itemId}`);
        }
        if (!Number.isInteger(row.grade) || row.grade < 1 || row.grade > 5 ||
            !Number.isInteger(row.level) || row.level < 1 ||
            !Number.isInteger(row.initEnhanceLevel) || row.initEnhanceLevel < 0 ||
            !Number.isFinite(row.combat) || row.combat < 0 ||
            typeof row.key !== 'string' || row.key.trim().length === 0 ||
            typeof row.name !== 'string' || row.name.trim().length === 0 ||
            typeof row.itemPath !== 'string' || row.itemPath.trim().length === 0 ||
            typeof row.effectKey !== 'string' || row.effectKey.trim().length === 0 ||
            !Array.isArray(row.effectValue) || row.effectValue.length === 0) {
            throw new Error(`[EquipmentData] 装备配置非法: itemId=${itemId}`);
        }
        /** 当前装备效果数值索引 */
        for (let i = 0; i < row.effectValue.length; i++) {
            if (!Number.isFinite(row.effectValue[i])) {
                throw new Error(`[EquipmentData] 装备效果数值非法: itemId=${itemId}, index=${i}`);
            }
        }
        return row;
    }

    /** 返回仓库快照，避免外部绕过交换及存档规则 */
    public get warehouse() {
        return this._state.warehouse.slice();
    }

    /** 返回角色装备快照，未装备的角色使用六个空槽 */
    public getSlots(heroId: number) {
        this.validateHeroId(heroId);
        /** 角色已有装备 */
        const slots = this._state.heroes[String(heroId)];
        if (slots !== undefined) {
            for (let i = 0; i < slots.length; i++) {
                if (slots[i] !== 0 && this.getRow(slots[i]).itemType !== SLOT_TYPES[i]) {
                    throw new Error(`[EquipmentData] 存档装备与槽位类型不匹配: heroId=${heroId}, slotIndex=${i}, itemId=${slots[i]}`);
                }
            }
        }
        return slots === undefined ? [0, 0, 0, 0, 0, 0] : slots.slice();
    }

    /** 获得装备，供奖励等业务入口调用，不自动发放配置表中的物品 */
    public addItem(itemId: number, count = 1) {
        this.getRow(itemId);
        if (!Number.isInteger(count) || count <= 0) {
            throw new Error(`[EquipmentData] 获得装备数量非法: count=${count}`);
        }
        for (let i = 0; i < count; i++) {
            this._state.warehouse.push(itemId);
        }
        this._onChanged();
    }

    /** GM 发放装备表中每种装备各一件，全部校验后统一保存和通知 */
    public addAllItemsByGm() {
        /** 当前装备表的全部编号 */
        const itemIds = Object.keys(this._getTable()).map(Number);
        for (const itemId of itemIds) {
            this.getRow(itemId);
        }
        for (const itemId of itemIds) {
            this._state.warehouse.push(itemId);
        }
        if (itemIds.length > 0) {
            this._onChanged();
        }
        return itemIds.length;
    }

    /** 仓库与角色槽位交换，类型不一致属于正常操作分支 */
    public exchange(heroId: number, slotIndex: number, warehouseIndex: number) {
        this.validateSlotIndex(slotIndex);
        /** 当前角色装备 */
        const slots = this.getSlots(heroId);
        /** 仓库中本次选中的装备编号 */
        const itemId = this._state.warehouse[warehouseIndex];
        if (!Number.isInteger(warehouseIndex) || itemId === undefined) {
            throw new Error(`[EquipmentData] 仓库索引非法: index=${warehouseIndex}`);
        }
        if (this.getRow(itemId).itemType !== SLOT_TYPES[slotIndex]) {
            return false;
        }
        /** 被替换的装备编号 */
        const oldItemId = slots[slotIndex];
        slots[slotIndex] = itemId;
        if (oldItemId === 0) {
            this._state.warehouse.splice(warehouseIndex, 1);
        } else {
            this._state.warehouse[warehouseIndex] = oldItemId;
        }
        this._state.heroes[String(heroId)] = slots;
        this._onChanged();
        return true;
    }

    /** 一键装备，只从仓库选择战力更高的同类装备，最后统一保存 */
    public equipAll(heroId: number) {
        /** 当前角色装备 */
        const slots = this.getSlots(heroId);
        /** 本轮是否发生替换 */
        let changed = false;
        for (let slotIndex = 0; slotIndex < slots.length; slotIndex++) {
            /** 当前槽位装备编号 */
            const oldItemId = slots[slotIndex];
            /** 本次可替换的最高战力，空槽允许装备零战力道具 */
            let bestCombat = oldItemId === 0 ? -1 : this.getRow(oldItemId).combat;
            /** 本次最佳仓库索引 */
            let bestIndex = -1;
            for (let i = 0; i < this._state.warehouse.length; i++) {
                /** 本次候选装备 */
                const row = this.getRow(this._state.warehouse[i]);
                if (row.itemType === SLOT_TYPES[slotIndex] && row.combat > bestCombat) {
                    bestCombat = row.combat;
                    bestIndex = i;
                }
            }
            if (bestIndex !== -1) {
                slots[slotIndex] = this._state.warehouse[bestIndex];
                if (oldItemId === 0) {
                    this._state.warehouse.splice(bestIndex, 1);
                } else {
                    this._state.warehouse[bestIndex] = oldItemId;
                }
                changed = true;
            }
        }
        if (changed) {
            this._state.heroes[String(heroId)] = slots;
            this._onChanged();
        }
        return changed;
    }

    /** 汇总当前角色携带装备的战力 */
    public getCombat(heroId: number) {
        /** 当前角色装备 */
        const slots = this.getSlots(heroId);
        /** 装备战力累计值 */
        let combat = 0;
        for (let i = 0; i < slots.length; i++) {
            if (slots[i] !== 0) {
                /** 当前槽位装备 */
                const row = this.getRow(slots[i]);
                combat += row.combat;
            }
        }
        return combat;
    }

    /** 导出独立存档副本 */
    public snapshot() {
        /** 角色装备列表副本，无需序列化再解析 */
        const heroes: Record<string, number[]> = {};
        for (const heroKey of Object.keys(this._state.heroes)) {
            heroes[heroKey] = this._state.heroes[heroKey].slice();
        }
        return { warehouse: this._state.warehouse.slice(), heroes };
    }

    /** 导入外部存档，旧存档缺少装备模块时迁移为空仓库 */
    public restore(snapshot: EquipmentSnapshot | undefined) {
        if (snapshot === undefined) {
            this._state = { warehouse: [], heroes: {} };
        } else {
            if (snapshot === null || !Array.isArray(snapshot.warehouse) ||
                snapshot.heroes === null || typeof snapshot.heroes !== 'object' || Array.isArray(snapshot.heroes)) {
                throw new Error('[EquipmentData] 装备存档结构非法');
            }
            for (const itemId of snapshot.warehouse) {
                this.validateStoredItemId(itemId, false);
            }
            for (const heroKey of Object.keys(snapshot.heroes)) {
                this.validateHeroId(Number(heroKey));
                if (String(Number(heroKey)) !== heroKey) {
                    throw new Error(`[EquipmentData] 存档角色键非法: heroKey=${heroKey}`);
                }
                /** 外部存档的角色装备槽 */
                const slots = snapshot.heroes[heroKey];
                if (!Array.isArray(slots) || slots.length !== 6) {
                    throw new Error(`[EquipmentData] 角色装备槽数量非法: heroId=${heroKey}`);
                }
                for (const itemId of slots) {
                    this.validateStoredItemId(itemId, true);
                }
            }
            /** 已校验的角色装备副本 */
            const heroes: Record<string, number[]> = {};
            for (const heroKey of Object.keys(snapshot.heroes)) {
                heroes[heroKey] = snapshot.heroes[heroKey].slice();
            }
            this._state = { warehouse: snapshot.warehouse.slice(), heroes };
        }
    }

    /** 存档读取早于配置加载，先校验编号，配置由实际使用入口校验 */
    private validateStoredItemId(itemId: number, allowEmpty: boolean) {
        if (!Number.isInteger(itemId) || itemId < (allowEmpty ? 0 : 1)) {
            throw new Error(`[EquipmentData] 存档装备编号非法: itemId=${itemId}`);
        }
    }

    /** 校验角色编号 */
    private validateHeroId(heroId: number) {
        if (!Number.isInteger(heroId) || heroId <= 0) {
            throw new Error(`[EquipmentData] 角色编号非法: heroId=${heroId}`);
        }
    }

    /** 校验固定六个装备槽索引 */
    private validateSlotIndex(slotIndex: number) {
        if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= 6) {
            throw new Error(`[EquipmentData] 装备槽索引非法: slotIndex=${slotIndex}`);
        }
    }
}
