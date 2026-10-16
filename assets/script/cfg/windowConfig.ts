import app from "../app";
import { AppEventType } from "../appEventType";
import { BattleCommon } from "../game/battle/ui/battleCommon/battleCommon";
import { EntrySelectWindow } from "../game/battle/ui/EntrySelect/entrySelectWindow";
import { JoystickFollow } from "../game/battle/ui/joystickFollow";
import { BattlePrepWindow } from "../game/window/battlePrepWindow";
import { BattleHelpWindow } from "../game/window/battleHelpWindow";
import { EntryRewardWindow } from "../game/window/entryRewardWindow";
import { GetItemWindow } from "../game/window/getItemWindow";
import { GmWindow } from "../game/window/gmWindow";
import { HeadSelectWindow } from "../game/window/headSelectWindow";
import { HeroWindow } from "../game/window/heroWindow";
import { OverWindow } from "../game/window/overWindow";
import { SettingWindow } from "../game/window/settingWindow";
import { ShopUpgradeWindow } from "../game/window/shopUpgradeWindow";
import { StartWindow } from "../game/window/startWindow";
import { TaskWindow } from "../game/window/taskWindow";
import { TipsWindow } from "../game/window/tipsWindow";
import { TipsPopUpWindow } from "../game/window/tipsPopUpWindow";
import { ItemPopWindow } from "../game/window/itemPopWindow";
import { VictoryAnimWindow } from "../game/window/victoryAnimWindow";
import { VictoryWindow } from "../game/window/victoryWindow";
import { RewardAdPopUpWindow } from "../game/window/rewardAdPopUpWindow";
import { ControlModeWindow } from "../game/window/controlModeWindow";
import { RankPopWindow } from "../game/window/rankPopWindow";
import { EquipWindow } from "../game/window/equipWindow";
import { EquipPopWindow } from "../game/window/equipPopWindow";
import { BackpackPopWindow } from "../game/window/backpackPopWindow";
import { HeroAdvancePopWindow } from "../game/window/heroAdvancePopWindow";
import { ShopWindow } from "../game/window/shopWindow";
import { DailyCheckInWindow } from "../game/window/dailyCheckInWindow";
import { TalentWindow } from "../game/window/talentWindow";


/**窗口配置表类型 */
interface WindowConfigType {
    /**窗口事件名称 */
    eventName:AppEventType,
    /**窗口预制体路径 */
    prefabPath:string,
    /**窗口所在bundle（不填则走resources） */
    bundleName?: string,
    /**窗口脚本 */
    script?:any,
    /**窗口样式 */
    pattern?:WindowPattern,
    /**是否需要弹窗动画 */
    isPopUpAnim?:boolean,
    /**是否需要底部弹出动画 */
    isBottomAnimation?:boolean,
    /**是否为提示弹窗*/
    isTipsAnimation?:boolean,
    /** 是否在启动页隐藏角色大立绘 */
    hideStartMain?: boolean,
}

interface WindowPattern {
    /**是否顶层窗口，默认为否 */
    isTop?:boolean,
    /**是否全屏,默认为否*/
    isFullScreen?:boolean,
    /**是否有弹窗动画,默认为否 */
    isPopUpAnim?:Boolean,
    /**是否需要底部弹出动画 */
    isBottomAnimation?:boolean,
    /**是否为提示弹窗*/
    isTipsAnimation?:boolean,
    /**窗口所在bundle（不填则走resources） */
    bundleName?: string,
}

export class WindowConfig {

    public _configList:{[key:string|number]:WindowConfigType} = Object.create(null);

    constructor(){
        this.init();
    }

    /**初始化 */
    private init(){
        this.initConfigList();
    }

    /**添加配置表 */
    private addConfig(config:WindowConfigType){
        this._configList[config.eventName] = config;
    }

    /**获取窗口配置表 */
    public getWindowConfig(eventName:AppEventType){
        return this._configList[eventName];
    }

    /**初始化配置表列表 */
    public initConfigList(){
        // 开始界面
        this.addConfig({
            eventName:AppEventType.GAME_STARTGAME_WINDOW,
            prefabPath:"prefab/window/startWindow",
            bundleName:"startWindow",
            script:StartWindow,
            isPopUpAnim:false,
        })
        // 设置界面
        this.addConfig({
            eventName:AppEventType.GAME_SETTING_WINDOW,
            prefabPath:"prefab/window/settingWindow",
            bundleName:"settingWindow",
            script:SettingWindow,
            isPopUpAnim:true,
            hideStartMain: true,
        })
        // 提示界面
        this.addConfig({
            eventName:AppEventType.GAME_TIPS_WINDOW,
            prefabPath:"prefab/window/tipsWindow",
            script:TipsWindow,
            isTipsAnimation:true,
        })
        // 通用确认弹窗
        this.addConfig({
            eventName:AppEventType.GAME_TIPS_POP_UP_WINDOW,
            prefabPath:"prefab/tipsPopUpWindow",
            bundleName:"commonWindow",
            script:TipsPopUpWindow,
            isPopUpAnim:true,
        })

        // 商品购买确认弹窗
        this.addConfig({
            eventName: AppEventType.GAME_ITEM_POP_WINDOW,
            prefabPath: "prefab/itemPopWindow",
            bundleName: "commonWindow",
            script: ItemPopWindow,
            isPopUpAnim: true,
        })

        // 触摸摇杆
        this.addConfig({
            eventName:AppEventType.GAME_TOUCH_WINDOW,
            prefabPath:"prefab/window/joystickFollowWindow",
            bundleName:"battleCommon",
            script:JoystickFollow,
            isPopUpAnim:false,
        })
        // 战斗通用ui界面
        this.addConfig({
            eventName:AppEventType.GAME_BATTLE_COMMON_UI_WINDOW,
            prefabPath:"prefab/window/battleCommonWindow",
            bundleName:"battleCommon",
            script:BattleCommon,
            isPopUpAnim:false,
        })
        // 奖励三选一窗口
        this.addConfig({
            eventName:AppEventType.GAME_REWARD_THREE_WINDOW,
            prefabPath:"prefab/window/entrySelectWindow",
            bundleName:"battleCommon",
            script:EntrySelectWindow,
            isPopUpAnim:true,
        })
        // 失败结算界面
        this.addConfig({
            eventName:AppEventType.GAME_OVER_WINDOW,
            prefabPath:"prefab/window/overWindow",
            bundleName:"overWindow",
            script:OverWindow,
            isPopUpAnim:true,
        })
        // 胜利结算界面
        this.addConfig({
            eventName:AppEventType.GAME_VICTORY_WINDOW,
            prefabPath:"prefab/window/victoryWindow",
            bundleName:"victoryWindow",
            script:VictoryWindow,
            isBottomAnimation:true,
        })
        // 商店升级界面
        this.addConfig({
            eventName:AppEventType.GAME_SHOP_ATTRIBUTE_WINDOW,
            prefabPath:"prefab/window/shopUpgradeWindow",
            bundleName:"shopUpgradeWindow",
            script:ShopUpgradeWindow,
            isPopUpAnim:true,
            hideStartMain: true,
        })
        // 战斗准备界面
        this.addConfig({
            eventName:AppEventType.GAME_BATTLE_PREP_WINDOW,
            prefabPath:"prefab/window/battlePrepWindow",
            bundleName:"battlePrepWindow",
            script:BattlePrepWindow,
            isBottomAnimation:true,
            hideStartMain: true,
        })
        // 胜利过渡界面窗口
        this.addConfig({
            eventName:AppEventType.GAME_VICTORY_TRANSITION_WINDOW,
            prefabPath:"prefab/window/victoryAnim",
            bundleName:"victoryWindow",
            script:VictoryAnimWindow,
        })
        // 角色头像选择窗口
        this.addConfig({
            eventName:AppEventType.GAME_HEAD_SELECT_WINDOW,
            prefabPath:"prefab/window/headSelectWindow",
            bundleName:"headSelectWindow",
            script:HeadSelectWindow,
            isPopUpAnim:true,
        })

    
        // 任务界面
        this.addConfig({
            eventName:AppEventType.GAME_TASK_WINDOW,
            prefabPath:"prefab/window/taskWindow",
            bundleName:"taskWindow",
            script:TaskWindow,
            isPopUpAnim:true,
            hideStartMain: true,
        })
        // 角色界面
        this.addConfig({
            eventName:AppEventType.GAME_HERO_WINDOW,
            prefabPath:"prefab/window/heroWindow",
            bundleName:"heroWindow",
            script:HeroWindow,
            isBottomAnimation:true,
            hideStartMain: true,
        })

        // GM界面
        this.addConfig({
            eventName:AppEventType.GAME_GM_WINDOW,
            prefabPath:"prefab/window/gmWindow",
            script:GmWindow,
            isPopUpAnim:true,
        })

        // 物品奖励界面
        this.addConfig({
            eventName:AppEventType.GAME_GET_ITEM_WINDOW,
            prefabPath:"prefab/window/getItemWindow",
            bundleName:"shopWindow",
            script:GetItemWindow,
            isPopUpAnim:true,
        })

        // 每日奖励界面
        this.addConfig({
            eventName:AppEventType.GAME_ENTRY_REWARD_WINDOW,
            prefabPath:"prefab/window/entryRewardWindow",
            bundleName:"entryRewardWindow",
            script:EntryRewardWindow,
            isPopUpAnim:true,
        })

        // 帮助弹窗界面
        this.addConfig({
            eventName:AppEventType.GAME_HELP_WINDOW,
            prefabPath:"prefab/window/battleHelpWindow",
            bundleName:"battleHelpWindow",
            script:BattleHelpWindow,
            isPopUpAnim:true,
        })

        // 金币获取奖励弹窗界面
        this.addConfig({
            eventName:AppEventType.GAME_GET_GOLD_WINDOW,
            prefabPath:"prefab/goldAdPopUpWindow",
            bundleName:"commonWindow",
            script:RewardAdPopUpWindow,
            isPopUpAnim:true,
        })

        // 体力获取奖励弹窗界面
        this.addConfig({
            eventName:AppEventType.GAME_GET_PHYSICAL_WINDOW,
            prefabPath:"prefab/physicalAdPopUpWindow",
            bundleName:"commonWindow",
            script:RewardAdPopUpWindow,
            isPopUpAnim:true,
        })

        // 操作模式设置提示界面
        this.addConfig({
            eventName:AppEventType.GAME_OPERATION_MODE_TIP_WINDOW,
            prefabPath:"prefab/window/controlModeWindow",
            bundleName:"battleHelpWindow",
            script:ControlModeWindow,
            isPopUpAnim:true,
        })

        // 排行榜界面
        this.addConfig({
            eventName:AppEventType.GAME_RANK_WINDOW,
            prefabPath:"prefab/window/rankWindow",
            bundleName:"rankWindow",
            script:RankPopWindow,
            isPopUpAnim:true,
            hideStartMain: true,
        })

        // 角色装备界面
        this.addConfig({
            eventName:AppEventType.GAME_EQUIP_WINDOW,
            prefabPath:"prefab/window/equipWindow",
            bundleName:"equipWindow",
            script:EquipWindow,
            isBottomAnimation:true,
            hideStartMain: true,
        })

        // 装备详情界面
        this.addConfig({
            eventName:AppEventType.GAME_EQUIP_POP_WINDOW,
            prefabPath:"prefab/window/equipPopWindow",
            bundleName:"equipWindow",
            script:EquipPopWindow,
            isPopUpAnim:true,
        })

        // 临时背包弹窗
        this.addConfig({
            eventName:AppEventType.GAME_TEMP_BACKPACK_POP_WINDOW,
            prefabPath:"prefab/window/backpackPopWindow",
            bundleName:"equipWindow",
            script:BackpackPopWindow,
            isPopUpAnim:true,
        })
        // 角色进阶弹窗
        this.addConfig({
            eventName:AppEventType.GAME_HERO_ADVANCE_POP_WINDOW,
            prefabPath:"prefab/window/heroPopWindow",
            bundleName:"heroWindow",
            script:HeroAdvancePopWindow,
            isPopUpAnim:true,
        })

        // 商城界面
        this.addConfig({
            eventName:AppEventType.GAME_SHOP_WINDOW,
            prefabPath:"prefab/window/shopWindow",
            bundleName:"shopWindow",
            script:ShopWindow,
            isBottomAnimation:true,
            hideStartMain: true,
        })

        // 每日签到
        this.addConfig({
            eventName:AppEventType.GAME_DAILY_CHECK_IN_WINDOW,
            prefabPath:"prefab/window/dailyCheckInWindow",
            bundleName:"dailyCheckInWindow",
            script:DailyCheckInWindow,
            isPopUpAnim:true,
        })

        // 天赋加点
        this.addConfig({
            eventName:AppEventType.GAME_TALENT_WINDOW,
            prefabPath:"prefab/window/talentWindow",
            bundleName:"shopUpgradeWindow",
            script:TalentWindow,
            isBottomAnimation:true,
            hideStartMain: true,
        })
    }
}


