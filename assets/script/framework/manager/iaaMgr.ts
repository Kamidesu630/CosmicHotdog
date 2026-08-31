/** IAA 接口域名 */
const IAA_API_DOMAIN = 'https://iaa.taozigame.com';
/** 当前游戏在 IAA 后台的编号 */
const IAA_GAME_ID = 4;
/** IAA 第三方登录类型，当前使用测试环境 */
const IAA_LOGIN_TYPE = 'lingtao168';
/** IAA 请求超时时间（毫秒） */
const IAA_REQUEST_TIMEOUT = 10000;

/** IAA 登录会话 */
interface IaaSession {
    /** 后台账号编号 */
    uid: number;
    /** 服务端鉴权标识 */
    token: string;
    /** 后台游戏编号 */
    gameId: number;
}

/** IAA 排行条目 */
export interface IaaRankItem {
    /** 后台账号编号 */
    uid: number;
    /** 玩家昵称 */
    nickname: string;
    /** 玩家头像地址 */
    profile: string;
    /** 排行数值 */
    value: number;
    /** 服务端排名 */
    rank: number;
}

/** IAA 总榜数据 */
export interface IaaTotalRankData {
    /** 当前玩家排行数据 */
    user: IaaRankItem;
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
    /** 当前登录会话 */
    private _session: IaaSession = null;
    /** 进行中的登录请求 */
    private _loginPromise: Promise<IaaSession | null> = null;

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
        const response = await this.post<IaaSession>('/client/login', {
            game_id: IAA_GAME_ID,
            type: IAA_LOGIN_TYPE,
            code: loginResult.code,
        });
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
        if (typeof sessionData.uid !== 'number' || typeof sessionData.token !== 'string' || typeof sessionData.game_id !== 'number') {
            throw new Error('[IaaMgr] 登录响应缺少 uid、token 或 game_id');
        }
        if (sessionData.game_id !== IAA_GAME_ID) {
            throw new Error(`[IaaMgr] 登录响应游戏编号不匹配: game_id=${sessionData.game_id}`);
        }
        return {
            uid: sessionData.uid,
            token: sessionData.token,
            gameId: sessionData.game_id,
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
            user: this.parseRankItem(rankData.user, 'user'),
            list: rankData.list.map((item, index) => this.parseRankItem(item, `list[${index}]`)),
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
