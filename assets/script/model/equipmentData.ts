import type { EquipmentGrowthRuntime } from '../cfg/equipmentGrowthData';

import type { PowerResult } from './combatPowerCalculator';
import { scaleGrowthPower } from './combatPowerCalculator';
import { WeaponFeature, rollWeaponFeatures, validateWeaponFeatures, describeWeaponFeatures, rollWeaponDamageBonus, validateWeaponDamageBonus } from './weaponEquipmentFeatures';

/** 装备静态配置，图标固定使用 common 分包 */
export interface EquipmentRow {
    /** 配置键 */
    key: string;
    /** 名称 */
    name: string;
    /** 物品说明 */
    desc: string;
    /** 所属部位 */
    itemType: string;
    /** 图标路径 */
    itemPath: string;
    /** 品质 */
    grade: number;
    /** 物品定价货币 */
    currencyType: string;
    /** 装备基础物品价值 */
    price: number;
    /** 初始装备等级，从一级开始 */
    initEnhanceLevel: number;
    /** 单个或多个属性键 */
    effectKey: string | string[];
    /** 对应基础属性值 */
    effectValue: number[];
    /** 同品质套装关联键，独立武器为空字符串 */
    setKey: string;
    /** 特殊系统赠品不进入随机装备池。 */
    systemOnly?: boolean;
    /** 专属成长的初始倍率与每级当前属性成长率，空数组表示使用普通品质成长。 */
    growthRates?: number[];
    /** 武器提供的初始词条编号，其他部位不填写 */
    weaponOptionId?: number;
    /** 关联武器的额外效果键，与参数按索引对应 */
    weaponEffectKeys?: string[];
    /** 额外效果参数，百分比使用百分点 */
    weaponEffectValues?: number[];
    /** 武器特性富文本说明数组，每项独立展示，词条名称在配置中标为橙色 */
    weaponFeatureDesc?: string[];
}

/** 开局确定的武器词条与定向增伤，独立于局外后续换装 */
export interface WeaponLoadout {
    /** 获得时锁定的随机特性，灰绿及旧存档可以缺省 */
    features?: readonly WeaponFeature[];
    /** 初始基础武器词条编号，零表示未装备 */
    entryId: number;
    /** 对应武器及其进化技能的普通增伤百分点 */
    skillDamageBonusPercent: number;
}

/** 套装展示与战斗效果共用配置 */
export interface EquipmentSetRow {
    /** 与装备关联的套装键 */
    setKey: string;
    /** 套装名称 */
    setName: string;
    /** 实际效果使用的执行键 */
    effectKey: string;
    /** 二件套参数；阴司为间隔、数量、单位编号、寿命，钟馗为概率、印记时长、冷却、伤害系数 */
    effectValue_1: number[];
    /** 四件套效果参数 */
    effectValue_2: number[];
    /** 五件套效果参数 */
    effectValue_3: number[];
    /** 按二、四、五件顺序排列的效果描述 */
    effectDesc: string[];
}

/** 每件装备独立保存，换装时整体移动 */
export interface EquipmentInstance {
    /** 第二槽随武器锁定的伤害加成，旧实例缺省时沿用配置 */
    weaponDamageBonusPercent?: number;
    /** 独立实例的随机特性，获得时生成并随实例保存 */
    weaponFeatures?: readonly WeaponFeature[];
    /** 本局新拾取的临时装备，胜利后才写入正式库存 */
    temporary?: boolean;
    /** 获得时锁定的初始属性；旧存档缺失时沿用配置基准 */
    baseValues?: readonly number[];
    /** 持久化唯一编号 */
    uid: number;
    /** 静态配置编号 */
    itemId: number;
    /** 当前强化等级 */
    enhanceLevel: number;
}

/** 未入库装备也携带已锁定的初始属性 */
export type EquipmentReward = Pick<EquipmentInstance, 'itemId' | 'enhanceLevel' | 'baseValues' | 'weaponFeatures' | 'weaponDamageBonusPercent'>;
/** 怪物来源允许低于基准，其他随机渠道只在基准以上浮动 */
export type EquipmentSource = 'monster' | 'chest' | 'shop' | 'reward';

/** 商店陈列与局内获得共用随机规则，调用方决定生成时机 */
export function rollEquipmentReward(row: EquipmentRow, itemId: number, source: EquipmentSource, random: () => number): EquipmentReward {
    return { itemId, enhanceLevel: row.initEnhanceLevel,
        ...(row.itemType === 'weapon' && row.grade >= 3 ? {
            weaponFeatures: rollWeaponFeatures(row.weaponOptionId, row.grade, random),
            weaponDamageBonusPercent: rollWeaponDamageBonus(row.grade, random),
        } : {}),
        baseValues: row.effectValue.map(value => {
            if (source === 'reward') return value;
            /** 每项属性独立抽取，局内掉落使用平方分布，使高数值更稀有。 */
            const roll = random();
            /** 保留怪物七至十三成、宝箱与商店十至十三成范围，商店沿用均匀分布。 */
            const rate = source === 'monster' ? 0.7 + roll * roll * 0.6
                : 1 + (source === 'chest' ? roll * roll : roll) * 0.3;
            return Math.round(value * rate);
        }) };
}

/** 旧版编号存档，加载后按需迁移 */
interface LegacyEquipmentSnapshot {
    /** 仓库装备编号 */
    warehouse: number[];
    /** 角色装备编号，零为空槽 */
    heroes: Record<string, number[]>;
}

/** 当前装备实例存档 */
interface EquipmentInstanceSnapshot {
    /** 已领取默认武器的角色，旧存档没有此字段 */
    starterWeaponHeroIds?: number[];
    /** 实例存档版本 */
    version: 2;
    /** 下次分配的实例编号 */
    nextUid: number;
    /** 未穿戴装备实例 */
    warehouse: EquipmentInstance[];
    /** 各角色装备实例，空槽为 null */
    heroes: Record<string, (EquipmentInstance | null)[]>;
}

/** 兼容旧版的装备存档 */
export type EquipmentSnapshot = LegacyEquipmentSnapshot | EquipmentInstanceSnapshot;
/** 六个固定槽位类型 */
const SLOT_TYPES = ['head', 'clothing', 'legs', 'weapon', 'necklace', 'amulet'];
/** 允许展示和应用的普通属性 */
const ATTRIBUTE_KEYS = ['attack', 'armor', 'maxHp', 'moveSpeed', 'critRate', 'critDamage'];
/** 下一品质初始属性及评分比前品质满级高百分之五 */
const EQUIPMENT_TIER_START_RATE = 1.05;

/** 装备实例、穿戴和成长服务，无逐帧更新 */
export class EquipmentData {
    /** 所有橙色装备统一按百分之七点五回收，包含累计强化与材料价值。 */
    private readonly _orangeSalvageMultiplier = 7.5;
    /** 当前实例存档 */
    private _state: EquipmentInstanceSnapshot = { version: 2, nextUid: 1, warehouse: [], heroes: {} };
    /** 配置加载前保留的旧版存档 */
    private _legacy: LegacyEquipmentSnapshot = null;
    /** 恢复存档后，等配置加载完成再清理已删除的装备编号 */
    private _needsConfigCleanup = false;

    constructor(
        /** 静态配置读取入口 */
        private readonly _getTable: () => Record<string, EquipmentRow>,
        /** 统一保存并通知装备变化，入库时标记以便上传云档 */
        private readonly _onChanged: (itemsAdded?: boolean) => void,
        /** 品质成长配置入口 */
        private readonly _getGrowth: (grade: number) => EquipmentGrowthRuntime,
        /** 统一属性评分入口 */
        private readonly _calculatePower: (attributes: Readonly<Record<string, number>>) => PowerResult,
    ) {}

    /** 查询并校验装备静态配置 */
    public getRow(itemId: number) {
        /** 目标装备配置 */
        const row = this._getTable()[String(itemId)];
        if (!Number.isSafeInteger(itemId) || itemId <= 0 || row === undefined || !SLOT_TYPES.includes(row.itemType)) {
            throw new Error(`[EquipmentData] 装备编号或类型非法: itemId=${itemId}`);
        }
        /** 普通属性键列表 */
        const keys = typeof row.effectKey === 'string' ? [row.effectKey] : row.effectKey;
        if (!Number.isInteger(row.grade) || row.grade < 1 || row.grade > 5 ||
            !Number.isSafeInteger(row.initEnhanceLevel) || row.initEnhanceLevel < 1 ||
            typeof row.key !== 'string' || row.key.trim().length === 0 ||
            typeof row.name !== 'string' || row.name.trim().length === 0 ||
            typeof row.desc !== 'string' || row.desc.trim().length === 0 ||
            typeof row.itemPath !== 'string' || row.itemPath.trim().length === 0 ||
            !Array.isArray(keys) || keys.length === 0 ||
            !Array.isArray(row.effectValue) || keys.length !== row.effectValue.length) {
            throw new Error(`[EquipmentData] 装备配置非法: itemId=${itemId}`);
        }
        for (let i = 0; i < keys.length; i++) {
            if (!ATTRIBUTE_KEYS.includes(keys[i]) || !Number.isFinite(row.effectValue[i])) {
                throw new Error(`[EquipmentData] 装备属性非法: itemId=${itemId}, index=${i}`);
            }
        }
        if (row.growthRates !== undefined && (row.growthRates.length !== 0 &&
            (row.growthRates.length !== 2 || row.growthRates.some(value => !Number.isFinite(value) || value <= 0)))) {
            throw new Error(`[EquipmentData] 专属成长参数非法: itemId=${itemId}`);
        }
        return row;
    }

    /** 兼容现有界面的仓库编号快照 */
    public get warehouse() {
        return this.getWarehouseInstances().map(item => item.itemId);
    }

    /** 读取独立仓库实例副本 */
    public getWarehouseInstances() {
        this.ensureMigrated();
        return this._state.warehouse.map(item => this.copyInstance(this.validateInstance(item)));
    }

    /** 读取全部拥有的装备，包括仓库和所有角色已穿戴实例 */
    public getAllInstances() {
        /** 仓库实例副本，穿戴实例追加在后 */
        const items = this.getWarehouseInstances();
        for (const slots of Object.values(this._state.heroes)) {
            for (const item of slots) {
                if (item !== null) items.push(this.copyInstance(this.validateInstance(item)));
            }
        }
        return items;
    }

    /** 兼容现有角色六槽编号快照 */
    public getSlots(heroId: number) {
        return this.getSlotInstances(heroId).map(item => item === null ? 0 : item.itemId);
    }

    /** 每名角色只赠送一次，已有武器时保留穿戴并将赠品放入仓库 */
    public ensureStarterWeapon(heroId: number, itemId: number) {
        /** 迁移并清理旧装备后的角色槽位 */
        const slots = this.getSlotInstances(heroId);
        /** 默认武器配置 */
        const row = this.getRow(itemId);
        if (row.itemType !== 'weapon' || row.grade !== 1) {
            throw new Error(`[EquipmentData] 默认武器必须为灰色武器: heroId=${heroId}, itemId=${itemId}`);
        }
        // 仅在旧版存档没有领取记录时创建，卸装不会清除记录。
        if (this._state.starterWeaponHeroIds === undefined) this._state.starterWeaponHeroIds = [];
        if (this._state.starterWeaponHeroIds.includes(heroId)) return;
        /** 本次赠送的独立实例 */
        const item = this.createInstance(itemId);
        if (slots[3] === null) {
            slots[3] = item;
            this._state.heroes[String(heroId)] = slots;
        } else {
            this._state.warehouse.push(item);
        }
        this._state.starterWeaponHeroIds.push(heroId);
        this._onChanged(true);
    }

    /** 按当前实际穿戴武器生成开局数据，不从角色技能推导 */
    public getWeaponLoadout(heroId: number): WeaponLoadout {
        /** 固定武器槽的实际实例 */
        const item = this.getSlotInstances(heroId)[3];
        if (item === null) return { entryId: 0, skillDamageBonusPercent: 0 };
        /** 新版武器专属配置 */
        const row = this.getRow(item.itemId);
        if (!Number.isSafeInteger(row.weaponOptionId) || row.weaponOptionId <= 0 ||
            !Array.isArray(row.weaponEffectKeys) || !Array.isArray(row.weaponEffectValues) ||
            row.weaponEffectKeys.length !== row.weaponEffectValues.length) {
            throw new Error(`[EquipmentData] 武器词条或额外效果配置非法: itemId=${item.itemId}`);
        }
        /** 同一关联技能的普通增伤总值 */
        let skillDamageBonusPercent = 0;
        for (let index = 0; index < row.weaponEffectKeys.length; index++) {
            /** 额外效果参数 */
            const value = row.weaponEffectValues[index];
            if (row.weaponEffectKeys[index] !== 'skillDamageBonusPct' || !Number.isFinite(value) || value < 0) {
                throw new Error(`[EquipmentData] 未支持或非法的武器效果: itemId=${item.itemId}, index=${index}`);
            }
            skillDamageBonusPercent += value;
        }
        if (item.weaponDamageBonusPercent !== undefined) skillDamageBonusPercent = item.weaponDamageBonusPercent;
        return { entryId: row.weaponOptionId, skillDamageBonusPercent,
            ...(item.weaponFeatures === undefined ? {} : { features: item.weaponFeatures.map(feature => ({ ...feature })) }) };
    }

    /** 武器详情按实例展示固定特性及已锁定随机特性 */
    public getWeaponFeatureDescriptions(item: Pick<EquipmentInstance, 'itemId' | 'weaponFeatures' | 'weaponDamageBonusPercent'>) {
        /** 固定特性说明 */
        const row = this.getRow(item.itemId);
        /** 固定槽位说明按实例锁定值展示，未生成实例才展示区间 */
        const fixed = row.weaponFeatureDesc.slice();
        if (row.grade >= 3) {
            /** 旧实例保留20，通用配置预览显示当前品质区间 */
            const damage = item.weaponDamageBonusPercent === undefined
                ? (item.weaponFeatures === undefined ? `20%～${20 + (row.grade - 2) * 5}%` : '20%')
                : `${item.weaponDamageBonusPercent}%`;
            fixed[1] = fixed[1].replace('提升20%', `提升${damage}`);
        }
        return [...fixed, ...(item.weaponFeatures === undefined
            ? Array.from({ length: Math.max(0, row.grade - 2) }, () => '随机特性（获得时生成）')
            : describeWeaponFeatures(item.weaponFeatures, row.weaponOptionId))];
    }

    /** 读取角色装备实例副本 */
    public getSlotInstances(heroId: number) {
        this.ensureMigrated();
        this.validateHeroId(heroId);
        /** 当前角色装备槽 */
        const slots = this._state.heroes[String(heroId)];
        if (slots === undefined) return Array<EquipmentInstance | null>(6).fill(null);
        return slots.map((item, index) => {
            if (item === null) return null;
            this.validateInstance(item);
            if (this.getRow(item.itemId).itemType !== SLOT_TYPES[index]) {
                throw new Error(`[EquipmentData] 存档装备与槽位类型不匹配: heroId=${heroId}, slotIndex=${index}`);
            }
            return this.copyInstance(item);
        });
    }

    /** 按稳定编号定位实例，结构性缺失直接报错 */
    private findInstance(uid: number) {
        this.ensureMigrated();
        /** 仓库中的目标实例 */
        const item = this._state.warehouse.find(value => value.uid === uid);
        if (item !== undefined) return this.validateInstance(item);
        for (const slots of Object.values(this._state.heroes)) {
            /** 角色已穿戴的目标实例 */
            const equipped = slots.find(value => value !== null && value.uid === uid);
            if (equipped !== undefined) return this.validateInstance(equipped);
        }
        throw new Error(`[EquipmentData] 装备实例不存在: uid=${uid}`);
    }

    /** 读取单件实例副本 */
    public getInstance(uid: number) {
        return this.copyInstance(this.findInstance(uid));
    }

    /** 获得装备，每件均分配独立编号 */
    public addItem(itemId: number, count = 1, source: EquipmentSource = 'reward') {
        this.ensureMigrated();
        this.getRow(itemId);
        if (!Number.isSafeInteger(count) || count <= 0) throw new Error(`[EquipmentData] 获得装备数量非法: count=${count}`);
        /** 本次新增实例，供获取提示使用实际编号与强化等级 */
        const added: EquipmentInstance[] = [];
        for (let i = 0; i < count; i++) {
            /** 本次创建的独立装备实例 */
            const reward = source === 'reward' ? undefined : this.rollReward(itemId, source);
            /** 实例承接已生成的随机槽，不重复抽取 */
            const item = reward === undefined ? this.createInstance(itemId) : { ...this.createInstance(itemId, reward.weaponFeatures, reward.weaponDamageBonusPercent), ...reward };
            this._state.warehouse.push(item);
            added.push(this.copyInstance(item));
        }
        this._onChanged(true);
        return added;
    }

    /** 胜利时批量发放暂存装备，只保存并通知一次 */
    public addItems(itemIds: number[]) {
        this.ensureMigrated();
        for (const itemId of itemIds) {
            /** 即将发放的装备配置 */
            const row = this.getRow(itemId);
            if (row.initEnhanceLevel > this._getGrowth(row.grade).maxLevel) throw new Error(`[EquipmentData] 初始强化等级非法: itemId=${itemId}`);
        }
        for (const itemId of itemIds) this._state.warehouse.push(this.createInstance(itemId));
        if (itemIds.length > 0) this._onChanged(true);
    }

    /** 拾取时逐属性随机取整，赠品保持配置基准，零属性不产生额外数值 */
    public rollReward(itemId: number, source: EquipmentSource, random: () => number = Math.random): EquipmentReward {
        /** 当前装备基准配置 */
        const row = this.getRow(itemId);
        return rollEquipmentReward(row, itemId, source, random);
    }

    /** 胜利入库使用拾取时的数值，不再次抽取 */
    public addRewardItems(items: EquipmentReward[], temporary = false) {
        this.ensureMigrated();
        for (const item of items) {
            if (item.enhanceLevel !== this.getRow(item.itemId).initEnhanceLevel) throw new Error('[EquipmentData] 入库装备初始等级非法');
            this.validateBaseValues(item);
        }
        /** 本次创建的实例副本，拾取提示和局内换装共用编号 */
        const added: EquipmentInstance[] = [];
        for (const item of items) {
            /** 已锁定初始属性的独立装备 */
            const instance = { ...this.createInstance(item.itemId, item.weaponFeatures, item.weaponDamageBonusPercent),
                ...(temporary ? { temporary: true } : {}),
                ...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }) };
            this._state.warehouse.push(instance);
            added.push(this.copyInstance(instance));
        }
        if (items.length > 0) this._onChanged(true);
        return added;
    }

    /** 对局只带入当前穿戴装备，独立副本不把换装或临时装备保存到账号 */
    public createBattleCopy(heroId: number, onChanged: () => void, snapshot?: EquipmentSnapshot) {
        this.ensureMigrated();
        /** 共享只读配置与成长入口，独立保存所有实例状态 */
        const battle = new EquipmentData(this._getTable, onChanged, this._getGrowth, this._calculatePower);
        battle.restore(snapshot === undefined ? { version: 2, nextUid: this._state.nextUid,
            warehouse: [], heroes: { [String(heroId)]: this.getSlotInstances(heroId) } } : snapshot);
        return battle;
    }

    /** 结算临时装备，无尽仅入库奖励并保留局外穿戴，普通模式同步局内换装。 */
    public commitBattle(heroId: number, battle: EquipmentData, preserveEquipment = false) {
        this.ensureMigrated();
        /** 将临时编号转成正式新编号，原有装备保持原实例和强化状态 */
        const commit = (item: EquipmentInstance): EquipmentInstance => {
            if (item.temporary !== true) return this.findInstance(item.uid);
            return { ...this.createInstance(item.itemId, item.weaponFeatures, item.weaponDamageBonusPercent),
                enhanceLevel: item.enhanceLevel,
                ...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }) };
        };
        if (preserveEquipment) {
            // 不读取或恢复入场正式装备，避免覆盖局外换装、强化或已分解的装备。
            this._state.warehouse.push(...battle.getAllInstances().filter(item => item.temporary === true).map(commit));
            this._onChanged(true);
            return;
        }
        /** 本局仓库及出战角色装备槽 */
        const warehouse = battle.getWarehouseInstances();
        /** 本局实际穿戴槽位 */
        const slots = battle.getSlotInstances(heroId);
        /** 参与换装的原有装备编号，其他角色装备和新发放奖励不受影响 */
        const permanentIds = new Set([...warehouse, ...slots].filter(item => item !== null && item.temporary !== true).map(item => item.uid));
        /** 生成全部正式实例后再一次替换仓库与槽位 */
        const committedWarehouse = warehouse.map(commit);
        /** 穿戴中的临时装备同步转正 */
        const committedSlots = slots.map(item => item === null ? null : commit(item));
        this._state.warehouse = [...committedWarehouse, ...this._state.warehouse.filter(item => !permanentIds.has(item.uid))];
        this._state.heroes[String(heroId)] = committedSlots;
        this._onChanged(true);
    }

    /** 外部存档只允许完整、有限的初始属性；缺失字段为旧存档兼容 */
    public validateBaseValues(item: Pick<EquipmentInstance, 'itemId' | 'baseValues' | 'weaponFeatures' | 'weaponDamageBonusPercent'>) {
        if (item.weaponDamageBonusPercent !== undefined) {
            /** 对应品质限定第二槽的数值区间 */
            const row = this.getRow(item.itemId);
            if (row.itemType !== 'weapon') throw new Error('[EquipmentData] 非武器不能拥有武器伤害加成');
            validateWeaponDamageBonus(item.weaponDamageBonusPercent, row.grade);
        }
        if (item.weaponFeatures !== undefined) {
            /** 当前武器配置用于校验随机池归属 */
            const row = this.getRow(item.itemId);
            if (row.itemType !== 'weapon') throw new Error('[EquipmentData] 非武器不能拥有随机特性');
            validateWeaponFeatures(item.weaponFeatures, row.weaponOptionId, row.grade);
        }
        if (item.baseValues !== undefined && (!Array.isArray(item.baseValues)
            || item.baseValues.length !== this.getRow(item.itemId).effectValue.length
            || item.baseValues.some(value => !Number.isFinite(value)))) {
            throw new Error(`[EquipmentData] 装备初始属性非法: itemId=${item.itemId}`);
        }
    }

    /** GM 校验全部配置后批量发放 */
    public addAllItemsByGm() {
        this.ensureMigrated();
        /** 全部装备配置编号 */
        const ids = Object.keys(this._getTable()).map(Number);
        for (const id of ids) {
            /** 配置及初始强化等级 */
            const row = this.getRow(id);
            if (row.initEnhanceLevel > this._getGrowth(row.grade).maxLevel) throw new Error(`[EquipmentData] 初始强化等级非法: itemId=${id}`);
        }
        for (const id of ids) {
            /** GM 橙色武器必带本品类全部专属，其余随机槽沿用正常规则 */
            const row = this.getRow(id);
            /** 非橙色武器沿用原实例生成流程 */
            const features = row.itemType === 'weapon' && row.grade === 5
                ? rollWeaponFeatures(row.weaponOptionId, row.grade, Math.random, true) : undefined;
            this._state.warehouse.push(this.createInstance(id, features,
                features === undefined ? undefined : rollWeaponDamageBonus(row.grade, Math.random)));
        }
        if (ids.length > 0) this._onChanged(true);
        return ids.length;
    }

    /** 仓库与指定角色槽交换，整体保留强化等级 */
    public exchange(heroId: number, slotIndex: number, warehouseIndex: number) {
        this.validateSlotIndex(slotIndex);
        /** 当前角色装备槽副本 */
        const slots = this.getSlotInstances(heroId);
        /** 仓库中待穿戴实例 */
        const item = this._state.warehouse[warehouseIndex];
        if (!Number.isInteger(warehouseIndex) || item === undefined) throw new Error(`[EquipmentData] 仓库索引非法: index=${warehouseIndex}`);
        this.validateInstance(item);
        if (this.getRow(item.itemId).itemType !== SLOT_TYPES[slotIndex]) return false;
        /** 被替换的实例 */
        const old = slots[slotIndex];
        slots[slotIndex] = item;
        if (old === null) this._state.warehouse.splice(warehouseIndex, 1);
        else this._state.warehouse[warehouseIndex] = old;
        this._state.heroes[String(heroId)] = slots;
        this._onChanged();
        return true;
    }

    /** 按配置部位定位六个固定槽位 */
    public equip(heroId: number, uid: number) {
        /** 当前待装备实例 */
        const item = this.getInstance(uid);
        /** 对应部位的固定槽位 */
        const slot = SLOT_TYPES.indexOf(this.getRow(item.itemId).itemType);
        /** 稳定编号对应的仓库索引 */
        const index = this._state.warehouse.findIndex(value => value.uid === uid);
        if (index === -1) throw new Error(`[EquipmentData] 待装备实例不在仓库: uid=${uid}`);
        this.exchange(heroId, slot, index);
    }

    /** 卸下指定实例并返回仓库 */
    public unequip(heroId: number, uid: number) {
        /** 当前角色实例槽位 */
        const slots = this.getSlotInstances(heroId);
        /** 指定装备所在槽位 */
        const index = slots.findIndex(item => item !== null && item.uid === uid);
        if (index === -1) throw new Error(`[EquipmentData] 待卸下实例不属于当前角色: uid=${uid}, heroId=${heroId}`);
        this._state.warehouse.push(slots[index]);
        slots[index] = null;
        this._state.heroes[String(heroId)] = slots;
        this._onChanged();
    }

    /** 一键卸下当前角色全部装备，保留实例和强化等级并统一通知一次 */
    public unequipAll(heroId: number) {
        /** 当前角色实例槽位 */
        const slots = this.getSlotInstances(heroId);
        /** 本次是否卸下了装备 */
        let changed = false;
        for (let index = 0; index < slots.length; index++) {
            if (slots[index] !== null) {
                this._state.warehouse.push(slots[index]);
                slots[index] = null;
                changed = true;
            }
        }
        if (changed) {
            this._state.heroes[String(heroId)] = slots;
            this._onChanged();
        }
        return changed;
    }

    /** 基础价值与累计强化勾玉、材料折价合计后按百分比回收，最终向下取整 */
    public getSalvageGold(uid: number, multiplier: number,
        /** 累计强化材料按物品定价折算的勾玉 */
        materialGold = 0) {
        /** 待回收的独立装备实例 */
        const item = this.findInstance(uid);
        /** 待回收装备的静态配置 */
        const row = this.getRow(item.itemId);
        if (row.currencyType !== 'gold' || !Number.isSafeInteger(row.price) || row.price < 0 ||
            !Number.isFinite(multiplier) || multiplier < 0 || multiplier > 100) {
            throw new Error(`[EquipmentData] 装备回收价格或比例非法: uid=${uid}, price=${row.price}, multiplier=${multiplier}`);
        }
        /** 当前品质强化费用配置 */
        const growth = this._getGrowth(row.grade);
        /** 尚未折现的装备基础价值及累计强化价值 */
        let value = row.price + materialGold;
        /** 逐级累计从初始等级实际提升的勾玉费用 */
        for (let level = row.initEnhanceLevel; level < item.enhanceLevel; level++) {
            value += Math.ceil(growth.costBase * Math.pow(growth.costRate, level - 1));
        }
        if (!Number.isSafeInteger(materialGold) || materialGold < 0 || !Number.isSafeInteger(value) || value < 0) {
            throw new Error(`[EquipmentData] 装备累计回收价值非法: uid=${uid}, materialGold=${materialGold}, value=${value}`);
        }
        return Math.floor(value * (row.grade === 5 ? this._orangeSalvageMultiplier : multiplier) / 100);
    }

    /** 删除指定独立实例，仓库和任意角色已穿戴装备均可定位 */
    public remove(uid: number) {
        /** 校验后定位的正式装备实例 */
        const item = this.findInstance(uid);
        /** 实例所在的仓库或角色槽位数组 */
        let source: (EquipmentInstance | null)[] = this._state.warehouse;
        /** 实例在所属数组中的位置 */
        let index = source.indexOf(item);
        if (index === -1) {
            source = Object.values(this._state.heroes).find(slots => slots.includes(item));
            index = source.indexOf(item);
        }
        if (source === this._state.warehouse) source.splice(index, 1);
        else source[index] = null;
        try {
            this._onChanged();
        } catch (error) {
            // 保存失败时恢复原位置，由调用方同步恢复金币并暴露错误。
            if (source === this._state.warehouse) source.splice(index, 0, item);
            else source[index] = item;
            throw error;
        }
    }

    /** 一键装备依据最终战力比较，统一通知一次 */
    public equipAll(heroId: number) {
        /** 当前角色实例槽位 */
        const slots = this.getSlotInstances(heroId);
        /** 单次操作缓存每件装备的类型和评分，避免六个槽位反复计算 */
        const candidates = new Map<number, { itemType: string; combat: number }>();
        for (const item of [...this._state.warehouse, ...slots]) {
            if (item !== null) candidates.set(item.uid, {
                itemType: this.getRow(item.itemId).itemType,
                combat: this.getInstanceCombat(item),
            });
        }
        /** 是否发生装备变化 */
        let changed = false;
        for (let slot = 0; slot < 6; slot++) {
            /** 当前槽位最低替换战力 */
            let bestCombat = slots[slot] === null ? -1 : candidates.get(slots[slot].uid).combat;
            /** 最佳仓库位置 */
            let bestIndex = -1;
            for (let i = 0; i < this._state.warehouse.length; i++) {
                /** 当前候选装备 */
                const item = this._state.warehouse[i];
                /** 候选装备最终战力 */
                const candidate = candidates.get(item.uid);
                if (candidate.itemType === SLOT_TYPES[slot] && candidate.combat > bestCombat) {
                    bestCombat = candidate.combat;
                    bestIndex = i;
                }
            }
            if (bestIndex !== -1) {
                /** 被替换实例 */
                const old = slots[slot];
                slots[slot] = this._state.warehouse[bestIndex];
                if (old === null) this._state.warehouse.splice(bestIndex, 1);
                else this._state.warehouse[bestIndex] = old;
                changed = true;
            }
        }
        if (changed) {
            this._state.heroes[String(heroId)] = slots;
            this._onChanged();
        }
        return changed;
    }

    /** 单件属性按锁定基础值逐级推导，和实际强化、下一等级预览保持一致 */
    public getAttributes(uid: number) {
        /** 当前实例 */
        const item = this.findInstance(uid);
        return this.getInstanceAttributes(item, item.enhanceLevel);
    }

    /** 当前属性与强化预览共用成长公式，不修改实例等级 */
    private getInstanceAttributes(item: Pick<EquipmentInstance, 'itemId' | 'baseValues'>, enhanceLevel: number) {
        /** 当前品质和冻结的原满级端点 */
        const row = this.getRow(item.itemId);
        const growth = this._getGrowth(row.grade);
        if (row.grade === 1 || enhanceLevel === growth.maxLevel) {
            return this.getOriginalAttributes(item, row.grade, enhanceLevel, true);
        }
        /** 前品质同基值的原满级属性，作为当前品质初始下限 */
        const previous = this._getGrowth(row.grade - 1);
        const start = this.getOriginalAttributes(item, row.grade - 1, previous.maxLevel, false);
        /** 当前品质原满级属性保持不变 */
        const end = this.getOriginalAttributes(item, row.grade, growth.maxLevel, true);
        return start.map((attribute, index) => {
            /** 零属性保持零，不凭空生成属性 */
            const initial = attribute.value * EQUIPMENT_TIER_START_RATE;
            if (initial === 0) return { key: attribute.key, value: 0 };
            if (initial >= end[index].value) throw new Error(`[EquipmentData] 品质初始属性超出满级端点: itemId=${item.itemId}`);
            /** 根据初始与冻结终点反推每级复利率 */
            const rate = Math.pow(end[index].value / initial, 1 / (growth.maxLevel - 1)) - 1;
            /** 每级按当前完整精度属性增长 */
            let value = initial;
            for (let level = 1; level < enhanceLevel; level++) value += value * rate;
            return { key: attribute.key, value };
        });
    }

    /** 原成长公式仅用于冻结端点和灰色成长，不随新起点反复放大 */
    private getOriginalAttributes(item: Pick<EquipmentInstance, 'itemId' | 'baseValues'>, grade: number, enhanceLevel: number, useSpecial: boolean) {
        /** 静态装备配置 */
        const row = this.getRow(item.itemId);
        /** 品质成长配置 */
        const growth = this._getGrowth(grade);
        /** 属性键列表 */
        const keys = typeof row.effectKey === 'string' ? [row.effectKey] : row.effectKey;
        /** 专属装备保留独立初始倍率与成长率，普通装备读取品质配置 */
        const isSpecialGrowth = useSpecial && row.growthRates !== undefined && row.growthRates.length > 0;
        /** 初始属性品质倍率，仅在一级计算一次 */
        const initialRate = isSpecialGrowth ? row.growthRates[0] : growth.attributeRate;
        /** 每次强化都按当前完整精度的属性计算成长 */
        const enhanceRate = isSpecialGrowth ? row.growthRates[1] : growth.enhanceRate;
        this.validateBaseValues(item);
        /** 仅旧存档及配置预览没有随机属性，读取时绝不重新抽取 */
        const values = item.baseValues === undefined ? row.effectValue : item.baseValues;
        return keys.map((key, index) => {
            /** 当前等级属性，零属性不会凭空产生数值 */
            let value = values[index] * initialRate;
            for (let level = 1; level < enhanceLevel; level++) value += value * enhanceRate;
            return { key, value };
        });
    }

    /** 汇总角色已装备的普通属性 */
    public getHeroAttributes(heroId: number) {
        /** 六种属性累计值 */
        const result = { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 };
        for (const item of this.getSlotInstances(heroId)) {
            if (item !== null) {
                for (const attribute of this.getAttributes(item.uid)) result[attribute.key] += attribute.value;
            }
        }
        return result;
    }

    /** 装备属性统一累计后评分，仅用于装备贡献查询，不是角色总战力 */
    public getCombat(heroId: number) {
        return scaleGrowthPower(this._calculatePower(this.getHeroAttributes(heroId))).totalPower;
    }

    /** 角色评分共用单件装备的校准补偿，满级仍为原强化补偿 */
    public getEvaluationPower(heroId: number) {
        /** 未放大十倍的装备评价合计 */
        let power = 0;
        for (const item of this.getSlotInstances(heroId)) {
            if (item !== null) power += this.calculateInstancePower(item, item.enhanceLevel).specialEffectPower / 10;
        }
        return power;
    }

    /** 查询单件装备战力及属性贡献明细 */
    public getPower(uid: number) {
        /** 当前实例 */
        const item = this.findInstance(uid);
        return this.calculateInstancePower(item, item.enhanceLevel);
    }

    /** 计算尚未入库的局内装备战力，不依赖实例编号 */
    public getItemPower(item: EquipmentReward) {
        return this.calculateInstancePower(item, item.enhanceLevel);
    }

    /** 查询未入库装备的最终属性，复用正式成长公式 */
    public getItemAttributes(item: EquipmentReward) {
        return this.getInstanceAttributes(item, item.enhanceLevel);
    }

    /** 下一等级候选结果，满级无预览，全程不写存档和正式属性 */
    public getEnhancePreview(uid: number) {
        /** 当前实例 */
        const item = this.findInstance(uid);
        /** 当前品质最高等级 */
        const maxLevel = this._getGrowth(this.getRow(item.itemId).grade).maxLevel;
        if (item.enhanceLevel === maxLevel) return null;
        return {
            enhanceLevel: item.enhanceLevel + 1,
            attributes: this.getInstanceAttributes(item, item.enhanceLevel + 1),
            power: this.calculateInstancePower(item, item.enhanceLevel + 1),
        };
    }

    /** 满级返回 null，禁止提供可支付的费用 */
    public getEnhanceCost(uid: number) {
        /** 当前实例 */
        const item = this.findInstance(uid);
        /** 当前品质成长参数 */
        const growth = this._getGrowth(this.getRow(item.itemId).grade);
        if (item.enhanceLevel === growth.maxLevel) return null;
        /** 本级强化费用 */
        const cost = Math.ceil(growth.costBase * Math.pow(growth.costRate, item.enhanceLevel - 1));
        if (!Number.isSafeInteger(cost) || cost < 0) throw new Error(`[EquipmentData] 强化费用非法: uid=${uid}, cost=${cost}`);
        return cost;
    }

    /** 同步强化事务，先更新等级再提交；调用方可单独提交存档以便保存后再通知界面 */
    public enhance(uid: number, gold: number, consumeGold: (cost: number) => void,
        /** 本次强化的提交入口，默认沿用装备变化处理 */
        commit: () => void = this._onChanged) {
        /** 本次强化费用 */
        const cost = this.getEnhanceCost(uid);
        if (cost === null) return 'MAX_LEVEL';
        if (!Number.isSafeInteger(gold) || gold < 0) throw new Error(`[EquipmentData] 金币数量非法: gold=${gold}`);
        if (gold < cost) return 'INSUFFICIENT_GOLD';
        /** 实际保存的目标实例 */
        const item = this.findInstance(uid);
        item.enhanceLevel++;
        try {
            consumeGold(cost);
            commit();
        } catch (error) {
            item.enhanceLevel--;
            throw error;
        }
        return 'SUCCESS';
    }

    /** 返回深复制存档，配置加载前保留旧数据 */
    public snapshot(): EquipmentSnapshot {
        return JSON.parse(JSON.stringify(this._legacy === null ? this._state : this._legacy));
    }

    /** 导入外部存档，返回是否清理了旧版零级装备，不依赖尚未加载的配置 */
    public restore(snapshot: EquipmentSnapshot | undefined) {
        if (snapshot === undefined) {
            this._needsConfigCleanup = false;
            this._state = { version: 2, nextUid: 1, warehouse: [], heroes: {} };
            this._legacy = null;
            return false;
        }
        if (snapshot === null || !Array.isArray(snapshot.warehouse) || snapshot.heroes === null ||
            typeof snapshot.heroes !== 'object' || Array.isArray(snapshot.heroes)) throw new Error('[EquipmentData] 装备存档结构非法');
        /** 当前实例存档或旧版编号存档 */
        const current = 'version' in snapshot ? snapshot as EquipmentInstanceSnapshot : null;
        if (current !== null && (current.version !== 2 || !Number.isSafeInteger(current.nextUid) || current.nextUid <= 0)) throw new Error('[EquipmentData] 装备存档版本或编号非法');
        if (current !== null && current.starterWeaponHeroIds !== undefined) {
            if (!Array.isArray(current.starterWeaponHeroIds) ||
                current.starterWeaponHeroIds.some(id => !Number.isSafeInteger(id) || id <= 0) ||
                new Set(current.starterWeaponHeroIds).size !== current.starterWeaponHeroIds.length) {
                throw new Error('[EquipmentData] 默认武器领取记录非法');
            }
        }
        /** 已使用的实例编号 */
        const used = new Set<number>();
        /** 旧版零级装备需要整体清理，完整校验后再修改当前状态 */
        let hasZeroLevel = false;
        /** 校验外部存档中的单个条目 */
        const check = (value: number | EquipmentInstance | null, allowEmpty: boolean) => {
            if (allowEmpty && value === (current === null ? 0 : null)) return;
            if (current === null) {
                if (!Number.isSafeInteger(value) || Number(value) <= 0) throw new Error('[EquipmentData] 存档装备编号非法');
            } else {
                /** 待校验实例 */
                const item = value as EquipmentInstance;
                if (item === null || typeof item !== 'object' || !Number.isSafeInteger(item.itemId) || item.itemId <= 0 ||
                    !Number.isSafeInteger(item.uid) || item.uid <= 0 || item.uid >= current.nextUid || used.has(item.uid) ||
                    !Number.isSafeInteger(item.enhanceLevel) || item.enhanceLevel < 0) throw new Error('[EquipmentData] 存档实例非法或编号重复');
                used.add(item.uid);
                if (item.temporary !== undefined && typeof item.temporary !== 'boolean') throw new Error('[EquipmentData] 临时装备标记非法');
                if (item.baseValues !== undefined && (!Array.isArray(item.baseValues)
                    || item.baseValues.some(value => !Number.isFinite(value)))) throw new Error('[EquipmentData] 存档初始属性非法');
                if (item.enhanceLevel === 0) hasZeroLevel = true;
            }
        };
        for (const item of snapshot.warehouse) check(item, false);
        for (const [key, slots] of Object.entries(snapshot.heroes)) {
            this.validateHeroId(Number(key));
            if (String(Number(key)) !== key) throw new Error(`[EquipmentData] 存档角色键非法: heroKey=${key}`);
            if (!Array.isArray(slots) || slots.length !== 6) throw new Error(`[EquipmentData] 角色装备槽数量非法: heroId=${key}`);
            for (const item of slots) check(item, true);
        }
        if (hasZeroLevel) {
            this._needsConfigCleanup = false;
            this._state = { version: 2, nextUid: 1, warehouse: [], heroes: {} };
            this._legacy = null;
            return true;
        }
        if (current !== null) {
            this._state = JSON.parse(JSON.stringify(current));
            // 已领取的旧套装武器改为同为紫色、强化上限相同的普通符卷，保留实例编号和等级。
            for (const slots of [this._state.warehouse, ...Object.values(this._state.heroes)]) {
                for (const item of slots) if (item !== null && item.itemId === 40006) item.itemId = 30031;
                // 阴司五件套由紫色改为绿色，旧版11至20级迁移为新的满级10级。
                for (const item of slots) if (item !== null && item.itemId >= 40001 && item.itemId <= 40005
                    && item.enhanceLevel > 10 && item.enhanceLevel <= 20) item.enhanceLevel = 10;
            }
            this._legacy = null;
        } else {
            this._legacy = JSON.parse(JSON.stringify(snapshot));
            // 旧编号存档同样迁移，不能等配置清理时直接删除玩家已得装备。
            for (const slots of [this._legacy.warehouse, ...Object.values(this._legacy.heroes)]) {
                for (let index = 0; index < slots.length; index++) if (slots[index] === 40006) slots[index] = 30031;
            }
        }
        this._needsConfigCleanup = true;
        return false;
    }

    /** 首次使用时迁移旧存档，失败保持原数据并抛出错误 */
    private ensureMigrated() {
        /** 本次是否清理了配置中不存在的装备 */
        const cleaned = this._needsConfigCleanup && this.removeMissingEquipment();
        if (this._legacy !== null) {
            /** 迁移前的实例状态 */
            const previous = this._state;
            this._state = { version: 2, nextUid: 1, warehouse: [], heroes: {} };
            try {
                this._state.warehouse = this._legacy.warehouse.map(id => this.createInstance(id));
                for (const [key, slots] of Object.entries(this._legacy.heroes)) this._state.heroes[key] = slots.map(id => id === 0 ? null : this.createInstance(id));
                this._legacy = null;
            } catch (error) {
                this._state = previous;
                throw error;
            }
        }
        /** 新特性字段只在旧存档首次迁移时补齐，之后始终沿用实例 */
        let migratedFeatures = false;
        if (this._needsConfigCleanup) for (const slots of [this._state.warehouse, ...Object.values(this._state.heroes)]) {
            for (const item of slots) {
                if (item === null) continue;
                /** 当前装备配置 */
                const row = this.getRow(item.itemId);
                if (row.itemType === 'weapon' && row.grade >= 3 && item.weaponFeatures === undefined) {
                    item.weaponFeatures = rollWeaponFeatures(row.weaponOptionId, row.grade, Math.random);
                    migratedFeatures = true;
                }
                this.validateBaseValues(item);
            }
        }
        this._needsConfigCleanup = false;
        if (cleaned || migratedFeatures) {
            this._onChanged();
        }
    }

    /** 仓库移除已删除装备，角色槽位置空，不改变有效装备的实例和强化等级 */
    private removeMissingEquipment() {
        /** 配置加载后的完整装备表 */
        const table = this._getTable();
        /** 待清理的旧版或实例存档 */
        const snapshot = this._legacy === null ? this._state : this._legacy;
        /** 本次清理的旧装备编号，统一打印一次 */
        const removedIds = new Set<number>();
        for (let index = snapshot.warehouse.length - 1; index >= 0; index--) {
            /** 当前仓库装备编号 */
            const item = snapshot.warehouse[index];
            const itemId = typeof item === 'number' ? item : item.itemId;
            if (table[String(itemId)] === undefined) {
                snapshot.warehouse.splice(index, 1);
                removedIds.add(itemId);
            }
        }
        for (const slots of Object.values(snapshot.heroes)) {
            for (let index = 0; index < slots.length; index++) {
                /** 当前装备槽内容，零或空表示未装备 */
                const item = slots[index];
                if (item === null || item === 0) continue;
                /** 当前装备槽的配置编号 */
                const itemId = typeof item === 'number' ? item : item.itemId;
                if (table[String(itemId)] === undefined) {
                    slots[index] = this._legacy === null ? null : 0;
                    removedIds.add(itemId);
                }
            }
        }
        if (removedIds.size > 0) {
            console.warn('[EquipmentData] 已清理配置中不存在的存档装备', Array.from(removedIds));
        }
        return removedIds.size > 0;
    }

    /** 创建合法初始实例 */
    private createInstance(itemId: number, features?: readonly WeaponFeature[], damageBonus?: number) {
        /** 当前静态装备配置 */
        const row = this.getRow(itemId);
        if (!Number.isSafeInteger(this._state.nextUid + 1)) throw new Error('[EquipmentData] 装备实例编号超出范围');
        if (row.initEnhanceLevel > this._getGrowth(row.grade).maxLevel) throw new Error(`[EquipmentData] 初始强化等级非法: itemId=${itemId}`);
        return { uid: this._state.nextUid++, itemId, enhanceLevel: row.initEnhanceLevel,
            ...(row.itemType === 'weapon' && row.grade >= 3
                ? { weaponFeatures: features === undefined ? rollWeaponFeatures(row.weaponOptionId, row.grade, Math.random) : features.map(feature => ({ ...feature })),
                    weaponDamageBonusPercent: damageBonus === undefined
                        ? (features === undefined ? rollWeaponDamageBonus(row.grade, Math.random) : 20) : damageBonus } : {}) };
    }

    /** 副本隔离随机属性数组，界面和调用方不能改写正式存档 */
    private copyInstance(item: EquipmentInstance): EquipmentInstance {
        return { ...item, ...(item.baseValues === undefined ? {} : { baseValues: [...item.baseValues] }),
            ...(item.weaponFeatures === undefined ? {} : { weaponFeatures: item.weaponFeatures.map(feature => ({ ...feature })) }) };
    }

    /** 配置可用后检查实例等级上限 */
    private validateInstance(item: EquipmentInstance) {
        this.validateBaseValues(item);
        if (!Number.isSafeInteger(item.enhanceLevel) || item.enhanceLevel < 1 || item.enhanceLevel > this._getGrowth(this.getRow(item.itemId).grade).maxLevel) throw new Error(`[EquipmentData] 实例强化等级非法: uid=${item.uid}`);
        return item;
    }

    /** 计算最终装备战力 */
    private getInstanceCombat(item: EquipmentInstance) {
        this.validateInstance(item);
        return this.calculateInstancePower(item, item.enhanceLevel).totalPower;
    }

    /** 先汇总同名属性再评分，品质及强化只在属性计算中作用一次 */
    private calculateInstancePower(item: Pick<EquipmentInstance, 'itemId' | 'baseValues'>, enhanceLevel: number) {
        /** 当前实际属性评分 */
        const result = this.scoreAttributes(this.getInstanceAttributes(item, enhanceLevel));
        /** 当前品质和原满级边界 */
        const row = this.getRow(item.itemId);
        const growth = this._getGrowth(row.grade);
        if (row.grade === 1 || enhanceLevel === growth.maxLevel) {
            /** 灰色和满级保持原有评分及原始补偿，避免角色总战力漂移 */
            const enhancementPower = (enhanceLevel - 1) * 10;
            return scaleGrowthPower({ ...result, specialEffectPower: result.specialEffectPower + enhancementPower,
                totalPower: result.totalPower + enhancementPower });
        }
        /** 前品质满级评分，以同一件装备锁定的基础值计算 */
        const previous = this._getGrowth(row.grade - 1);
        const previousScore = this.scoreAttributes(this.getOriginalAttributes(item, row.grade - 1, previous.maxLevel, false));
        /** 新初始评分严格高于前品质满级，不叠加原每级固定分 */
        const startPower = Math.ceil((previousScore.totalPower + (previous.maxLevel - 1) * 10) * EQUIPMENT_TIER_START_RATE);
        /** 原满级实际属性和未取整评分，用于守住单件与角色总战力端点 */
        const end = this.scoreAttributes(this.getOriginalAttributes(item, row.grade, growth.maxLevel, true));
        const endPower = end.attributePower + end.specialEffectPower + (growth.maxLevel - 1) * 10;
        if (startPower >= endPower) throw new Error(`[EquipmentData] 品质初始评分超出满级端点: itemId=${item.itemId}`);
        /** 新初始属性评分，用于按真实属性成长进度插值 */
        const start = this.scoreAttributes(this.getInstanceAttributes(item, 1));
        /** 全零属性装备仅沿用等级进度，普通装备由属性进度决定 */
        const progress = end.attributePower === start.attributePower ? (enhanceLevel - 1) / (growth.maxLevel - 1)
            : (result.attributePower - start.attributePower) / (end.attributePower - start.attributePower);
        /** 初始和满级间的有界评分，不使用全局放大倍率 */
        const power = startPower + (endPower - startPower) * progress;
        return scaleGrowthPower({ ...result, specialEffectPower: power - result.attributePower,
            totalPower: Math.max(0, Math.round(power)) });
    }

    /** 同名属性合并后统一评分，避免多属性重复或计分单位不一致 */
    private scoreAttributes(values: readonly { key: string; value: number }[]) {
        /** 单件装备贡献属性 */
        const attributes = { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 };
        for (const attribute of values) attributes[attribute.key] += attribute.value;
        return this._calculatePower(attributes);
    }

    /** 校验角色编号 */
    private validateHeroId(heroId: number) {
        if (!Number.isSafeInteger(heroId) || heroId <= 0) throw new Error(`[EquipmentData] 角色编号非法: heroId=${heroId}`);
    }

    /** 校验六槽索引 */
    private validateSlotIndex(index: number) {
        if (!Number.isInteger(index) || index < 0 || index >= 6) throw new Error(`[EquipmentData] 装备槽索引非法: slotIndex=${index}`);
    }
}



