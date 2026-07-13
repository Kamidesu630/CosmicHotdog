import app from "../../../app";
import { PlayerHeroData, UserModel } from "../../../model/userModel";

export class HeroDataSystem {
    /**玩家结果数据模型*/
    private _userModel: UserModel;

    constructor(userModel: UserModel) {
        this._userModel = userModel;
    }

    /** 初始化玩家当前可用词条池 */
    public initializeAvailableEntryPool() {
        /** 当前可用属性词条池 */
        const availableEntryIdList = this._userModel.availableEntryIdList;
        if (availableEntryIdList.length <= 0) {
            this._userModel.availableEntryIdList = app.battleRuleConfig.getDefaultAvailableEntryIdList();
        }

        /** 当前可用武器词条池 */
        const availableWeaponEntryIdList = this._userModel.availableWeaponEntryIdList;
        if (availableWeaponEntryIdList.length <= 0) {
            this._userModel.availableWeaponEntryIdList = app.battleRuleConfig.getDefaultAvailableWeaponEntryIdList();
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
            unlocked: safeHeroId === 1,
            outGameLevel: 0,
            attributeUpgradeList: [],
        };
        heroList.push(newHeroData);
        this._userModel.heroList = heroList;
        return newHeroData;
    }

    /**获取当前使用英雄局外养成数据*/
    public getCurrentHeroData() {
        return this.getHeroData(this._userModel.useHeroId);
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

    /** 判断当前玩家是否可用指定属性词条 */
    public hasAvailableEntryId(entryId: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前可用属性词条池 */
        const availableEntryIdList = this._userModel.availableEntryIdList;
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
        return this._userModel.availableEntryIdList.slice();
    }

    /** 判断当前玩家是否可用指定武器词条 */
    public hasAvailableWeaponEntryId(entryId: number) {
        /** 安全武器词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前可用武器词条池 */
        const availableWeaponEntryIdList = this._userModel.availableWeaponEntryIdList;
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
        return this._userModel.availableWeaponEntryIdList.slice();
    }

    /** 解锁一个属性词条到当前可用池 */
    public unlockAvailableEntryId(entryId: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前可用属性词条池 */
        const availableEntryIdList = this._userModel.availableEntryIdList.slice();
        for (let i = 0; i < availableEntryIdList.length; i++) {
            if (availableEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return;
        }
        availableEntryIdList.push(safeEntryId);
        this._userModel.availableEntryIdList = availableEntryIdList;
    }

    /** 解锁一个武器词条到当前可用池 */
    public unlockAvailableWeaponEntryId(entryId: number) {
        /** 安全武器词条编号 */
        const safeEntryId = entryId | 0;
        /** 当前可用武器词条池 */
        const availableWeaponEntryIdList = this._userModel.availableWeaponEntryIdList.slice();
        for (let i = 0; i < availableWeaponEntryIdList.length; i++) {
            if (availableWeaponEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return;
        }
        availableWeaponEntryIdList.push(safeEntryId);
        this._userModel.availableWeaponEntryIdList = availableWeaponEntryIdList;
    }
}
