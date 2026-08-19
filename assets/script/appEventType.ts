export enum AppEventType {
    /**更新加载界面进度条 */
    MSG_UPDATE_LOADING_PROGRESS = "MSG_UPDATE_LOADING_PROGRESS",
    /**更新是否播放音乐 */
    MSG_UPDATE_ISMUSIC = "MSG_UPDATE_ISMUSIC",
    /**更新是否播放音效*/
    MSG_UPDATE_ISEFFECT = "MSG_UPDATE_ISEFFECT",
    /**更新是否启用震动 */
    MSG_UPDATE_ISVIBRATION = "MSG_UPDATE_ISVIBRATION",
    /**更新摇杆操作模式 */
    MSG_UPDATE_JOYSTICK_MODE = "MSG_UPDATE_JOYSTICK_MODE",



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
    /**初始化游戏*/
    GAME_INIT_GAME = "GAME_INIT_GAME",
    /**重开当前战斗*/
    GAME_RESTART_EVENT = "GAME_RESTART_EVENT",
    /**打开设置界面*/
    GAME_OPEN_SETTING_EVENT = "GAME_OPEN_SETTING_EVENT",
    /**提示窗口 */
    GAME_TIPS_WINDOW = "GAME_TIPS_WINDOW",
    /**开始窗口 */
    GAME_STARTGAME_WINDOW = "GAME_STARTGAME_WINDOW",
    /**设置窗口 */
    GAME_SETTING_WINDOW = "GAME_SETTING_WINDOW",
    /**触摸窗口*/
    GAME_TOUCH_WINDOW = "GAME_TOUCH_WINDOW",
    /**战斗通用UI窗口*/
    GAME_BATTLE_COMMON_UI_WINDOW = "GAME_BATTLE_COMMON_UI_WINDOW",
    /**奖励三选一窗口*/
    GAME_REWARD_THREE_WINDOW = "GAME_REWARD_THREE_WINDOW",
    /**游戏结束*/
    GAME_OVER_EVENT = "GAME_OVER_EVENT",
    /**游戏结束窗口*/
    GAME_OVER_WINDOW = "GAME_OVER_WINDOW",
    /**游戏胜利*/
    GAME_VICTORY_EVENT = "GAME_VICTORY_EVENT",
    /**游戏胜利窗口*/
    GAME_VICTORY_WINDOW = "GAME_VICTORY_WINDOW",
    /**胜利过渡界面*/
    GAME_VICTORY_TRANSITION_WINDOW = "GAME_VICTORY_TRANSITION_WINDOW",
    /**商店属性购买窗口*/
    GAME_SHOP_ATTRIBUTE_WINDOW = "GAME_SHOP_ATTRIBUTE_WINDOW",
    /**战斗准备窗口*/
    GAME_BATTLE_PREP_WINDOW = "GAME_BATTLE_PREP_WINDOW",
    /**任务系统窗口*/
    GAME_TASK_WINDOW = "GAME_TASK_WINDOW",
    /**GM系统窗口*/
    GAME_GM_WINDOW = "GAME_GM_WINDOW",
    /**角色系统窗口*/
    GAME_HERO_WINDOW = "GAME_HERO_WINDOW",
    /**获取物品奖励界面弹窗*/
    GAME_GET_ITEM_WINDOW = "GAME_GET_ITEM_WINDOW",
    /**每日奖励界面*/
    GAME_ENTRY_REWARD_WINDOW = "GAME_ENTRY_REWARD_WINDOW",
    /**头像选择窗口*/
    GAME_HEAD_SELECT_WINDOW = "GAME_HEAD_SELECT_WINDOW",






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
    /**更新玩家英雄局外养成数据*/
    UPDATE_HERO_PROFILE_EVENT = "UPDATE_HERO_PROFILE_EVENT",
    /**更新启动页展示角色*/
    UPDATE_HERO_DISPLAY_EVENT = "UPDATE_HERO_DISPLAY_EVENT",
    /**更新任务进度显示*/
    UPDATE_TASK_PROGRESS_EVENT = "UPDATE_TASK_PROGRESS_EVENT",
    /**显示占领进度条*/
    SHOW_CAPTURE_PROGRESS_EVENT = "SHOW_CAPTURE_PROGRESS_EVENT",
    /**更新占领进度条*/
    UPDATE_CAPTURE_PROGRESS_EVENT = "UPDATE_CAPTURE_PROGRESS_EVENT",
    /**隐藏占领进度条*/
    HIDE_CAPTURE_PROGRESS_EVENT = "HIDE_CAPTURE_PROGRESS_EVENT",
    /**更新当前敌人波次*/
    UPDATE_BATTLE_WAVE_EVENT = "UPDATE_BATTLE_WAVE_EVENT",
    /**引导箭头控制事件*/
    GUIDE_ARROW_CONTROL_EVENT = "GUIDE_ARROW_CONTROL_EVENT",
    /**战斗镜头抖动事件*/
    BATTLE_CAMERA_SHAKE_EVENT = "BATTLE_CAMERA_SHAKE_EVENT",
    /**控制摇杆触摸层显示*/
    TOGGLE_JOYSTICK_TOUCH_LAYER_EVENT = "TOGGLE_JOYSTICK_TOUCH_LAYER_EVENT",

    //=======================局内通知===============================
    /**更新玩家经验*/
    UPDATE_EXP_EVENT = "UPDATE_EXP_EVENT",
    /**玩家等级提升*/
    HERO_LEVEL_UP_EVENT = "HERO_LEVEL_UP_EVENT",
    /** 玩家拾取局内物品 */
    HERO_PICKUP_ITEM_EVENT = "HERO_PICKUP_ITEM_EVENT",
    /** 敌人死亡 */
    ENEMY_DEAD_EVENT = "ENEMY_DEAD_EVENT",
    /**拾取生命回复道具反馈*/
    HERO_HEAL_EVENT = "HERO_HEAL_EVENT",
    /**刷新属性状态栏*/
    UPDATE_ENTRY_STATUS_EVENT = "UPDATE_ENTRY_STATUS_EVENT",
    /**英雄战斗界面数据已就绪*/
    HERO_BATTLE_UI_READY_EVENT = "HERO_BATTLE_UI_READY_EVENT",
    /**血量不足提示*/
    UPDATE_HP_LOW_EVENT = "UPDATE_HP_LOW_EVENT",
    /**玩家死亡，携带本次致死伤害来源*/
    HERO_DEAD_EVENT = "HERO_DEAD_EVENT",
    /**刷新英雄技能栏*/
    UPDATE_HERO_SKILL_EVENT = "UPDATE_HERO_SKILL_EVENT",
    /**刷新英雄被动技能进度*/
    UPDATE_HERO_PASSIVE_SKILL_PROGRESS_EVENT = "UPDATE_HERO_PASSIVE_SKILL_PROGRESS_EVENT",
    /**英雄武器锁定攻击目标*/
    HERO_WEAPON_ATTACK_TARGET_EVENT = "HERO_WEAPON_ATTACK_TARGET_EVENT",
    /**触发属性三选一奖励*/
    TRIGGER_ATTRIBUTE_THREE_EVENT = "TRIGGER_ATTRIBUTE_THREE_EVENT",
    /**触发武器三选一奖励*/
    TRIGGER_WEAPON_THREE_EVENT = "TRIGGER_WEAPON_THREE_EVENT",
    /**触发奖励三选一奖励*/
    TRIGGER_REWARD_THREE_EVENT = "TRIGGER_REWARD_THREE_EVENT",
}
