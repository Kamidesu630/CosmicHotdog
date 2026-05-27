export enum AppEventType {
    /**更新加载界面进度条 */
    MSG_UPDATE_LOADING_PROGRESS = "MSG_UPDATE_LOADING_PROGRESS",
    /**更新是否播放音乐 */
    MSG_UPDATE_ISMUSIC = "MSG_UPDATE_ISMUSIC",
    /**更新是否播放音效*/
    MSG_UPDATE_ISEFFECT = "MSG_UPDATE_ISEFFECT",
    /**更新是否启用震动 */
    MSG_UPDATE_ISVIBRATION = "MSG_UPDATE_ISVIBRATION",
    /**更新是否使用夜间模式*/
    MSG_UPDATE_ISNIGHTMODE = "MSG_UPDATE_ISNIGHTMODE",



    //=======================场景事件区===========================
    /**login场景 */
    LOGIN_SCENE = "LOGIN_SCENE",
    
    //=======================窗口事件区===========================
    /**战斗窗口 */
    GAME_BATTLE_WINDOW = "GAME_BATTLE_WINDOW",
    /**战斗道具窗口*/
    GAME_PROP_WINDOW = "GAME_PROP_WINDOW",
    /**关卡信息窗口*/
    GAME_LEVEL_WINDOW = "GAME_LEVEL_WINDOW",
    /**提示窗口 */
    GAME_TIPS_WINDOW = "GAME_TIPS_WINDOW",

    /**开始窗口 */
    GAME_STARTGAME_WINDOW = "GAME_STARTGAME_WINDOW",
    /**顶部窗口 */
    GAME_TOP_WINDOW = "GAME_TOP_WINDOW",
    /**设置窗口 */
    GAME_SETTING_WINDOW = "GAME_SETTING_WINDOW",

    /**颜色轮盘窗口 */
    GAME_COLOR_WINDOW = "GAME_COLOR_WINDOW",
    /**关卡编辑窗口 */
    GAME_LEVEL_EDIT_WINDOW = "GAME_LEVEL_EDIT_WINDOW",
    /**参数调节器窗口 */
    GAME_REGULATOR_WINDOW = "GAME_REGULATOR_WINDOW",
    /**编辑器颜色轮盘选色完成 */
    EDITOR_COLOR_SELECTED = "EDITOR_COLOR_SELECTED",



    //=======================通用全局通知===============================
    /**更新历史记录 */
    UPDATE_HISTORYDATA_EVENT = "UPDATE_HISTORYDATA_EVENT",
    /**更新游戏状态 */
    UPDATE_GAME_STATUS_EVENT = "UPDATE_GAME_STATUS_EVENT",
    /**更新关卡记录*/
    UPDATE_LEVEL_RECORD_EVENT = "UPDATE_LEVEL_RECORD_EVENT",
    /**金币更新事件*/
    GAME_UPDATE_GOLD = "GAME_UPDATE_GOLD",
    /**更新体力*/
    GAME_UPDATE_PHYSICAL = "GAME_UPDATE_PHYSICAL",
    /**游戏暂停*/
    GAME_PAUSE = "GAME_PAUSE",
    /**游戏开始*/
    GAME_START = "GAME_START",
    /**更新玩家血量*/
    UPDATE_HP_EVENT = "UPDATE_HP_EVENT",
    /**游戏结束*/
    GAME_OVER_EVENT = "GAME_OVER_EVENT",
    /** 更新玩家皮肤数据 */
    UPDATE_SKIN_EVENT = "UPDATE_SKIN_EVENT",
    /**更新玩家道具数量*/
    UPDATE_ITEM_EVENT = "UPDATE_ITEM_EVENT",

    //=======================局内通知===============================
}
