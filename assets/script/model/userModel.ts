import app from "../app";
import { AppEventType } from "../appEventType";
import { BATTLE_ENTRY_SLOT_CAPACITY, BATTLE_WEAPON_SLOT_CAPACITY } from "../game/battle/config/battleRuleConfig";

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

export interface PlayerTaskProgressData {
    /**任务编号*/
    taskId: number;
    /**当前阶段编号，0 表示整条任务线已完成*/
    currentStageId: number;
    /**当前累计进度*/
    progressValue: number;
    /**当前阶段是否可领取*/
    isClaimable: boolean;
    /**已领取阶段编号列表*/
    claimedStageIdList: number[];
    /**是否已经整条完成*/
    isFinished: boolean;
}

export class UserModel{
    /**玩家金币*/
    private _gold: number = 100;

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

    /**当前玩家解锁词条槽*/
    private _unlockedAttributeSlot: number = 3;
    /**设置当前玩家解锁词条槽*/
    public set unlockedAttributeSlot(val: number) {
        /** 安全词条槽数量 */
        const safeSlotCount = Math.max(0, Math.min(BATTLE_ENTRY_SLOT_CAPACITY, val | 0));
        this._unlockedAttributeSlot = safeSlotCount;
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /**获取当前玩家解锁词条槽*/
    public get unlockedAttributeSlot(): number {
        return this._unlockedAttributeSlot;
    }
    /**当前玩家解锁武器槽*/
    private _unlockedWeaponSlot: number = 3;
    /**设置当前玩家解锁武器槽*/
    public set unlockedWeaponSlot(val: number) {
        /** 安全武器槽数量 */
        const safeSlotCount = Math.max(0, Math.min(BATTLE_WEAPON_SLOT_CAPACITY, val | 0));
        this._unlockedWeaponSlot = safeSlotCount;
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }
    /**获取当前玩家解锁武器槽*/
    public get unlockedWeaponSlot(): number {
        return this._unlockedWeaponSlot;
    }

    /** 当前玩家可用属性词条池 */
    private _availableEntryIdList: number[] = [];

    /** 当前玩家可用武器词条池 */
    private _availableWeaponEntryIdList: number[] = [];

    /** 当前玩家任务进度结果 */
    private _taskProgressMap: { [taskId: number]: PlayerTaskProgressData } = Object.create(null);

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

    /** 获取当前玩家可用属性词条池 */
    public get availableEntryIdList() {
        return this._availableEntryIdList;
    }

    /** 设置当前玩家可用属性词条池 */
    public set availableEntryIdList(val: number[]) {
        this._availableEntryIdList = val;
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 获取当前玩家可用武器词条池 */
    public get availableWeaponEntryIdList() {
        return this._availableWeaponEntryIdList;
    }

    /** 设置当前玩家可用武器词条池 */
    public set availableWeaponEntryIdList(val: number[]) {
        this._availableWeaponEntryIdList = val;
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 获取当前玩家任务进度结果 */
    public get taskProgressMap() {
        return this._taskProgressMap;
    }

    /** 设置当前玩家任务进度结果 */
    public set taskProgressMap(val: { [taskId: number]: PlayerTaskProgressData }) {
        this._taskProgressMap = val;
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
}
