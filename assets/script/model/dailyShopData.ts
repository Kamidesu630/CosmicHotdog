import { EquipmentRow, EquipmentReward, rollEquipmentReward } from './equipmentData';
import { validateWeaponFeatures, validateWeaponDamageBonus } from './weaponEquipmentFeatures';

/** 每日商城槽位配置 */
interface DailyShopSlotRow {
    /** 商品池编号 */
    poolId: number;
    /** 每轮可购买次数 */
    buyLimit: number;
    /** 是否启用 */
    enabled: number;
}

/** 权重池商品配置 */
interface ShopGoodsRow {
    /** 所属商品池 */
    poolId: number;
    /** 物品编号 */
    itemId: number;
    /** 每次购买数量 */
    quantity: number;
    /** 抽取权重 */
    weight: number;
    /** 同一轮商城是否允许相同物品再次出现 */
    isRepeat: boolean;
    /** 是否启用 */
    enabled: number;
}

/** 商城物品共用配置 */
interface ShopItemRow {
    /** 商品名称 */
    name: string;
    /** 物品类型 */
    itemType: string;
    /** 货币类型 */
    currencyType: string;
    /** 单个物品价格 */
    price: number;
}

/** 单个槽位的持久化购买状态 */
interface DailyShopSlotState {
    /** 陈列时锁定的武器，详情与发奖共用，不在购买时重抽 */
    weapon?: EquipmentReward;
    /** 槽位编号 */
    slotId: number;
    /** 本轮抽中的权重池配置编号 */
    goodsId: number;
    /** 已购买次数 */
    boughtCount: number;
    /** 今日是否已通过广告恢复过该槽位的购买次数 */
    purchaseRefreshUsed: boolean;
}

/** 每日商城存档，与金币和物品一起进入用户快照 */
export interface DailyShopSnapshot {
    /** 商品结构版本，旧槽位结构迁移时保留今日次数。 */
    configVersion?: number;
    /** 本轮商品所属的本地零点时间戳 */
    day: number;
    /** 今日已使用的广告刷新次数 */
    refreshCount: number;
    /** 当前全部商品槽位 */
    slots: DailyShopSlotState[];
}

/** 每日商城数据，无逐帧更新，配置池按需构建一次 */
export class DailyShopData {
    /** 当前存档，旧用户尚未进入商城时为空 */
    private _state: DailyShopSnapshot = null;
    /** 已启用槽位配置 */
    private _slots: { slotId: number; row: DailyShopSlotRow }[] = null;
    /** 各商品池的可抽取配置编号 */
    private _pools = new Map<number, number[]>();

    constructor(
        /** 游戏配置读取入口 */
        private readonly _getTable: <T>(name: string) => Record<string, T>,
        /** 保存用户快照 */
        private readonly _onChanged: () => void,
        /** 当前金币读取入口 */
        private readonly _getGold: () => number,
        /** 同步扣费并发放物品 */
        private readonly _purchaseGoods: (itemId: number, count: number, price: number, weapon?: EquipmentReward) => void,
        /** 生产入口读取基础规则，工具与旧调用保持原五次上限。 */
        private readonly _getRefreshLimit = () => 5,
    ) {}

    /** 获取当日本地零点，跨日判断与现有时间管理器一致 */
    private getDay() {
        /** 当前本地时间 */
        const now = new Date();
        return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    }

    /** 构建启用槽位及权重池，只处理商城所需配置 */
    private buildConfig() {
        /** 每日槽位配置表 */
        const slots = this._getTable<DailyShopSlotRow>('dailyShopSlotData');
        /** 商品权重配置表 */
        const goods = this._getTable<ShopGoodsRow>('shopGoodsPoolData');
        /** 校验完成前不更新运行时槽位缓存 */
        const enabledSlots: { slotId: number; row: DailyShopSlotRow }[] = [];
        /** 本轮构建的商品池索引 */
        const pools = new Map<number, number[]>();
        /** 相同物品在不同池及数量配置中的重复规则必须一致 */
        const repeatByItem = new Map<number, boolean>();
        /** 商品池配置行编号 */
        for (const key of Object.keys(goods)) {
            /** 当前商品配置 */
            const row = goods[key];
            if (row.enabled !== 1) continue;
            if (!Number.isSafeInteger(Number(key)) || Number(key) <= 0 ||
                !Number.isSafeInteger(row.quantity) || row.quantity <= 0 ||
                !Number.isFinite(row.weight) || row.weight <= 0 || typeof row.isRepeat !== 'boolean') {
                throw new Error(`[DailyShopData] 商品池配置非法: goodsId=${key}`);
            }
            if (repeatByItem.has(row.itemId) && repeatByItem.get(row.itemId) !== row.isRepeat) {
                throw new Error(`[DailyShopData] 同一物品的重复规则不一致: goodsId=${key}, itemId=${row.itemId}`);
            }
            repeatByItem.set(row.itemId, row.isRepeat);
            this.getItem(row.itemId);
            if (!pools.has(row.poolId)) pools.set(row.poolId, []);
            pools.get(row.poolId).push(Number(key));
        }
        /** 按编号排列的槽位配置行 */
        for (const key of Object.keys(slots).sort((left, right) => Number(left) - Number(right))) {
            /** 当前槽位配置 */
            const row = slots[key];
            if (row.enabled !== 1) continue;
            if (!Number.isSafeInteger(Number(key)) || Number(key) <= 0 ||
                !Number.isSafeInteger(row.buyLimit) || row.buyLimit <= 0 || !pools.has(row.poolId)) {
                throw new Error(`[DailyShopData] 槽位配置非法或商品池为空: slotId=${key}`);
            }
            enabledSlots.push({ slotId: Number(key), row });
        }
        this._slots = enabledSlots;
        this._pools = pools;
    }

    /** 读取支持购买的物品，错误配置直接暴露 */
    private getItem(itemId: number) {
        /** 装备配置，未命中时查询已接入库存的消耗品配置 */
        const equipment = this._getTable<ShopItemRow>('equipmentData')[String(itemId)];
        /** 当前商品物品配置 */
        const item = equipment === undefined
            ? this._getTable<ShopItemRow>('consumableData')[String(itemId)] : equipment;
        if (item === undefined || (equipment === undefined && !['fragment', 'enhanceMat', 'reviveCoin', 'treasureMap', 'battleBuff', 'teleport'].includes(item.itemType)) ||
            item.currencyType !== 'gold' || !Number.isSafeInteger(item.price) || item.price <= 0) {
            throw new Error(`[DailyShopData] 商城物品不存在、类型或价格非法: itemId=${itemId}`);
        }
        return item;
    }

    /** 按剩余候选权重生成商品，不可重复物品按编号跨池剔除 */
    private rollSlots() {
        /** 商品池配置表 */
        const goods = this._getTable<ShopGoodsRow>('shopGoodsPoolData');
        /** 仅本轮生效的不可重复物品编号，下一轮重新生成 */
        const excludedItemIds = new Set<number>();
        return this._slots.map(slot => {
            /** 过滤前面槽位已抽中的不可重复物品，保留数量不同的可重复条目 */
            const candidates = this._pools.get(slot.row.poolId).filter(id => {
                /** 系统指定赠品不入商店，普通装备品质不受通关进度限制。 */
                const equipment = this._getTable<ShopItemRow & { systemOnly?: boolean }>('equipmentData')[String(goods[String(id)].itemId)];
                return !excludedItemIds.has(goods[String(id)].itemId) && (equipment === undefined
                    || equipment.systemOnly !== true);
            });
            /** 候选商品总权重 */
            const totalWeight = candidates.reduce((sum, id) => sum + goods[String(id)].weight, 0);
            if (totalWeight <= 0 || !Number.isFinite(totalWeight)) {
                throw new Error(`[DailyShopData] 去重后商品池为空或总权重非法: slotId=${slot.slotId}, poolId=${slot.row.poolId}`);
            }
            /** 本次权重随机值 */
            let remainingWeight = Math.random() * totalWeight;
            /** 按累计权重遍历的商品编号 */
            for (const goodsId of candidates) {
                /** 当前候选商品配置 */
                const row = goods[String(goodsId)];
                remainingWeight -= row.weight;
                if (remainingWeight < 0) {
                    if (!row.isRepeat) excludedItemIds.add(row.itemId);
                    /** 本槽武器在陈列时生成，后续详情和发奖沿用 */
                    const weapon = this.rollWeapon(row.itemId);
                    return { slotId: slot.slotId, goodsId, boughtCount: 0, purchaseRefreshUsed: false,
                        ...(weapon === undefined ? {} : { weapon }) };
                }
            }
            throw new Error(`[DailyShopData] 商品权重抽取失败: slotId=${slot.slotId}`);
        });
    }

    /** 只在生成商品或迁移旧版陈列时随机武器，防具沿用原购买逻辑 */
    private rollWeapon(itemId: number) {
        /** 当前商品的装备配置，非装备商品不会生成武器 */
        const row = this._getTable<EquipmentRow>('equipmentData')[String(itemId)];
        return row !== undefined && row.itemType === 'weapon' ? rollEquipmentReward(row, itemId, 'shop', Math.random) : undefined;
    }

    /** 隔离陈列武器的基础值及随机槽，界面和存档副本不能改写真实商品 */
    private copyWeapon(weapon: EquipmentReward): EquipmentReward {
        return { ...weapon, baseValues: [...weapon.baseValues],
            ...(weapon.weaponFeatures === undefined ? {} : { weaponFeatures: weapon.weaponFeatures.map(feature => ({ ...feature })) }) };
    }

    /** 配置加载后校验已陈列武器，损坏的新存档不能静默重抽 */
    private validateWeapon(weapon: EquipmentReward, itemId: number) {
        /** 固定商品对应的武器配置 */
        const row = this._getTable<EquipmentRow>('equipmentData')[String(itemId)];
        if (weapon === undefined || weapon.itemId !== itemId || weapon.enhanceLevel !== row.initEnhanceLevel
            || weapon.baseValues.length !== row.effectValue.length || weapon.baseValues.some(value => !Number.isFinite(value))
            || (row.grade >= 3 && weapon.weaponFeatures === undefined)) {
            throw new Error(`[DailyShopData] 陈列武器存档非法: itemId=${itemId}`);
        }
        if (weapon.weaponFeatures !== undefined) validateWeaponFeatures(weapon.weaponFeatures, row.weaponOptionId, row.grade);
        if (weapon.weaponDamageBonusPercent !== undefined) validateWeaponDamageBonus(weapon.weaponDamageBonusPercent, row.grade);
    }

    /** 确保本轮商品属于今天，首次打开及跨日才生成 */
    public ensureToday() {
        if (this._slots === null) this.buildConfig();
        /** 当日本地零点 */
        const day = this.getDay();
        if (this._state !== null && this._state.day === day) {
            if (this._state.configVersion !== 3 && this._state.configVersion !== 4) {
                /** 仅迁移旧结构，不返还当日广告及购买额度。 */
                const slots = this.rollSlots();
                for (const slot of slots) {
                    /** 原槽位中的同编号购买记录。 */
                    const previous = this._state.slots.find(value => value.slotId === slot.slotId);
                    if (previous !== undefined) {
                        slot.boughtCount = previous.boughtCount;
                        slot.purchaseRefreshUsed = previous.purchaseRefreshUsed;
                    }
                }
                this._state = { ...this._state, configVersion: 4, slots };
                this._onChanged();
            }
            if (this._state.configVersion === 3) {
                /** 旧陈列只补一次武器快照，保留商品编号、购买记录与广告额度 */
                const goods = this._getTable<ShopGoodsRow>('shopGoodsPoolData');
                for (const slot of this._state.slots) {
                    /** 仅旧武器商品需要补齐，其他商品保持原结构 */
                    const weapon = this.rollWeapon(goods[String(slot.goodsId)].itemId);
                    if (weapon !== undefined) slot.weapon = weapon;
                }
                this._state.configVersion = 4;
                this._onChanged();
            }
            return false;
        }
        this._state = { day, configVersion: 4, refreshCount: 0, slots: this.rollSlots() };
        this._onChanged();
        return true;
    }

    /** 当前商品轮次，防止跨日或刷新后点击旧商品造成误购 */
    public get revision() {
        return `${this._state.day}:${this._state.refreshCount}`;
    }

    /** 今日广告刷新剩余次数 */
    public get remainingRefreshCount() {
        return Math.max(0, this.refreshLimit - this._state.refreshCount);
    }

    /** 提供界面展示每日广告刷新上限 */
    public get refreshLimit() {
        /** 配置非法时直接暴露，不限制成错误的业务次数。 */
        const limit = this._getRefreshLimit();
        if (!Number.isSafeInteger(limit) || limit < 0) throw new Error('[DailyShopData] 广告刷新次数配置非法');
        return limit;
    }

    /** 下一次本地零点，使用日期运算兼容不同时区 */
    public get nextRefreshTime() {
        /** 当前商品日期 */
        const date = new Date(this._state.day);
        date.setDate(date.getDate() + 1);
        return date.getTime();
    }

    /** 获取本轮展示数据，不重新抽取商品 */
    public getOffers() {
        if (this._state.slots.length !== this._slots.length) throw new Error('[DailyShopData] 存档槽位数量与配置不匹配');
        /** 槽位配置表 */
        const slots = this._getTable<DailyShopSlotRow>('dailyShopSlotData');
        /** 商品池配置表 */
        const goods = this._getTable<ShopGoodsRow>('shopGoodsPoolData');
        return this._state.slots.map(state => {
            /** 该槽位抽中的商品配置 */
            const row = goods[String(state.goodsId)];
            /** 槽位购买上限 */
            const slot = slots[String(state.slotId)];
            if (row.poolId !== slot.poolId || row.enabled !== 1 || slot.enabled !== 1 || state.boughtCount > slot.buyLimit) {
                throw new Error(`[DailyShopData] 存档商品与槽位配置不匹配: slotId=${state.slotId}`);
            }
            /** 当前物品配置 */
            const item = this.getItem(row.itemId);
            if (item.itemType === 'weapon') this.validateWeapon(state.weapon, row.itemId);
            else if (state.weapon !== undefined) throw new Error('[DailyShopData] 非武器商品不能携带陈列武器');
            /** 装备保持原有限购规则，仅非装备商品允许恢复购买次数 */
            const isEquipment = this._getTable<ShopItemRow>('equipmentData')[String(row.itemId)] !== undefined;
            /** 一组商品的总价 */
            const price = item.price * row.quantity;
            if (!Number.isSafeInteger(price)) throw new Error(`[DailyShopData] 商品总价超出安全整数范围: goodsId=${state.goodsId}`);
            return { slotId: state.slotId, itemId: row.itemId, name: item.name, quantity: row.quantity,
                weapon: state.weapon === undefined ? undefined : this.copyWeapon(state.weapon),
                price, buyLimit: slot.buyLimit, remainingCount: slot.buyLimit - state.boughtCount,
                isEquipment, canRefreshPurchase: !isEquipment && state.boughtCount === slot.buyLimit && !state.purchaseRefreshUsed };
        });
    }

    /** 广告完整播放后刷新，跨日后使用新一天的次数 */
    public refreshGoods() {
        this.ensureToday();
        if (this.remainingRefreshCount === 0) return false;
        /** 本次新商品，生成成功后再消耗次数 */
        const slots = this.rollSlots();
        // 整店换货保留每个槽位今日已使用的购买恢复额度。
        for (const slot of slots) {
            slot.purchaseRefreshUsed = this._state.slots.find(value => value.slotId === slot.slotId).purchaseRefreshUsed;
        }
        this._state.slots = slots;
        this._state.refreshCount++;
        this._onChanged();
        return true;
    }

    /** 完整观看广告后恢复一次购买，跨日或整店换货后不修改旧商品 */
    public refreshPurchase(slotId: number, revision: string) {
        this.ensureToday();
        if (revision !== this.revision) return 'refreshed';
        /** 当前槽位的真实购买状态 */
        const offer = this.getOffers().find(value => value.slotId === slotId);
        if (!offer.canRefreshPurchase) return 'unavailable';
        /** 与购买记录一起持久化今日恢复额度 */
        const state = this._state.slots.find(value => value.slotId === slotId);
        state.boughtCount--;
        state.purchaseRefreshUsed = true;
        this._onChanged();
        return 'success';
    }

    /** 同步购买并持久化，预期业务失败返回明确状态 */
    public buy(slotId: number, revision: string) {
        this.ensureToday();
        if (revision !== this.revision) return 'refreshed';
        /** 本次购买商品 */
        const offer = this.getOffers().find(value => value.slotId === slotId);
        if (offer.remainingCount === 0) return 'soldOut';
        if (this._getGold() < offer.price) return 'insufficientGold';
        /** 当前槽位购买记录，先更新以便发奖保存时快照保持一致 */
        const state = this._state.slots.find(value => value.slotId === slotId);
        state.boughtCount++;
        try {
            this._purchaseGoods(offer.itemId, offer.quantity, offer.price, offer.weapon);
        } catch (error) {
            state.boughtCount--;
            throw error;
        }
        this._onChanged();
        return 'success';
    }

    /** 返回隔离的用户快照，未访问商城不会提前加载配置 */
    public snapshot(): DailyShopSnapshot | null {
        return this._state === null ? null : { ...this._state, slots: this._state.slots.map(slot => ({ ...slot,
            ...(slot.weapon === undefined ? {} : { weapon: this.copyWeapon(slot.weapon) }) })) };
    }

    /** 恢复外部存档，旧版本缺失字段按尚未打开商城处理 */
    public restore(snapshot: DailyShopSnapshot | null | undefined) {
        if (snapshot === undefined || snapshot === null) {
            this._state = null;
            return;
        }
        if (!Number.isSafeInteger(snapshot.day) || snapshot.day < 0 ||
            (snapshot.configVersion !== undefined && snapshot.configVersion !== 1 && snapshot.configVersion !== 2 && snapshot.configVersion !== 3 && snapshot.configVersion !== 4) ||
            !Number.isSafeInteger(snapshot.refreshCount) || snapshot.refreshCount < 0 ||
            !Array.isArray(snapshot.slots)) {
            throw new Error('[DailyShopData] 每日商城存档非法');
        }
        // 启动恢复先于配置初始化，只校验已用次数；当前配置额度在商城使用时读取。
        /** 用于检查存档中重复的槽位编号 */
        const seenSlots = new Set<number>();
        /** 待校验的存档槽位 */
        for (const slot of snapshot.slots) {
            if (!Number.isSafeInteger(slot.slotId) || slot.slotId <= 0 || seenSlots.has(slot.slotId) ||
                !Number.isSafeInteger(slot.goodsId) || slot.goodsId <= 0 ||
                !Number.isSafeInteger(slot.boughtCount) || slot.boughtCount < 0 ||
                (slot.purchaseRefreshUsed !== undefined && typeof slot.purchaseRefreshUsed !== 'boolean')) {
                throw new Error('[DailyShopData] 商城槽位存档非法');
            }
            seenSlots.add(slot.slotId);
            if (slot.weapon !== undefined && (slot.weapon === null || !Number.isSafeInteger(slot.weapon.itemId)
                || !Number.isSafeInteger(slot.weapon.enhanceLevel) || !Array.isArray(slot.weapon.baseValues)
                || (slot.weapon.weaponFeatures !== undefined && !Array.isArray(slot.weapon.weaponFeatures)))) {
                throw new Error('[DailyShopData] 陈列武器存档结构非法');
            }
        }
        this._state = { ...snapshot, slots: snapshot.slots.map(slot => ({ ...slot,
            ...(slot.weapon === undefined ? {} : { weapon: this.copyWeapon(slot.weapon) }),
            // 仅迁移旧版本存档缺失的新字段，非法字段已在上方显式报错。
            purchaseRefreshUsed: slot.purchaseRefreshUsed === undefined ? false : slot.purchaseRefreshUsed,
        })) };
    }
}


