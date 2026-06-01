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
