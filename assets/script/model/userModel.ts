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

    /** 玩家任务进度索引 */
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

    /** 初始化玩家当前可用词条池 */
    public initializeAvailableEntryPool() {
        if (this._availableEntryIdList.length <= 0) {
            this._availableEntryIdList = app.battleRuleConfig.getDefaultAvailableEntryIdList();
        }
        if (this._availableWeaponEntryIdList.length <= 0) {
            this._availableWeaponEntryIdList = app.battleRuleConfig.getDefaultAvailableWeaponEntryIdList();
        }
    }

    /** 获取当前玩家可用属性词条池 */
    public get availableEntryIdList() {
        return this._availableEntryIdList;
    }

    /** 获取当前玩家可用武器词条池 */
    public get availableWeaponEntryIdList() {
        return this._availableWeaponEntryIdList;
    }

    /** 判断当前玩家是否可用指定属性词条 */
    public hasAvailableEntryId(entryId: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        for (let i = 0; i < this._availableEntryIdList.length; i++) {
            if (this._availableEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 判断当前玩家是否可用指定武器词条 */
    public hasAvailableWeaponEntryId(entryId: number) {
        /** 安全武器词条编号 */
        const safeEntryId = entryId | 0;
        for (let i = 0; i < this._availableWeaponEntryIdList.length; i++) {
            if (this._availableWeaponEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return true;
        }
        return false;
    }

    /** 解锁一个属性词条到当前可用池 */
    public unlockAvailableEntryId(entryId: number) {
        /** 安全词条编号 */
        const safeEntryId = entryId | 0;
        for (let i = 0; i < this._availableEntryIdList.length; i++) {
            if (this._availableEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return;
        }
        this._availableEntryIdList.push(safeEntryId);
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 解锁一个武器词条到当前可用池 */
    public unlockAvailableWeaponEntryId(entryId: number) {
        /** 安全武器词条编号 */
        const safeEntryId = entryId | 0;
        for (let i = 0; i < this._availableWeaponEntryIdList.length; i++) {
            if (this._availableWeaponEntryIdList[i] !== safeEntryId) {
                continue;
            }
            return;
        }
        this._availableWeaponEntryIdList.push(safeEntryId);
        app.notification.emit(AppEventType.UPDATE_HERO_PROFILE_EVENT);
    }

    /** 获取任务进度索引 */
    public get taskProgressMap() {
        return this._taskProgressMap;
    }

    /** 获取指定任务进度 */
    public getTaskProgressData(taskId: number) {
        /** 安全任务编号 */
        const safeTaskId = taskId | 0;
        return this._taskProgressMap[safeTaskId] || null;
    }

    /** 初始化指定任务进度 */
    public initializeTaskProgress(taskId: number, firstStageId: number) {
        /** 安全任务编号 */
        const safeTaskId = taskId | 0;
        /** 安全首阶段编号 */
        const safeFirstStageId = Math.max(0, firstStageId | 0);
        /** 已存在任务进度 */
        const oldTaskProgressData = this._taskProgressMap[safeTaskId];
        if (oldTaskProgressData) {
            return oldTaskProgressData;
        }

        /** 新任务进度 */
        const taskProgressData: PlayerTaskProgressData = {
            taskId: safeTaskId,
            currentStageId: safeFirstStageId,
            progressValue: 0,
            isClaimable: false,
            claimedStageIdList: [],
            isFinished: safeFirstStageId <= 0,
        };
        this._taskProgressMap[safeTaskId] = taskProgressData;
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
        return taskProgressData;
    }

    /** 设置任务当前阶段 */
    public setTaskCurrentStageId(taskId: number, stageId: number) {
        /** 目标任务进度 */
        const taskProgressData = this.getRequiredTaskProgressData(taskId);
        taskProgressData.currentStageId = Math.max(0, stageId | 0);
        taskProgressData.progressValue = 0;
        taskProgressData.isClaimable = false;
        taskProgressData.isFinished = taskProgressData.currentStageId <= 0;
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
    }

    /** 设置任务累计进度 */
    public setTaskProgressValue(taskId: number, progressValue: number) {
        /** 目标任务进度 */
        const taskProgressData = this.getRequiredTaskProgressData(taskId);
        taskProgressData.progressValue = Math.max(0, progressValue | 0);
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
    }

    /** 标记任务整条完成 */
    public finishTask(taskId: number) {
        /** 目标任务进度 */
        const taskProgressData = this.getRequiredTaskProgressData(taskId);
        taskProgressData.currentStageId = 0;
        taskProgressData.isClaimable = false;
        taskProgressData.isFinished = true;
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
    }

    /** 设置任务是否可领取 */
    public setTaskClaimable(taskId: number, isClaimable: boolean) {
        /** 目标任务进度 */
        const taskProgressData = this.getRequiredTaskProgressData(taskId);
        taskProgressData.isClaimable = isClaimable;
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
    }

    /** 记录一个已领取阶段 */
    public addClaimedTaskStageId(taskId: number, stageId: number) {
        /** 目标任务进度 */
        const taskProgressData = this.getRequiredTaskProgressData(taskId);
        /** 安全阶段编号 */
        const safeStageId = stageId | 0;
        for (let i = 0; i < taskProgressData.claimedStageIdList.length; i++) {
            if (taskProgressData.claimedStageIdList[i] !== safeStageId) {
                continue;
            }
            return;
        }
        taskProgressData.claimedStageIdList.push(safeStageId);
        taskProgressData.claimedStageIdList.sort((left, right) => left - right);
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
    }

    /** 获取任务进度，若不存在则直接抛错 */
    private getRequiredTaskProgressData(taskId: number) {
        /** 安全任务编号 */
        const safeTaskId = taskId | 0;
        /** 目标任务进度 */
        const taskProgressData = this._taskProgressMap[safeTaskId];
        if (!taskProgressData) {
            throw new Error(`[UserModel] 任务进度不存在: taskId=${safeTaskId}`);
        }
        return taskProgressData;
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
