/** IAA 接口域名 */
const IAA_API_DOMAIN = 'https://iaa.taozigame.com';
/** 微信渠道在 IAA 后台的游戏编号 */
const IAA_WECHAT_GAME_ID = 10;
/** 抖音渠道在 IAA 后台的游戏编号 */
const IAA_DOUYIN_GAME_ID = 12;
/** 微信渠道 IAA 登录类型 */
const IAA_WECHAT_LOGIN_TYPE = 'wx';
/** 抖音渠道 IAA 登录类型 */
const IAA_DOUYIN_LOGIN_TYPE = 'tt';
/** IAA 请求超时时间（毫秒） */
const IAA_REQUEST_TIMEOUT = 10000;
/** IAA 日志连接重试间隔（毫秒） */
const IAA_WEBSOCKET_RECONNECT_INTERVAL = 3000;
/** IAA 玩家公开资料缓存键 */
const IAA_USER_PROFILE_CACHE_KEY = 'iaaUserProfile';
/** IAA 游客昵称缓存键 */
const IAA_GUEST_NICKNAME_CACHE_KEY = 'iaaGuestNickname';
/** IAA 排行榜通关数据已上报缓存键 */
const IAA_RANK_DATA_REPORTED_CACHE_KEY = 'iaaRankDataReported';
/** 云存档本地同步状态缓存键前缀 */
const IAA_CLOUD_SAVE_STATE_CACHE_KEY_PREFIX = 'iaaCloudSaveState';
/** 云存档格式版本，仅不兼容的结构变化才升级，新增兼容字段沿用当前版本 */
const IAA_CLOUD_SAVE_VERSION = 1;
/** 云存档数据迁移版本，第三版兼容旧库存空数组，不重置玩家进度 */
const IAA_CLOUD_SAVE_MIGRATION_VERSION = 3;
/** 本地角色头像标识前缀 */
export const HERO_AVATAR_PROFILE_PREFIX = 'hero:';

/** 可通过本地完整快照覆盖修复的云存档格式异常 */
class CloudSaveFormatError extends Error {
    constructor(message: string, /** 异常云存档中仍可识别的修订号 */ public readonly saveRevision = 0) {
        super(message);
    }
}

/** IAA 登录会话 */
interface IaaSession {
    /** 后台账号编号 */
    uid: number;
    /** 服务端鉴权标识 */
    token: string;
    /** 后台游戏编号 */
    gameId: number;
    /** 日志 WebSocket 地址 */
    websocket: string;
    /** 登录响应携带的游戏扩展数据 */
    ext: unknown;
}

/** 云存档扩展数据 */
interface IaaCloudSaveData {
    /** 云存档协议版本 */
    saveVersion: number;
    /** 存档内容修订号 */
    saveRevision: number;
    /** 全用户迁移版本 */
    migrationVersion: number;
    /** 最近更新时间戳 */
    updateTime: number;
    /** 存档内容摘要 */
    contentHash: string;
    /** 完整用户存档 */
    data: UserCacheSnapshot;
}

/** 用户数据接口响应 */
interface IaaUserData {
    /** 游戏扩展数据 */
    ext: unknown;
}

/** 本地云存档同步状态 */
interface IaaCloudSaveState {
    /** 已知内容修订号 */
    saveRevision: number;
    /** 已知本地内容摘要 */
    contentHash: string;
}

/** 等待发送的 IAA 日志 */
interface IaaPendingLog {
    /** 日志名 */
    name: string;
    /** 日志产生时间戳（秒） */
    time: number;
    /** 日志业务参数 */
    log: Record<string, unknown>;
}

/** 手动加载云存档结果 */
export type IaaCloudLoadResult = 'loaded' | 'local-newer' | 'same';

/** 关卡日志数据 */
export interface IaaLevelLogData {
    /** 关卡唯一编号 */
    levelId: string;
    /** 关卡编号 */
    level: number;
    /** 关卡进度百分比 */
    levelProgress: number;
    /** 关卡排序值 */
    levelRank: number;
    /** 是否通关 */
    isPass: boolean;
    /** 关卡耗时秒数 */
    timeUsed: number;
}

/** 玩家公开资料 */
export interface IaaUserProfile {
    /** 玩家昵称 */
    nickname: string;
    /** 玩家头像地址或本地角色头像标识 */
    profile: string;
}

/** IAA 排行条目 */
export interface IaaRankItem {
    /** 后台账号编号 */
    uid: number;
    /** 玩家昵称 */
    nickname: string;
    /** 玩家头像地址或本地角色头像标识 */
    profile: string;
    /** 排行数值 */
    value: number;
    /** 服务端排名 */
    rank: number;
}

/** IAA 总榜数据 */
export interface IaaTotalRankData {
    /** 当前玩家排行数据 */
    user: IaaRankItem | null;
    /** 前一百名排行数据 */
    list: IaaRankItem[];
}

/** IAA 标准接口响应 */
interface IaaResponse<T> {
    /** 状态码 */
    code: number;
    /** 服务端消息 */
    message: string;
    /** 响应业务数据 */
    data: T;
}

/** 小游戏平台登录结果 */
interface MiniGameLoginResult {
    /** 第三方登录 code */
    code: string;
}

/** 小游戏平台登录接口 */
interface MiniGameLoginPlatform {
    /** 获取第三方登录 code */
    login(options: {
        success: (result: MiniGameLoginResult) => void;
        fail: (error: unknown) => void;
    }): void;
}

/** IAA 小游戏渠道登录配置 */
interface IaaLoginPlatformInfo {
    /** 当前渠道小游戏登录接口 */
    platform: MiniGameLoginPlatform;
    /** 当前渠道 IAA 后台游戏编号 */
    gameId: number;
    /** 当前渠道 IAA 登录类型 */
    loginType: string;
}

/** IAA 服务端接口管理器 */
export class IaaMgr {
    /** 本地缓存管理器 */
    private _localCacheMgr: LocalCacheMgr;
    /** 用户数据模型 */
    private _userModel: UserModel;
    /** 当前会话是否允许 IAA 业务数据交互 */
    private _isBusinessDataEnabled: boolean;
    /** 当前登录会话 */
    private _session: IaaSession = null;
    /** 进行中的登录请求 */
    private _loginPromise: Promise<IaaSession | null> = null;
    /** IAA 日志 WebSocket 连接 */
    private _logWebSocket: WebSocket = null;
    /** IAA 日志重连计时器 */
    private _logReconnectTimer: ReturnType<typeof setTimeout> = null;
    /** 等待发送的 IAA 日志 */
    private _pendingLogList: IaaPendingLog[] = [];
    /** 当前连接周期是否已记录异常 */
    private _hasLoggedLogWebSocketError: boolean = false;
    /** 已授权的玩家公开资料 */
    private _userProfile: IaaUserProfile = null;
    /** 已授权资料是否已同步到服务端 */
    private _hasReportedUserProfile: boolean = false;
    /** 当前存档是否已上报过通关排行榜数据 */
    private _hasReportedRankData: boolean = false;
    /** 云存档操作锁，保证完整快照按触发顺序同步 */
    private _cloudSaveLock: Promise<void> = Promise.resolve();

    public constructor(localCacheMgr: LocalCacheMgr, userModel: UserModel, isBusinessDataEnabled: boolean = true) {
        this._localCacheMgr = localCacheMgr;
        this._userModel = userModel;
        this._isBusinessDataEnabled = isBusinessDataEnabled;
        this._userProfile = this.loadUserProfile();
        this._hasReportedRankData = this._localCacheMgr.getBoolean(
            LocalCacheModule.USER,
            IAA_RANK_DATA_REPORTED_CACHE_KEY,
            false,
        );
    }

    /** 恢复当前会话的 IAA 业务数据能力 */
    public enableBusinessData() {
        this._isBusinessDataEnabled = true;
        this._userProfile = this.loadUserProfile();
        this._hasReportedRankData = this._localCacheMgr.getBoolean(
            LocalCacheModule.USER,
            IAA_RANK_DATA_REPORTED_CACHE_KEY,
            false,
        );
    }

    /** 获取当前登录成功后的后台账号编号 */
    public get currentUid() {
        if (this._session === null) {
            return null;
        }
        return this._session.uid;
    }

    /** 启动登录后按修订号同步存档，并迁移兼容的旧格式 */
    public synchronizeCloudSaveOnStartup() {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        return this.withCloudSaveLock(async () => {
            this._userModel.updateIaaLoginStatistics(Date.now());
            /** 当前登录会话 */
            const session = await this.ensureLogin();
            if (session === null) {
                return;
            }
            await this.synchronizeStartupSave(session, session.ext);
            /** 云端进度应用后补齐本次登录统计 */
            const hasLoginStatisticsChanged = this._userModel.updateIaaLoginStatistics(Date.now());
            if (hasLoginStatisticsChanged) {
                /** 更新登录统计后的完整本地快照 */
                const localSnapshot = this._userModel.exportCacheSnapshot();
                /** 当前本地内容摘要 */
                const localHash = this.buildContentHash(localSnapshot);
                /** 当前本地修订状态 */
                const localState = this.loadCloudSaveState(session.uid, localHash);
                await this.uploadCloudSave(session, localSnapshot, localState.saveRevision + 1, localHash);
            }
        });
    }

    /** 手动下载云存档，本地版本较新时保持本地数据 */
    public loadCloudSaveManually() {
        if (!this._isBusinessDataEnabled) {
            throw new Error('[IaaMgr] 当前会话禁止读取云存档');
        }
        return this.withCloudSaveLock(async (): Promise<IaaCloudLoadResult> => {
            /** 当前登录会话 */
            const session = await this.ensureLogin();
            if (session === null) {
                throw new Error('[IaaMgr] 当前环境不支持云存档下载');
            }
            /** 当前云端存档 */
            const cloudSave = await this.requestCloudSave(session);
            if (cloudSave === null) {
                throw new Error('[IaaMgr] 云端暂无可用存档');
            }
            /** 当前本地完整快照 */
            const localSnapshot = this._userModel.exportCacheSnapshot();
            /** 当前本地内容摘要 */
            const localHash = this.buildContentHash(localSnapshot);
            /** 当前本地修订状态 */
            const localState = this.loadCloudSaveState(session.uid, localHash);
            if (localState.saveRevision > cloudSave.saveRevision) {
                return 'local-newer';
            }
            if (localState.saveRevision === cloudSave.saveRevision && localHash === cloudSave.contentHash) {
                return 'same';
            }
            this.applyCloudSave(session.uid, cloudSave);
            return 'loaded';
        });
    }

    /** 上报当前完整用户存档，结算与主动放弃时调用 */
    public reportCloudSave() {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        return this.withCloudSaveLock(async () => {
            /** 当前登录会话 */
            const session = await this.ensureLogin();
            if (session === null) {
                return;
            }
            /** 上报前的云端存档 */
            const cloudSave = await this.requestCloudSave(session);
            /** 当前本地完整快照 */
            const localSnapshot = this._userModel.exportCacheSnapshot();
            /** 当前本地内容摘要 */
            const localHash = this.buildContentHash(localSnapshot);
            /** 当前本地修订状态 */
            const localState = this.loadCloudSaveState(session.uid, localHash);
            if (cloudSave !== null && cloudSave.saveRevision > localState.saveRevision) {
                this.applyCloudSave(session.uid, cloudSave);
                return;
            }
            if (cloudSave !== null
                && cloudSave.saveRevision === localState.saveRevision
                && cloudSave.contentHash === localHash) {
                return;
            }
            /** 本次上报修订号 */
            const nextRevision = Math.max(localState.saveRevision, cloudSave === null ? 0 : cloudSave.saveRevision) + 1;
            await this.uploadCloudSave(session, localSnapshot, nextRevision, localHash);
        });
    }

    /** 获取 IAA 关卡榜或战力榜；非小游戏运行环境不请求服务端 */
    public async loadTotalRank(type: 'all' | 'power' = 'all'): Promise<IaaTotalRankData | null> {
        if (!this._isBusinessDataEnabled) {
            return null;
        }
        const session = await this.ensureLogin();
        if (session === null) {
            return null;
        }
        const response = await this.post<IaaTotalRankData>('/client/top', {
            uid: session.uid,
            token: session.token,
            game_id: session.gameId,
            type,
        });
        if (response.code !== 0) {
            throw new Error(`[IaaMgr] 排行榜请求失败: type=${type}, code=${response.code}, message=${response.message}`);
        }
        return this.parseTotalRankData(response.data);
    }

    /** 上报角色当前战力，经验榜未接入时不填造经验字段 */
    public reportPowerLog(job: string, power: number) {
        return this.reportLog('log_power', { job, power });
    }

    /** 上报关卡结束日志 */
    public async reportLevelLog(data: IaaLevelLogData) {
        if (!this._isBusinessDataEnabled) {
            return;
        }
        if (data.isPass) {
            this.markRankDataReported();
        }
        await this.reportLog('log_level', {
            level_id: data.levelId,
            level: data.level,
            level_progress: data.levelProgress,
            level_rank: data.levelRank,
            is_pass: data.isPass ? 1 : 0,
            time_used: data.timeUsed,
        });
    }

    /** 上报进入关卡日志 */
    public reportEnterLevelLog(levelId: number) {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        return this.reportLog('log_enter_level', {
            level_id: String(levelId),
            ...this.buildUserLifecycleLog(),
        });
    }

    /** 上报广告按钮点击日志 */
    public reportAdClickLog(levelId: number, aid: string, rate: number) {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        return this.reportLog('log_ad_click', {
            level_id: String(levelId),
            aid,
            rate,
            ...this.buildUserLifecycleLog(),
        });
    }

    /** 上报激励视频关闭日志 */
    public reportVideoLog(levelId: number, isEnded: boolean) {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        return this.reportLog('log_video', {
            level_id: String(levelId),
            level: levelId,
            is_ended: isEnded ? 1 : 0,
        });
    }

    /** 上报道具数量变化日志 */
    public reportItemChangeLog(
        changeType: 1 | 2,
        itemName: '金币' | '体力',
        way: string,
        changeNum: number,
    ) {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        /** 产出或消耗对应的途径字段 */
        const wayLog = changeType === 1 ? { get_way: way } : { use_way: way };
        return this.reportLog('log_item_change', {
            change_type: changeType,
            item_name: itemName,
            ...wayLog,
            change_num: changeNum,
            ...this.buildUserLifecycleLog(),
        });
    }

    /** 上报 UI 界面打开日志 */
    public reportPageShowLog(pageId: string) {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        /** 当前广告统计 */
        const statistics = this.getIaaStatistics();
        return this.reportLog('log_page_show', {
            page_id: pageId,
            total_ad: statistics.totalAd,
            day_ad: statistics.dayAd,
            ...this.buildUserLifecycleLog(),
        });
    }

    /** 上报局外技能升阶日志，字段名沿用服务端文档 */
    public reportSkillUpLog(skillName: string, skillLevel: number) {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        return this.reportLog('log_skill_up', {
            still_name: skillName,
            still_level: skillLevel,
            ...this.buildUserLifecycleLog(),
        });
    }

    /** 上报挑战完成日志，仅传当前已经确认接入的字段 */
    public reportLevelFinishLog(
        levelId: number,
        rate: number,
        isPass: boolean,
        levelAd: number,
        heroName: string,
    ) {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        /** 当前广告统计 */
        const statistics = this.getIaaStatistics();
        /** 胜利时按文档要求不传进度 */
        const rateLog = isPass ? Object.create(null) : { rate };
        return this.reportLog('log_level_finish', {
            level_id: String(levelId),
            ...rateLog,
            finish_result: isPass ? 1 : 0,
            total_ad: statistics.totalAd,
            level_ad: levelAd,
            hero_name: heroName,
            ...this.buildUserLifecycleLog(),
        });
    }

    /** 记录完整观看广告并立即同步云存档 */
    public recordRewardedAd() {
        if (!this._isBusinessDataEnabled) {
            return Promise.resolve();
        }
        this._userModel.recordIaaRewardedAd(Date.now());
        return this.reportCloudSave();
    }

    /** 构建用户生命周期公共日志参数 */
    private buildUserLifecycleLog() {
        /** 当前登录统计 */
        const statistics = this.getIaaStatistics();
        /** 当前北京时间日期 */
        const chinaDate = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().slice(0, 10);
        /** 注册时间对应的北京时间日期 */
        const registerDate = new Date(statistics.registerTime * 1000 + 8 * 60 * 60 * 1000)
            .toISOString()
            .slice(0, 10);
        return {
            is_new: registerDate === chinaDate ? 1 : 0,
            life: statistics.continuousLoginDays,
        };
    }

    /** 获取已完成初始化的 IAA 统计数据 */
    private getIaaStatistics() {
        /** 跨零点但未重启游戏时同步推进连续登录与当日广告统计 */
        const hasLoginStatisticsChanged = this._userModel.updateIaaLoginStatistics(Date.now());
        if (hasLoginStatisticsChanged && this._session !== null) {
            this.reportCloudSave().catch((error) => {
                console.warn('[IaaMgr] 跨日登录统计云存档同步失败', error);
            });
        }
        const statistics = this._userModel.iaaStatistics;
        if (statistics === null) {
            throw new Error('[IaaMgr] IAA 登录统计尚未初始化');
        }
        return statistics;
    }

    /** 将日志加入发送队列 */
    private async reportLog(name: string, log: Record<string, unknown>) {
        if (!this._isBusinessDataEnabled) {
            return;
        }
        const session = await this.ensureLogin();
        if (session === null) {
            return;
        }
        this._pendingLogList.push({
            name,
            time: Math.floor(Date.now() / 1000),
            log,
        });
        this.ensureLogWebSocket(session);
        this.flushPendingLogs();
    }

    /** 为历史存档补报一次排行榜通关数据 */
    public async reportSavedRankData(heroId: number, level: number) {
        if (!this._isBusinessDataEnabled) {
            return;
        }
        if (this._hasReportedRankData) {
            return;
        }
        if (this._userProfile === null) {
            await this.reportCurrentHeroProfile(heroId);
        } else if (!this._hasReportedUserProfile) {
            await this.syncAuthorizedUserProfile(this._userProfile);
        }
        /** 存档记录的最高关卡 */
        const savedLevel = Math.max(1, level | 0);
        await this.reportLevelLog({
            levelId: String(savedLevel),
            level: savedLevel,
            levelProgress: 100,
            levelRank: savedLevel,
            isPass: true,
            timeUsed: 0,
        });
    }

    /** 在微信用户手势中请求公开资料授权 */
    public async authorizeWechatProfile(): Promise<IaaUserProfile | null> {
        if (!this._isBusinessDataEnabled) {
            return null;
        }
        if (typeof tt !== 'undefined') {
            return null;
        }
        if (typeof wx === 'undefined') {
            return null;
        }
        if (this._userProfile !== null) {
            if (!this._hasReportedUserProfile) {
                await this.syncAuthorizedUserProfile(this._userProfile);
            }
            return this._userProfile;
        }
        let profile: IaaUserProfile;
        try {
            await this.requestWechatPrivacyAuthorization();
            profile = await this.requestWechatUserProfile();
        } catch {
            return null;
        }
        this._userProfile = profile;
        this.saveUserProfile(profile);
        await this.syncAuthorizedUserProfile(profile);
        return profile;
    }

    /** 获取当前已授权的玩家公开资料 */
    public getAuthorizedUserProfile(): IaaUserProfile | null {
        return this._userProfile;
    }

    /** 未授权微信资料时上报当前展示角色头像 */
    public async reportCurrentHeroProfile(heroId: number) {
        if (!this._isBusinessDataEnabled) {
            return;
        }
        if (this._userProfile !== null) {
            return;
        }
        const session = await this.ensureLogin();
        if (session === null) {
            return;
        }
        await this.reportUserProfile({
            nickname: this.getGuestNickname(),
            profile: `${HERO_AVATAR_PROFILE_PREFIX}${heroId}`,
        });
    }

    /** 获取固定的游客昵称 */
    private getGuestNickname() {
        const cachedNickname = this._localCacheMgr.getString(
            LocalCacheModule.USER,
            IAA_GUEST_NICKNAME_CACHE_KEY,
            '',
        );
        if (cachedNickname.length > 0) {
            if (/^游客\d{4}$/.test(cachedNickname)) {
                return cachedNickname;
            }
            console.warn('[IaaMgr] 游客昵称缓存格式非法，已重新生成');
        }
        /** 四位随机数字 */
        const randomSuffix = Math.floor(Math.random() * 10000).toString().padStart(4, '0');
        /** 游客昵称 */
        const guestNickname = `游客${randomSuffix}`;
        this._localCacheMgr.setString(LocalCacheModule.USER, IAA_GUEST_NICKNAME_CACHE_KEY, guestNickname);
        return guestNickname;
    }

    /** 标记当前存档已产生通关排行榜数据 */
    private markRankDataReported() {
        if (this._hasReportedRankData) {
            return;
        }
        this._hasReportedRankData = true;
        this._localCacheMgr.setBoolean(LocalCacheModule.USER, IAA_RANK_DATA_REPORTED_CACHE_KEY, true);
    }

    /** 读取本地缓存的玩家公开资料 */
    private loadUserProfile(): IaaUserProfile | null {
        const cachedProfile = this._localCacheMgr.getObject<unknown>(
            LocalCacheModule.USER,
            IAA_USER_PROFILE_CACHE_KEY,
            null,
        );
        if (cachedProfile === null) {
            return null;
        }
        if (typeof cachedProfile !== 'object') {
            console.warn('[IaaMgr] 玩家公开资料缓存格式非法，已清理');
            this._localCacheMgr.remove(LocalCacheModule.USER, IAA_USER_PROFILE_CACHE_KEY);
            return null;
        }
        const profile = cachedProfile as Record<string, unknown>;
        if (typeof profile.nickname !== 'string' || typeof profile.profile !== 'string') {
            console.warn('[IaaMgr] 玩家公开资料缓存字段非法，已清理');
            this._localCacheMgr.remove(LocalCacheModule.USER, IAA_USER_PROFILE_CACHE_KEY);
            return null;
        }
        return {
            nickname: profile.nickname,
            profile: profile.profile,
        };
    }

    /** 保存已授权的玩家公开资料 */
    private saveUserProfile(profile: IaaUserProfile) {
        this._localCacheMgr.setObject(LocalCacheModule.USER, IAA_USER_PROFILE_CACHE_KEY, profile);
    }

    /** 启动阶段按修订号选择进度，旧格式迁移后上传一次 */
    private async synchronizeStartupSave(session: IaaSession, cloudExt: unknown) {
        /** 当前本地完整快照 */
        const localSnapshot = this._userModel.exportCacheSnapshot();
        /** 当前本地内容摘要 */
        const localHash = this.buildContentHash(localSnapshot);
        /** 当前本地修订状态 */
        const localState = this.loadCloudSaveState(session.uid, localHash);
        /** 登录响应携带的云端存档 */
        let cloudSave: IaaCloudSaveData;
        try {
            cloudSave = this.parseCloudSave(cloudExt);
        } catch (error) {
            if (!(error instanceof CloudSaveFormatError)) {
                throw error;
            }
            /** 异常云档修复后的修订号，保留当前本地完整进度 */
            const nextRevision = Math.max(localState.saveRevision, error.saveRevision) + 1;
            await this.uploadCloudSave(session, localSnapshot, nextRevision, localHash);
            console.log(`[IaaMgr] 异常云存档已用本地完整存档覆盖: revision=${nextRevision}, reason=${error.message}`);
            return;
        }
        if (cloudSave === null) {
            /** 首次上传使用的修订号 */
            const nextRevision = Math.max(1, localState.saveRevision);
            await this.uploadCloudSave(session, localSnapshot, nextRevision, localHash);
            return;
        }
        if (cloudSave.saveRevision < localState.saveRevision) {
            await this.uploadCloudSave(session, localSnapshot, localState.saveRevision, localHash);
            return;
        }
        if (cloudSave.saveRevision > localState.saveRevision || cloudSave.contentHash !== localHash) {
            this.applyCloudSave(session.uid, cloudSave);
        }
        if (cloudSave.saveVersion < IAA_CLOUD_SAVE_VERSION
            || cloudSave.migrationVersion < IAA_CLOUD_SAVE_MIGRATION_VERSION) {
            /** 保留选定进度的迁移后快照 */
            const migratedSnapshot = this._userModel.exportCacheSnapshot();
            await this.uploadCloudSave(session, migratedSnapshot, cloudSave.saveRevision + 1, this.buildContentHash(migratedSnapshot));
            return;
        }
        this.saveCloudSaveState(session.uid, cloudSave.saveRevision, cloudSave.contentHash);
    }

    /** 获取当前用户云存档 */
    private async requestCloudSave(session: IaaSession) {
        /** 用户数据接口响应 */
        const response = await this.post<IaaUserData>('/client/userInfo', {
            uid: session.uid,
            token: session.token,
            game_id: session.gameId,
        });
        if (response.code !== 0) {
            throw new Error(`[IaaMgr] 获取用户数据失败: code=${response.code}, message=${response.message}`);
        }
        if (typeof response.data !== 'object' || response.data === null || Array.isArray(response.data)) {
            throw new Error('[IaaMgr] 获取用户数据响应非法');
        }
        return this.parseCloudSave(response.data.ext);
    }

    /** 上传完整云存档 */
    private async uploadCloudSave(
        session: IaaSession,
        snapshot: UserCacheSnapshot,
        saveRevision: number,
        contentHash: string,
    ) {
        /** 待上传云存档 */
        const cloudSave: IaaCloudSaveData = {
            saveVersion: IAA_CLOUD_SAVE_VERSION,
            saveRevision,
            migrationVersion: IAA_CLOUD_SAVE_MIGRATION_VERSION,
            updateTime: Math.floor(Date.now() / 1000),
            contentHash,
            data: snapshot,
        };
        /** 云存档上报响应 */
        const response = await this.post<unknown>('/client/reportGame', {
            uid: session.uid,
            token: session.token,
            game_id: session.gameId,
            gold: snapshot.progress.gold,
            ext: cloudSave,
        });
        if (response.code !== 0) {
            throw new Error(`[IaaMgr] 云存档上报失败: code=${response.code}, message=${response.message}`);
        }
        this.saveCloudSaveState(session.uid, saveRevision, contentHash);
    }

    /** 应用服务端完整存档 */
    private applyCloudSave(uid: number, cloudSave: IaaCloudSaveData) {
        this._userModel.applyCloudCacheSnapshot(cloudSave.data);
        this.saveCloudSaveState(uid, cloudSave.saveRevision, cloudSave.contentHash);
    }

    /** 解析并校验云存档协议 */
    private parseCloudSave(ext: unknown): IaaCloudSaveData | null {
        /** 格式异常时仍可用于覆盖递增的云端修订号 */
        let saveRevision = 0;
        /** 仅将外部存档校验失败标记为可覆盖修复，运行时异常继续暴露 */
        const invalidFormat = (message: string) => new CloudSaveFormatError(message, saveRevision);
        if (ext === null || ext === undefined) {
            return null;
        }
        /** 服务端实际返回的扩展数据 */
        let parsedExt = ext;
        if (typeof parsedExt === 'string') {
            /** 服务端返回的扩展数据文本 */
            const extText = parsedExt.trim();
            if (extText.length === 0) {
                return null;
            }
            try {
                parsedExt = JSON.parse(extText) as unknown;
            } catch (error) {
                throw invalidFormat(`[IaaMgr] 云端 ext JSON 解析失败: ${String(error)}`);
            }
        }
        if (Array.isArray(parsedExt)) {
            if (parsedExt.length === 0) {
                return null;
            }
            throw invalidFormat('[IaaMgr] 云端 ext 非空数组类型非法');
        }
        if (parsedExt === null) {
            return null;
        }
        if (typeof parsedExt !== 'object') {
            throw invalidFormat('[IaaMgr] 云端 ext 数据类型非法');
        }
        /** 云端扩展字段记录 */
        const extData = parsedExt as Record<string, unknown>;
        if (Number.isSafeInteger(extData.saveRevision) && (extData.saveRevision as number) > 0) {
            saveRevision = extData.saveRevision as number;
        }
        if (Object.keys(extData).length === 0) {
            return null;
        }
        if (extData.saveVersion === undefined) {
            return null;
        }
        if (!Number.isInteger(extData.saveVersion) || (extData.saveVersion as number) <= 0) {
            throw invalidFormat(`[IaaMgr] 云存档格式版本非法: version=${String(extData.saveVersion)}`);
        }
        if ((extData.saveVersion as number) > IAA_CLOUD_SAVE_VERSION) {
            throw invalidFormat(`[IaaMgr] 云存档格式不兼容: cloudVersion=${extData.saveVersion}, localVersion=${IAA_CLOUD_SAVE_VERSION}`);
        }
        if (!Number.isSafeInteger(extData.saveRevision) || (extData.saveRevision as number) <= 0) {
            throw invalidFormat('[IaaMgr] 云存档修订号非法');
        }
        if (!Number.isInteger(extData.migrationVersion) || (extData.migrationVersion as number) <= 0) {
            throw invalidFormat('[IaaMgr] 云存档迁移版本非法');
        }
        if ((extData.migrationVersion as number) > IAA_CLOUD_SAVE_MIGRATION_VERSION) {
            throw invalidFormat(`[IaaMgr] 云存档迁移版本不兼容: version=${extData.migrationVersion}`);
        }
        if (!Number.isInteger(extData.updateTime) || (extData.updateTime as number) <= 0) {
            throw invalidFormat('[IaaMgr] 云存档更新时间非法');
        }
        if (typeof extData.contentHash !== 'string') {
            throw invalidFormat('[IaaMgr] 云存档内容摘要非法');
        }
        if (typeof extData.data !== 'object' || extData.data === null || Array.isArray(extData.data)) {
            throw invalidFormat('[IaaMgr] 云存档用户快照非法');
        }
        /** 云端用户存档快照 */
        let snapshot = extData.data as UserCacheSnapshot;
        if (snapshot.progress === null || typeof snapshot.progress !== 'object' || Array.isArray(snapshot.progress)) {
            throw invalidFormat('[IaaMgr] 云存档进度数据非法');
        }
        /** 外部库存字段，旧格式仅允许缺失字段或空数组进行无损迁移 */
        const consumableCounts: unknown = snapshot.progress.consumableCounts;
        if ((extData.migrationVersion as number) < 3
            && (consumableCounts === undefined || (Array.isArray(consumableCounts) && consumableCounts.length === 0))) {
            snapshot = { ...snapshot, progress: { ...snapshot.progress, consumableCounts: {} } };
        } else if (consumableCounts !== undefined
            && (consumableCounts === null || typeof consumableCounts !== 'object' || Array.isArray(consumableCounts))) {
            throw invalidFormat(`[IaaMgr] 云存档消耗品库存格式非法: saveVersion=${extData.saveVersion}`);
        }
        try {
            this._userModel.validateCloudCacheSnapshot(snapshot);
        } catch (error) {
            throw invalidFormat(String(error));
        }
        /** 根据服务端实际返回内容重新计算的摘要 */
        const calculatedHash = this.buildContentHash(snapshot);
        return {
            saveVersion: extData.saveVersion as number,
            saveRevision: extData.saveRevision as number,
            migrationVersion: extData.migrationVersion as number,
            updateTime: extData.updateTime as number,
            contentHash: calculatedHash,
            data: snapshot,
        };
    }

    /** 读取账号对应的本地同步状态，并识别同步后的本地变化 */
    private loadCloudSaveState(uid: number, currentHash: string): IaaCloudSaveState {
        /** 当前账号同步状态缓存键 */
        const cacheKey = this.buildCloudSaveStateCacheKey(uid);
        /** 当前账号同步状态缓存 */
        const cachedState = this._localCacheMgr.getObject<unknown>(LocalCacheModule.USER, cacheKey, null);
        if (cachedState === null) {
            return { saveRevision: 0, contentHash: currentHash };
        }
        if (typeof cachedState !== 'object' || Array.isArray(cachedState)) {
            throw new Error(`[IaaMgr] 本地云存档同步状态非法: uid=${uid}`);
        }
        /** 同步状态字段记录 */
        const state = cachedState as Record<string, unknown>;
        if (!Number.isInteger(state.saveRevision) || (state.saveRevision as number) < 0
            || typeof state.contentHash !== 'string') {
            throw new Error(`[IaaMgr] 本地云存档同步状态字段非法: uid=${uid}`);
        }
        /** 已知云端修订号 */
        const saveRevision = state.saveRevision as number;
        if (state.contentHash === currentHash) {
            return { saveRevision, contentHash: currentHash };
        }
        return { saveRevision: saveRevision + 1, contentHash: currentHash };
    }

    /** 保存账号对应的本地同步状态 */
    private saveCloudSaveState(uid: number, saveRevision: number, contentHash: string) {
        /** 待保存同步状态 */
        const state: IaaCloudSaveState = { saveRevision, contentHash };
        this._localCacheMgr.setObject(
            LocalCacheModule.USER,
            this.buildCloudSaveStateCacheKey(uid),
            state,
        );
    }

    /** 构建账号独立的同步状态缓存键 */
    private buildCloudSaveStateCacheKey(uid: number) {
        return `${IAA_CLOUD_SAVE_STATE_CACHE_KEY_PREFIX}_${uid}`;
    }

    /** 生成稳定的用户存档内容摘要 */
    private buildContentHash(snapshot: UserCacheSnapshot) {
        /** 稳定序列化内容 */
        const content = this.stableSerialize(snapshot);
        /** FNV-1a 摘要累计值 */
        let hash = 2166136261;
        for (let i = 0; i < content.length; i++) {
            hash ^= content.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }
        return (hash >>> 0).toString(16).padStart(8, '0');
    }

    /** 按对象键排序序列化，避免字段顺序造成误判 */
    private stableSerialize(value: unknown): string {
        if (value === null || typeof value !== 'object') {
            return JSON.stringify(value);
        }
        if (Array.isArray(value)) {
            /** 数组元素序列化结果 */
            const itemList: string[] = [];
            for (let i = 0; i < value.length; i++) {
                itemList.push(this.stableSerialize(value[i]));
            }
            return `[${itemList.join(',')}]`;
        }
        /** 当前对象字段记录 */
        const record = value as Record<string, unknown>;
        /** 排序后的字段键列表 */
        const keyList = Object.keys(record).sort();
        /** 对象字段序列化结果 */
        const fieldList: string[] = [];
        for (let i = 0; i < keyList.length; i++) {
            /** 当前字段键 */
            const key = keyList[i];
            fieldList.push(`${JSON.stringify(key)}:${this.stableSerialize(record[key])}`);
        }
        return `{${fieldList.join(',')}}`;
    }

    /** 串行执行云存档操作，避免旧快照后写覆盖 */
    private async withCloudSaveLock<T>(operation: () => Promise<T>): Promise<T> {
        /** 前一个云存档操作锁 */
        const previousLock = this._cloudSaveLock;
        /** 当前云存档操作释放函数 */
        let releaseLock: () => void = null;
        this._cloudSaveLock = new Promise<void>((resolve) => {
            releaseLock = resolve;
        });
        await previousLock;
        try {
            return await operation();
        } finally {
            releaseLock();
        }
    }

    /** 等待登录完成并同步已授权资料 */
    private async syncAuthorizedUserProfile(profile: IaaUserProfile) {
        const session = await this.ensureLogin();
        if (session === null) {
            return;
        }
        await this.reportUserProfile(profile);
        this._hasReportedUserProfile = true;
    }

    /** 确保已取得有效登录会话 */
    private async ensureLogin(): Promise<IaaSession | null> {
        if (!this._isBusinessDataEnabled) {
            return null;
        }
        if (this._session !== null) {
            return this._session;
        }
        if (this._loginPromise === null) {
            this._loginPromise = this.login();
        }
        try {
            return await this._loginPromise;
        } finally {
            this._loginPromise = null;
        }
    }

    /** 使用第三方静默登录 code 换取 IAA 登录会话 */
    private async login(): Promise<IaaSession | null> {
        const platformInfo = this.getLoginPlatform();
        if (platformInfo === null) {
            return null;
        }
        const loginResult = await this.requestPlatformLoginCode(platformInfo.platform);
        const loginData: Record<string, string | number> = {
            game_id: platformInfo.gameId,
            type: platformInfo.loginType,
            code: loginResult.code,
        };
        if (this._userProfile !== null) {
            loginData.nickname = this._userProfile.nickname;
            loginData.profile = this._userProfile.profile;
        }
        const response = await this.post<IaaSession>('/client/login', loginData);
        if (response.code !== 0) {
            throw new Error(`[IaaMgr] 登录失败: code=${response.code}, message=${response.message}`);
        }
        const session = this.parseSession(response.data, platformInfo.gameId);
        this._session = session;
        return session;
    }

    /** 获取当前可用的小程序登录平台 */
    private getLoginPlatform(): IaaLoginPlatformInfo | null {
        if (typeof tt !== 'undefined') {
            return {
                platform: tt as unknown as MiniGameLoginPlatform,
                gameId: IAA_DOUYIN_GAME_ID,
                loginType: IAA_DOUYIN_LOGIN_TYPE,
            };
        }
        if (typeof wx !== 'undefined') {
            return {
                platform: wx as unknown as MiniGameLoginPlatform,
                gameId: IAA_WECHAT_GAME_ID,
                loginType: IAA_WECHAT_LOGIN_TYPE,
            };
        }
        return null;
    }

    /** 请求第三方静默登录 code */
    private requestPlatformLoginCode(platform: MiniGameLoginPlatform): Promise<MiniGameLoginResult> {
        return new Promise((resolve, reject) => {
            platform.login({
                success: (result) => resolve(result),
                fail: (error) => reject(new Error(`[IaaMgr] 第三方静默登录失败: ${String(error)}`)),
            });
        });
    }

    /** 请求微信隐私授权 */
    private requestWechatPrivacyAuthorization(): Promise<void> {
        return new Promise((resolve, reject) => {
            wx.requirePrivacyAuthorize({
                success: resolve,
                fail: reject,
            });
        });
    }

    /** 请求微信昵称和头像 */
    private requestWechatUserProfile(): Promise<IaaUserProfile> {
        return new Promise((resolve, reject) => {
            wx.getUserProfile({
                desc: '用于展示排行榜玩家信息',
                success: (result) => {
                    resolve({
                        nickname: result.userInfo.nickName,
                        profile: result.userInfo.avatarUrl,
                    });
                },
                fail: reject,
            });
        });
    }

    /** 将玩家昵称和头像同步到 IAA 服务端 */
    private async reportUserProfile(profile: IaaUserProfile) {
        const session = this._session;
        if (session === null) {
            throw new Error('[IaaMgr] 玩家资料上报时登录会话不存在');
        }
        const response = await this.post<unknown>('/client/reportUser', {
            uid: session.uid,
            token: session.token,
            game_id: session.gameId,
            nickname: profile.nickname,
            profile: profile.profile,
        });
        if (response.code !== 0) {
            throw new Error(`[IaaMgr] 玩家资料上报失败: code=${response.code}, message=${response.message}`);
        }
    }

    /** 确保日志 WebSocket 已连接 */
    private ensureLogWebSocket(session: IaaSession) {
        if (!this._isBusinessDataEnabled) {
            throw new Error('[IaaMgr] 当前会话禁止连接 IAA 日志服务');
        }
        if (this._logWebSocket !== null) {
            const readyState = this._logWebSocket.readyState;
            if (readyState === WebSocket.OPEN || readyState === WebSocket.CONNECTING) {
                return;
            }
        }
        if (this._logReconnectTimer !== null) {
            clearTimeout(this._logReconnectTimer);
            this._logReconnectTimer = null;
        }
        const query = `game_id=${session.gameId}&uid=${session.uid}&token=${encodeURIComponent(session.token)}`;
        const separator = session.websocket.indexOf('?') >= 0 ? '&' : '?';
        const socket = new WebSocket(`${session.websocket}${separator}${query}`);
        this._logWebSocket = socket;
        socket.onopen = () => {
            if (socket !== this._logWebSocket) {
                return;
            }
            this._hasLoggedLogWebSocketError = false;
            this.flushPendingLogs();
        };
        socket.onmessage = (event) => {
            if (socket !== this._logWebSocket || typeof event.data !== 'string') {
                return;
            }
            let message: Record<string, unknown>;
            try {
                message = JSON.parse(event.data) as Record<string, unknown>;
            } catch (error) {
                console.warn('[IaaMgr] 日志 WebSocket 消息格式非法', error);
                return;
            }
            if (message.type === 'ping') {
                socket.send(JSON.stringify({ type: 'ping' }));
                return;
            }
        };
        socket.onerror = () => {
            if (socket === this._logWebSocket && !this._hasLoggedLogWebSocketError) {
                this._hasLoggedLogWebSocketError = true;
                console.warn('[IaaMgr] 日志 WebSocket 连接异常，等待重连');
            }
        };
        socket.onclose = () => {
            if (socket !== this._logWebSocket) {
                return;
            }
            this._logWebSocket = null;
            this.scheduleLogReconnect(session);
        };
    }

    /** 安排日志 WebSocket 重连 */
    private scheduleLogReconnect(session: IaaSession) {
        if (this._pendingLogList.length === 0 || this._logReconnectTimer !== null) {
            return;
        }
        this._logReconnectTimer = setTimeout(() => {
            this._logReconnectTimer = null;
            this.ensureLogWebSocket(session);
        }, IAA_WEBSOCKET_RECONNECT_INTERVAL);
    }

    /** 发送已缓存的 IAA 日志 */
    private flushPendingLogs() {
        if (
            this._logWebSocket === null
            || this._logWebSocket.readyState !== WebSocket.OPEN
            || this._pendingLogList.length === 0
        ) {
            return;
        }
        while (this._pendingLogList.length > 0) {
            /** 当前待发送日志 */
            const pendingLog = this._pendingLogList[0];
            this._logWebSocket.send(JSON.stringify({
                type: 'log',
                data: {
                    name: pendingLog.name,
                    time: pendingLog.time,
                    log: pendingLog.log,
                },
            }));
            this._pendingLogList.shift();
        }
    }

    /** 发送 IAA 标准 POST 请求 */
    private post<T>(path: string, data: Record<string, unknown>): Promise<IaaResponse<T>> {
        if (!this._isBusinessDataEnabled) {
            throw new Error(`[IaaMgr] 当前会话禁止请求 IAA 业务接口: path=${path}`);
        }
        return new Promise((resolve, reject) => {
            const request = new XMLHttpRequest();
            request.open('POST', `${IAA_API_DOMAIN}${path}`, true);
            request.timeout = IAA_REQUEST_TIMEOUT;
            request.setRequestHeader('Content-Type', 'application/json; charset=utf-8');
            request.setRequestHeader('Accept', 'application/json');
            request.onload = () => {
                if (request.status < 200 || request.status >= 300) {
                    reject(new Error(`[IaaMgr] 接口请求失败: path=${path}, status=${request.status}`));
                    return;
                }
                try {
                    const response = JSON.parse(request.responseText) as IaaResponse<T>;
                    if (typeof response.code !== 'number' || typeof response.message !== 'string') {
                        throw new Error(`[IaaMgr] 接口响应结构非法: path=${path}`);
                    }
                    resolve(response);
                } catch (error) {
                    reject(error);
                }
            };
            request.onerror = () => reject(new Error(`[IaaMgr] 接口网络请求失败: path=${path}`));
            request.ontimeout = () => reject(new Error(`[IaaMgr] 接口请求超时: path=${path}`));
            request.send(JSON.stringify({ data: JSON.stringify(data) }));
        });
    }

    /** 校验并转换登录会话 */
    private parseSession(data: unknown, expectedGameId: number): IaaSession {
        if (typeof data !== 'object' || data === null) {
            throw new Error('[IaaMgr] 登录响应数据非法');
        }
        const sessionData = data as Record<string, unknown>;
        if (
            typeof sessionData.uid !== 'number'
            || typeof sessionData.token !== 'string'
            || typeof sessionData.game_id !== 'number'
            || typeof sessionData.websocket !== 'string'
        ) {
            throw new Error('[IaaMgr] 登录响应缺少 uid、token、game_id 或 websocket');
        }
        if (sessionData.game_id !== expectedGameId) {
            throw new Error(`[IaaMgr] 登录响应游戏编号不匹配: game_id=${sessionData.game_id}, expected=${expectedGameId}`);
        }
        return {
            uid: sessionData.uid,
            token: sessionData.token,
            gameId: sessionData.game_id,
            websocket: sessionData.websocket,
            ext: sessionData.ext,
        };
    }

    /** 校验并转换总榜响应数据 */
    private parseTotalRankData(data: unknown): IaaTotalRankData {
        if (typeof data !== 'object' || data === null) {
            throw new Error('[IaaMgr] 总榜响应数据非法');
        }
        const rankData = data as Record<string, unknown>;
        if (!Array.isArray(rankData.list)) {
            throw new Error('[IaaMgr] 总榜响应缺少榜单列表');
        }
        return {
            user: this.parseCurrentUserRankItem(rankData.user),
            list: rankData.list.map((item, index) => this.parseRankItem(item, `list[${index}]`)),
        };
    }

    /** 转换当前玩家排行；尚未上榜时服务端可返回空值 */
    private parseCurrentUserRankItem(data: unknown): IaaRankItem | null {
        if (data === null || data === undefined || Array.isArray(data)) {
            return null;
        }
        if (typeof data !== 'object') {
            throw new Error('[IaaMgr] 当前玩家排行数据非法');
        }
        const item = data as Record<string, unknown>;
        if (
            typeof item.uid !== 'number'
            || typeof item.value !== 'number'
            || typeof item.rank !== 'number'
        ) {
            return null;
        }
        return {
            uid: item.uid,
            nickname: typeof item.nickname === 'string' ? item.nickname : '游客',
            profile: typeof item.profile === 'string' ? item.profile : '',
            value: item.value,
            rank: item.rank,
        };
    }

    /** 校验并转换单条排行数据 */
    private parseRankItem(data: unknown, name: string): IaaRankItem {
        if (typeof data !== 'object' || data === null) {
            throw new Error(`[IaaMgr] 排行数据非法: ${name}`);
        }
        const item = data as Record<string, unknown>;
        if (
            typeof item.uid !== 'number'
            || typeof item.nickname !== 'string'
            || typeof item.profile !== 'string'
            || typeof item.value !== 'number'
            || typeof item.rank !== 'number'
        ) {
            throw new Error(`[IaaMgr] 排行数据字段非法: ${name}`);
        }
        return {
            uid: item.uid,
            nickname: item.nickname,
            profile: item.profile,
            value: item.value,
            rank: item.rank,
        };
    }
}
import { LocalCacheMgr, LocalCacheModule } from './localCacheMgr';
import { UserCacheSnapshot, UserModel } from '../../model/userModel';
