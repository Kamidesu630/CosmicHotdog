import app from '../../app';
import { AppEventType } from '../../appEventType';
import { TaskCycleType, TaskLineRuntime, TaskRuntimeData, TaskType } from '../../cfg/taskRuntimeData';
import { PlayerTaskProgressData, UserModel } from '../../model/userModel';
import { WEAPON_ADVANCE_ENABLED } from '../../cfg/weaponEntryRuntimeData';

interface MapRow {
    /**地图稳定键*/
    mapKey: string;
}

interface UnitRow {
    /**单位任务类型键*/
    typeKey: string;
}

export interface TaskDisplayData {
    /** 页内配置排序 */
    sortOrder: number;
    /**阶段编号*/
    stageId: number;
    /**任务编号*/
    taskId: number;
    /**任务标题*/
    title: string;
    /**显示描述*/
    desc: string;
    /**图标分包*/
    bundle: string;
    /**图标路径*/
    icon: string;
    /**奖励描述*/
    rewardText: string;
    /**当前进度值*/
    progressValue: number;
    /**目标值*/
    targetValue: number;
    /**是否可领取*/
    isClaimable: boolean;
    /**是否整条完成*/
    isFinished: boolean;
    /**是否隐藏过程进度*/
    isSingleRun: boolean;
}

export class TaskSystem {
    /**任务运行时整理器*/
    private _taskRuntimeData: TaskRuntimeData;

    /**玩家结果数据模型*/
    private _userModel: UserModel;

    /**是否已初始化*/
    private _isReady = false;

    constructor(taskRuntimeData: TaskRuntimeData, userModel: UserModel) {
        this._taskRuntimeData = taskRuntimeData;
        this._userModel = userModel;
    }

    /**初始化任务系统*/
    public async ensureInitialized() {
        if (this._isReady) {
            return;
        }

        await this._taskRuntimeData.ensureInitialized();
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            /** 首阶段编号 */
            const firstStageId = taskLineRuntime.stageList[0].stageId;
            this.ensureTaskProgressData(taskLineRuntime.taskId, firstStageId);
        }
        this.syncClaimedTaskRewardAuthorization();
        this._isReady = true;
        app.timeMgr.refresh();
        this.refreshTaskPeriods();
        this.syncUnderworldClearReward();
        app.timeMgr.registerDailyReset(this.refreshTaskPeriods.bind(this));
    }

    /** 云存档应用后补齐任务数据并重新校准已领取槽位奖励 */
    public refreshAfterCloudSaveLoaded() {
        /** 当前全部任务线 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            /** 当前任务线首阶段编号 */
            const firstStageId = taskLineRuntime.stageList[0].stageId;
            this.ensureTaskProgressData(taskLineRuntime.taskId, firstStageId);
        }
        this.syncClaimedTaskRewardAuthorization();
        app.timeMgr.refresh();
        this.refreshTaskPeriods();
        this.syncUnderworldClearReward();
        this.emitTaskProgressUpdated();
    }

    /** GM 完成全部任务当前阶段但不领取奖励 */
    public async completeAllTasksByGm() {
        await this.ensureInitialized();
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        /** 是否存在任务进度变更 */
        let hasTaskProgressChanged = false;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            /** 当前任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (taskProgressData.isFinished) {
                continue;
            }
            /** 当前任务阶段 */
            const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
            if (taskProgressData.progressValue !== currentStageRuntime.value || !taskProgressData.isClaimable) {
                this.setTaskProgressValue(taskProgressData, currentStageRuntime.value);
                this.setTaskClaimable(taskProgressData, true);
                hasTaskProgressChanged = true;
            }
        }
        if (hasTaskProgressChanged) {
            this.emitTaskProgressUpdated();
        }
    }

    /**按当前地图记录单局存活时长*/
    public recordSurviveTimeByCurrentMap(surviveSecond: number) {
        this.ensureReady();
        /** 安全存活秒数 */
        const safeSurviveSecond = Math.max(0, surviveSecond | 0);
        this.recordTaskProgressByMax('surviveTime', 'all', safeSurviveSecond);
    }

    /**按击杀目标记录累计击杀次数*/
    public recordKillEnemy(typeKey: string, addCount: number) {
        this.ensureReady();
        /** 安全击杀数量 */
        const safeAddCount = Math.max(0, addCount | 0);
        if (safeAddCount <= 0) {
            return;
        }
        /** 当前目标键 */
        const currentTypeKey = String(typeKey).trim();
        this.recordTaskProgressByAdd('killEnemy', currentTypeKey, safeAddCount);
    }

    /**按当前地图记录通关次数*/
    public recordClearStageByCurrentMap() {
        this.ensureReady();
        this.recordTaskProgressByAdd('clearStage', this.getCurrentMapStageKey(), 1);
        this.syncUnderworldClearReward();
    }

    /** 第30关实际通关即发放拘魂令；旧击杀进度清零，已领取的不重复补发。 */
    private syncUnderworldClearReward() {
        /** 保留原任务编号，继续沿用一次领取的持久化标记。 */
        const progress = this.getTaskProgressData(9002);
        if (progress.isFinished) return;
        /** 包含历史存档和本次胜利刚写入的真实通关记录。 */
        const cleared = this._userModel.hasClearedMap(30);
        this.setTaskProgressValue(progress, cleared ? 1 : 0);
        this.setTaskClaimable(progress, cleared);
        if (cleared) this.claimTaskReward(9002);
    }

    /**按单局最高值记录任务进度*/
    public recordTaskProgressByMax(eventKey: string, targetKey: string, value: number) {
        this.ensureReady();
        this.recordTaskProgress(eventKey, targetKey, Math.max(0, value | 0), true);
    }

    /**按累计值记录任务进度*/
    public recordTaskProgressByAdd(eventKey: string, targetKey: string, addValue: number) {
        this.ensureReady();
        const safeAddValue = Math.max(0, addValue | 0);
        if (safeAddValue <= 0) {
            return;
        }
        this.recordTaskProgress(eventKey, targetKey, safeAddValue, false);
    }

    /**获取任务显示列表*/
    public getTaskDisplayDataList(taskType: TaskType = 'achievement') {
        this.ensureReady();
        /** 任务显示列表 */
        const taskDisplayDataList: TaskDisplayData[] = [];
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            if (taskLineRuntime.taskType !== taskType || !this.isTaskUnlocked(taskLineRuntime)) continue;
            /** 任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (!taskProgressData) {
                throw new Error(`[TaskSystem] 任务进度不存在: taskId=${taskLineRuntime.taskId}`);
            }

            this.appendClaimedStageDisplayData(taskDisplayDataList, taskLineRuntime, taskProgressData);
            if (!taskProgressData.isFinished) {
                this.appendCurrentStageDisplayData(taskDisplayDataList, taskLineRuntime, taskProgressData);
            }
        }
        taskDisplayDataList.sort(this.sortTaskDisplayData.bind(this));
        return taskDisplayDataList;
    }

    /** 是否存在可领取的任务或活跃奖励，传入分类时只检查对应页签 */
    public hasClaimableTaskReward(taskType?: TaskType) {
        this.ensureReady();
        for (const type of ['daily', 'weekly'] as TaskCycleType[]) {
            if (taskType !== undefined && type !== taskType) continue;
            /** 当前周期活跃值及领取记录 */
            const cycle = this._userModel.taskCycleData[type];
            if (this._taskRuntimeData.getActivityRewards(type).some(row => cycle.point >= row.requiredPoint && !cycle.claimedTierList.includes(row.tier))) {
                return true;
            }
        }
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            if (taskType !== undefined && taskLineRuntime.taskType !== taskType) continue;
            /** 当前任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (this.isTaskUnlocked(taskLineRuntime) && !taskProgressData.isFinished && taskProgressData.isClaimable) {
                return true;
            }
        }
        return false;
    }

    /** 获取指定英雄的任务解锁条件 */
    public getHeroUnlockRequirement(heroId: number) {
        this.ensureReady();
        /** 目标英雄编号 */
        const targetHeroId = heroId | 0;
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            for (let j = 0; j < taskLineRuntime.stageList.length; j++) {
                /** 当前任务阶段 */
                const taskStageRuntime = taskLineRuntime.stageList[j];
                if (taskStageRuntime.rewardKey !== 'unlockHero' || taskStageRuntime.rewardValue !== targetHeroId) {
                    continue;
                }
                return `解锁条件：${this.buildTaskDesc(taskLineRuntime.desc, taskStageRuntime.value, 0)}`;
            }
        }
        return '暂未配置解锁条件';
    }

    /** 获取指定局外属性的任务解锁条件 */
    public getShopUpgradeUnlockRequirement(configId: number) {
        this.ensureReady();
        /** 目标局外属性配置编号 */
        const targetConfigId = configId | 0;
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            for (let j = 0; j < taskLineRuntime.stageList.length; j++) {
                /** 当前任务阶段 */
                const taskStageRuntime = taskLineRuntime.stageList[j];
                if (taskStageRuntime.rewardKey !== 'unlockShopUpgrade' || taskStageRuntime.rewardValue !== targetConfigId) {
                    continue;
                }
                return `解锁条件：${this.buildTaskDesc(taskLineRuntime.desc, taskStageRuntime.value, 0)}`;
            }
        }
        return '暂未配置解锁条件';
    }

    /** 判断指定英雄的解锁任务当前是否可领取 */
    public hasClaimableHeroUnlockReward(heroId: number) {
        this.ensureReady();
        /** 目标英雄编号 */
        const targetHeroId = heroId | 0;
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            /** 当前任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (taskProgressData.isFinished || !taskProgressData.isClaimable) {
                continue;
            }
            /** 当前任务阶段 */
            const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
            if (currentStageRuntime.rewardKey === 'unlockHero' && currentStageRuntime.rewardValue === targetHeroId) {
                return true;
            }
        }
        return false;
    }

    /** 判断指定局外属性的解锁任务当前是否可领取 */
    public hasClaimableShopUpgradeUnlockReward(configId: number) {
        this.ensureReady();
        /** 目标局外属性配置编号 */
        const targetConfigId = configId | 0;
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            /** 当前任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (taskProgressData.isFinished || !taskProgressData.isClaimable) {
                continue;
            }
            /** 当前任务阶段 */
            const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
            if (currentStageRuntime.rewardKey === 'unlockShopUpgrade' && currentStageRuntime.rewardValue === targetConfigId) {
                return true;
            }
        }
        return false;
    }

    /** 在角色界面领取指定英雄的解锁任务奖励 */
    public claimHeroUnlockReward(heroId: number) {
        this.ensureReady();
        /** 目标英雄编号 */
        const targetHeroId = heroId | 0;
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            /** 当前任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (taskProgressData.isFinished || !taskProgressData.isClaimable) {
                continue;
            }
            /** 当前任务阶段 */
            const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
            if (currentStageRuntime.rewardKey !== 'unlockHero' || currentStageRuntime.rewardValue !== targetHeroId) {
                continue;
            }
            this.claimTaskReward(taskLineRuntime.taskId);
            return true;
        }
        return false;
    }

    /** 在属性商店领取指定局外属性的解锁任务奖励 */
    public claimShopUpgradeUnlockReward(configId: number) {
        this.ensureReady();
        /** 目标局外属性配置编号 */
        const targetConfigId = configId | 0;
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            /** 当前任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (taskProgressData.isFinished || !taskProgressData.isClaimable) {
                continue;
            }
            /** 当前任务阶段 */
            const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
            if (currentStageRuntime.rewardKey !== 'unlockShopUpgrade' || currentStageRuntime.rewardValue !== targetConfigId) {
                continue;
            }
            this.claimTaskReward(taskLineRuntime.taskId);
            return true;
        }
        return false;
    }

    /**领取指定任务当前阶段奖励*/
    public claimTaskReward(taskId: number) {
        this.ensureReady();
        if (this.claimTaskRewardInternal(taskId)) this.emitTaskProgressUpdated();
    }

    /** 领取当前分类全部已达标任务，包含本次领取后解锁的进阶任务。 */
    public claimAllTaskRewards(type: TaskType) {
        this.ensureReady();
        /** 本次实际领取的任务阶段数量。 */
        let claimedCount = 0;
        /** 本轮是否解锁并领取了任务，用于继续处理前置顺序不固定的任务链。 */
        let changed = true;
        while (changed) {
            changed = false;
            for (const line of this._taskRuntimeData.taskLineRuntimeList) {
                if (line.taskType === type && this.claimTaskRewardInternal(line.taskId)) {
                    claimedCount++;
                    changed = true;
                }
            }
        }
        if (claimedCount > 0) this.emitTaskProgressUpdated();
        return claimedCount;
    }

    /** 发放单项任务奖励，保存与界面通知由领取入口统一处理。 */
    private claimTaskRewardInternal(taskId: number) {
        /** 当前任务线 */
        const taskLineRuntime = this._taskRuntimeData.getTaskLineRuntime(taskId);
        if (!this.isTaskUnlocked(taskLineRuntime)) return;
        /** 当前任务进度 */
        const taskProgressData = this.getTaskProgressData(taskId);
        if (!taskProgressData) {
            throw new Error(`[TaskSystem] 任务进度不存在: taskId=${taskId | 0}`);
        }
        if (taskProgressData.isFinished) {
            return;
        }
        if (!taskProgressData.isClaimable) {
            return;
        }

        /** 当前阶段 */
        const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
        this.addClaimedTaskStageId(taskProgressData, currentStageRuntime.stageId);

        /** 下一阶段索引 */
        const nextStageIndex = this.getStageIndexByStageId(taskLineRuntime, currentStageRuntime.stageId) + 1;
        if (nextStageIndex >= taskLineRuntime.stageList.length) {
            this.finishTask(taskProgressData);
        } else {
            /** 下一阶段 */
            const nextStageRuntime = taskLineRuntime.stageList[nextStageIndex];
            this.setTaskCurrentStageId(taskProgressData, nextStageRuntime.stageId);
        }
        if (taskLineRuntime.taskType === 'achievement') {
            this.applyTaskReward(currentStageRuntime.rewardKey, currentStageRuntime.rewardValue);
            if (currentStageRuntime.goldReward > 0) this._userModel.addGold(currentStageRuntime.goldReward, '成就奖励');
        } else {
            this._userModel.taskCycleData[taskLineRuntime.taskType].point += currentStageRuntime.activityPoint;
        }
        this.refreshTaskClaimableState(taskLineRuntime);
        return true;
    }

    /** 获取当前周期活跃值及奖励状态 */
    public getTaskActivityData(type: TaskCycleType) {
        this.ensureReady();
        return { cycle: this._userModel.taskCycleData[type], rewards: this._taskRuntimeData.getActivityRewards(type) };
    }

    /** 领取单档活跃奖励，同步标记避免连续点击重复发放 */
    public claimTaskActivityReward(type: TaskCycleType, tier: number) {
        this.ensureReady();
        /** 本档奖励是否实际发放。 */
        const claimed = this.claimTaskActivityRewardInternal(type, tier);
        if (claimed) this.emitTaskProgressUpdated();
        return claimed;
    }

    /** 领取当前周期全部达标活跃奖励，并合并实际发放的同类物品。 */
    public claimAllTaskActivityRewards(type: TaskCycleType) {
        this.ensureReady();
        /** 以物品编号汇总本次实际发放的奖励数量。 */
        const itemCounts = new Map<number, number>();
        for (const row of this._taskRuntimeData.getActivityRewards(type)) {
            if (this.claimTaskActivityRewardInternal(type, row.tier)) {
                for (let index = 0; index < row.rewardIds.length; index++) {
                    /** 当前发放物品编号。 */
                    const itemId = row.rewardIds[index];
                    /** 同类物品已汇总的数量，首次发放从零开始。 */
                    const count = itemCounts.has(itemId) ? itemCounts.get(itemId) : 0;
                    itemCounts.set(itemId, count + row.rewardCounts[index]);
                }
            }
        }
        if (itemCounts.size > 0) this.emitTaskProgressUpdated();
        return Array.from(itemCounts, ([itemId, count]) => ({ itemId, count }));
    }

    /** 发放单档活跃奖励，保存与界面通知由领取入口统一处理。 */
    private claimTaskActivityRewardInternal(type: TaskCycleType, tier: number) {
        /** 指定档位奖励 */
        const row = this._taskRuntimeData.getActivityRewards(type)[tier - 1];
        /** 当前周期数据 */
        const cycle = this._userModel.taskCycleData[type];
        if (cycle.point < row.requiredPoint || cycle.claimedTierList.includes(tier)) return false;
        cycle.claimedTierList.push(tier);
        for (let index = 0; index < row.rewardIds.length; index++) {
            this._userModel.grantTaskActivityReward(row.rewardIds[index], row.rewardCounts[index]);
        }
        return true;
    }

    /** 由统一时间调度器在本地每日零点检查并清空过期任务 */
    private refreshTaskPeriods() {
        /** 本次是否发生周期切换或登录进度变化 */
        let changed = false;
        for (const type of ['daily', 'weekly'] as TaskCycleType[]) {
            /** 当前周期存档 */
            const cycle = this._userModel.taskCycleData[type];
            /** 应使用的周期编号 */
            const period = type === 'daily' ? app.timeMgr.dailyPeriod : app.timeMgr.weeklyPeriod;
            if (cycle.period !== period) {
                cycle.period = period;
                cycle.point = 0;
                cycle.claimedTierList.length = 0;
                if (type === 'weekly') this._userModel.taskCycleData.weeklyLoginDayList.length = 0;
                for (const line of this._taskRuntimeData.taskLineRuntimeList) {
                    if (line.taskType !== type) continue;
                    /** 需要重置的任务进度 */
                    const progress = this.getTaskProgressData(line.taskId);
                    this.setTaskCurrentStageId(progress, line.stageList[0].stageId);
                    progress.claimedStageIdList.length = 0;
                }
                changed = true;
            }
        }
        /** 当天进入游戏或在线跨零点均记录一次，同一自然日重登不重复累计 */
        const loginDays = this._userModel.taskCycleData.weeklyLoginDayList;
        /** 与每日任务重置相同的本地自然日编号 */
        const today = app.timeMgr.dailyPeriod;
        if (!loginDays.includes(today)) {
            loginDays.push(today);
            changed = true;
        }
        for (const line of this._taskRuntimeData.taskLineRuntimeList) {
            if (line.taskType === 'achievement' || line.stageList[0].eventKey !== 'dailyLogin') continue;
            /** 每日登录记一次，每周登录读取不同自然日数量 */
            const progress = this.getTaskProgressData(line.taskId);
            /** 本周期实际登录天数，任务进度显示到目标值 */
            const value = Math.min(line.stageList[0].value, line.taskType === 'daily' ? 1 : loginDays.length);
            if (!progress.isFinished && progress.progressValue !== value) {
                progress.progressValue = value;
                progress.isClaimable = progress.progressValue >= line.stageList[0].value;
                changed = true;
            }
        }
        if (changed) this.emitTaskProgressUpdated();
    }

    /** 进阶任务继承周期累计进度，仅显示和领取受前置奖励状态限制 */
    private isTaskUnlocked(line: TaskLineRuntime) {
        if (!WEAPON_ADVANCE_ENABLED && line.stageList[0].eventKey === 'weaponAdvance') {
            return false;
        }
        return line.preTaskId === 0 || this.getTaskProgressData(line.preTaskId).isFinished;
    }

    /**根据怪物编号读取任务目标类型键*/
    public getEnemyTaskTypeKey(enemyId: number) {
        this.ensureReady();
        /** 怪物配置表 */
        const enemyTable = app.dataConfig.getTable<Record<string, UnitRow>>('unitData');
        /** 怪物配置 */
        const enemyRow = enemyTable[String(enemyId | 0)];
        if (!enemyRow) {
            throw new Error(`[TaskSystem] 怪物配置不存在: enemyId=${enemyId | 0}`);
        }
        /** 目标类型键 */
        const typeKey = String(enemyRow.typeKey).trim();
        if (typeKey.length <= 0) {
            throw new Error(`[TaskSystem] 怪物缺少 typeKey: enemyId=${enemyId | 0}`);
        }
        return typeKey;
    }

    /**按最大值推进任务进度*/
    private updateTaskProgressByMax(taskLineRuntime: TaskLineRuntime, currentTarget: string, currentValue: number) {
        /** 当前任务进度 */
        const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
        if (!taskProgressData || taskProgressData.isFinished) {
            return;
        }

        /** 当前阶段 */
        const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
        if (!this.isTargetMatched(currentStageRuntime.target, currentTarget)) {
            return;
        }

        /** 新进度值 */
        const nextProgressValue = Math.min(currentStageRuntime.value, Math.max(taskProgressData.progressValue, currentValue));
        if (nextProgressValue === taskProgressData.progressValue) {
            return;
        }

        this.setTaskProgressValue(taskProgressData, nextProgressValue);
        this.refreshTaskClaimableState(taskLineRuntime);
        return true;
    }

    /**按累加值推进任务进度*/
    private updateTaskProgressByAdd(taskLineRuntime: TaskLineRuntime, currentTarget: string, addValue: number) {
        /** 当前任务进度 */
        const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
        if (!taskProgressData || taskProgressData.isFinished) {
            return;
        }

        /** 当前阶段 */
        const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
        if (!this.isTargetMatched(currentStageRuntime.target, currentTarget)) {
            return;
        }

        /** 新进度值 */
        const nextProgressValue = Math.min(currentStageRuntime.value, taskProgressData.progressValue + addValue);
        if (nextProgressValue === taskProgressData.progressValue) return false;
        this.setTaskProgressValue(taskProgressData, nextProgressValue);
        this.refreshTaskClaimableState(taskLineRuntime);
        return true;
    }

    /**按事件键分发任务进度*/
    private recordTaskProgress(eventKey: string, targetKey: string, value: number, isMaxValue: boolean) {
        /** 同一事件只保存及通知一次，避免多个任务同时推进时重复刷新 */
        let changed = false;
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            const taskLineRuntime = taskLineRuntimeList[i];
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            if (!taskProgressData || taskProgressData.isFinished) {
                continue;
            }
            const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
            if (currentStageRuntime.eventKey !== eventKey || !this.isTargetMatched(currentStageRuntime.target, targetKey)) {
                continue;
            }
            if (isMaxValue) {
                if (this.updateTaskProgressByMax(taskLineRuntime, targetKey, value)) changed = true;
                continue;
            }
            if (this.updateTaskProgressByAdd(taskLineRuntime, targetKey, value)) changed = true;
        }
        if (changed) this.emitTaskProgressUpdated();
    }

    /**刷新任务当前阶段是否可领取*/
    private refreshTaskClaimableState(taskLineRuntime: TaskLineRuntime) {
        /** 当前任务进度 */
        const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
        if (!taskProgressData || taskProgressData.isFinished) {
            return;
        }

        /** 当前阶段 */
        const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
        if (taskProgressData.progressValue >= currentStageRuntime.value) {
            if (!taskProgressData.isClaimable) {
                this.setTaskClaimable(taskProgressData, true);
            }
            return;
        }
        if (taskProgressData.isClaimable) {
            this.setTaskClaimable(taskProgressData, false);
        }
    }

    /**应用任务奖励*/
    private applyTaskReward(rewardKey: string, rewardValue: number) {
        /** 安全奖励值 */
        const safeRewardValue = Math.max(0, rewardValue | 0);
        switch (rewardKey) {
            case 'equipment':
                this._userModel.equipment.addItem(safeRewardValue, 1);
                return;
            case 'addGold':
                app.userModel.addGold(safeRewardValue, '关卡获得');
                return;
            case 'addAttributeSlot':
                app.userModel.addUnlockedAttributeSlot(safeRewardValue);
                return;
            case 'addWeaponSlot':
                app.userModel.addUnlockedWeaponSlot(safeRewardValue);
                return;
            case 'unlockEntry':
                app.heroDataSystem.unlockAvailableEntryId(safeRewardValue);
                return;
            case 'unlockWeaponEntry':
                app.heroDataSystem.unlockAvailableWeaponEntryId(safeRewardValue);
                return;
            case 'unlockColorAffix':
                app.colorAffixRuntimeData.getRuntime(safeRewardValue);
                app.userModel.unlockColorAffix(safeRewardValue);
                return;
            case 'unlockShopUpgrade':
                app.heroDataSystem.unlockAvailableShopUpgrade(safeRewardValue);
                return;
            case 'unlockHero':
                app.heroDataSystem.unlockHero(safeRewardValue);
                return;
        }
        throw new Error(`[TaskSystem] 未支持的任务奖励类型: rewardKey=${rewardKey}, rewardValue=${safeRewardValue}`);
    }

    /**构建任务描述文本*/
    private buildTaskDesc(descTemplate: string, targetValue: number, progressValue: number) {
        /** 任务描述正文 */
        const taskDescText = descTemplate.replace('{value}', `${targetValue}`);
        return taskDescText;
    }

    /**构建奖励描述文本*/
    private buildRewardText(rewardKey: string, rewardValue: number, goldReward = 0) {
        if (goldReward > 0) return `奖励：勾玉 +${goldReward}`;
        switch (rewardKey) {
            case 'equipment':
                return `奖励：${this._userModel.equipment.getRow(rewardValue).name} ×1`;
            case 'activity':
                return `活跃值 +${rewardValue}`;
            case 'addGold':
                return `奖励：金币 +${rewardValue}`;
            case 'addAttributeSlot':
                return `奖励：词条槽 +${rewardValue}`;
            case 'addWeaponSlot':
                return `奖励：武器槽 +${rewardValue}`;
            case 'unlockEntry':
                return `解锁：${this.getEntryName(rewardValue)}`;
            case 'unlockWeaponEntry':
                return `解锁：${this.getWeaponEntryName(rewardValue)}`;
            case 'unlockColorAffix':
                return `解锁：${this.getColorAffixName(rewardValue)}`;
            case 'unlockShopUpgrade':
                return `解锁：局外属性 ${app.heroDataSystem.getShopUpgradeConfig(rewardValue).name}`;
            case 'unlockHero':
                return `解锁：角色 ${app.heroRuntimeData.getHeroRuntime(rewardValue).name}`;
        }
        throw new Error(`[TaskSystem] 未支持的奖励文案类型: rewardKey=${rewardKey}, rewardValue=${rewardValue}`);
    }

    /**读取词条名称*/
    private getEntryName(entryId: number) {
        /** 词条运行时 */
        const entryRuntime = app.entryRuntimeData.getEntryRuntime(entryId);
        return entryRuntime.name;
    }

    /**读取武器词条名称*/
    private getWeaponEntryName(entryId: number) {
        /** 武器词条运行时 */
        const weaponEntryRuntime = app.weaponEntryRuntimeData.getWeaponEntryRuntime(entryId);
        return weaponEntryRuntime.name;
    }

    /** 读取彩词条名称 */
    private getColorAffixName(affixId: number) {
        /** 彩词条运行时 */
        const colorAffixRuntime = app.colorAffixRuntimeData.getRuntime(affixId);
        return colorAffixRuntime.name;
    }

    /**追加已领取阶段显示数据*/
    private appendClaimedStageDisplayData(
        taskDisplayDataList: TaskDisplayData[],
        taskLineRuntime: TaskLineRuntime,
        taskProgressData: PlayerTaskProgressData,
    ) {
        for (let i = 0; i < taskProgressData.claimedStageIdList.length; i++) {
            /** 当前已领取阶段编号 */
            const claimedStageId = taskProgressData.claimedStageIdList[i];
            /** 当前已领取阶段 */
            const stageRuntime = this.getCurrentStageRuntime(taskLineRuntime, claimedStageId);
            taskDisplayDataList.push({
                sortOrder: taskLineRuntime.sortOrder,
                stageId: stageRuntime.stageId,
                taskId: taskLineRuntime.taskId,
                title: taskLineRuntime.title,
                desc: this.buildTaskDesc(taskLineRuntime.desc, stageRuntime.value, stageRuntime.value),
                bundle: stageRuntime.bundle,
                icon: stageRuntime.icon,
                rewardText: this.buildRewardText(stageRuntime.rewardKey, stageRuntime.rewardValue, stageRuntime.goldReward),
                progressValue: stageRuntime.value,
                targetValue: stageRuntime.value,
                isClaimable: false,
                isFinished: true,
                isSingleRun: stageRuntime.isSingleRun,
            });
        }
    }

    /** 根据已领取任务阶段重建永久授权 */
    private syncClaimedTaskRewardAuthorization() {
        /** 已领取的额外属性槽位总数 */
        let unlockedAttributeSlotCount = 0;
        /** 已领取的额外武器槽位总数 */
        let unlockedWeaponSlotCount = 0;
        /** 已领取的属性词条编号集合 */
        const unlockedEntryIdSet: Set<number> = new Set();
        /** 已领取的武器词条编号集合 */
        const unlockedWeaponEntryIdSet: Set<number> = new Set();
        /** 已领取的彩词条编号集合 */
        const unlockedColorAffixIdSet: Set<number> = new Set();
        /** 已领取的局外属性配置编号集合 */
        const unlockedShopUpgradeConfigIdSet: Set<number> = new Set();
        /** 已领取的英雄编号集合 */
        const unlockedHeroIdSet: Set<number> = new Set();
        /** 任务线列表 */
        const taskLineRuntimeList = this._taskRuntimeData.taskLineRuntimeList;
        for (let i = 0; i < taskLineRuntimeList.length; i++) {
            /** 当前任务线 */
            const taskLineRuntime = taskLineRuntimeList[i];
            if (taskLineRuntime.taskType !== 'achievement') continue;
            /** 当前任务进度 */
            const taskProgressData = this.getTaskProgressData(taskLineRuntime.taskId);
            for (let j = 0; j < taskProgressData.claimedStageIdList.length; j++) {
                /** 已领取的任务阶段 */
                const claimedStageRuntime = this.getCurrentStageRuntime(
                    taskLineRuntime,
                    taskProgressData.claimedStageIdList[j],
                );
                switch (claimedStageRuntime.rewardKey) {
                    case 'equipment':
                        break;
                    case 'addGold':
                        break;
                    case 'addAttributeSlot':
                        unlockedAttributeSlotCount += claimedStageRuntime.rewardValue;
                        break;
                    case 'addWeaponSlot':
                        unlockedWeaponSlotCount += claimedStageRuntime.rewardValue;
                        break;
                    case 'unlockEntry':
                        /** 迁移旧存档中的废弃词条109，仅清除授权，保留任务领取记录 */
                        if (claimedStageRuntime.rewardValue !== 109) {
                            unlockedEntryIdSet.add(claimedStageRuntime.rewardValue);
                        }
                        break;
                    case 'unlockWeaponEntry':
                        unlockedWeaponEntryIdSet.add(claimedStageRuntime.rewardValue);
                        break;
                    case 'unlockColorAffix':
                        unlockedColorAffixIdSet.add(claimedStageRuntime.rewardValue);
                        break;
                    case 'unlockShopUpgrade':
                        unlockedShopUpgradeConfigIdSet.add(claimedStageRuntime.rewardValue);
                        break;
                    case 'unlockHero':
                        unlockedHeroIdSet.add(claimedStageRuntime.rewardValue);
                        break;
                    default:
                        throw new Error(`[TaskSystem] 不支持重建的任务奖励类型: rewardKey=${claimedStageRuntime.rewardKey}`);
                }
            }
        }

        /** 已领取的局外属性键列表 */
        const unlockedShopUpgradeEntryKeyList: string[] = [];
        unlockedShopUpgradeConfigIdSet.forEach((configId) => {
            unlockedShopUpgradeEntryKeyList.push(app.heroDataSystem.getShopUpgradeConfig(configId).entryKey);
        });
        /** 已领取的属性词条编号列表 */
        const unlockedEntryIdList = Array.from(unlockedEntryIdSet).sort((left, right) => left - right);
        /** 已领取的武器词条编号列表 */
        const unlockedWeaponEntryIdList = Array.from(unlockedWeaponEntryIdSet).sort((left, right) => left - right);
        /** 已领取的彩词条编号列表 */
        const unlockedColorAffixIdList = Array.from(unlockedColorAffixIdSet).sort((left, right) => left - right);
        /** 已领取的英雄编号列表 */
        const unlockedHeroIdList = Array.from(unlockedHeroIdSet).sort((left, right) => left - right);
        unlockedShopUpgradeEntryKeyList.sort();

        this._userModel.syncClaimedTaskRewardAuthorization(
            unlockedAttributeSlotCount,
            unlockedWeaponSlotCount,
            unlockedEntryIdList,
            unlockedWeaponEntryIdList,
            unlockedColorAffixIdList,
            unlockedShopUpgradeEntryKeyList,
        );
        app.heroDataSystem.syncClaimedTaskHeroUnlocks(unlockedHeroIdList);
    }

    /**追加当前阶段显示数据*/
    private appendCurrentStageDisplayData(
        taskDisplayDataList: TaskDisplayData[],
        taskLineRuntime: TaskLineRuntime,
        taskProgressData: PlayerTaskProgressData,
    ) {
        /** 当前显示阶段 */
        const currentStageRuntime = this.getCurrentStageRuntime(taskLineRuntime, taskProgressData.currentStageId);
        /** 当前显示进度 */
        const displayProgressValue = currentStageRuntime.isSingleRun && !taskProgressData.isClaimable
            ? 0
            : Math.min(taskProgressData.progressValue, currentStageRuntime.value);
        taskDisplayDataList.push({
            sortOrder: taskLineRuntime.sortOrder,
            stageId: currentStageRuntime.stageId,
            taskId: taskLineRuntime.taskId,
            title: taskLineRuntime.title,
            desc: this.buildTaskDesc(taskLineRuntime.desc, currentStageRuntime.value, displayProgressValue),
            bundle: currentStageRuntime.bundle,
            icon: currentStageRuntime.icon,
            rewardText: this.buildRewardText(currentStageRuntime.rewardKey, currentStageRuntime.rewardValue, currentStageRuntime.goldReward),
            progressValue: displayProgressValue,
            targetValue: currentStageRuntime.value,
            isClaimable: taskProgressData.isClaimable,
            isFinished: false,
            isSingleRun: currentStageRuntime.isSingleRun,
        });
    }

    /**根据阶段编号获取当前阶段运行时*/
    private getCurrentStageRuntime(taskLineRuntime: TaskLineRuntime, stageId: number) {
        /** 当前阶段索引 */
        const currentStageIndex = this.getStageIndexByStageId(taskLineRuntime, stageId);
        if (currentStageIndex < 0) {
            throw new Error(`[TaskSystem] 任务阶段不存在: taskId=${taskLineRuntime.taskId}, stageId=${stageId}`);
        }
        return taskLineRuntime.stageList[currentStageIndex];
    }

    /**根据阶段编号获取索引*/
    private getStageIndexByStageId(taskLineRuntime: TaskLineRuntime, stageId: number) {
        /** 安全阶段编号 */
        const safeStageId = stageId | 0;
        for (let i = 0; i < taskLineRuntime.stageList.length; i++) {
            if (taskLineRuntime.stageList[i].stageId !== safeStageId) {
                continue;
            }
            return i;
        }
        return -1;
    }

    /**判断任务目标是否命中*/
    private isTargetMatched(taskTarget: string, currentTarget: string) {
        if (taskTarget === 'all') {
            return true;
        }
        return taskTarget === currentTarget;
    }

    /**排序任务显示列表，待领取置顶、进行中居中、已领取置底*/
    private sortTaskDisplayData(left: TaskDisplayData, right: TaskDisplayData) {
        /** 左侧任务排序优先级 */
        const leftPriority = left.isClaimable ? 0 : left.isFinished ? 2 : 1;
        /** 右侧任务排序优先级 */
        const rightPriority = right.isClaimable ? 0 : right.isFinished ? 2 : 1;
        if (leftPriority !== rightPriority) {
            return leftPriority - rightPriority;
        }
        if (left.sortOrder !== right.sortOrder) return left.sortOrder - right.sortOrder;
        if (left.taskId !== right.taskId) {
            return left.taskId - right.taskId;
        }
        return left.stageId - right.stageId;
    }

    /**读取当前战斗关卡键*/
    private getCurrentMapStageKey() {
        /** 地图配置表 */
        const mapTable = app.dataConfig.getTable<Record<string, MapRow>>('mapData');
        /** 当前地图编号 */
        const mapId = app.combatData.mapId;
        /** 当前地图配置 */
        const mapRow = mapTable[String(mapId)];
        if (!mapRow) {
            throw new Error(`[TaskSystem] 地图配置不存在: mapId=${mapId}`);
        }
        if (!Number.isFinite(mapId) || mapId <= 0) {
            throw new Error(`[TaskSystem] 地图编号非法: mapId=${mapId}`);
        }
        return `${mapId | 0}`;
    }

    /**确保指定任务进度已初始化*/
    private ensureTaskProgressData(taskId: number, firstStageId: number) {
        /** 当前任务进度结果索引 */
        const taskProgressMap = this._userModel.taskProgressMap;
        /** 安全任务编号 */
        const safeTaskId = taskId | 0;
        if (taskProgressMap[safeTaskId]) {
            return taskProgressMap[safeTaskId];
        }

        /** 新任务进度 */
        const taskProgressData: PlayerTaskProgressData = {
            taskId: safeTaskId,
            currentStageId: Math.max(0, firstStageId | 0),
            progressValue: 0,
            isClaimable: false,
            claimedStageIdList: [],
            isFinished: firstStageId <= 0,
        };
        taskProgressMap[safeTaskId] = taskProgressData;
        return taskProgressData;
    }

    /**获取指定任务进度结果*/
    private getTaskProgressData(taskId: number) {
        /** 安全任务编号 */
        const safeTaskId = taskId | 0;
        /** 当前任务进度结果 */
        const taskProgressData = this._userModel.taskProgressMap[safeTaskId];
        if (!taskProgressData) {
            throw new Error(`[TaskSystem] 任务进度不存在: taskId=${safeTaskId}`);
        }
        return taskProgressData;
    }

    /**设置任务当前阶段*/
    private setTaskCurrentStageId(taskProgressData: PlayerTaskProgressData, stageId: number) {
        taskProgressData.currentStageId = Math.max(0, stageId | 0);
        taskProgressData.progressValue = 0;
        taskProgressData.isClaimable = false;
        taskProgressData.isFinished = taskProgressData.currentStageId <= 0;
    }

    /**设置任务累计进度*/
    private setTaskProgressValue(taskProgressData: PlayerTaskProgressData, progressValue: number) {
        taskProgressData.progressValue = Math.max(0, progressValue | 0);
    }

    /**标记任务整条完成*/
    private finishTask(taskProgressData: PlayerTaskProgressData) {
        taskProgressData.currentStageId = 0;
        taskProgressData.isClaimable = false;
        taskProgressData.isFinished = true;
    }

    /**设置任务是否可领取*/
    private setTaskClaimable(taskProgressData: PlayerTaskProgressData, isClaimable: boolean) {
        taskProgressData.isClaimable = isClaimable;
    }

    /**记录一个已领取阶段*/
    private addClaimedTaskStageId(taskProgressData: PlayerTaskProgressData, stageId: number) {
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
    }

    /**广播任务进度刷新*/
    private emitTaskProgressUpdated() {
        app.userModel.saveToLocalCache();
        app.notification.emit(AppEventType.UPDATE_TASK_PROGRESS_EVENT);
    }

    /**确保任务系统已初始化*/
    private ensureReady() {
        if (!this._isReady) {
            throw new Error('[TaskSystem] 任务系统尚未初始化，请先调用 ensureInitialized()');
        }
        app.timeMgr.refresh();
    }
}
