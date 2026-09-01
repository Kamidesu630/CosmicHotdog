/** IAA 接口域名 */
const IAA_API_DOMAIN = 'https://iaa.taozigame.com';
/** 当前游戏在 IAA 后台的编号 */
const IAA_GAME_ID = 10;
/** IAA 第三方登录类型，当前使用测试环境 */
const IAA_LOGIN_TYPE = 'lingtao168';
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
/** 本地角色头像标识前缀 */
export const HERO_AVATAR_PROFILE_PREFIX = 'hero:';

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
}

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

/** IAA 服务端接口管理器 */
export class IaaMgr {
    /** 本地缓存管理器 */
    private _localCacheMgr: LocalCacheMgr;
    /** 当前登录会话 */
    private _session: IaaSession = null;
    /** 进行中的登录请求 */
    private _loginPromise: Promise<IaaSession | null> = null;
    /** IAA 日志 WebSocket 连接 */
    private _logWebSocket: WebSocket = null;
    /** IAA 日志重连计时器 */
    private _logReconnectTimer: ReturnType<typeof setTimeout> = null;
    /** 等待发送的关卡日志 */
    private _pendingLevelLogList: IaaLevelLogData[] = [];
    /** 当前连接周期是否已记录异常 */
    private _hasLoggedLogWebSocketError: boolean = false;
    /** 已授权的玩家公开资料 */
    private _userProfile: IaaUserProfile = null;
    /** 已授权资料是否已同步到服务端 */
    private _hasReportedUserProfile: boolean = false;
    /** 当前存档是否已上报过通关排行榜数据 */
    private _hasReportedRankData: boolean = false;

    public constructor(localCacheMgr: LocalCacheMgr) {
        this._localCacheMgr = localCacheMgr;
        this._userProfile = this.loadUserProfile();
        this._hasReportedRankData = this._localCacheMgr.getBoolean(
            LocalCacheModule.USER,
            IAA_RANK_DATA_REPORTED_CACHE_KEY,
            false,
        );
    }

    /** 获取 IAA 总榜；非小游戏运行环境不请求服务端 */
    public async loadTotalRank(): Promise<IaaTotalRankData | null> {
        const session = await this.ensureLogin();
        if (session === null) {
            return null;
        }
        const response = await this.post<IaaTotalRankData>('/client/top', {
            uid: session.uid,
            token: session.token,
            game_id: session.gameId,
            type: 'all',
        });
        if (response.code !== 0) {
            throw new Error(`[IaaMgr] 总榜请求失败: code=${response.code}, message=${response.message}`);
        }
        return this.parseTotalRankData(response.data);
    }

    /** 上报关卡结束日志 */
    public async reportLevelLog(data: IaaLevelLogData) {
        const session = await this.ensureLogin();
        if (session === null) {
            return;
        }
        this._pendingLevelLogList.push(data);
        if (data.isPass) {
            this.markRankDataReported();
        }
        this.ensureLogWebSocket(session);
        this.flushPendingLevelLogs();
    }

    /** 为历史存档补报一次排行榜通关数据 */
    public async reportSavedRankData(heroId: number, level: number) {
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
            game_id: IAA_GAME_ID,
            type: IAA_LOGIN_TYPE,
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
        const session = this.parseSession(response.data);
        this._session = session;
        return session;
    }

    /** 获取当前可用的小程序登录平台 */
    private getLoginPlatform(): { platform: MiniGameLoginPlatform } | null {
        if (typeof wx !== 'undefined') {
            return { platform: wx as unknown as MiniGameLoginPlatform };
        }
        if (typeof tt !== 'undefined') {
            return { platform: tt as unknown as MiniGameLoginPlatform };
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
            this.flushPendingLevelLogs();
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
        if (this._pendingLevelLogList.length === 0 || this._logReconnectTimer !== null) {
            return;
        }
        this._logReconnectTimer = setTimeout(() => {
            this._logReconnectTimer = null;
            this.ensureLogWebSocket(session);
        }, IAA_WEBSOCKET_RECONNECT_INTERVAL);
    }

    /** 发送已缓存的关卡日志 */
    private flushPendingLevelLogs() {
        if (
            this._logWebSocket === null
            || this._logWebSocket.readyState !== WebSocket.OPEN
            || this._pendingLevelLogList.length === 0
        ) {
            return;
        }
        while (this._pendingLevelLogList.length > 0) {
            const levelLog = this._pendingLevelLogList[0];
            this._logWebSocket.send(JSON.stringify({
                type: 'log',
                data: {
                    name: 'log_level',
                    time: Math.floor(Date.now() / 1000),
                    log: {
                        level_id: levelLog.levelId,
                        level: levelLog.level,
                        level_progress: levelLog.levelProgress,
                        level_rank: levelLog.levelRank,
                        is_pass: levelLog.isPass ? 1 : 0,
                        time_used: levelLog.timeUsed,
                    },
                },
            }));
            this._pendingLevelLogList.shift();
        }
    }

    /** 发送 IAA 标准 POST 请求 */
    private post<T>(path: string, data: Record<string, string | number>): Promise<IaaResponse<T>> {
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
    private parseSession(data: unknown): IaaSession {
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
        if (sessionData.game_id !== IAA_GAME_ID) {
            throw new Error(`[IaaMgr] 登录响应游戏编号不匹配: game_id=${sessionData.game_id}`);
        }
        return {
            uid: sessionData.uid,
            token: sessionData.token,
            gameId: sessionData.game_id,
            websocket: sessionData.websocket,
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
