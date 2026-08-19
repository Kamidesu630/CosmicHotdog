/** 抖音小游戏接口 */
interface TT {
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
}

/** 微信小游戏接口 */
interface WX {
    /** 触发手机长时间振动 */
    vibrateLong(options: Record<string, never>): void;
}

declare global {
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
