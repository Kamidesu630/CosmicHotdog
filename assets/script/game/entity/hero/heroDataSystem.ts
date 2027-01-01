import app from "../../../app";
import { buildShopUpgradeConfigList, getShopUpgradeLevelConfigByLevel } from "../../../cfg/shopUpgradeConfig";
import { HeroRuntimeData } from "../../../cfg/heroRuntimeData";
import { PlayerHeroData, UserModel } from "../../../model/userModel";
import { buildHeroPowerSnapshot, HeroPowerEffect } from '../../../model/heroPowerSnapshot';
import { getHeroStarEffects, getHeroStarGrowth, getHeroStarSkillLevels, readHeroStarSkillUpgrades, HERO_MAX_STAR, HeroStarGrowthRow } from '../../../cfg/heroStarGrowthData';
import { getEquipmentSetAttributeEffects, resolveEquipmentSets } from '../../../model/equipmentSetRuntime';
import type { EquipmentSetRow, EquipmentData } from '../../../model/equipmentData';
import { calculateHeroGrowthPower, PowerResult } from '../../../model/combatPowerCalculator';

/** 体魄强化局外属性键 */
const VITALITY_SHOP_UPGRADE_ENTRY_KEY = 'vitality';

export class HeroDataSystem {
    /**玩家结果数据模型*/
    private _userModel: UserModel;

    /**英雄运行时配置*/
    private _heroRuntimeData: HeroRuntimeData;

    /** 裸装角色评分只计算一次，角色配置在运行期间不变。 */
    private readonly _basePower = new Map<number, PowerResult>();

    /** 直玩模式全量属性词条编号缓存 */
    private _directPlayEntryIdList: number[] = null;

    /** 直玩模式全量基础武器词条编号缓存 */
    private _directPlayWeaponEntryIdList: number[] = null;

    constructor(userModel: UserModel, heroRuntimeData: HeroRuntimeData) {
        this._userModel = userModel;
        this._heroRuntimeData = heroRuntimeData;
    }

    /** 配置与存档加载后补发默认武器，旧账号迁移及重登均不会重复领取 */
    public initializeDefaultWeapons() {
        for (const hero of this._heroRuntimeData.heroRuntimeMap.values()) {
            if (this.isHeroUnlocked(hero.heroId)) {
                this._userModel.equipment.ensureStarterWeapon(hero.heroId, hero.defaultWeaponItemId);
            }
        }
    }

    /**获取指定英雄局外养成数据*/
    public getHeroData(heroId: number) {
        /**安全英雄编号*/
        const safeHeroId = heroId | 0;
        /** 当前英雄局外数据列表 */
        const heroList = this._userModel.heroList;
        for (let i = 0; i < heroList.length; i++) {
            /**当前英雄局外数据*/
            const heroData = heroList[i];
            if (heroData.heroId !== safeHeroId) {
                continue;
            }
            return heroData;
        }

        /**新建的默认英雄局外数据*/
        const newHeroData: PlayerHeroData = {
            heroId: safeHeroId,
            unlocked: this._heroRuntimeData.getHeroRuntime(safeHeroId).defaultUnlocked,
            outGameLevel: 0,
            fragmentCount: 0,
            attributeUpgradeList: [],
        };
        heroList.push(newHeroData);
        this._userModel.heroList = heroList;
        if (newHeroData.unlocked) {
            this._userModel.equipment.ensureStarterWeapon(safeHeroId, this._heroRuntimeData.getHeroRuntime(safeHeroId).defaultWeaponItemId);
        }
        return newHeroData;
    }

    /** 获取角色局外最终属性快照，固定属性先相加再应用百分比成长 */
    public getHeroPreviewAttributes(heroId: number, star: number = this.getHeroData(heroId).outGameLevel,
        /** 局内使用对局装备副本，默认仍为账号实际装备 */
        equipmentData: EquipmentData = this._userModel.equipment,
        /** 属性预览保留套装效果，战力评分明确排除套装。 */
        includeEquipmentSets = true) {
        /** 角色基础配置 */
        const hero = this._heroRuntimeData.getHeroRuntime(heroId);
        /** 当前角色穿戴装备的固定属性加成 */
        const equipment = equipmentData.getHeroAttributes(heroId);
        /** 当前角色已生效的局外效果 */
        const effects: HeroPowerEffect[] = this.getHeroStarEffects(heroId, star);
        effects.push(...this._userModel.talent.effects);
        if (includeEquipmentSets) {
            effects.push(...getEquipmentSetAttributeEffects(resolveEquipmentSets(equipmentData, heroId,
                app.dataConfig.getTable<Record<string, EquipmentSetRow>>('equipmentSetData'))));
        }
        /** 局外商店完整配置 */
        const configs = buildShopUpgradeConfigList(app.dataConfig);
        for (const config of configs) {
            if (!this.hasAvailableShopUpgradeEntryKey(config.entryKey)) {
                continue;
            }
            /** 当前角色购买等级 */
            const level = this.getHeroAttributeUpgradeLevel(heroId, config.entryKey);
            if (level > 0) {
                /** 对应等级的最终效果值 */
                const value = getShopUpgradeLevelConfigByLevel(config, level).value;
                /** 本项效果编号列表 */
                const effectIds = Array.isArray(config.effectId) ? config.effectId : [config.effectId];
                for (const effectId of effectIds) {
                    /** 对应属性效果执行键 */
                    const key = app.effectRuntimeData.getEffectRuntime(effectId).effectKey;
                    effects.push({ key, value });
                }
            }
        }
        /** 与战斗一致的局外最终属性 */
        const snapshot = buildHeroPowerSnapshot({
            attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health, moveSpeed: hero.speed,
            critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius,
        }, equipment, effects);
        /** 自然恢复固定加成 */
        let regenFlat = 0;
        /** 自然恢复百分比加成 */
        let regenPercent = 0;
        for (const effect of effects) {
            if (effect.key === 'addHealthRegen') regenFlat += effect.value;
            if (effect.key === 'addHealthRegenPct') regenPercent += effect.value;
        }
        return { ...snapshot, displayAttributes: { ...snapshot.powerAttributes,
            critDamage: snapshot.powerAttributes.critDamage + Math.floor(hero.baseCritDamage),
            hpRegen: Math.floor((hero.hpRegen + regenFlat) * (100 + regenPercent) / 100) } };
    }

    /** 查询角色累计星级效果 */
    public getHeroStarEffects(heroId: number, star: number = this.getHeroData(heroId).outGameLevel) {
        return getHeroStarEffects(app.dataConfig.getTable<Record<string, HeroStarGrowthRow>>('heroStarGrowthData'),
            this._heroRuntimeData.getHeroRuntime(heroId).starGrowthGroupId, star);
    }

    /** 查询角色已取得的进阶技能等级，并核对实际技能配置 */
    public getHeroSkillLevels(heroId: number, star: number = this.getHeroData(heroId).outGameLevel) {
        /** 角色基础技能与成长组 */
        const hero = this._heroRuntimeData.getHeroRuntime(heroId);
        /** 已取得星级对应的技能等级 */
        const levels = getHeroStarSkillLevels(app.dataConfig.getTable<Record<string, HeroStarGrowthRow>>('heroStarGrowthData'),
            hero.starGrowthGroupId, star, hero.useSkillList);
        for (const [skillId, level] of levels) {
            app.skillRuntimeData.getSkillRuntimeConfig(skillId, level);
        }
        return levels;
    }

    /** 查询下一星配置，满星属于正常业务分支 */
    public getNextHeroStarGrowth(heroId: number) {
        /** 当前角色存档 */
        const heroData = this.getHeroData(heroId);
        if (heroData.outGameLevel === HERO_MAX_STAR) return null;
        return getHeroStarGrowth(app.dataConfig.getTable<Record<string, HeroStarGrowthRow>>('heroStarGrowthData'),
            this._heroRuntimeData.getHeroRuntime(heroId).starGrowthGroupId, heroData.outGameLevel + 1);
    }

    /** 根据碎片物品编号增加对应角色碎片，并持久化通知界面 */
    public addHeroFragments(itemId: number, count: number) {
        if (!Number.isSafeInteger(count) || count <= 0) {
            throw new Error(`[HeroDataSystem] 碎片数量非法: itemId=${itemId}, count=${count}`);
        }
        /** 碎片对应角色 */
        const hero = Array.from(this._heroRuntimeData.heroRuntimeMap.values()).find(value => value.fragmentItemId === itemId);
        if (hero === undefined) throw new Error(`[HeroDataSystem] 碎片没有对应角色: itemId=${itemId}`);
        /** 当前角色存档 */
        const heroData = this.getHeroData(hero.heroId);
        if (!Number.isSafeInteger(heroData.fragmentCount + count)) throw new Error('[HeroDataSystem] 碎片数量超出安全整数范围');
        heroData.fragmentCount += count;
        this._userModel.heroList = this._userModel.heroList;
        this._userModel.requestItemCloudSave();
    }

    /** 同步扣除碎片并进阶一次，连续点击时每次重新检查存档 */
    public advanceHero(heroId: number) {
        /** 当前角色存档 */
        const heroData = this.getHeroData(heroId);
        /** 下一星配置 */
        const growth = this.getNextHeroStarGrowth(heroId);
        if (!heroData.unlocked || growth === null || heroData.fragmentCount < growth.fragmentCost) return null;
        /** 进阶前完整属性 */
        const before = this.getHeroPreviewAttributes(heroId);
        /** 进阶后完整属性，先计算成功再修改存档 */
        const after = this.getHeroPreviewAttributes(heroId, growth.star);
        // 在扣费前检查角色技能归属、累计等级及实际等级配置。
        this.getHeroSkillLevels(heroId, growth.star);
        /** 本次进阶技能强化快照 */
        const skillUpgrades = readHeroStarSkillUpgrades(growth);
        heroData.fragmentCount -= growth.fragmentCost;
        heroData.outGameLevel = growth.star;
        this._userModel.heroList = this._userModel.heroList;
        return { heroId, star: growth.star, growth, before, after, skillUpgrades };
    }

    /** 最终角色属性只评分一次，不叠加六件装备评分 */
    public getHeroPower(heroId: number,
        /** 战力预览与装备列表读取同一库存 */
        equipmentData: EquipmentData = this._userModel.equipment) {
        /** 强化与进阶评价分独立列入特殊补偿，不进入战斗模型。 */
        const progressionPower = equipmentData.getEvaluationPower(heroId) + this.getHeroData(heroId).outGameLevel * 100;
        /** 当前角色的完整局外评分。 */
        const current = app.combatPowerWeightData.calculate(this.getHeroPreviewAttributes(heroId, this.getHeroData(heroId).outGameLevel, equipmentData, false).powerAttributes, progressionPower);
        if (!this._basePower.has(heroId)) {
            /** 与战斗读取同一角色基础配置。 */
            const hero = this._heroRuntimeData.getHeroRuntime(heroId);
            /** 无装备、无天赋、无升阶的基础快照。 */
            const base = buildHeroPowerSnapshot({ attack: hero.baseAttack, armor: hero.armor, maxHp: hero.health,
                moveSpeed: hero.speed, critRate: hero.baseCritRate, critDamage: hero.baseCritDamage, pickupRange: hero.pickupRadius },
                { attack: 0, armor: 0, maxHp: 0, moveSpeed: 0, critRate: 0, critDamage: 0 }, []);
            this._basePower.set(heroId, app.combatPowerWeightData.calculate(base.powerAttributes));
        }
        return calculateHeroGrowthPower(current, this._basePower.get(heroId));
    }

    /**获取当前使用英雄局外养成数据*/
    public getCurrentHeroData() {
        return this.getHeroData(this._userModel.useHeroId);
    }

    /** 仅出战和装备操作允许开发试用，领取奖励和补发武器仍查真实解锁。 */
    public canDeployHero(heroId: number) {
        return (heroId === 1 || heroId === 2) && (app.developmentAccess === true || this.isHeroUnlocked(heroId));
    }

    /** 判断指定英雄是否已解锁 */
    public isHeroUnlocked(heroId: number) {
        /** 目标英雄编号 */
        const safeHeroId = heroId | 0;
        /** 当前英雄局外数据列表 */
        const heroList = this._userModel.heroList;
        for (let i = 0; i < heroList.length; i++) {
            /** 当前英雄局外数据 */
            const heroData = heroList[i];
            if (heroData.heroId !== safeHeroId) {
                continue;
            }
            return heroData.unlocked;
        }
        return this._heroRuntimeData.getHeroRuntime(safeHeroId).defaultUnlocked;
    }

    /** 解锁指定英雄 */
    public unlockHero(heroId: number) {
        /** 目标英雄局外数据 */
        const heroData = this.getHeroData(heroId);
        if (heroData.unlocked) {
            return;
        }
        heroData.unlocked = true;
        this._userModel.heroList = this._userModel.heroList;
        this._userModel.equipment.ensureStarterWeapon(heroId, this._heroRuntimeData.getHeroRuntime(heroId).defaultWeaponItemId);
    }

    /**获取指定英雄某个属性的局外购买等级*/
    public getHeroAttributeUpgradeLevel(heroId: number, entryKey: string) {
        /**目标英雄局外数据*/
        const heroData = this.getHeroData(heroId);
        for (let i = 0; i < heroData.attributeUpgradeList.length; i++) {
            /**当前属性升级数据*/
            const attributeUpgradeData = heroData.attributeUpgradeList[i];
            if (attributeUpgradeData.entryKey !== entryKey) {
                continue;
            }
            return attributeUpgradeData.level;
        }
        return 0;
    }

    /**获取当前使用英雄某个属性的局外购买等级*/
    public getCurrentHeroAttributeUpgradeLevel(entryKey: string) {
        return this.getHeroAttributeUpgradeLevel(this._userModel.useHeroId, entryKey);
    }

    /**设置指定英雄某个属性的局外购买等级*/
    public setHeroAttributeUpgradeLevel(heroId: number, entryKey: string, level: number) {
        /**安全英雄编号*/
        const safeHeroId = heroId | 0;
        /**安全等级*/
        const safeLevel = Math.max(0, level | 0);
        /**目标英雄局外数据*/
        const heroData = this.getHeroData(safeHeroId);
        for (let i = 0; i < heroData.attributeUpgradeList.length; i++) {
            /**当前属性升级数据*/
            const attributeUpgradeData = heroData.attributeUpgradeList[i];
            if (attributeUpgradeData.entryKey !== entryKey) {
                continue;
            }
            attributeUpgradeData.level = safeLevel;
            this._userModel.heroList = this._userModel.heroList;
            return;
        }

        heroData.attributeUpgradeList.push({
            entryKey: entryKey,
            level: safeLevel,
        });
        this._userModel.heroList = this._userModel.heroList;
    }

    /** 获取指定局外属性商店配置 */
    public getShopUpgradeConfig(configId: number) {
        /** 安全商店编号 */
        const safeConfigId = configId | 0;
        /** 属性商店配置列表 */
        const shopUpgradeConfigList = buildShopUpgradeConfigList(app.dataConfig);
        for (let i = 0; i < shopUpgradeConfigList.length; i++) {
            /** 当前属性商店配置 */
            const shopUpgradeConfig = shopUpgradeConfigList[i];
            if (shopUpgradeConfig.configId !== safeConfigId) {
                continue;
            }
            return shopUpgradeConfig;
        }
        throw new Error(`[HeroDataSystem] 局外属性商店配置不存在: configId=${safeConfigId}`);
    }

    /** 判断当前玩家是否可用指定局外属性 */
    public hasAvailableShopUpgradeEntryKey(entryKey: string) {
        /** 属性商店配置列表 */
        const shopUpgradeConfigList = buildShopUpgradeConfigList(app.dataConfig);
        for (let i = 0; i < shopUpgradeConfigList.length; i++) {
            /** 当前属性商店配置 */
            const shopUpgradeConfig = shopUpgradeConfigList[i];
            if (shopUpgradeConfig.entryKey !== entryKey) {
                continue;
            }
            if (shopUpgradeConfig.isDefault) {
                return true;
            }
            if (shopUpgradeConfig.entryKey === VITALITY_SHOP_UPGRADE_ENTRY_KEY) {
                return this.isAllOtherShopUpgradeMaxLevel();
            }
            return this.hasUnlockedExtraShopUpgradeEntryKey(entryKey);
        }
        throw new Error(`[HeroDataSystem] 局外属性商店键不存在: entryKey=${entryKey}`);
    }

    /** 判断当前英雄的其余局外属性是否全部满级 */
    private isAllOtherShopUpgradeMaxLevel() {
        /** 属性商店配置列表 */
        const shopUpgradeConfigList = buildShopUpgradeConfigList(app.dataConfig);
        for (let i = 0; i < shopUpgradeConfigList.length; i++) {
            /** 当前属性商店配置 */
            const shopUpgradeConfig = shopUpgradeConfigList[i];
            if (shopUpgradeConfig.entryKey === VITALITY_SHOP_UPGRADE_ENTRY_KEY) {
                continue;
            }
            if (!this.hasAvailableShopUpgradeEntryKey(shopUpgradeConfig.entryKey)) {
                return false;
            }
            const currentLevel = this.getCurrentHeroAttributeUpgradeLevel(shopUpgradeConfig.entryKey);
            if (currentLevel < shopUpgradeConfig.levelConfigList.length) {
                return false;
            }
        }
        return true;
    }

    /** 解锁指定局外属性到当前可用池 */
    public unlockAvailableShopUpgrade(configId: number) {
        /** 目标局外属性商店配置 */
        const shopUpgradeConfig = this.getShopUpgradeConfig(configId);
        if (this.hasUnlockedExtraShopUpgradeEntryKey(shopUpgradeConfig.entryKey)) {
            return;
        }
        /** 当前额外解锁局外属性列表 */
        const unlockedEntryKeyList = this._userModel.unlockedExtraShopUpgradeEntryKeyList.slice();
        unlockedEntryKeyList.push(shopUpgradeConfig.entryKey);
        this._userModel.unlockedExtraShopUpgradeEntryKeyList = unlockedEntryKeyList;
    }

    /** 判断指定局外属性是否已通过任务额外解锁 */
    private hasUnlockedExtraShopUpgradeEntryKey(entryKey: string) {
        /** 当前额外解锁局外属性列表 */
        const unlockedEntryKeyList = this._userModel.unlockedExtraShopUpgradeEntryKeyList;
        for (let i = 0; i < unlockedEntryKeyList.length; i++) {
            if (unlockedEntryKeyList[i] !== entryKey) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 判断当前玩家是否可用指定属性词条 */
    public hasAvailableEntryId(entryId: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前最终可用属性词条池 */
        const availableEntryIdList = this.getAvailableEntryIdList();
        for (let i = 0; i < availableEntryIdList.length; i++) {
            if (availableEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 获取当前可用属性词条池编号列表 */
    public getAvailableEntryIdList() {
        if (app.directPlayMgr.isActive) {
            if (this._directPlayEntryIdList === null) {
                this._directPlayEntryIdList = [];
                const entryRuntimeList = app.entryRuntimeData.entryRuntimeList;
                for (let i = 0; i < entryRuntimeList.length; i++) {
                    this._directPlayEntryIdList.push(entryRuntimeList[i].entryId);
                }
            }
            return this._directPlayEntryIdList;
        }
        return this.buildMergedEntryIdList(
            this.getDefaultAvailableEntryIdList(),
            this._userModel.unlockedExtraEntryIdList,
        );
    }

    /** 判断当前玩家是否可用指定武器词条 */
    public hasAvailableWeaponEntryId(entryId: number) {
        /** 安全武器词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前最终可用武器词条池 */
        const availableWeaponEntryIdList = this.getAvailableWeaponEntryIdList();
        for (let i = 0; i < availableWeaponEntryIdList.length; i++) {
            if (availableWeaponEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 获取当前可用武器词条池编号列表 */
    public getAvailableWeaponEntryIdList() {
        if (app.directPlayMgr.isActive) {
            if (this._directPlayWeaponEntryIdList === null) {
                this._directPlayWeaponEntryIdList = [];
                const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
                for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
                    /** 当前武器词条运行时数据 */
                    const weaponEntryRuntime = weaponEntryRuntimeList[i];
                    if (weaponEntryRuntime.isAdvance) {
                        continue;
                    }
                    this._directPlayWeaponEntryIdList.push(weaponEntryRuntime.entryId);
                }
            }
            return this._directPlayWeaponEntryIdList;
        }
        return this.buildMergedEntryIdList(
            this.getDefaultAvailableWeaponEntryIdList(),
            this._userModel.unlockedExtraWeaponEntryIdList,
        );
    }

    /** 解锁一个属性词条到当前可用池 */
    public unlockAvailableEntryId(entryId: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前额外解锁属性词条池 */
        const unlockedExtraEntryIdList = this._userModel.unlockedExtraEntryIdList.slice();
        for (let i = 0; i < unlockedExtraEntryIdList.length; i++) {
            if (unlockedExtraEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return;
        }
        unlockedExtraEntryIdList.push(safeEntryId);
        this._userModel.unlockedExtraEntryIdList = unlockedExtraEntryIdList;
    }

    /** 解锁一个武器词条到当前可用池 */
    public unlockAvailableWeaponEntryId(entryId: number) {
        /** 安全武器词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前额外解锁武器词条池 */
        const unlockedExtraWeaponEntryIdList = this._userModel.unlockedExtraWeaponEntryIdList.slice();
        for (let i = 0; i < unlockedExtraWeaponEntryIdList.length; i++) {
            if (unlockedExtraWeaponEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return;
        }
        unlockedExtraWeaponEntryIdList.push(safeEntryId);
        this._userModel.unlockedExtraWeaponEntryIdList = unlockedExtraWeaponEntryIdList;
    }

    /** 根据已领取任务奖励同步英雄解锁状态 */
    public syncClaimedTaskHeroUnlocks(heroIdList: number[]) {
        /** 英雄解锁状态是否发生变化 */
        let hasChanged = false;
        for (let i = 0; i < heroIdList.length; i++) {
            /** 任务奖励英雄编号 */
            const heroId = heroIdList[i] | 0;
            /** 目标英雄局外数据 */
            const heroData = this.getHeroData(heroId);
            if (heroData.unlocked) {
                continue;
            }
            heroData.unlocked = true;
            this._userModel.equipment.ensureStarterWeapon(heroId, this._heroRuntimeData.getHeroRuntime(heroId).defaultWeaponItemId);
            hasChanged = true;
        }
        if (hasChanged) {
            this._userModel.heroList = this._userModel.heroList;
        }
    }

    /** 获取配置中默认解锁的属性词条编号列表 */
    private getDefaultAvailableEntryIdList() {
        /** 全部属性词条运行时列表 */
        const entryRuntimeList = app.entryRuntimeData.entryRuntimeList;
        /** 默认属性词条编号列表 */
        const defaultEntryIdList: number[] = [];
        for (let i = 0; i < entryRuntimeList.length; i++) {
            /** 当前属性词条运行时 */
            const entryRuntime = entryRuntimeList[i];
            if (!entryRuntime.defaultUnlocked) {
                continue;
            }
            defaultEntryIdList.push(entryRuntime.entryId);
        }
        return defaultEntryIdList;
    }

    /** 获取配置中默认解锁的基础武器词条编号列表 */
    private getDefaultAvailableWeaponEntryIdList() {
        /** 全部武器词条运行时列表 */
        const weaponEntryRuntimeList = app.weaponEntryRuntimeData.weaponEntryRuntimeList;
        /** 默认基础武器词条编号列表 */
        const defaultWeaponEntryIdList: number[] = [];
        for (let i = 0; i < weaponEntryRuntimeList.length; i++) {
            /** 当前武器词条运行时 */
            const weaponEntryRuntime = weaponEntryRuntimeList[i];
            if (!weaponEntryRuntime.defaultUnlocked) {
                continue;
            }
            defaultWeaponEntryIdList.push(weaponEntryRuntime.entryId);
        }
        return defaultWeaponEntryIdList;
    }

    /** 构建默认池与额外解锁池合并后的去重结果 */
    private buildMergedEntryIdList(defaultEntryIdList: number[], extraEntryIdList: number[]) {
        /** 已加入编号集合 */
        const addedEntryIdSet: Set<number> = new Set();
        /** 最终词条编号列表 */
        const mergedEntryIdList: number[] = [];
        this.appendUniqueEntryIdList(mergedEntryIdList, addedEntryIdSet, defaultEntryIdList);
        this.appendUniqueEntryIdList(mergedEntryIdList, addedEntryIdSet, extraEntryIdList);
        return mergedEntryIdList;
    }

    /** 追加唯一词条编号列表 */
    private appendUniqueEntryIdList(targetEntryIdList: number[], addedEntryIdSet: Set<number>, sourceEntryIdList: number[]) {
        for (let i = 0; i < sourceEntryIdList.length; i++) {
            /** 当前词条编号 */
            const entryId = sourceEntryIdList[i] | 0;
            if (addedEntryIdSet.has(entryId)) {
                continue;
            }
            addedEntryIdSet.add(entryId);
            targetEntryIdList.push(entryId);
        }
    }
}

