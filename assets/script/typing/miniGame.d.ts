declare global {
    /** 小游戏分享参数 */
    interface ShareAppMessageOptions {
        /** 分享标题 */
        title: string;
        /** 抖音分享素材模板编号 */
        templateId?: string;
        /** 分享链接启动参数 */
        query?: string;
        /** 分享成功回调 */
        success?: () => void;
        /** 分享失败回调 */
        fail?: (error: unknown) => void;
    }

    /** 微信小游戏本次进入参数 */
    interface WXEnterOptions {
        /** 小游戏进入场景值 */
        scene: number;
        /** 小游戏进入查询参数 */
        query: { [key: string]: string | undefined };
        /** 群分享信息票据 */
        shareTicket: string;
        /** 来源应用信息 */
        referrerInfo: {
            /** 来源应用编号 */
            appId?: string;
            /** 来源应用附加数据 */
            extraData?: Record<string, unknown>;
        };
    }

    /** 小游戏 SDK 实例 */
    interface MiniGameSdk {
        /** 调用 SDK 提供的功能 */
        [功能名称: string]: (...参数: any[]) => any;
    }

    /** 小游戏 SDK 构造函数 */
    interface MiniGameSdkConstructor {
        new(): MiniGameSdk;
    }

    /** 抖音小游戏接口 */
    interface TT {
        /** 抖音小游戏 SDK 构造函数 */
        hgSdk: MiniGameSdkConstructor;
        /** 登录抖音小游戏账号 */
        login(options: {
            /** 登录成功回调 */
            success: () => void;
            /** 登录失败回调 */
            fail: (error: { errMsg: string }) => void;
        }): void;
        /** 触发手机长时间振动 */
        vibrateLong(options: Record<string, never>): void;
        /** 获取小游戏首次启动参数 */
        getLaunchOptionsSync(): {
            /** 小游戏启动来源 */
            launch_from: string;
            /** 小游戏入口位置 */
            location: string;
        };
        /** 监听小游戏显示事件 */
        onShow(callback: (launchOptions: {
            /** 小游戏启动来源 */
            launch_from: string;
            /** 小游戏入口位置 */
            location: string;
        }) => void): void;
        /** 检测侧边栏场景能力 */
        checkScene(options: {
            /** 待检测的小游戏入口场景 */
            scene: 'sidebar';
            /** 场景检测成功回调 */
            success: (result: { isExist: boolean }) => void;
            /** 场景检测失败回调 */
            fail: (error: unknown) => void;
        }): void;
        /** 跳转至侧边栏场景 */
        navigateToScene(options: {
            /** 待跳转的小游戏入口场景 */
            scene: 'sidebar';
            /** 场景跳转失败回调 */
            fail: (error: unknown) => void;
        }): void;
        /** 发起小游戏分享 */
        shareAppMessage(options: ShareAppMessageOptions): void;
        /** 显示原生操作选择菜单 */
        showActionSheet(options: {
            /** 用户可选择的操作名称 */
            itemList: string[];
            /** 用户选中操作后的回调 */
            success: (result: { tapIndex: number }) => void;
            /** 取消或展示失败的回调 */
            fail: (error: { errMsg: string }) => void;
        }): void;
        /** 打开原生排行榜 */
        getImRankList(options: {
            rankType: 'all';
            rankTitle: string;
            dataType: 0;
            relationType: 'default';
            suffix: string;
            zoneId: string;
            success: () => void;
            fail: (error: { errMsg: string }) => void;
        }): void;
        /** 写入原生排行榜数据 */
        setImRankData(options: {
            dataType: 0;
            value: string;
            priority: number;
            extra: string;
            zoneId: string;
            success: () => void;
            fail: (error: { errMsg: string }) => void;
        }): void;
    }

    /** 微信游戏圈按钮的屏幕样式，坐标以窗口左上角为原点 */
    interface WXGameClubButtonStyle {
        /** 左侧位置 */
        left: number;
        /** 顶部位置 */
        top: number;
        /** 点击区域宽度 */
        width: number;
        /** 点击区域高度 */
        height: number;
        /** 背景颜色 */
        backgroundColor: string;
        /** 边框颜色 */
        borderColor: string;
        /** 边框宽度 */
        borderWidth: number;
        /** 文本颜色 */
        color: string;
    }

    /** 微信原生游戏圈按钮实例 */
    interface WXGameClubButton {
        /** 可直接更新的按钮样式 */
        style: WXGameClubButtonStyle;
        /** 显示按钮 */
        show(): void;
        /** 隐藏按钮 */
        hide(): void;
        /** 释放原生按钮 */
        destroy(): void;
    }

    /** 微信小游戏接口 */
    interface WX {
        /** 获取微信逻辑窗口尺寸 */
        getSystemInfoSync(): { windowWidth: number; windowHeight: number };
        /** 创建原生游戏圈按钮，旧基础库可能不支持 */
        createGameClubButton(options: {
            /** 按钮类型 */
            type: 'text';
            /** 按钮文本 */
            text: string;
            /** 按钮屏幕样式 */
            style: WXGameClubButtonStyle;
        }): WXGameClubButton;
        /** 微信小游戏 SDK 构造函数 */
        hgSdk: MiniGameSdkConstructor;
        /** 触发手机长时间振动 */
        vibrateLong(options: Record<string, never>): void;
        /** 获取本次进入小游戏的参数 */
        getEnterOptionsSync(): WXEnterOptions;
        /** 发起小游戏分享 */
        shareAppMessage(options: ShareAppMessageOptions): void;
        /** 监听小游戏进入后台 */
        onHide(callback: () => void): void;
        /** 监听小游戏回到前台 */
        onShow(callback: (enterOptions: WXEnterOptions) => void): void;
        /** 请求微信隐私授权 */
        requirePrivacyAuthorize(options: {
            success: () => void;
            fail: (error: unknown) => void;
        }): void;
        /** 获取玩家昵称和头像 */
        getUserProfile(options: {
            desc: string;
            success: (result: {
                userInfo: {
                    nickName: string;
                    avatarUrl: string;
                };
            }) => void;
            fail: (error: unknown) => void;
        }): void;
    }

    /** 抖音小游戏全局接口 */
    const tt: TT;

    /** 微信小游戏全局接口 */
    const wx: WX;

    /** 抖音小游戏最新启动参数 */
    var cosmicHotdogLaunchOptions: {
        /** 小游戏启动来源 */
        launch_from: string;
        /** 小游戏入口位置 */
        location: string;
    } | null;
}

export {};
