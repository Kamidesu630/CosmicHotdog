import app from "../app";
import { AppEventType } from "../appEventType";

export interface PlayerSkinItemData {
    /** 皮肤ID */
    id: number;
    /** 是否已解锁 */
    unlocked: boolean;
}

export interface PlayerSkinData {
    /** 玩家皮肤数据数组（一个皮肤ID对应一条数据） */
    skinDataList: PlayerSkinItemData[];
    /** 当前使用皮肤ID */
    currentSkinId: number;
}

export interface PlayerHeroAttributeUpgradeData {
    /**属性键*/
    entryKey: string;
    /**已购买等级*/
    level: number;
}

export interface PlayerHeroData {
    /**英雄编号*/
    heroId: number;
    /**是否已解锁*/
    unlocked: boolean;
    /**局外升级等级*/
    outGameLevel: number;
    /**局外属性购买数据列表*/
    attributeUpgradeList: PlayerHeroAttributeUpgradeData[];
}

export class UserModel{

    /**玩家金币*/
    private _gold: number = 0;

    /**设置玩家金币*/
    public set gold(val: number) {
        this._gold = val;
        app.notification.emit(AppEventType.GAME_UPDATE_GOLD);
    }
    /**获取玩家金币*/
    public get gold(): number {
        return this._gold;
    }

    /**玩家体力*/
    private _physical: {physical: number, maxPhysical: number,time:number} = {physical: 100, maxPhysical: 120,time:0};
    /**设置玩家体力*/
    public set physical(val: {physical: number, maxPhysical: number,time:number}) {
        this._physical = val;
        app.notification.emit(AppEventType.GAME_UPDATE_PHYSICAL);
    }
    /**获取玩家体力*/
    public get physical(): {physical: number, maxPhysical: number,time:number} {
        return this._physical;
    }

    /**当前使用的英雄*/
    private _useHeroId: number = 1;
    /**设置当前使用的英雄*/
    public set useHeroId(val: number) {
        this._useHeroId = val;
    }
    /**获取当前使用的英雄*/
    public get useHeroId(): number {
        return this._useHeroId;
    }

    /**玩家英雄局外养成数据*/
    private _heroList: PlayerHeroData[] = [
        {
            heroId: 1,
            unlocked: true,
            outGameLevel: 0,
            attributeUpgradeList: [],
        },
    ];

    /**设置玩家英雄局外养成数据*/
    public set heroList(val: PlayerHeroData[]) {
        this._heroList = val;
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /**获取玩家英雄局外养成数据*/
    public get heroList(): PlayerHeroData[] {
        return this._heroList;
    }

    /**获取指定英雄局外养成数据*/
    public getHeroData(heroId: number) {
        /**安全英雄编号*/
        const safeHeroId = heroId | 0;
        for (let i = 0; i < this._heroList.length; i++) {
            /**当前英雄局外数据*/
            const heroData = this._heroList[i];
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
        this._heroList.push(newHeroData);
        return newHeroData;
    }

    /**获取当前使用英雄局外养成数据*/
    public getCurrentHeroData() {
        return this.getHeroData(this._useHeroId);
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
        return this.getHeroAttributeUpgradeLevel(this._useHeroId, entryKey);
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
            app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
            return;
        }

        heroData.attributeUpgradeList.push({
            entryKey: entryKey,
            level: safeLevel,
        });
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 玩家背包道具数量 */
    private _item: {[key: string]: number} = {};
    /**设置玩家背包道具数量*/
    public set item(val: {[key: string]: number}) {
        this._item = val;
        app.notification.emit(AppEventType.UPDATE_ITEM_EVENT);
    }
    /**获取玩家背包道具数量*/
    public get item(): {[key: string]: number} {
        return this._item;
    }

    /**玩家皮肤数据（皮肤数据数组 + 当前使用皮肤）*/
    private _skin: PlayerSkinData = {
        skinDataList: [{ id: 1, unlocked: true }],
        currentSkinId: 1,
    };
    /**设置玩家皮肤数据*/
    public set skin(val: PlayerSkinData) {
        this._skin = val;
        app.notification.emit(AppEventType.UPDATE_SKIN_EVENT);
    }
    /**获取玩家皮肤数据*/
    public get skin(): PlayerSkinData {
        return this._skin;
    }

    /**背景音乐状态*/
    private _isMusic: boolean = true;
    /**设置背景音乐状态*/
    public set isMusic(val: boolean) {
        this._isMusic = val;
        app.notification.emit(AppEventType.MSG_UPDATE_ISMUSIC);
    }
    /**获取背景音乐状态*/
    public get isMusic(): boolean {
        return this._isMusic;
    }

    /**音效状态*/
    private _isSound: boolean = true;
    /**设置音效状态*/
    public set isSound(val: boolean) {
        this._isSound = val;
        app.notification.emit(AppEventType.MSG_UPDATE_ISEFFECT);
    }
    /**获取音效状态*/
    public get isSound(): boolean {
        return this._isSound;
    }
    /**夜间模式状态*/
    private _isNightMode: boolean = false;
    /**设置夜间模式状态*/
    public set isNightMode(val: boolean) {
        this._isNightMode = val;
        app.notification.emit(AppEventType.MSG_UPDATE_ISNIGHTMODE);
    }
    /**获取夜间模式状态*/
    public get isNightMode(): boolean {
        return this._isNightMode;
    }
    /**震动状态*/
    private _isVibration: boolean = true;
    /**设置震动状态*/
    public set isVibration(val: boolean) {
        this._isVibration = val;
        app.notification.emit(AppEventType.MSG_UPDATE_ISVIBRATION);
    }
    /**获取震动状态*/
    public get isVibration(): boolean {
        return this._isVibration;
    }

    /**玩家关卡*/
    private _level: number = 1;
    /***设置玩家关卡*/
    public set level(val: number) {
        app.notification.emit(AppEventType.UPDATE_LEVEL_RECORD_EVENT);
    }
    /**获取玩家关卡*/
    public get level(): number {
        return this._level;
    }

    /** 色盲花纹显示开关（默认关闭）。 */
    private _isColorPattern: boolean = false;
    /** 设置色盲花纹显示开关。 */
    public set isColorPattern(val: boolean) {
        this._isColorPattern = !!val;
    }
    /** 获取色盲花纹显示开关。 */
    public get isColorPattern(): boolean {
        return this._isColorPattern;
    }
}
